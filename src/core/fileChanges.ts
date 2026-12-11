import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';
import { safeResolve, isWithinDirectory, resolveExistingAncestor, isProtectedProjectPath } from './pathUtils';
import { isSensitivePath } from './filePolicy';
import { writeAtomic } from './atomicFile';

export interface FileChange { path: string; action: 'create' | 'update' | 'delete'; content?: string }
export interface PreparedChange extends FileChange { target: string; previous?: string; fingerprint?: string }
export interface AppliedFileChange { path: string; action: FileChange['action']; backupPath?: string }

function resolveChange(root: string, file: string, externalRoots: string[]): string {
  if (!path.isAbsolute(file)) return safeResolve(root, file);
  if (isWithinDirectory(root, file)) return safeResolve(root, path.relative(root, file));
  const scope = externalRoots.find(directory => isWithinDirectory(directory, file));
  if (!scope) throw new Error(`External path requires an explicit grant for this operation: ${file}`);
  return safeResolve(scope, path.relative(scope, file));
}

export async function prepareChanges(root: string, changes: FileChange[], externalRoots: string[] = []): Promise<PreparedChange[]> {
  const seen = new Set<string>();
  const prepared: PreparedChange[] = [];
  for (const change of changes) {
    const target = resolveExistingAncestor(resolveChange(root, change.path, externalRoots));
    if (!['create', 'update', 'delete'].includes(change.action)) throw new Error(`Invalid change action: ${change.action}`);
    const identity = resolveExistingAncestor(target);
    const key = process.platform === 'win32' ? identity.toLowerCase() : identity;
    if (seen.has(key) || isSensitivePath(change.path) || isProtectedProjectPath(change.path)) throw new Error(`Duplicate or sensitive destination: ${change.path}`);
    seen.add(key);
    const previous = await readExisting(target);
    if (change.action === 'create' && previous !== undefined) throw new Error(`Create would overwrite an existing file: ${change.path}`);
    if (change.action === 'update' && previous === undefined) throw new Error(`Update target does not exist: ${change.path}`);
    if (change.action !== 'delete' && typeof change.content !== 'string') throw new Error(`Missing content: ${change.path}`);
    prepared.push({ ...change, target, previous, fingerprint: previous === undefined ? undefined : hash(previous) });
  }
  return prepared;
}

export async function applyPreparedChanges(root: string, prepared: PreparedChange[], externalRoots: string[] = []): Promise<AppliedFileChange[]> {
  const verified = await prepareChanges(root, prepared, externalRoots);
  for (let index = 0; index < verified.length; index += 1) {
    if (verified[index].fingerprint !== prepared[index].fingerprint || verified[index].target !== prepared[index].target) {
      throw new Error(`File changed since preview: ${prepared[index].path}. Prepare a new preview.`);
    }
  }
  const backupDir = await backupChanges(root, prepared);
  await applyBatch({ root, prepared, externalRoots, backupDir });
  return prepared.map((change, index) => ({ path: change.path, action: change.action,
    backupPath: change.previous === undefined ? undefined : path.relative(root, path.join(backupDir, `${index}.txt`)) }));
}

async function backupChanges(root: string, prepared: PreparedChange[]): Promise<string> {
  const backupDir = path.join(root, '.brain', 'backups', `${Date.now()}-${randomUUID()}`);
  await fs.mkdir(backupDir, { recursive: true });
  const manifest = prepared.map((change, index) => ({ path: change.path, backup: change.previous === undefined ? null : `${index}.txt` }));
  for (let index = 0; index < prepared.length; index += 1) {
    if (prepared[index].previous !== undefined) await fs.writeFile(path.join(backupDir, `${index}.txt`), prepared[index].previous!, 'utf8');
  }
  await fs.writeFile(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return backupDir;
}

interface BatchOperation { root: string; prepared: PreparedChange[]; externalRoots: string[]; backupDir: string }

async function applyBatch(operation: BatchOperation): Promise<void> {
  const completed: PreparedChange[] = [];
  try {
    for (const change of operation.prepared) {
      if (resolveExistingAncestor(resolveChange(operation.root, change.path, operation.externalRoots)) !== change.target) throw new Error('Destination changed after preview.');
      const current = await readExisting(change.target);
      if ((current === undefined ? undefined : hash(current)) !== change.fingerprint) throw new Error(`File changed during apply: ${change.path}`);
      if (change.action === 'delete') await fs.rm(change.target, { force: true });
      else await writeAtomic(change.target, change.content!);
      completed.push(change);
    }
  } catch (error) { await rollbackBatch(operation, completed, error); }
}

async function rollbackBatch(operation: BatchOperation, completed: PreparedChange[], error: unknown): Promise<never> {
  const failures: unknown[] = [error];
  for (const change of completed.reverse()) {
    try {
      if (resolveExistingAncestor(resolveChange(operation.root, change.path, operation.externalRoots)) !== change.target) throw new Error('Rollback destination changed.');
      if (change.previous === undefined) await fs.rm(change.target, { force: true });
      else await writeAtomic(change.target, change.previous);
    } catch (rollbackError) { failures.push(rollbackError); }
  }
  throw new AggregateError(failures, `Apply failed; attempted rollback. Backups: ${operation.backupDir}`);
}

async function readExisting(file: string): Promise<string | undefined> {
  try {
    const bytes = await fs.readFile(file);
    if (bytes.includes(0) || !Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) throw new Error(`Refusing binary or non-UTF8 file: ${file}`);
    return bytes.toString('utf8');
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}

function hash(content: string): string { return createHash('sha256').update(content).digest('hex'); }

export async function restoreChangeBatch(root: string, batch: string, externalRoots: string[] = []): Promise<AppliedFileChange[]> {
  if (!/^\d+-[a-f0-9-]+$/i.test(batch)) throw new Error('Invalid backup batch.');
  const directory = path.join(root, '.brain', 'backups', batch);
  const manifest: unknown = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
  if (!Array.isArray(manifest)) throw new Error('Invalid backup manifest.');
  const changes: FileChange[] = [];
  for (const entry of manifest) {
    if (typeof entry.path !== 'string' || (entry.backup !== null && !/^\d+\.txt$/.test(entry.backup))) throw new Error('Invalid backup entry.');
    const target = resolveChange(root, entry.path, externalRoots);
    const current = await readExisting(target);
    if (entry.backup === null) changes.push({ path: entry.path, action: 'delete' });
    else changes.push({ path: entry.path, action: current === undefined ? 'create' : 'update', content: await fs.readFile(path.join(directory, entry.backup), 'utf8') });
  }
  return applyPreparedChanges(root, await prepareChanges(root, changes, externalRoots), externalRoots);
}

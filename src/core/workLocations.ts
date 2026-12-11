import * as fs from 'fs/promises';
import * as path from 'path';
import { MemoryStore } from './memoryStore';
import { isWithinDirectory } from './pathUtils';
import { createHash } from 'crypto';

export interface WorkLocation {
  sessionId: string;
  project: string;
  directory: string;
  purpose: string;
  recordedAt: string;
}

function sessionOrigin(sessionId: string): string {
  if (!/^[\p{L}\p{N}_-]{1,100}$/u.test(sessionId)) throw new Error('Provide a stable sessionId (letters, numbers, underscore or hyphen).');
  return `work-location:${sessionId}`;
}

export async function saveWorkLocation(root: string, input: { sessionId: string; directory: string; purpose: string }): Promise<WorkLocation> {
  const origin = sessionOrigin(input.sessionId);
  if (!path.isAbsolute(input.directory)) throw new Error('Work directory must be absolute.');
  const directory = await fs.realpath(input.directory);
  if (!(await fs.stat(directory)).isDirectory()) throw new Error('Work directory must exist.');
  if (!input.purpose?.trim()) throw new Error('Describe the purpose of this work location.');
  const location: WorkLocation = { ...input, directory, project: await fs.realpath(root), recordedAt: new Date().toISOString() };
  await new MemoryStore(root).transaction(entries => ({
    entries: [...entries.filter(entry => entry.origin !== origin), {
      id: `work_${createHash('sha256').update(input.sessionId).digest('hex').slice(0, 24)}`,
      kind: 'session', content: JSON.stringify(location), origin, importance: 8,
      concepts: ['work-location', input.sessionId], files: [], source: 'agent',
      createdAt: location.recordedAt, updatedAt: location.recordedAt, accessCount: 0
    }], result: location
  }));
  return location;
}

export async function readWorkLocation(root: string, sessionId: string) {
  const origin = sessionOrigin(sessionId);
  const entries = (await new MemoryStore(root).listAll()).filter(entry => entry.origin === origin).reverse();
  if (!entries.length) return { sessionId, location: null, grantsWriteAccess: false };
  const location = JSON.parse(entries[0].content) as WorkLocation;
  const project = await fs.realpath(root);
  if (location.sessionId !== sessionId || location.project !== project) throw new Error('Work location does not belong to this project/session.');
  let exists = false;
  try { exists = (await fs.stat(location.directory)).isDirectory(); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  return { sessionId, location, exists, external: !isWithinDirectory(project, location.directory), grantsWriteAccess: false };
}

import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import {
  CodeArchitectureResult,
  CodeChangesResult,
  CodeIndexResult,
  CodeIntelligenceProvider,
  CodeIntelligenceStatus,
  CodeQueryResult,
  CodeSearchResult,
  CodeTraceResult
} from './types';

interface CommandInvocation {
  command: string;
  argsPrefix: string[];
}

const TIMEOUT_MS = 120_000;
const OUTPUT_LIMIT = 1024 * 1024 * 4;

export class CodebaseMemoryProvider implements CodeIntelligenceProvider {
  readonly id = 'codebase-memory-mcp' as const;

  async status(root: string): Promise<CodeIntelligenceStatus> {
    const probe = await runVersion(root);
    return {
      provider: this.id,
      available: probe.ok,
      automatic: probe.ok,
      reason: probe.ok ? 'codebase-memory-mcp binary is available on PATH.' : probe.error,
      version: probe.version,
      fallbackProvider: probe.ok ? undefined : 'lite-graph'
    };
  }

  async index(root: string): Promise<CodeIndexResult> {
    const name = await findIndexedProject(root) || projectName(root);
    const details = await runCli(root, 'index_repository', { repo_path: root, name, mode: 'fast', persistence: false });
    if (objectField(details, 'status') !== 'indexed') throw new Error('Advanced provider did not confirm indexing completed.');
    return {
      provider: this.id,
      indexed: true,
      summary: 'Advanced codebase-memory-mcp index completed.',
      details
    };
  }

  async architecture(root: string): Promise<CodeArchitectureResult> {
    const details = await runCli(root, 'get_architecture', { project: await indexedProject(root), aspects: ['overview'] });
    return {
      provider: this.id,
      markdown: stringifyResult(details),
      details
    };
  }

  async search(root: string, query: string, limit = 20): Promise<CodeSearchResult> {
    const boundedLimit = Number.isFinite(limit) ? Math.max(1, Math.min(50, Math.floor(limit))) : 20;
    const result = await runCli(root, 'search_code', {
      project: await indexedProject(root), pattern: query, regex: false, mode: 'full',
      limit: boundedLimit
    });
    return {
      provider: this.id,
      query,
      results: normalizeSearchResults(result, boundedLimit)
    };
  }

  async trace(root: string, from: string, to?: string): Promise<CodeTraceResult> {
    if (to) throw new Error('The advanced trace tool does not support a destination filter; use Lite Graph for this request.');
    const result = await runCli(root, 'trace_path', { project: await indexedProject(root), function_name: from });
    return { provider: this.id, from, to, paths: Array.isArray(result) ? result : [result] };
  }

  async changes(root: string, changedFiles?: string[]): Promise<CodeChangesResult> {
    if (changedFiles?.length) throw new Error('The advanced changes tool does not accept an explicit file list; use Lite Graph for this request.');
    const result = await runCli(root, 'detect_changes', { project: await indexedProject(root) });
    const files = objectField(result, 'changed_files');
    return { provider: this.id, changedFiles: Array.isArray(files) ? [...new Set(files.filter((file): file is string => typeof file === 'string'))] : [], impact: result };
  }

  async query(root: string, query: string): Promise<CodeQueryResult> {
    const project = await indexedProject(root);
    const result = query === 'schema' ? await runCli(root, 'get_graph_schema', { project })
      : await runCli(root, 'query_graph', { project, query, max_rows: 100 });
    return { provider: this.id, query, result };
  }
}

async function indexedProject(root: string): Promise<string> {
  const name = await findIndexedProject(root);
  if (!name) throw new Error('Current workspace has no advanced index. Run ini_brain_code_index first.');
  return name;
}

async function findIndexedProject(root: string): Promise<string | undefined> {
  const projects = objectField(await runCli(root, 'list_projects', {}), 'projects');
  if (!Array.isArray(projects)) throw new Error('Advanced provider returned an invalid project list.');
  if (projects.some(project => {
    const indexedRoot = stringField(project, 'root_path');
    return !indexedRoot?.trim() || !path.isAbsolute(indexedRoot);
  })) throw new Error('Advanced provider returned a project with an invalid absolute root path.');
  const canonicalRoot = canonicalPath(root);
  const matches = projects.filter(project => {
    const indexedRoot = objectField(project, 'root_path');
    return typeof indexedRoot === 'string' && canonicalPath(indexedRoot) === canonicalRoot;
  });
  if (matches.length > 1) throw new Error('Multiple advanced indexes match the current workspace. Resolve duplicate indexes first.');
  const matchedName = stringField(matches[0], 'name');
  if (!matchedName && projects.some(project => stringField(project, 'name') === projectName(root))) {
    throw new Error('The generated advanced project name belongs to another workspace. Resolve the name collision before indexing.');
  }
  return matchedName;
}

function canonicalPath(directory: string): string {
  let resolved = path.resolve(directory);
  try { resolved = fs.realpathSync.native(resolved); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function projectName(root: string): string {
  return `ini-brain-${createHash('sha256').update(canonicalPath(root)).digest('hex').slice(0, 24)}`;
}

async function runVersion(root: string): Promise<{ ok: boolean; version?: string; error?: string }> {
  const invocation = resolveCommandInvocation();
  return new Promise(resolve => {
    execFile(invocation.command, [...invocation.argsPrefix, '--version'], { cwd: root, windowsHide: true, timeout: 10_000 }, (error, stdout, stderr) => {
      if (error) {
        resolve({ ok: false, error: stderr.trim() || error.message });
        return;
      }
      resolve({ ok: true, version: stdout.trim() || 'available' });
    });
  });
}

async function runCli(root: string, tool: string, args: Record<string, unknown>): Promise<unknown> {
  const invocation = resolveCommandInvocation();
  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, [...invocation.argsPrefix, 'cli', tool], {
      cwd: root,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`codebase-memory-mcp ${tool} timed out after ${TIMEOUT_MS}ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', chunk => {
      stdout = appendLimited(stdout, chunk.toString('utf8'));
    });
    child.stderr.on('data', chunk => {
      stderr = appendLimited(stderr, chunk.toString('utf8'));
    });
    child.on('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `codebase-memory-mcp ${tool} exited with ${code}`));
        return;
      }
      let parsed: unknown;
      try { parsed = JSON.parse(stdout.trim()); }
      catch { reject(new Error(`codebase-memory-mcp ${tool} returned invalid JSON.`)); return; }
      const failure = objectField(parsed, 'error');
      if (failure || objectField(parsed, 'isError') === true) {
        reject(new Error(typeof failure === 'string' ? failure : stringifyResult(parsed)));
        return;
      }
      resolve(parsed);
    });
    child.stdin.on('error', error => { if ((error as NodeJS.ErrnoException).code !== 'EPIPE') reject(error); });
    child.stdin.end(JSON.stringify(args));
  });
}

function resolveCommandInvocation(): CommandInvocation {
  const configured = process.env.INI_BRAIN_CODEBASE_MEMORY_BIN;
  if (configured) return scriptOrBinaryInvocation(configured);

  if (process.platform === 'win32') {
    const npmBin = findWindowsNpmBinary();
    if (npmBin) return { command: npmBin, argsPrefix: [] };
  }

  return { command: 'codebase-memory-mcp', argsPrefix: [] };
}

function scriptOrBinaryInvocation(command: string): CommandInvocation {
  if (command.endsWith('.js')) {
    return { command: process.execPath, argsPrefix: [command] };
  }
  return { command, argsPrefix: [] };
}

function findWindowsNpmBinary(): string | undefined {
  const searchDirs = (process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean);
  const appData = process.env.APPDATA;
  if (appData) searchDirs.unshift(path.join(appData, 'npm'));

  for (const dir of searchDirs) {
    const candidate = path.join(dir, 'node_modules', 'codebase-memory-mcp', 'bin', 'codebase-memory-mcp.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function appendLimited(current: string, next: string): string {
  const combined = current + next;
  return combined.length > OUTPUT_LIMIT ? combined.slice(combined.length - OUTPUT_LIMIT) : combined;
}

function stringifyResult(result: unknown): string {
  if (typeof result === 'string') return result;
  return JSON.stringify(result, null, 2);
}

function normalizeSearchResults(result: unknown, limit: number): CodeSearchResult['results'] {
  const matches = Array.isArray(result) ? result : objectField(result, 'results');
  if (!Array.isArray(matches)) throw new Error('Advanced provider returned invalid search results.');
  const rawMatches = objectField(result, 'raw_matches');
  return [...matches, ...(Array.isArray(rawMatches) ? rawMatches : [])].slice(0, limit).map(item => {
    if (!item || typeof item !== 'object') return { snippet: String(item) };
    const record = item as Record<string, unknown>;
    return {
      file: stringField(record, 'file') || stringField(record, 'path'),
      label: stringField(record, 'node') || stringField(record, 'name') || stringField(record, 'label'),
      snippet: (stringField(record, 'source') || stringField(record, 'snippet') || stringField(record, 'text'))?.slice(0, 2000),
      score: typeof record.score === 'number' ? record.score : undefined
    };
  });
}

function objectField(record: unknown, key: string): unknown {
  return record && typeof record === 'object' ? (record as Record<string, unknown>)[key] : undefined;
}

function stringField(record: unknown, key: string): string | undefined {
  const field = objectField(record, key);
  return typeof field === 'string' ? field : undefined;
}

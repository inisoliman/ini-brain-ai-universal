import * as crypto from 'crypto';
import * as fssync from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FileRecord, ProjectScanResult, ScanStats } from './types';
import { detectLanguage, isIgnoredPath, isIgnoredSegment, isTextLike, normalizePath } from './pathUtils';
import { FilePolicy, redactSecrets } from './filePolicy';

const MAX_FILE_BYTES = 1024 * 1024 * 2;
const MAX_INDEXED_FILES = 100_000;

export class ProjectScanner {
  constructor(private readonly root: string) {}

  async scan(): Promise<ProjectScanResult> {
    const stats: ScanStats = {
      discoveredFiles: 0,
      indexedFiles: 0,
      skippedLargeFiles: 0,
      skippedUnreadableFiles: 0
    };
    const files: Record<string, FileRecord> = {};
    await this.walk(this.root, files, stats, new FilePolicy(this.root));
    return { files, stats };
  }

  private async walk(dir: string, files: Record<string, FileRecord>, stats: ScanStats, policy: FilePolicy): Promise<void> {
    if (stats.indexedFiles >= MAX_INDEXED_FILES) return;
    await policy.enter(dir);
    let entries: fssync.Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      stats.skippedUnreadableFiles += 1;
      return;
    }

    for (const entry of entries) {
      if (stats.indexedFiles >= MAX_INDEXED_FILES) break;
      if (isIgnoredSegment(entry.name)) continue;
      const absolute = path.join(dir, entry.name);
      const relative = normalizePath(path.relative(this.root, absolute));
      if (!relative || policy.excludes(relative)) continue;
      if (entry.isDirectory()) {
        await this.walk(absolute, files, stats, policy);
        continue;
      }
      if (!entry.isFile() || !isTextLike(relative)) continue;
      stats.discoveredFiles += 1;
      const record = await this.readRecord(absolute, relative, stats);
      if (record) {
        files[relative] = record;
        stats.indexedFiles += 1;
      }
    }
  }

  private async readRecord(absolute: string, relative: string, stats: ScanStats): Promise<FileRecord | undefined> {
    try {
      const stat = await fs.stat(absolute);
      if (stat.size > MAX_FILE_BYTES) {
        stats.skippedLargeFiles += 1;
        return undefined;
      }
      const content = await fs.readFile(absolute, 'utf8');
      return {
        path: relative,
        language: detectLanguage(relative),
        size: stat.size,
        hash: crypto.createHash('sha256').update(relative.toLowerCase() === 'agents.md' ? content.replace(/<!-- INI:BRAIN:START -->[\s\S]*?<!-- INI:BRAIN:END -->/g, '') : content).digest('hex'),
        imports: relative.endsWith('.py') ? extractMatches(content, /^\s*(?:from|import)\s+([\w.]+)/gm) : extractImports(content),
        exports: extractExports(content),
        classes: extractMatches(content, /\bclass\s+([\p{L}_$][\p{L}\p{N}\p{M}_$]*)/gu),
        functions: extractMatches(content, /\b(?:function\s+|const\s+|let\s+|var\s+)([\p{L}_$][\p{L}\p{N}\p{M}_$]*)\s*(?:=|\()/gu),
        summary: summarizeContent(redactSecrets(content)),
        updatedAt: new Date(stat.mtimeMs).toISOString()
      };
    } catch {
      stats.skippedUnreadableFiles += 1;
      return undefined;
    }
  }
}

function extractImports(content: string): string[] {
  const imports = new Set<string>();
  const patterns = [
    /import\s+(?:[^'"]+\s+from\s+)?['"]([^'"]+)['"]/g,
    /require\(\s*['"]([^'"]+)['"]\s*\)/g,
    /from\s+['"]([^'"]+)['"]/g
  ];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) imports.add(match[1]);
  }
  return [...imports].slice(0, 80);
}

function extractExports(content: string): string[] {
  const names = new Set<string>();
  const patterns = [
    /export\s+(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([\p{L}_$][\p{L}\p{N}\p{M}_$]*)/gu,
    /module\.exports\.([\p{L}_$][\p{L}\p{N}\p{M}_$]*)/gu,
    /exports\.([\p{L}_$][\p{L}\p{N}\p{M}_$]*)/gu
  ];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) names.add(match[1]);
  }
  return [...names].slice(0, 80);
}

function extractMatches(content: string, pattern: RegExp): string[] {
  return [...new Set([...content.matchAll(pattern)].map(match => match[1]))].slice(0, 80);
}

function summarizeContent(content: string): string {
  const lines = content
    .replace(/\r/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('//') && !line.startsWith('*'));
  return lines.slice(0, 24).join('\n').slice(0, 3000);
}

import * as fs from 'fs/promises';
import * as path from 'path';
import { isIgnoredPath } from './pathUtils';

interface IgnoreRule { base: string; pattern: RegExp; negate: boolean }

export function isSensitivePath(file: string): boolean {
  const segments = file.replace(/\\/g, '/').toLowerCase().split('/');
  return segments.some(part => /^(?:\.env(?:\..*)?|secrets?|credentials?)(?:\..*)?$/.test(part)) ||
    /(?:^|\/)(?:id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx))$/i.test(file);
}

export function redactSecrets(content: string): string {
  return content
    .replace(/((?:["']?)(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|client[_-]?secret|private[_-]?key)(?:["']?)\s*[:=]\s*)(["'])(.*?)\2/gi, '$1$2[REDACTED]$2')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b/g, '[REDACTED]')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]')
    .replace(/((?:api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*)(?!["'\[])([^\s,;}]+)/gi, '$1[REDACTED]');
}

/** Reads ignore files lazily at every directory, including projects without Git. */
export class FilePolicy {
  private readonly rules: IgnoreRule[] = [];
  constructor(private readonly root: string) {}

  async enter(directory: string): Promise<void> {
    for (const name of ['.gitignore', '.brainignore']) {
      let body: string;
      try { body = await fs.readFile(path.join(directory, name), 'utf8'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
      const base = path.relative(this.root, directory).replace(/\\/g, '/');
      for (const line of body.split(/\r?\n/)) {
        const rule = compileRule(base, line);
        if (rule) this.rules.push(rule);
      }
    }
  }

  excludes(file: string): boolean {
    if (isIgnoredPath(file) || isSensitivePath(file)) return true;
    let ignored = false;
    for (const rule of this.rules) {
      if (rule.base && !file.startsWith(`${rule.base}/`)) continue;
      const relative = rule.base ? file.slice(rule.base.length + 1) : file;
      if (rule.pattern.test(relative)) ignored = !rule.negate;
    }
    return ignored;
  }
}

function compileRule(base: string, line: string): IgnoreRule | undefined {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return undefined;
  const negate = trimmed.startsWith('!');
  const pattern = negate ? trimmed.slice(1) : trimmed;
  const anchored = pattern.startsWith('/') || pattern.replace(/\/$/, '').includes('/');
  const glob = pattern.replace(/^\/|\/$/g, '');
  const escaped = globRegex(glob);
  return { base, negate, pattern: new RegExp(`${anchored ? '^' : '(?:^|/)'}${escaped}(?:/|$)`) };
}

function globRegex(glob: string): string {
  let expression = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '\\' && index + 1 < glob.length) { expression += escapeRegex(glob[++index]); continue; }
    if (glob.slice(index, index + 3) === '**/') { expression += '(?:.*/)?'; index += 2; continue; }
    if (glob.slice(index, index + 2) === '**') { expression += '.*'; index += 1; continue; }
    if (char === '*') { expression += '[^/]*'; continue; }
    if (char === '?') { expression += '[^/]'; continue; }
    const close = char === '[' ? glob.indexOf(']', index + 1) : -1;
    if (close > index + 1) {
      const group = glob.slice(index + 1, close).replace(/^!/, '^');
      try { new RegExp(`[${group}]`); expression += `[${group}]`; index = close; continue; } catch { /* Invalid classes match literally. */ }
    }
    expression += escapeRegex(char);
  }
  return expression;
}

function escapeRegex(text: string): string { return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';

const MARKER = '<!-- INI Brain managed sha256:';
function managedBody(body: string): string {
  return `${body.trimEnd()}\n\n${MARKER}${createHash('sha256').update(body.trimEnd()).digest('hex')} -->\n`;
}
function isUnmodifiedManaged(body: string): boolean {
  const match = /\n\n<!-- INI Brain managed sha256:([a-f0-9]{64}) -->\n$/.exec(body);
  return Boolean(match && createHash('sha256').update(body.slice(0, match.index)).digest('hex') === match[1]);
}
export async function writeManaged(file: string, body: string): Promise<string[]> {
  const current = await fs.readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  const next = managedBody(body);
  if (current === next) return [file];
  if (current !== undefined && !isUnmodifiedManaged(current)) throw new Error('Refusing to overwrite a user-owned agent file. Merge manually.');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, next, 'utf8');
  return [file];
}
export async function removeManaged(file: string): Promise<void> {
  const current = await fs.readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
  if (isUnmodifiedManaged(current)) await fs.unlink(file);
}

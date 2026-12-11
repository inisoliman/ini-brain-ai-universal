import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';

export async function writeAtomic(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try { await fs.writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' }); await renameAtomic(temporary, file); }
  finally { await fs.rm(temporary, { force: true }); }
}

export async function renameAtomic(source: string, destination: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try { await fs.rename(source, destination); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Windows readers and scanners can briefly deny atomic replacement.
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(code || '') || attempt >= 8) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}

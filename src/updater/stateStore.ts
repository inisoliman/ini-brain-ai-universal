import * as fs from 'fs/promises';
import * as path from 'path';
import { writeAtomic } from '../core/atomicFile';

export interface UpstreamState {
  [sourceId: string]: {
    lastSha: string;
    lastCheck: string;
    lastApply?: string;
  };
}

const FILE = '.brain/upstream-state.json';

export async function readState(root: string): Promise<UpstreamState> {
  try {
    return JSON.parse(await fs.readFile(path.join(root, FILE), 'utf8'));
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
}

export async function writeState(root: string, state: UpstreamState): Promise<void> {
  const file = path.join(root, FILE);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeAtomic(file, JSON.stringify(state, null, 2));
}

import * as fs from 'fs/promises';
import * as path from 'path';
import { MemoryStore } from './memoryStore';
import { BrainStore } from './brainStore';
import { redactSecrets } from './filePolicy';

export class ContextBuilder {
  constructor(private readonly root: string) {}

  async build(task: string, budgetChars = 12000, maxFiles = 16): Promise<string> {
    const budget = Number.isFinite(budgetChars) ? Math.max(1000, Math.floor(budgetChars)) : 12000;
    const brainDir = path.join(this.root, '.brain');
    const names = ['quality_gates.md', 'workflow.md', 'decisions.md', 'tasks.md', 'skills.md'];
    const contents = await Promise.all(names.map(name => readText(path.join(brainDir, name))));
    const memory = await new MemoryStore(this.root).buildContext(task, Math.floor(budget * 0.18));
    const brain = await new BrainStore(this.root).readBrain();
    const compact = brain ? relevantFiles(brain.files, task, maxFiles) : await readText(path.join(brainDir, 'compact_context.md'));
    const sections = [
      ['Quality Gates', contents[0], 0.12], ['Workflow', contents[1], 0.10],
      ['Decisions', contents[2], 0.08], ['Tasks', contents[3], 0.06],
      ['Skills', contents[4], 0.05], ['Runtime Memory', memory, 0.18],
      ['Project Context', compact, 0.30]
    ] as const;
    const header = `<ini-brain-context>\nTask: ${task.slice(0, Math.floor(budget * 0.04))}\n`;
    const blocks = sections.filter(([, body]) => body).map(([title, body, share]) => {
      const allowance = Math.max(0, Math.floor(budget * share) - title.length - 7);
      return `## ${title}\n${redactSecrets(body).slice(0, allowance)}\n`;
    });
    return `${header}${blocks.join('\n')}</ini-brain-context>`.slice(0, budget);
  }
}

function relevantFiles(files: Record<string, import('./types').FileRecord>, task: string, maxFiles: number): string {
  const words = task.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_./-]+/gu) || [];
  const ranked = Object.values(files).map(file => ({ file, score: words.reduce((sum, word) =>
    sum + (file.path.toLowerCase().includes(word) ? 8 : 0) + (file.summary.toLowerCase().includes(word) ? 1 : 0), 0)
    + (/^src\//.test(file.path) ? 2 : 0) - (/^docs\/plans\//.test(file.path) ? 20 : 0) }));
  return ranked.sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path)).slice(0, Math.max(1, Math.min(80, Math.floor(maxFiles))))
    .map(({ file }) => `### ${file.path}\nUpdated: ${file.updatedAt}\n${file.summary.slice(0, 700)}`).join('\n\n');
}

async function readText(file: string): Promise<string> {
  try { return await fs.readFile(file, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''; throw error; }
}

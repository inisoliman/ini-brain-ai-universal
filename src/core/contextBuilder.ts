import * as fs from 'fs/promises';
import * as path from 'path';
import { MemoryStore } from './memoryStore';
import { BrainStore } from './brainStore';
import { redactSecrets } from './filePolicy';
import { formatTaskFiles, rankTaskFiles } from './taskRetrieval';

export class ContextBuilder {
  constructor(private readonly root: string) {}

  async build(task: string, budgetChars = 12000, maxFiles = 16): Promise<string> {
    const budget = Number.isFinite(budgetChars) ? Math.max(1000, Math.floor(budgetChars)) : 12000;
    const brainDir = path.join(this.root, '.brain');
    const names = ['quality_gates.md', 'workflow.md', 'decisions.md', 'tasks.md', 'skills.md'];
    const contents = await Promise.all(names.map(name => readText(path.join(brainDir, name))));
    const memory = await new MemoryStore(this.root).buildContext(task, Math.floor(budget * 0.18));
    const brain = await new BrainStore(this.root).readBrain();
    const compact = brain ? formatTaskFiles(rankTaskFiles(brain.files, brain.dependencies, task, { maxFiles, workspace: this.root }), Math.floor(budget * 0.30) - 24)
      : await readText(path.join(brainDir, 'compact_context.md'));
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

async function readText(file: string): Promise<string> {
  try { return await fs.readFile(file, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''; throw error; }
}

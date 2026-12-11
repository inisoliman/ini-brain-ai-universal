/**
 * Spec-Kit Lite — Local Spec-Driven Development.
 * Workflow concept from https://github.com/github/spec-kit (MIT © GitHub).
 * Independent TypeScript implementation; no upstream code copied.
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import { safeResolve } from '../core/pathUtils';

function slugify(text: string): string {
  return Array.from(text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-|-$/g, '')).slice(0, 60).join('') || 'feature';
}

function specDirectory(root: string, slug: string): string {
  if (!slug || slug.length > 100 || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M}_-]*$/u.test(slug) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug)) {
    throw new Error('Invalid spec slug: use a Unicode name without path separators.');
  }
  return safeResolve(root, path.join('.specify', 'specs', slug));
}

async function writeTemplate(file: string, body: string): Promise<void> {
  try { await fs.writeFile(file, body, { encoding: 'utf8', flag: 'wx' }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
}

async function ensureConstitution(root: string): Promise<string> {
  const file = safeResolve(root, path.join('.specify', 'memory', 'constitution.md'));
  try { await fs.access(file); return file; } catch {}
  await fs.mkdir(path.dirname(file), { recursive: true });
  const body = `# Project Constitution

> Governing principles for this project. All specs/plans must comply.

## Principles

1. **Quality first.** No feature ships without input validation and error handling.
2. **Minimal surface.** Prefer stdlib > platform > existing dep > new code.
3. **Reversibility.** Every change must be revertible in one commit.
4. **Documentation.** Public APIs require a one-line docstring.
5. **Testing.** Non-trivial logic ships with at least one runnable check.

## Out of Scope

- Auto-deploying to production without human approval.
- Storing secrets in repository files.
- Modifying \`.git/\` or \`.brain/backups/\`.

_Edit this file to match your project's actual standards._
`;
  await writeTemplate(file, body);
  return file;
}

export async function createSpec(opts: {
  root: string; featureName: string; description: string;
}): Promise<{ specPath: string; slug: string }> {
  await ensureConstitution(opts.root);
  const baseSlug = slugify(opts.featureName);
  let slug = baseSlug;
  let dir = specDirectory(opts.root, slug);
  await fs.mkdir(path.dirname(dir), { recursive: true });
  for (let suffix = 2; ; suffix += 1) {
    try { await fs.mkdir(dir); break; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      slug = `${baseSlug}-${suffix}`;
      dir = specDirectory(opts.root, slug);
    }
  }
  const specPath = path.join(dir, 'spec.md');
  const body = `# Spec: ${opts.featureName}

**Slug:** \`${slug}\`
**Status:** draft
**Created:** ${new Date().toISOString()}

## What & Why

${opts.description}

## User Stories

- [ ] As a user, I can ...

## Acceptance Criteria

- [ ] Given ... when ... then ...

## Non-Functional

- Performance: ...
- Security: ...
- Accessibility: ...

## Out of Scope

- ...

## Open Questions

- [ ] ...
`;
  await fs.writeFile(specPath, body, { encoding: 'utf8', flag: 'wx' });
  return { specPath, slug };
}

export async function readConstitution(root: string): Promise<string> {
  const file = await ensureConstitution(root);
  return fs.readFile(file, 'utf8');
}

export async function clarifySpec(opts: { root: string; specSlug: string }): Promise<string> {
  const dir = specDirectory(opts.root, opts.specSlug);
  await fs.mkdir(dir, { recursive: true });
  const clarificationsPath = safeResolve(opts.root, path.relative(opts.root, path.join(dir, 'clarifications.md')));
  const body = `# Clarifications: ${opts.specSlug}

**Created:** ${new Date().toISOString()}

## Questions

- [ ] Who is the primary user?
- [ ] What exact outcome proves this feature works?
- [ ] What input/output examples should be supported?
- [ ] What must stay out of scope?
- [ ] What security, privacy, or performance constraints apply?

## Decisions

- ...
`;
  await writeTemplate(clarificationsPath, body);
  return clarificationsPath;
}

export async function createPlan(opts: {
  root: string; specSlug: string; techStack: string;
}): Promise<string> {
  specDirectory(opts.root, opts.specSlug);
  const planPath = safeResolve(opts.root, path.join('.specify', 'specs', opts.specSlug, 'plan.md'));
  const specification = await fs.readFile(safeResolve(opts.root, path.join('.specify', 'specs', opts.specSlug, 'spec.md')), 'utf8');
  const body = `# Plan: ${opts.specSlug}

**Created:** ${new Date().toISOString()}

## Tech Stack

${opts.techStack}

## Source requirements

${extractRequirements(specification).map(item => `- ${item}`).join('\n') || 'Review the specification and resolve its open questions before implementation.'}

## Architecture

\`\`\`
[describe modules, data flow, boundaries]
\`\`\`

## Data Model

| Entity | Fields | Notes |
|--------|--------|-------|
|        |        |       |

## Risks

- [ ] ...

## Verification Strategy

- Unit: ...
- Integration: ...
- Manual: ...
`;
  await writeTemplate(planPath, body);
  return planPath;
}

export async function createTasks(opts: { root: string; specSlug: string }): Promise<string> {
  specDirectory(opts.root, opts.specSlug);
  const tasksPath = safeResolve(opts.root, path.join('.specify', 'specs', opts.specSlug, 'tasks.md'));
  const specification = await fs.readFile(safeResolve(opts.root, path.join('.specify', 'specs', opts.specSlug, 'spec.md')), 'utf8');
  const requirements = extractRequirements(specification);
  const body = `# Tasks: ${opts.specSlug}

**Created:** ${new Date().toISOString()}

> Mark tasks \`[x]\` as they complete. Keep each under 30 minutes.

## Setup

- [ ] T001 Scaffold module folder structure.
- [ ] T002 Add config entries.

## Implementation

${requirements.map((requirement, index) => `- [ ] T${String(index + 10).padStart(3, '0')} Implement and verify: ${requirement}`).join('\n') || '- [ ] T010 Resolve specification acceptance criteria before implementation.'}

## Verification

- [ ] T100 Add self-check.
- [ ] T101 Manual smoke test.

## Wrap-up

- [ ] T200 Update README.
- [ ] T201 Update \`.brain/decisions.md\` if architecture changed.
`;
  await writeTemplate(tasksPath, body);
  return tasksPath;
}

export async function readNextTask(root: string, specSlug: string): Promise<{ task?: string; tasksPath: string }> {
  const tasksPath = safeResolve(root, path.relative(root, path.join(specDirectory(root, specSlug), 'tasks.md')));
  let body = '';
  try {
    body = await fs.readFile(tasksPath, 'utf8');
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { tasksPath }; throw error; }
  const next = body.split(/\r?\n/).find(line => /^- \[ \]\s+/.test(line));
  return { tasksPath, task: next?.replace(/^- \[ \]\s+/, '') };
}

export async function listSpecs(root: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(path.join(root, '.specify', 'specs'), { withFileTypes: true });
    return entries.filter(e => e.isDirectory()).map(e => e.name);
  } catch { return []; }
}

export async function readSpec(root: string, slug: string): Promise<{
  spec?: string; clarifications?: string; plan?: string; tasks?: string;
}> {
  const dir = specDirectory(root, slug);
  const read = async (name: string) => {
    try { return await fs.readFile(safeResolve(root, path.relative(root, path.join(dir, name))), 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  };
  return {
    spec: await read('spec.md'),
    clarifications: await read('clarifications.md'),
    plan: await read('plan.md'),
    tasks: await read('tasks.md')
  };
}

function extractRequirements(specification: string): string[] {
  return specification.split(/\r?\n/).map(line => line.trim())
    .filter(line => /^- \[[ x]\]/.test(line) && !/\.\.\.|…/.test(line))
    .map(line => line.replace(/^- \[[ x]\]\s*/, '')).slice(0, 80);
}

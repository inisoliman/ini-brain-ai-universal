import * as path from 'path';
import * as fs from 'fs';

const ignoredSegments = new Set([
  '.git',
  '.brain',
  '.svn',
  '.hg',
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__'
]);

const textExtensions = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.yml',
  '.yaml',
  '.toml',
  '.xml',
  '.html',
  '.css',
  '.scss',
  '.less',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.swift',
  '.php',
  '.cs',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.sh',
  '.ps1',
  '.sql',
  '.env.example'
]);

export function normalizePath(file: string): string {
  return file.split(path.sep).join('/');
}

export function isIgnoredSegment(segment: string): boolean {
  return ignoredSegments.has(segment);
}

export function isIgnoredPath(file: string): boolean {
  const normalized = normalizePath(file);
  return normalized.split('/').some(isIgnoredSegment) || /(?:^|\/)(?:\.kilo|\.claude|\.codex|\.cursor)\/worktrees(?:\/|$)/.test(normalized);
}

export function isTextLike(file: string): boolean {
  const base = path.basename(file).toLowerCase();
  if (base === 'dockerfile' || base === 'makefile' || base === 'license') return true;
  return textExtensions.has(path.extname(base));
}

export function detectLanguage(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const base = path.basename(file).toLowerCase();
  if (base === 'dockerfile') return 'Dockerfile';
  if (base === 'makefile') return 'Makefile';
  switch (ext) {
    case '.ts': return 'TypeScript';
    case '.tsx': return 'TypeScript React';
    case '.js':
    case '.mjs':
    case '.cjs': return 'JavaScript';
    case '.jsx': return 'JavaScript React';
    case '.json': return 'JSON';
    case '.md': return 'Markdown';
    case '.yml':
    case '.yaml': return 'YAML';
    case '.py': return 'Python';
    case '.go': return 'Go';
    case '.rs': return 'Rust';
    case '.java': return 'Java';
    case '.kt': return 'Kotlin';
    case '.swift': return 'Swift';
    case '.php': return 'PHP';
    case '.cs': return 'C#';
    case '.html': return 'HTML';
    case '.css':
    case '.scss':
    case '.less': return 'CSS';
    case '.sql': return 'SQL';
    default: return ext ? ext.slice(1).toUpperCase() : 'Text';
  }
}

export function isProtectedProjectPath(relativePath: string): boolean {
  const normalized = path.posix.normalize(relativePath.replace(/\\/g, '/')).toLowerCase();
  return normalized.split('/').some(segment => ['.git', '.brain'].includes(segment.replace(/[. ]+$/, '')));
}

export function safeResolve(root: string, relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath) || /^[A-Za-z]:|^\\\\/.test(relativePath) || relativePath.includes('\0')) {
    throw new Error(`Invalid relative path: ${relativePath}`);
  }
  if (isProtectedProjectPath(relativePath)) {
    throw new Error(`Refusing to write protected path: ${relativePath}`);
  }
  const target = path.resolve(root, relativePath);
  if (!isWithinDirectory(root, target) || target === path.resolve(root)) {
    throw new Error(`Refusing to access outside workspace: ${relativePath}`);
  }
  const canonicalRoot = resolveExistingAncestor(path.resolve(root));
  const canonicalTarget = resolveExistingAncestor(target);
  if (!isWithinDirectory(canonicalRoot, canonicalTarget) || isProtectedProjectPath(path.relative(canonicalRoot, canonicalTarget))) {
    throw new Error(`Refusing linked or protected destination: ${relativePath}`);
  }
  if (process.platform === 'win32' && relativePath.split(/[\\/]/).some(segment => /[:]|[. ]$/.test(segment) && segment !== '..' && segment !== '.')) {
    throw new Error(`Invalid Windows destination: ${relativePath}`);
  }
  return target;
}

export function isWithinDirectory(root: string, target: string): boolean {
  const normalize = (name: string) => process.platform === 'win32' ? path.resolve(name).toLowerCase() : path.resolve(name);
  const relative = path.relative(normalize(root), normalize(target));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

export function resolveExistingAncestor(target: string): string {
  try { return fs.realpathSync(target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    // A dangling link must not become an unchecked future destination.
    try { if (fs.lstatSync(target).isSymbolicLink()) throw new Error(`Dangling link: ${target}`); }
    catch (statError) { if ((statError as NodeJS.ErrnoException).code !== 'ENOENT') throw statError; }
    const parent = path.dirname(target);
    if (parent === target) throw error;
    return path.join(resolveExistingAncestor(parent), path.basename(target));
  }
}

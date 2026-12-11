import { DependencyGraph, FileRecord } from './types';
import * as path from 'path';

export interface RankedTaskFile {
  file: FileRecord;
  score: number;
  reasons: string[];
  matchedSymbols: string[];
  strongMatch: boolean;
  explicitPath: boolean;
}

const requestNoise = new Set(('please help fix repair add change update implement issue bug problem code file files project the a an to of in on for with and or is this that function method class src docs ts tsx js jsx mjs cjs json md py ' +
  'من فضلك ممكن مطلوب اريد اود هل هذا هذه في من الي عن علي او و مع الكود كود ملف الملف ملفات الملفات مشروع المشروع تعديل عدل اصلاح اصلح اضافه اضف مشكله خطا داله الداله').split(' '));

// Explicit vocabulary bridges only; these are not translation or semantic search.
const conceptAliases: Array<{ phrases: string[]; terms: string[] }> = [
  { phrases: ['تسجيل الدخول', 'تسجيل دخول', 'المصادقه', 'مصادقه'], terms: ['login', 'signin', 'auth', 'authenticate', 'authentication'] },
  { phrases: ['كلمه المرور', 'كلمات المرور'], terms: ['password', 'credential', 'credentials'] },
  { phrases: ['استيراد', 'الاستيراد'], terms: ['import', 'importer'] },
  { phrases: ['تصدير', 'التصدير'], terms: ['export', 'exporter'] },
  { phrases: ['اعدادات', 'الاعدادات'], terms: ['settings', 'configuration', 'config'] },
  { phrases: ['قاعده البيانات', 'قواعد البيانات'], terms: ['database', 'db'] },
  { phrases: ['جدوله', 'الجدوله'], terms: ['schedule', 'scheduler', 'scheduling'] },
  { phrases: ['الغاء', 'الالغاء'], terms: ['cancel', 'cancellation'] }
];

function normalizeQuery(text: string): string {
  return text.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
}

export function tokenizeCodeQuery(text: string): string[] {
  const split = text.normalize('NFKC').replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2');
  const tokens = [...(normalizeQuery(text).match(/[\p{L}\p{N}]+/gu) || []),
    ...(normalizeQuery(split).match(/[\p{L}\p{N}]+/gu) || [])];
  return [...new Set(tokens)].filter(token => token.length > 1);
}

function queryTerms(task: string, workspace?: string): { terms: Map<string, number>; aliases: string[]; paths: string[]; preferDocs: boolean } {
  const tokens = tokenizeCodeQuery(task);
  const terms = new Map(tokens.filter(token => !requestNoise.has(token)).map(token => [token, 1]));
  const normalized = ` ${normalizeQuery(task).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const aliases: string[] = [];
  for (const group of conceptAliases) {
    const phrase = group.phrases.find(candidate => normalized.includes(` ${candidate} `));
    if (!phrase && !group.terms.some(term => terms.has(term))) continue;
    for (const term of group.terms) if (!terms.has(term)) terms.set(term, 0.7);
    if (phrase) aliases.push(phrase);
  }
  const quotedText = /(["'])([^\r\n]*?)\1/gu;
  const quotedPaths = [...task.matchAll(quotedText)].map(match => match[2]).filter(candidate => /\.[\p{L}\p{N}]+$/u.test(candidate));
  const paths = [...quotedPaths, ...(task.replace(quotedText, ' ').match(/[\p{L}\p{N}_./\\:-]+\.[\p{L}\p{N}]+/gu) || [])]
    .map(candidate => path.isAbsolute(candidate) && workspace ? path.relative(workspace, candidate) : candidate).map(normalizeExplicitPath);
  const preferDocs = tokens.some(token => ['docs', 'documentation', 'readme', 'توثيق', 'وثائق'].includes(token));
  return { terms, aliases, paths, preferDocs };
}

function matchingTerms(text: string, terms: Map<string, number>): string[] {
  const tokens = new Set(tokenizeCodeQuery(text));
  return [...terms.keys()].filter(term => tokens.has(term));
}

function matchesExplicitPath(file: string, candidates: string[]): boolean {
  const normalized = normalizeExplicitPath(file);
  return candidates.some(candidate => candidate === normalized || (!candidate.includes('/') && normalized.endsWith(`/${candidate}`)));
}

function normalizeExplicitPath(file: string): string {
  const normalized = file.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function scoreFile(file: FileRecord, query: ReturnType<typeof queryTerms>): RankedTaskFile {
  const symbols = [...new Set([...file.exports, ...file.classes, ...file.functions])];
  const matchedSymbols = symbols.filter(symbol => matchingTerms(symbol, query.terms).length > 0);
  const symbolTerms = matchingTerms(symbols.join(' '), query.terms);
  const pathTerms = matchingTerms(file.path, query.terms);
  const summaryTerms = matchingTerms(file.summary, query.terms).filter(term => term !== 'import' && term !== 'export');
  const exactPath = matchesExplicitPath(file.path, query.paths);
  const weighted = (matches: string[], weight: number) => matches.reduce((sum, term) => sum + weight * query.terms.get(term)!, 0);
  const prose = ['Markdown', 'Text', 'JSON', 'YAML', 'TOML'].includes(file.language);
  const score = (exactPath ? 40 : 0) + weighted(symbolTerms, prose && !query.preferDocs ? 2 : 12)
    + weighted(pathTerms, 8) + weighted(summaryTerms, 1) + (prose && query.preferDocs && symbolTerms.length ? 8 : 0);
  const reasons: string[] = [];
  if (matchedSymbols.length) reasons.push(`symbol: ${matchedSymbols.slice(0, 3).join(', ')}`);
  if (exactPath || pathTerms.length) reasons.push(`path: ${exactPath ? file.path : pathTerms.slice(0, 4).join(', ')}`);
  if (summaryTerms.length) reasons.push(`summary: ${summaryTerms.slice(0, 4).join(', ')}`);
  if (score && query.aliases.length) reasons.push(`limited aliases: ${query.aliases.join(', ')}`);
  return { file, score, reasons, matchedSymbols, explicitPath: exactPath, strongMatch: exactPath || (!prose && symbolTerms.length > 0) || pathTerms.length > 0 };
}

function compareRank(a: RankedTaskFile, b: RankedTaskFile): number {
  return Number(b.explicitPath) - Number(a.explicitPath) || b.score - a.score
    || (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0);
}

function dependencyNeighbors(match: RankedTaskFile, graph: DependencyGraph): Array<{ path: string; reason: string }> {
  return [
    ...(graph.outgoing[match.file.path] || []).map(path => ({ path, reason: `dependency of ${match.file.path}` })),
    ...(graph.incoming[match.file.path] || []).map(path => ({ path, reason: `uses ${match.file.path}` }))
  ].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export function rankTaskFiles(files: Record<string, FileRecord>, graph: DependencyGraph, task: string, options: { maxFiles?: number; workspace?: string } = {}): RankedTaskFile[] {
  const query = queryTerms(task, options.workspace);
  if (!query.terms.size && !query.paths.length) return [];
  const direct = Object.values(files).map(file => scoreFile(file, query)).filter(match => match.score > 0).sort(compareRank);
  const ranked = new Map(direct.map(match => [match.file.path, match]));
  // One hop from a small set of symbol/path matches avoids expanding generic prose into the whole graph.
  for (const match of direct.filter(candidate => candidate.strongMatch).slice(0, 4)) {
    for (const neighbor of dependencyNeighbors(match, graph).slice(0, 6)) {
      if (!files[neighbor.path] || neighbor.path === match.file.path) continue;
      const existing = ranked.get(neighbor.path);
      if (existing) { existing.reasons.push(neighbor.reason); continue; }
      ranked.set(neighbor.path, { file: files[neighbor.path], score: Math.min(match.score / 2, 6), reasons: [neighbor.reason], matchedSymbols: [], strongMatch: false, explicitPath: false });
    }
  }
  const maxFiles = options.maxFiles ?? 16;
  const limit = Number.isFinite(maxFiles) ? Math.max(1, Math.min(80, Math.floor(maxFiles))) : 16;
  return [...ranked.values()].sort(compareRank).slice(0, limit);
}

export function formatTaskFiles(matches: RankedTaskFile[], budgetChars: number): string {
  if (!matches.length) return 'No relevant indexed files matched this task. Include a file path, symbol, or technical keyword; refresh the index if files were added.';
  const blocks: string[] = [];
  let remaining = budgetChars;
  for (const match of matches) {
    const pathHeader = `### ${match.file.path}\n`;
    const reasonBudget = Math.max(0, Math.min(320, remaining - pathHeader.length - 6));
    const header = `${pathHeader}Why: ${[...new Set(match.reasons)].join('; ').slice(0, reasonBudget)}\n`;
    if (header.length > remaining) break;
    const symbols = match.matchedSymbols.length ? match.matchedSymbols : [...match.file.exports, ...match.file.classes, ...match.file.functions];
    const details = `Symbols: ${[...new Set(symbols)].slice(0, 6).join(', ') || 'none'}\nUpdated: ${match.file.updatedAt}\n${match.file.summary.slice(0, 500)}\n`;
    const block = `${header}${details.slice(0, Math.max(0, Math.min(remaining - header.length, 700)))}`;
    blocks.push(block);
    remaining -= block.length + 1;
  }
  return blocks.join('\n') || 'Matching file paths exceed the context budget. Increase budgetChars or request a shorter file path.';
}

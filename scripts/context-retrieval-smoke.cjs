const assert = require('assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { ProjectScanner } = require('../dist/core/projectScanner');
const { BrainStore, INDEX_POLICY_VERSION } = require('../dist/core/brainStore');
const { ContextBuilder } = require('../dist/core/contextBuilder');
const { AutoBackground } = require('../dist/core/autoBackground');
const { rankTaskFiles } = require('../dist/core/taskRetrieval');

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ini-context-retrieval-'));
  try {
    const source = {
      'src/aaa.ts': 'export const unrelated = 1;',
      'src/session-store.ts': 'export const sessions = new Map();',
      'src/controller.ts': "import { completePasswordReset } from './handlers';\nexport const controller = completePasswordReset;",
      'src/handlers.ts': "import { sessions } from './session-store';\n" + 'const placeholder = 0;\n'.repeat(35) + 'export function completePasswordReset() { return sessions; }\nexport function authenticateUser() {}',
      'src/metrics.ts': 'export function authenticationFailureCount() { return 0; }',
      'src/cart-service.ts': 'export function calculateCartTotal() { return 10; }',
      'src/تقارير.ts': 'export const reports = 1;',
      'src/مهمة.ts': 'export const firstSpelling = 1;',
      'src/مهمه.ts': 'export const secondSpelling = 1;',
      'src/my module/handler.ts': '// Explicit paths may contain spaces.',
      'module/handler.ts': 'export const my = 1;\nexport const module = 1;\nexport const handler = 1;',
      'src/unicode.ts': 'const setup = 0;\n'.repeat(35) + 'export function حسابالفاتوره() { return 1; }',
      'src/a.ts': 'export const a = 1;',
      'src/session.ts': 'export const storage = 1;',
      'session.ts': 'export const session = 1;',
      'src/elsewhere.ts': 'export const session = 1;',
      'src/engine.ts': 'export function saveMemory() {}',
      'src/importer.ts': 'export function importPosts() {}',
      'src/settings.ts': 'export const apiKey = "FAKE_CONTEXT_SECRET";',
      'src/features/account/password/reset/verification/token/request/handler.ts': '// The explicitly selected endpoint has no declarations yet.',
      'src/account/password/reset/verification/token/decoy.ts': 'export const features = 1;\nexport const account = 1;\nexport const password = 1;\nexport const reset = 1;\nexport const verification = 1;\nexport const token = 1;\nexport const request = 1;\nexport const handler = 1;',
      'docs/notes.md': 'please fix add code file project مطلوب تعديل اصلاح ملف كود مشروع',
      'docs/overview.md': 'Authentication concerns live in the service.',
      'docs/example.md': '```ts\nexport function saveMemory() {}\n```'
    };
    for (const [file, body] of Object.entries(source)) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), body);
    }
    const scan = await new ProjectScanner(root).scan();
    assert(!scan.files['src/handlers.ts'].summary.includes('completePasswordReset'), 'fixture symbol must be below the short summary');
    await new BrainStore(root).writeScan(scan);
    const build = task => new ContextBuilder(root).build(task, 20000);
    const project = context => context.split('## Project Context\n')[1] || '';

    const metadataPath = path.join(root, '.brain', 'metadata.json');
    const indexPath = path.join(root, '.brain', 'file_index.json');
    const oldMetadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
    const oldIndex = JSON.parse(await fs.readFile(indexPath, 'utf8'));
    oldMetadata.indexPolicyVersion = 2;
    oldIndex['src/unicode.ts'].exports = [];
    oldIndex['src/unicode.ts'].functions = [];
    await fs.writeFile(metadataPath, JSON.stringify(oldMetadata));
    await fs.writeFile(indexPath, JSON.stringify(oldIndex));
    assert(!project(await build('حسابالفاتوره')).includes('src/unicode.ts'), 'legacy fixture must actually lack the symbol');
    const sourceHashes = Object.fromEntries(Object.values((await new ProjectScanner(root).scan()).files).map(file => [file.path, file.hash]));
    assert.deepEqual(sourceHashes, oldMetadata.hashes, 'migration starts with unchanged source hashes');
    assert.equal((await AutoBackground.for(root).ensureFresh()).scanned, true, 'old index policy triggers a rebuild without source changes');
    const upgraded = await new BrainStore(root).readMetadata();
    assert.equal(upgraded.indexPolicyVersion, INDEX_POLICY_VERSION, 'migration records the current index policy');
    assert.equal(INDEX_POLICY_VERSION, 3, 'Unicode symbol extraction requires index policy 3');
    assert((await new BrainStore(root).readBrain()).files['src/unicode.ts'].functions.includes('حسابالفاتوره'), 'migration restores previously missed Unicode symbols');
    assert(project(await build('حسابالفاتوره')).includes('src/unicode.ts'), 'the migrated index makes the real code discoverable');

    const exact = project(await build('Please fix completePasswordReset'));
    assert(exact.includes('src/handlers.ts'), 'find a function below the summary');
    assert(exact.indexOf('src/handlers.ts') < exact.indexOf('src/controller.ts'), 'owning symbol ranks before its caller');
    assert(exact.includes('completePasswordReset'), 'return the useful symbol name');
    assert(exact.includes('src/session-store.ts'), 'include direct dependency of a strong match');
    assert(exact.includes('dependency') || exact.includes('Depends on'), 'explain why a neighbor was included');
    assert(!exact.includes('src/aaa.ts'), 'do not fill remaining places with unrelated files');

    const camel = project(await build('fix password reset'));
    assert(camel.includes('src/handlers.ts'), 'split camelCase symbols into query words');
    const arabic = project(await build('مطلوب إصلاح مشكلة تَسجيل الدُّخول'));
    assert(arabic.includes('src/handlers.ts'), 'limited Arabic aliases locate authentication symbols');
    assert(arabic.indexOf('src/handlers.ts') < arabic.indexOf('docs/overview.md'), 'symbol evidence outranks prose');
    assert(!arabic.includes('src/cart-service.ts'), 'aliases do not leak to unrelated domains');
    assert(!arabic.includes('docs/notes.md'), 'common Arabic request words do not create matches');
    assert(project(await build('fix تقارير')).includes('src/تقارير.ts'), 'match Unicode path words');
    assert(project(await build('حسابالفاتوره')).includes('src/unicode.ts'), 'extract and retrieve a Unicode symbol below the summary');
    const pathMatch = project(await build('fix src/a.ts'));
    assert(pathMatch.includes('src/a.ts') && !pathMatch.includes('src/aaa.ts'), 'explicit short filenames do not match every TypeScript file');
    const pathPriority = project(await new ContextBuilder(root).build('fix src/session.ts', 20000, 1));
    assert(pathPriority.startsWith('### src/session.ts\n'), 'an explicit file path wins over another file exporting the basename');
    const absolutePriority = project(await new ContextBuilder(root).build(`fix "${path.join(root, 'src/session.ts')}"`, 20000, 1));
    assert(absolutePriority.startsWith('### src/session.ts\n'), 'absolute paths resolve inside the workspace without matching root suffix files');
    const rootPriority = project(await new ContextBuilder(root).build(`fix "${path.join(root, 'session.ts')}"`, 20000, 1));
    assert(rootPriority.startsWith('### session.ts\n'), 'absolute root file paths remain distinct from nested basename matches');
    const otherProject = path.join(root, '..', 'other-project', 'src', 'session.ts');
    const outsideMatches = rankTaskFiles(scan.files, { incoming: {}, outgoing: {} }, `fix "${otherProject}"`, { workspace: root });
    assert(outsideMatches.every(match => !match.explicitPath), 'absolute paths in another project never become exact matches');
    const explicitTarget = 'src/features/account/password/reset/verification/token/request/handler.ts';
    const overlapped = project(await new ContextBuilder(root).build(`fix ${explicitTarget}`, 20000, 1));
    assert(overlapped.startsWith(`### ${explicitTarget}\n`), 'explicit paths outrank arbitrarily stronger lexical matches');
    const explicitDocs = project(await new ContextBuilder(root).build('fix docs/example.md saveMemory', 20000, 1));
    assert(explicitDocs.startsWith('### docs/example.md\n'), 'explicit documentation paths also retain priority');
    const arabicIdentity = project(await new ContextBuilder(root).build('fix src/مهمه.ts', 20000, 1));
    assert(arabicIdentity.startsWith('### src/مهمه.ts\n'), 'Arabic query folding must not merge distinct explicit filenames');
    const spacedPath = project(await new ContextBuilder(root).build('fix "src/my module/handler.ts"', 20000, 1));
    assert(spacedPath.startsWith('### src/my module/handler.ts\n'), 'quoted explicit paths preserve spaces');
    const sourcePriority = project(await new ContextBuilder(root).build('saveMemory', 20000, 1));
    assert(sourcePriority.startsWith('### src/engine.ts\n'), 'source definitions outrank identical snippets in documentation');
    const docsPriority = project(await new ContextBuilder(root).build('docs saveMemory', 20000, 1));
    assert(docsPriority.startsWith('### docs/example.md\n'), 'an explicit documentation request keeps examples discoverable');
    const importFeature = project(await build('إصلاح الاستيراد'));
    assert(importFeature.includes('src/importer.ts') && !importFeature.includes('src/aaa.ts'), 'programming keyword aliases do not match syntax in every source file');

    for (const query of ['please fix the file code project', 'مطلوب تعديل الكود في المشروع', 'qzxv_unknown_domain', 'fix ts src docs']) {
      const missing = project(await build(query));
      assert(!missing.includes('src/aaa.ts'), 'unknown/noise queries must not return arbitrary files');
      assert(/no .*match|no .*relevant/i.test(missing), 'report no matching evidence clearly');
    }
    const limited = project(await new ContextBuilder(root).build('completePasswordReset', 20000, 1));
    assert(limited.includes('src/handlers.ts') && !limited.includes('src/controller.ts'), 'file cap also bounds graph expansion');
    const bounded = await new ContextBuilder(root).build('authentication completePasswordReset', 1000);
    assert(bounded.length <= 1000, 'preserve the total context budget');
    assert(project(bounded).includes('src/handlers.ts'), 'small budgets still identify the leading match');
    const secret = await build('settings');
    assert(!secret.includes('FAKE_CONTEXT_SECRET'), 'retrieval must preserve secret redaction');
    assert.equal(project(await build('completePasswordReset')), exact, 'file ordering and reasons are deterministic');
    const longPath = `src/${'module-'.repeat(28)}target.ts`;
    await fs.writeFile(path.join(root, longPath), 'export function veryLongUniqueTargetFunctionName() {}');
    await new BrainStore(root).writeScan(await new ProjectScanner(root).scan());
    const tiny = project(await new ContextBuilder(root).build('veryLongUniqueTargetFunctionName', 1000));
    assert(tiny.includes(longPath), 'long reasons are shortened before the path in a small budget');
    console.log('context retrieval smoke passed');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

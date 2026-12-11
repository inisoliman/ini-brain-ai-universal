const assert = require('assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { safeResolve } = require('../dist/core/pathUtils');
const specs = require('../dist/methodology/specKit');
const { ProjectScanner } = require('../dist/core/projectScanner');
const { BrainStore } = require('../dist/core/brainStore');
const { ContextBuilder } = require('../dist/core/contextBuilder');
const { buildCodeGraph, computeImpact } = require('../dist/graph/knowledgeGraph');
const { AutoBackground } = require('../dist/core/autoBackground');
const { saveWorkLocation, readWorkLocation } = require('../dist/core/workLocations');
const { prepareChanges, applyPreparedChanges, restoreChangeBatch } = require('../dist/core/fileChanges');
const { applyOne, checkOne } = require('../dist/updater/repoSync');
const { readState } = require('../dist/updater/stateStore');
const { compactMemories } = require('../dist/core/memoryCompactor');
const { shouldCheckUpstream } = require('../dist/core/upstreamSchedule');
const { savingsTools } = require('../dist/mcp/tools/savingsTools');
const { readSavingsHistory, summarizeSavings } = require('../dist/savings/tokenMeter');
const { LiteGraphProvider } = require('../dist/codeIntelligence/liteProvider');
const { antigravityAdapter } = require('../dist/adapters/antigravityAdapter');

(async () => {
  const fixture = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ini-release-')));
  const root = path.join(fixture, 'مشروع');
  await fs.mkdir(root);
  try {
    for (const input of ['x/../.git/config', './.brain/memories.json', '../outside/file']) {
      assert.throws(() => safeResolve(root, input), undefined, input);
    }
    const outside = path.join(fixture, 'outside');
    await fs.mkdir(outside);
    await fs.symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => safeResolve(root, 'linked/file.txt'));
    await saveWorkLocation(root, { sessionId: 'chat-a', directory: outside, purpose: 'external test fixture' });
    const resumed = await readWorkLocation(root, 'chat-a');
    assert.equal(resumed.location.directory, outside);
    assert.equal(resumed.external, true);
    assert.equal(resumed.grantsWriteAccess, false);
    assert.equal((await readWorkLocation(root, 'chat-b')).location, null);
    await saveWorkLocation(root, { sessionId: 'chat-b', directory: root, purpose: 'project tests' });
    await compactMemories(root);
    assert.equal((await readWorkLocation(root, 'chat-a')).location.directory, outside);
    assert.equal((await readWorkLocation(root, 'chat-b')).location.directory, root);
    await assert.rejects(prepareChanges(root, [{ path: path.join(outside, 'test.txt'), action: 'create', content: 'test' }]));
    const external = await prepareChanges(root, [{ path: path.join(outside, 'test.txt'), action: 'create', content: 'test' }], [outside]);
    const appliedExternal = await applyPreparedChanges(root, external, [outside]);
    assert.equal(await fs.readFile(path.join(outside, 'test.txt'), 'utf8'), 'test');
    const stale = await prepareChanges(root, [{ path: path.join(outside, 'test.txt'), action: 'update', content: 'planned' }], [outside]);
    await fs.writeFile(path.join(outside, 'test.txt'), 'changed after preview');
    await assert.rejects(applyPreparedChanges(root, stale, [outside]));
    assert.equal(await fs.readFile(path.join(outside, 'test.txt'), 'utf8'), 'changed after preview');
    const oldBackups = await fs.readdir(path.join(root, '.brain', 'backups'));
    await restoreChangeBatch(root, oldBackups[0], [outside]);
    await assert.rejects(fs.access(path.join(outside, 'test.txt')));
    await fs.writeFile(path.join(root, 'first.txt'), 'original first');
    await fs.writeFile(path.join(root, 'fail.txt'), 'original second');
    const rollbackBatch = await prepareChanges(root, [
      { path: 'first.txt', action: 'update', content: 'new first' },
      { path: 'fail.txt', action: 'update', content: 'new second' }
    ]);
    const rename = fs.rename;
    fs.rename = async (source, target) => { if (target === path.join(root, 'fail.txt')) throw Object.assign(new Error('test disk failure'), { code: 'EIO' }); return rename(source, target); };
    try { await assert.rejects(applyPreparedChanges(root, rollbackBatch)); }
    finally { fs.rename = rename; }
    assert.equal(await fs.readFile(path.join(root, 'first.txt'), 'utf8'), 'original first');
    assert.equal(await fs.readFile(path.join(root, 'fail.txt'), 'utf8'), 'original second');
    const newExternal = path.join(outside, 'new-tests');
    const newTest = await prepareChanges(root, [{ path: path.join(newExternal, 'test.ts'), action: 'create', content: 'export const passed = true;' }], [newExternal]);
    await applyPreparedChanges(root, newTest, [newExternal]);
    assert((await fs.readFile(path.join(newExternal, 'test.ts'), 'utf8')).includes('passed'));
    for (const slug of ['../../../outside', '', '.', '..', 'a/b', 'a\\b']) {
      await assert.rejects(specs.clarifySpec({ root, specSlug: slug }));
      await assert.rejects(specs.readSpec(root, slug));
    }
    const first = await specs.createSpec({ root, featureName: 'إدارة المستخدمين', description: 'first' });
    const second = await specs.createSpec({ root, featureName: 'نظام الفواتير', description: 'second' });
    const duplicate = await specs.createSpec({ root, featureName: 'إدارة المستخدمين', description: 'duplicate' });
    assert(first.slug && second.slug);
    assert.notEqual(first.specPath, duplicate.specPath);
    assert.notEqual(first.specPath, second.specPath);
    assert((await fs.readFile(first.specPath, 'utf8')).includes('first'));
    assert.equal((await specs.listSpecs(root)).length, 3);
    const tasks = await specs.createTasks({ root, specSlug: first.slug });
    await fs.appendFile(tasks, '\n- [x] completed work\n');
    await specs.createTasks({ root, specSlug: first.slug });
    assert((await fs.readFile(tasks, 'utf8')).includes('[x] completed work'));
    await fs.writeFile(path.join(root, 'a.ts'), "import { b } from './b';\nexport const a = b;\n");
    await fs.writeFile(path.join(root, 'b.ts'), 'export const b = 1;\n');
    await fs.writeFile(path.join(root, '.gitignore'), 'private-config.json\nignored/\nprivate[12].json\n');
    await fs.writeFile(path.join(root, 'private-config.json'), '{"apiKey":"FAKE_PRIVATE_KEY"}');
    await fs.writeFile(path.join(root, 'private1.json'), '{"private":"fixture"}');
    await fs.writeFile(path.join(root, 'settings.json'), '{"apiKey":"FAKE_INLINE_SECRET"}');
    const scan = await new ProjectScanner(root).scan();
    assert(!scan.files['private-config.json']);
    assert(!scan.files['private1.json']);
    assert(!scan.files['settings.json'].summary.includes('FAKE_INLINE_SECRET'));
    await new BrainStore(root).writeScan(scan);
    const graph = await buildCodeGraph(root);
    assert.deepEqual(computeImpact(graph, 'b.ts').direct, ['a.ts']);
    const lite = new LiteGraphProvider();
    assert.equal((await lite.search(root, 'FAKE_PRIVATE_KEY')).results.length, 0);
    assert.equal((await lite.search(root, 'FAKE_INLINE_SECRET')).results.length, 0);
    assert.deepEqual((await lite.changes(root, ['b.ts'])).impact[0].direct, ['a.ts']);
    await fs.writeFile(path.join(root, '.brain', 'compact_context.md'), 'X'.repeat(26000));
    await fs.writeFile(path.join(root, '.brain', 'quality_gates.md'), 'QUALITY_MARKER');
    const context = await new ContextBuilder(root).build('security fix', 3000);
    assert(context.includes('QUALITY_MARKER'));
    assert(context.length <= 3000);
    const auto = AutoBackground.for(root);
    await auto.ensureFresh();
    await fs.writeFile(path.join(root, 'b.ts'), 'export const b = 222;\n');
    await auto.ensureFresh();
    assert((await new BrainStore(root).readBrain()).files['b.ts'].summary.includes('222'));
    auto.stop();
    const source = { id: 'test-source', owner: 'fixture', name: 'fixture', branch: 'main', files: ['a.md', 'b.md'] };
    const sha = 'a'.repeat(40);
    await assert.rejects(applyOne(source, root, sha, async url => { if (url.endsWith('b.md')) throw new Error('offline'); return 'fixture'; }));
    assert.equal((await readState(root))[source.id], undefined);
    assert.equal((await checkOne(source, {}, async () => JSON.stringify({ sha }))).hasUpdate, true);
    const urls = [];
    await applyOne(source, root, sha, async url => { urls.push(url); return 'fixture'; });
    assert(urls.every(url => url.includes(`/${sha}/`)));
    assert.equal((await readState(root))[source.id].lastSha, sha);
    assert.equal(shouldCheckUpstream({ enabled: false, intervalHours: 24, lastCheckMs: 0, nowMs: 1e10 }), false);
    assert.equal(shouldCheckUpstream({ enabled: true, intervalHours: 24, lastCheckMs: 0, nowMs: 1e10 }), true);
    const comparison = await savingsTools.ini_brain_record_comparison.handler({ baselineText: 'Long baseline '.repeat(100), optimizedText: 'Short text', mode: 'test', costPer1K: 0.001 }, root);
    assert.equal(comparison.recorded, true);
    assert(summarizeSavings(await readSavingsHistory(root)).totalTokensSaved > 0);
    const skillFiles = await antigravityAdapter.writeSkill({ root, name: 'test-skill', body: '# Native skill\nInstructions' });
    assert(skillFiles[0].endsWith(path.join('test-skill', 'SKILL.md')));
    await fs.appendFile(skillFiles[0], '\nuser changes');
    await assert.rejects(antigravityAdapter.writeSkill({ root, name: 'test-skill', body: '# Replacement' }));
    await antigravityAdapter.removeSkill(root, 'test-skill');
    assert((await fs.readFile(skillFiles[0], 'utf8')).includes('user changes'));
    console.log('OK reliability release: paths, Unicode preservation, privacy, graph, budgets and freshness');
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

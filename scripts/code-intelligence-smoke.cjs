const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { codeIntelligenceStatus, selectCodeIntelligenceProvider } = require('../dist/codeIntelligence/providerRegistry');

(async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ini-code-intel-'));
  const previousBinary = process.env.INI_BRAIN_CODEBASE_MEMORY_BIN;
  // Native contract coverage has its own fixture; this smoke must not create a global native index.
  process.env.INI_BRAIN_CODEBASE_MEMORY_BIN = path.join(fixture, 'unavailable-provider');
  try {
    fs.writeFileSync(path.join(fixture, 'a.ts'), "import { b } from './b';\nexport function a(){ return b(); }\n", 'utf8');
    fs.writeFileSync(path.join(fixture, 'b.ts'), "export function b(){ return 1; }\n", 'utf8');
    const status = await codeIntelligenceStatus(fixture);
    assert.equal(status.selected.provider, 'lite-graph');
    assert.equal(status.providers.find(provider => provider.provider === 'codebase-memory-mcp').available, false);
    const provider = await selectCodeIntelligenceProvider(fixture);
    const index = await provider.index(fixture);
    assert.equal(index.provider, 'lite-graph');
    assert.equal(index.indexed, true);
    const search = await provider.search(fixture, 'function b', 5);
    assert.equal(search.results[0].file, 'b.ts');
    assert.match(search.results[0].snippet, /return 1/);
    const changes = await provider.changes(fixture, ['b.ts']);
    assert.deepEqual(changes.changedFiles, ['b.ts']);
    assert(changes.impact[0].direct.includes('a.ts'), 'changing b.ts must identify its importer a.ts');
    console.log('OK code intelligence smoke (automatic Lite Graph fallback)');
  } finally {
    if (previousBinary === undefined) delete process.env.INI_BRAIN_CODEBASE_MEMORY_BIN;
    else process.env.INI_BRAIN_CODEBASE_MEMORY_BIN = previousBinary;
    assert.equal(path.dirname(path.resolve(fixture)), path.resolve(os.tmpdir()));
    fs.rmSync(fixture, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});

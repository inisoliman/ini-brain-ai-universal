const assert = require('assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { CodebaseMemoryProvider } = require('../dist/codeIntelligence/codebaseMemoryProvider');
const { selectCodeIntelligenceProvider } = require('../dist/codeIntelligence/providerRegistry');

(async () => {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'ini-code-provider-'));
  const project = path.join(fixture, 'مشروع space');
  const otherProject = path.join(fixture, 'other-project');
  const binary = path.join(fixture, 'native-contract.js');
  const contractState = path.join(fixture, 'contract-state.json');
  const indexCalls = path.join(fixture, 'index-calls.txt');
  const previousBinary = process.env.INI_BRAIN_CODEBASE_MEMORY_BIN;
  await fs.mkdir(project);
  await fs.mkdir(otherProject);
  const canonicalRoot = await fs.realpath(project);
  const generatedName = 'ini-brain-' + createHash('sha256').update(process.platform === 'win32' ? canonicalRoot.toLowerCase() : canonicalRoot).digest('hex').slice(0, 24);
  await fs.writeFile(path.join(project, 'index.js'), 'function calculate() { return add(1, 2); }');
  await fs.writeFile(binary, `
const fs = require('fs');
const [command, tool, ...extra] = process.argv.slice(2);
if (command === '--version') { console.log('codebase-memory-mcp 0.9.0'); process.exit(0); }
function fail(message) { console.error(message); process.exit(1); }
if (command !== 'cli' || extra.length) fail('Tool arguments must be structured stdin');
let input = ''; process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => input += chunk);
process.stdin.on('end', () => {
 const args = JSON.parse(input);
 const project = ${JSON.stringify(project)};
 const otherProject = ${JSON.stringify(otherProject)};
 const output = body => console.log(JSON.stringify(body));
 const state = fs.existsSync(${JSON.stringify(contractState)}) ? JSON.parse(fs.readFileSync(${JSON.stringify(contractState)}, 'utf8')) : {};
 if (tool === 'list_projects') return output({ projects: state.mode === 'invalid-root' ? [
   { name: 'native-project', root_path: state.root }
 ] : state.mode === 'collision' ? [
   { name: ${JSON.stringify(generatedName)}, root_path: otherProject }
 ] : [
   { name: 'wrong-project', root_path: otherProject }, { name: 'native-project', root_path: ${JSON.stringify(canonicalRoot)} }
 ] });
 if (tool === 'index_repository') {
   fs.appendFileSync(${JSON.stringify(indexCalls)}, args.name + '\\n');
   if (args.repo_path !== project || args.name !== 'native-project' || args.persistence !== false) fail('index repository contract');
   return output({ project: args.name, status: 'indexed', nodes: 2 });
 }
 if (args.project !== 'native-project' || 'path' in args) fail('current workspace must bind to its indexed project');
 if (tool === 'search_code') {
   if (args.pattern === 'native-failure') return output({ error: 'native search failed' });
   if (args.pattern === 'malformed-json') return console.log('not JSON');
   if (args.pattern === 'no-matches') return output({ results: [], raw_matches: [] });
   if (args.pattern === 'raw-match') return output({ results: [], raw_matches: [{ file: 'notes.txt', text: 'raw match text' }] });
   if (args.pattern === 'mixed-matches') return output({
     results: [{ node: 'calculate', file: 'index.js', source: 'enriched source' }],
     raw_matches: Array.from({ length: 70 }, (_, i) => ({ file: 'notes-' + i + '.txt', text: 'raw match ' + i }))
   });
   if (args.pattern !== 'calculate' || args.regex !== false || args.mode !== 'full' || args.limit !== 2) fail('search code contract');
   return output({ results: [{ node: 'calculate', file: 'index.js', source: 'function calculate() { return add(1, 2); }' }], raw_matches: [] });
 }
 if (tool === 'trace_path') {
   if (args.function_name !== 'calculate') fail('trace path contract');
   return output({ function: 'calculate', callees: [{ name: 'add', hop: 1 }], callers: [] });
 }
 if (tool === 'get_architecture') return output({ project: args.project, total_nodes: 2 });
 if (tool === 'detect_changes') return output({ changed_files: ['index.js', 'index.js'], impacted_symbols: [{ name: 'calculate' }] });
 if (tool === 'get_graph_schema') return output({ node_labels: [{ label: 'Function' }] });
 if (tool === 'query_graph' && args.query === 'MATCH (n) RETURN n' && args.max_rows === 100) return output({ columns: ['n'], rows: [['calculate']] });
 fail('Unsupported native tool: ' + tool);
});
`);
  process.env.INI_BRAIN_CODEBASE_MEMORY_BIN = binary;
  const provider = new CodebaseMemoryProvider();
  try {
    const existingSearch = await provider.search(project, 'calculate', 2);
    assert.equal(existingSearch.results[0].file, 'index.js', 'an indexed physical root must match its workspace alias before indexing');
    assert.equal((await provider.index(project)).indexed, true);
    const search = await provider.search(project, 'calculate', 2);
    assert.equal(search.provider, 'codebase-memory-mcp');
    assert.equal(search.results[0].file, 'index.js');
    assert.equal(search.results[0].label, 'calculate');
    assert.match(search.results[0].snippet, /return add/);
    assert.deepEqual((await provider.search(project, 'no-matches')).results, []);
    assert.equal((await provider.search(project, 'raw-match')).results[0].snippet, 'raw match text');
    assert.equal((await provider.search(project, 'mixed-matches', 1)).results.length, 1);
    assert.equal((await provider.search(project, 'mixed-matches', 2)).results.length, 2);
    assert.equal((await provider.search(project, 'mixed-matches', 0)).results.length, 1);
    assert.equal((await provider.search(project, 'mixed-matches', 100)).results.length, 50);
    assert.deepEqual((await provider.search(project, 'calculate', 2)).results, search.results);
    assert.match((await provider.architecture(project)).markdown, /total_nodes/);
    assert.equal((await provider.trace(project, 'calculate')).paths[0].callees[0].name, 'add');
    assert.deepEqual((await provider.changes(project)).changedFiles, ['index.js']);
    assert.equal((await provider.query(project, 'schema')).result.node_labels[0].label, 'Function');
    assert.equal((await provider.query(project, 'MATCH (n) RETURN n')).result.rows[0][0], 'calculate');
    await assert.rejects(provider.search(fixture, 'calculate'), /index|workspace/i);
    await assert.rejects(provider.trace(project, 'calculate', 'add'), /destination|target/i);
    await assert.rejects(provider.changes(project, ['index.js']), /explicit|file/i);
    await assert.rejects(provider.search(project, 'native-failure'), /native search failed/);
    await assert.rejects(provider.search(project, 'malformed-json'), /invalid JSON/);
    const automatic = await selectCodeIntelligenceProvider(project);
    const fallback = await automatic.search(project, 'native-failure');
    assert.equal(fallback.provider, 'lite-graph');
    assert.match(fallback.details.fallbackReason, /native search failed/);
    const callsBeforeCollision = await fs.readFile(indexCalls, 'utf8');
    await fs.writeFile(contractState, JSON.stringify({ mode: 'collision' }));
    await assert.rejects(provider.index(project), /name.*another|collision/i);
    assert.equal(await fs.readFile(indexCalls, 'utf8'), callsBeforeCollision, 'a name collision must not invoke indexing');
    const previousCwd = process.cwd();
    process.chdir(project);
    try {
      for (const root of ['', '.']) {
        await fs.writeFile(contractState, JSON.stringify({ mode: 'invalid-root', root }));
        await assert.rejects(provider.search(project, 'calculate'), /invalid absolute root path/);
      }
    } finally { process.chdir(previousCwd); }
    console.log('code intelligence provider smoke passed');
  } finally {
    if (previousBinary === undefined) delete process.env.INI_BRAIN_CODEBASE_MEMORY_BIN;
    else process.env.INI_BRAIN_CODEBASE_MEMORY_BIN = previousBinary;
    const resolvedFixture = path.resolve(fixture);
    assert.equal(path.dirname(resolvedFixture), path.resolve(os.tmpdir()));
    await fs.rm(resolvedFixture, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

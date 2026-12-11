const assert = require('assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

async function exerciseClient(base, name, framing, roots) {
  const project = path.join(base, name + '-مشروع');
  await fs.mkdir(project);
  const child = spawn(process.execPath, [path.resolve('dist/mcp/server.js')], {
    cwd: base, windowsHide: true, env: { ...process.env, INI_BRAIN_WORKSPACE: '', PWD: '', WORKSPACE: '', INIT_CWD: '', CODEX_CWD: '', CODEX_WORKSPACE: '' }, stdio: ['pipe', 'pipe', 'pipe']
  });
  const pending = new Map(); let sequence = 0; let buffer = Buffer.alloc(0);
  const close = new Promise(resolve => child.once('close', resolve));
  child.stderr.resume();
  function send(message) {
    const body = Buffer.from(JSON.stringify(message));
    child.stdin.write(framing === 'headers' ? Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]) : Buffer.concat([body, Buffer.from('\n')]));
  }
  function receive(message) {
    if (message.method === 'roots/list') { send({ jsonrpc: '2.0', id: message.id, result: { roots: [{ uri: pathToFileURL(project).href }] } }); return; }
    pending.get(message.id)?.(message); pending.delete(message.id);
  }
  child.stdout.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      let body;
      if (framing === 'headers') {
        const split = buffer.indexOf('\r\n\r\n'); if (split < 0) return;
        const length = Number(/Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, split).toString())[1]);
        if (buffer.length < split + 4 + length) return;
        body = buffer.subarray(split + 4, split + 4 + length).toString(); buffer = buffer.subarray(split + 4 + length);
      } else { const split = buffer.indexOf('\n'); if (split < 0) return; body = buffer.subarray(0, split).toString(); buffer = buffer.subarray(split + 1); }
      receive(JSON.parse(body));
    }
  });
  async function call(method, params = {}) {
    const id = ++sequence;
    const answer = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${name}: ${method} timed out`)); }, 12000);
      pending.set(id, message => { clearTimeout(timer); resolve(message); });
    });
    send({ jsonrpc: '2.0', id, method, params }); return answer;
  }
  const args = roots ? {} : { workspace: project };
  const tool = (name, extra = {}) => call('tools/call', { name, arguments: { ...args, ...extra } });
  try {
    const initialized = await call('initialize', { protocolVersion: '2024-11-05', clientInfo: { name, version: 'fixture' }, capabilities: roots ? { roots: { listChanged: true } } : {} });
    assert(initialized.result.instructions.includes('ini_brain_work_location_save'));
    assert(initialized.result.capabilities.prompts);
    const prompts = await call('prompts/list');
    assert(prompts.result.prompts.some(prompt => prompt.name === 'ini-brain-start'));
    const startup = await call('prompts/get', { name: 'ini-brain-start', arguments: { workspace: project, task: 'اختبار' } });
    assert(startup.result.messages[0].content.text.includes(project));
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const status = JSON.parse((await tool('ini_brain_status')).result.content[0].text);
    assert.equal(status.workspaceTrusted, true, `${name}: empty selected project is safe`);
    assert.equal(status.hasBrain, false, 'status remains diagnostic');
    const brief = await tool('ini_brain_auto_brief', { task: 'ابدأ المشروع الجديد' });
    assert(!brief.error, JSON.stringify(brief.error));
    assert((await fs.stat(path.join(project, '.brain/metadata.json'))).isFile());
    assert((await fs.stat(path.join(project, 'AGENTS.md'))).isFile());
    const spec = await tool('ini_brain_spec_create', { featureName: 'إدارة المستخدمين', description: 'اختبار' });
    assert(JSON.parse(spec.result.content[0].text).slug);
    await tool('ini_brain_work_location_save', { sessionId: 'session-1', directory: base, purpose: 'temporary external tests' });
    const resumed = JSON.parse((await tool('ini_brain_work_location_get', { sessionId: 'session-1' })).result.content[0].text);
    assert.equal(resumed.location.directory, await fs.realpath(base));
    if (!roots) assert((await call('tools/call', { name: 'ini_brain_save_memory', arguments: { content: 'must not leak to last project' } })).error);
    console.log(`OK protocol profile ${name} (${framing}, roots=${roots})`);
  } finally { child.kill(); await close; }
}
(async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ini-client-matrix-'));
  try {
    for (const [name, framing, roots] of [['codex', 'lines', true], ['claude-desktop', 'headers', false], ['opencode', 'lines', true], ['antigravity', 'lines', false], ['dsh-mcp-client', 'lines', false], ['generic-agent', 'headers', false]]) {
      await exerciseClient(base, name, framing, roots);
    }
  } finally { await fs.rm(base, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });

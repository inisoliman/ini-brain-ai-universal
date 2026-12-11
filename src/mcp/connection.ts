#!/usr/bin/env node
import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { buildMcpServerConfig, buildOpenCodeMcpConfig } from '../integrations/mcpConfig';
import { isSafeExplicitWorkspace } from './workspace';

async function main(): Promise<void> {
  const argumentsList = process.argv.slice(2);
  const workspaceArgument = argumentsList[argumentsList.indexOf('--workspace') + 1];
  const workspace = workspaceArgument ? path.resolve(workspaceArgument) : undefined;
  const server = path.join(__dirname, 'server.js');
  if (!fs.existsSync(server)) throw new Error('Build INI Brain before exporting its connection.');
  const config = {
    node: process.execPath, server,
    generic: { mcpServers: { 'ini-brain-ai': { ...buildMcpServerConfig('', server), command: process.execPath } } },
    opencode: { mcp: { 'ini-brain-ai': { ...buildOpenCodeMcpConfig(server), command: [process.execPath, server] } } },
    opencodeNested: { mcp: { servers: { 'ini-brain-ai': { type: 'local', command: [process.execPath, server] } } } },
    codex: `[mcp_servers.ini-brain-ai]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(server)}]\nstartup_timeout_sec = 120`,
    zadloop: { serverName: 'ini_brain', transport: 'stdio', command: process.execPath, args: [server], toolCallTimeoutMs: 120000 },
    workspaceRule: 'Pass the conversation project as workspace on every tool call when roots are absent. Never share a last-project fallback.',
    chatgpt: 'Use a surface with a local stdio MCP runtime. Remote-only connector surfaces require a separately authenticated remote service; this package does not expose one.'
  };
  console.log(JSON.stringify(config, null, 2));
  if (!argumentsList.includes('--check')) return;
  if (!argumentsList.includes('--workspace') || !workspace || !isSafeExplicitWorkspace(workspace)) throw new Error('--check requires --workspace <existing safe project directory>.');
  console.log(JSON.stringify({ check: 'OK', ...await checkConnection(server, workspace) }, null, 2));
}

async function checkConnection(server: string, workspace: string): Promise<Record<string, unknown>> {
  const child = spawn(process.execPath, [server], { cwd: path.dirname(server), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  const pending = new Map<number, (reply: any) => void>();
  child.stderr.resume();
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf('\n'); if (end < 0) return;
      const reply = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
      pending.get(reply.id)?.(reply); pending.delete(reply.id);
    }
  });
  const call = (id: number, method: string, params: unknown) => new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP ${method} timed out`)), 15000);
    pending.set(id, reply => { clearTimeout(timer); reply.error ? reject(new Error(reply.error.message)) : resolve(reply.result); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  try {
    const initialized = await call(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'ini-brain-connection-doctor' } });
    const response = await call(2, 'tools/call', { name: 'ini_brain_status', arguments: { workspace } });
    const status = JSON.parse(response.content[0].text);
    if (!status.workspaceTrusted || fs.realpathSync(status.workspace) !== fs.realpathSync(workspace)) throw new Error('MCP did not select the requested project.');
    return { version: initialized.serverInfo.version, workspace: status.workspace, hasBrain: status.hasBrain };
  } finally { child.kill(); await closed; }
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });

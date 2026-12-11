#!/usr/bin/env node
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { AgentGuideGenerator } from '../core/agentGuide';
import { AutoBackground } from '../core/autoBackground';
import { BrainStore } from '../core/brainStore';
import { ContextBuilder } from '../core/contextBuilder';
import { InsightBuilder } from '../core/insightBuilder';
import { compactMemories, getMemoryStats } from '../core/memoryCompactor';
import { MemoryStore, parseCsvList } from '../core/memoryStore';
import { ProjectScanner } from '../core/projectScanner';
import { MemoryKind } from '../core/types';
import { codeIntelligenceTools } from './tools/codeIntelligenceTools';
import { graphTools } from './tools/graphTools';
import { methodologyTools } from './tools/methodologyTools';
import { savingsTools } from './tools/savingsTools';
import { smartSetupTools } from './tools/smartSetupTools';
import { workLocationTools } from './tools/workLocationTools';
import { fileUriToDirectory, isSafeExplicitWorkspace, isTrustedWorkspace, isUserHome, resolveWorkspace } from './workspace';

const SERVER_VERSION = '3.6.0';

interface DetectedClient {
  name: string;
  version?: string;
  source: 'initialize' | 'environment' | 'unknown';
}

let detectedClient: DetectedClient = detectClientFromEnvironment();
let clientWorkspaceRoot: string | undefined;
let clientRootsUnresolved = false;

const REQUEST_WORKSPACE = Symbol('requestWorkspace');
interface RequestWorkspace {
  readonly workspace: string;
  readonly allowed: boolean;
  readonly trusted: boolean;
}
type RequestArgs = Record<string, unknown> & { [REQUEST_WORKSPACE]?: Readonly<RequestWorkspace> };

function detectClientFromEnvironment(): DetectedClient {
  const env = process.env;
  if (env.CODEX_SANDBOX || env.CODEX_WORKSPACE || env.CODEX_CWD) return { name: 'codex', source: 'environment' };
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) return { name: 'claude-code', source: 'environment' };
  if (env.GEMINI_CLI) return { name: 'gemini-cli', source: 'environment' };
  return { name: 'unknown', source: 'unknown' };
}

function noteInitializeClient(params: Record<string, unknown>): void {
  const capabilities = params.capabilities;
  clientAdvertisedRoots = Boolean(
    capabilities && typeof capabilities === 'object' && (capabilities as Record<string, unknown>).roots
  );
  clientWorkspaceRoot = undefined;
  clientRootsUnresolved = clientAdvertisedRoots;
  if (Array.isArray(params.roots)) noteClientRoots({ roots: params.roots });
  const info = params.clientInfo;
  if (info && typeof info === 'object') {
    const record = info as Record<string, unknown>;
    const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : '';
    if (name) {
      detectedClient = {
        name,
        version: typeof record.version === 'string' ? record.version : undefined,
        source: 'initialize'
      };
      console.error(`[INI Brain MCP] client detected: ${detectedClient.name}${detectedClient.version ? ' ' + detectedClient.version : ''}`);
      return;
    }
  }
  if (detectedClient.source === 'unknown') {
    console.error('[INI Brain MCP] client did not send clientInfo; keep generic instructions.');
  }
}

let clientAdvertisedRoots = false;

function clientAdvertisesRoots(): boolean {
  return clientAdvertisedRoots;
}

function noteClientRoots(result: unknown): void {
  clientWorkspaceRoot = undefined;
  clientRootsUnresolved = true;
  if (!result || typeof result !== 'object') return;
  const roots = (result as Record<string, unknown>).roots;
  // Multiple advertised projects are ambiguous even if only one currently exists.
  if (!Array.isArray(roots) || roots.length !== 1) return;
  const uri = roots[0]?.uri;
  const directory = typeof uri === 'string' ? fileUriToDirectory(uri) : undefined;
  if (directory && !isUserHome(directory) && isSafeExplicitWorkspace(directory)) {
    clientWorkspaceRoot = directory;
    clientRootsUnresolved = false;
  }
}

const GOLDEN_PROMPT = [
  'INI Brain automatic protocol for every new conversation and coding task:',
  '1. Call ini_brain_status first. Verify that its workspace is the user\'s current project and report whether .brain exists. If the workspace is wrong, stop and resolve it before editing.',
  '2. Call ini_brain_auto_brief once with the current task to load AGENTS.md, compact context, runtime memory, and prior decisions.',
  '3. Before editing files, call ini_brain_get_context with the user task to get a focused brief. Use its matching symbols, paths and dependency reasons to choose files. If evidence is missing, use ini_brain_code_search with a symbol or technical term; inspect the selected code before editing. Advanced reads require ini_brain_code_index for this project first; do not treat an installed binary as proof of a successful search.',
  '4. If the project needs setup guidance, call ini_brain_smart_setup_plan and show the proposed plan. Never call ini_brain_smart_setup_apply until the user explicitly approves the selected packs.',
  '5. Use ini_brain_search_memory whenever past decisions or bugs may matter.',
  '6. Use ini_brain_explain on a file before changing it, and ini_brain_impact on the changed file list before finalizing.',
  '7. After finishing, call ini_brain_save_memory to persist durable decisions, fixes, or workflow insights.',
  'For external tests, keep workspace set to the project. Save/retrieve the work directory with ini_brain_work_location_save/get and an explicit sessionId. Remembered paths are resume hints, never write grants. Use only external locations authorized for the current task.',
  'A safe explicitly selected or single advertised empty project is valid: auto_brief initializes its brain without generating application code. Never guess a project from another chat or a global last path.',
  'For new projects or large features, run the Spec-Kit flow automatically: /constitution -> /specify -> /clarify -> /plan -> /tasks -> /implement. For small fixes, use the lighter INI Brain context workflow.',
  'For desktop hosts without project roots/cwd (including no-roots ZadLoop), pass the current conversation project as workspace on EVERY tool call, including status and memory. Repeat status after switching projects; never reuse another conversation workspace.',
  'These instructions are supplied automatically by MCP. Do not ask the user to paste a startup prompt manually. Model compliance depends on the client.',
  'Background refresh runs only for a safe resolved project when enabled; unresolved project operations fail closed.'
].join('\n');

const JSON_RPC_VERSION = '2.0';

const ErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603
} as const;

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface ToolDefinition {
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: any, root: string) => unknown | Promise<unknown>;
}

class McpError extends Error {
  constructor(readonly code: number, message: string, readonly data?: unknown) {
    super(message);
  }
}

const EXTRA_TOOLS: Record<string, ToolDefinition> = {
  ...savingsTools,
  ...graphTools,
  ...methodologyTools,
  ...smartSetupTools,
  ...codeIntelligenceTools,
  ...workLocationTools
};

const EXTRA_TOOL_LIST = Object.entries(EXTRA_TOOLS).map(([name, tool]) => ({
  name,
  description: tool.description,
  inputSchema: withWorkspaceInput(tool.inputSchema),
  annotations: name === 'ini_brain_graph_build' ||
    name === 'ini_brain_spec_constitution' ||
    name === 'ini_brain_spec_create' ||
    name === 'ini_brain_spec_clarify' ||
    name === 'ini_brain_spec_plan' ||
    name === 'ini_brain_spec_tasks' ||
    name === 'ini_brain_smart_setup_apply' ||
    name === 'ini_brain_code_index' ||
    name === 'ini_brain_work_location_save' ||
    name === 'ini_brain_record_comparison'
    ? localWriteAnnotations()
    : readOnlyAnnotations()
}));

const TOOLS = [
  { name: 'ini_brain_auto_brief', description: 'Call after ini_brain_status verifies the workspace in every new task. Loads AGENTS.md, compact context, decisions, recent memories and the INI Brain protocol so the agent can plan before editing.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), task: { type: 'string', description: 'Optional current user task for memory matching.' } } }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_status', description: 'Show workspace and INI Brain status.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_get_context', description: 'Build compact task context from project brain and runtime memory. Call before editing.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), task: { type: 'string' }, budgetChars: { type: 'number' } }, required: ['task'] }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_search_memory', description: 'Search local runtime memory.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_save_memory', description: 'Save durable project memory after a task.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), content: { type: 'string' }, kind: { type: 'string' }, files: { type: 'array', items: { type: 'string' } }, concepts: { type: 'array', items: { type: 'string' } }, importance: { type: 'number' }, confidence: { type: 'number' }, expiresAt: { type: 'string' }, pinned: { type: 'boolean' }, origin: { type: 'string' } }, required: ['content'] }, annotations: localWriteAnnotations() },
  { name: 'ini_brain_list_memories', description: 'List the most recent durable memories.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), limit: { type: 'number' } } }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_memory_stats', description: 'Return local memory lifecycle stats, including pinned, expired, and kind counts.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_memory_compact', description: 'Preview or apply safe local memory compaction. Defaults to dry-run preview; pass apply=true to write deduped/retained memories.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), apply: { type: 'boolean', description: 'When true, apply the compaction after returning a dry-run preview.' } } }, annotations: localWriteAnnotations() },
  { name: 'ini_brain_project_profile', description: 'Return project map and memory profile.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_onboarding', description: 'Generate a project onboarding guide (start-here files, entry points, complexity hotspots) without an LLM.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_explain', description: 'Explain a single file: exports, dependencies, dependents and summary.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), path: { type: 'string', description: 'Project-relative file path.' } }, required: ['path'] }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_impact', description: 'Analyze the ripple effect (blast radius) of changing a list of files using the dependency graph.', inputSchema: { type: 'object', properties: { ...workspaceProperty(), files: { type: 'array', items: { type: 'string' } } }, required: ['files'] }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_generate_agent_guide', description: 'Scan project and regenerate AGENTS.md plus .brain workflow files. Usually unnecessary because a background scan keeps these fresh.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: localWriteAnnotations() },
  { name: 'ini_brain_suggest_skills', description: 'Return deterministic skill suggestions based on scanned project files.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: readOnlyAnnotations() },
  { name: 'ini_brain_generate_workflow', description: 'Return current workflow guidance from .brain.', inputSchema: { type: 'object', properties: workspaceProperty() }, annotations: readOnlyAnnotations() },
  ...EXTRA_TOOL_LIST
] as const;

class IniBrainMcpServer {
  private inputBuffer = Buffer.alloc(0);
  private transportMode: 'headers' | 'lines' = 'lines';
  private rootsSequence = 0;
  private rootsRequestId: string | number | null = null;
  private rootsWait: Promise<void> | null = null;
  private settleRootsWait: (() => void) | null = null;

  async run(): Promise<void> {
    process.stdin.on('data', chunk => this.onData(Buffer.from(chunk)));
    process.stdin.on('error', error => console.error('[INI Brain MCP] stdin error', error));
    // Client roots are not known at startup. Refresh only inside a resolved
    // project-scoped call; never keep a process-global timer tied to an old root.
    console.error('[INI Brain MCP] ready; project refresh deferred until a scoped tool call.');
    process.on('SIGINT', () => process.exit(0));
    process.on('SIGTERM', () => process.exit(0));
  }

  private onData(chunk: Buffer): void {
    this.inputBuffer = Buffer.concat([this.inputBuffer, chunk]);
    for (;;) {
      const message = this.readNextMessage();
      if (!message) return;
      void this.handleMessage(message).catch(error => console.error('[INI Brain MCP] message error', error));
    }
  }

  private readNextMessage(): JsonRpcRequest | null {
    const prefix = this.inputBuffer.toString('utf8', 0, Math.min(this.inputBuffer.length, 32)).trimStart();
    if (prefix.startsWith('{')) return this.readNextLineMessage();
    const separator = this.inputBuffer.indexOf('\r\n\r\n');
    if (separator === -1) return null;
    this.transportMode = 'headers';
    const header = this.inputBuffer.subarray(0, separator).toString('utf8');
    const match = /^Content-Length:\s*(\d+)$/im.exec(header);
    if (!match) throw new McpError(ErrorCode.InvalidRequest, 'Missing Content-Length header');
    const length = Number(match[1]);
    const bodyStart = separator + 4;
    const bodyEnd = bodyStart + length;
    if (this.inputBuffer.length < bodyEnd) return null;
    const body = this.inputBuffer.subarray(bodyStart, bodyEnd).toString('utf8');
    this.inputBuffer = this.inputBuffer.subarray(bodyEnd);
    return parseMessage(body);
  }

  private readNextLineMessage(): JsonRpcRequest | null {
    const newline = this.inputBuffer.indexOf('\n');
    if (newline === -1) return null;
    this.transportMode = 'lines';
    const line = this.inputBuffer.subarray(0, newline).toString('utf8').trim();
    this.inputBuffer = this.inputBuffer.subarray(newline + 1);
    return line ? parseMessage(line) : this.readNextMessage();
  }

  private async handleMessage(request: JsonRpcRequest): Promise<void> {
    if (!request.id && request.method?.startsWith('notifications/')) {
      if (request.method === 'notifications/initialized' && clientAdvertisesRoots()) this.requestRoots();
      if (request.method === 'notifications/roots/list_changed' && clientAdvertisesRoots()) this.requestRoots();
      return;
    }
    const id = request.id ?? null;
    try {
      if (request.jsonrpc && request.jsonrpc !== JSON_RPC_VERSION) throw new McpError(ErrorCode.InvalidRequest, 'Only JSON-RPC 2.0 is supported');
      if (request.id !== undefined && request.id !== null && request.method === undefined) {
        if (this.rootsRequestId !== null && request.id === this.rootsRequestId) {
          noteClientRoots(request.result);
          this.rootsRequestId = null;
          this.settleRootsWait?.();
          this.rootsWait = null;
          this.settleRootsWait = null;
        }
        return;
      }
      if (!request.method) throw new McpError(ErrorCode.InvalidRequest, 'method is required');
      this.writeResponse({ jsonrpc: JSON_RPC_VERSION, id, result: await this.dispatch(request.method, request.params || {}) });
    } catch (error) {
      const mcpError = toMcpError(error);
      this.writeResponse({ jsonrpc: JSON_RPC_VERSION, id, error: { code: mcpError.code, message: mcpError.message, data: mcpError.data } });
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method === 'initialize') {
      noteInitializeClient(params);
      return {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, prompts: {} },
        serverInfo: { name: 'ini-brain-ai-universal', version: SERVER_VERSION },
        instructions: GOLDEN_PROMPT
      };
    }
    if (method === 'prompts/list') return { prompts: [{ name: 'ini-brain-start', description: 'Verify project, initialize brain, load context and resume safely.', arguments: [{ name: 'workspace', required: true }, { name: 'task', required: true }] }] };
    if (method === 'prompts/get') {
      if (params.name !== 'ini-brain-start') throw new McpError(ErrorCode.InvalidParams, 'Unknown prompt');
      const supplied = params.arguments as Record<string, unknown> || {};
      return { description: 'INI Brain startup protocol', messages: [{ role: 'user', content: { type: 'text', text: `${GOLDEN_PROMPT}\nProject: ${String(supplied.workspace || '')}\nTask: ${String(supplied.task || '')}` } }] };
    }
    if (method === 'tools/list') return { tools: TOOLS };
    if (method !== 'tools/call') throw new McpError(ErrorCode.MethodNotFound, `Unknown method: ${method}`);
    const name = typeof params.name === 'string' ? params.name : '';
    const args: RequestArgs = { ...((params.arguments || {}) as Record<string, unknown>) };
    if (this.rootsWait && typeof args.workspace !== 'string') {
      await Promise.race([
        this.rootsWait,
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
    }
    // Make sure context is fresh before any tool runs — but only for trusted workspaces.
    const ws = getWorkspace(args);
    const resolution = Object.freeze({
      workspace: ws,
      allowed: workspaceAllowed(args, ws),
      trusted: workspaceAllowed(args, ws)
    });
    Object.defineProperty(args, REQUEST_WORKSPACE, { value: resolution });
    const diagnostic = name === 'ini_brain_status' || name === 'ini_brain_auto_brief';
    if (!diagnostic && !resolution.allowed) {
      throw new McpError(ErrorCode.InvalidParams, 'No safe unambiguous project workspace. Pass this conversation\'s project directory as workspace on EVERY tool call.');
    }
    // Status is diagnostic only: do not create global registries or project files.
    if (!diagnostic && !autoBackgroundDisabled() && resolution.allowed) await AutoBackground.for(ws).ensureFresh();

    switch (name) {
      case 'ini_brain_auto_brief': return text(await autoBrief(args), false);
      case 'ini_brain_status': return text(await status(args), true);
      case 'ini_brain_get_context': return text(await getContext(args), false);
      case 'ini_brain_search_memory': return text(await searchMemory(args), true);
      case 'ini_brain_save_memory': return text(await saveMemory(args), true);
      case 'ini_brain_list_memories': return text(await listMemories(args), true);
      case 'ini_brain_memory_stats': return text(await memoryStats(args), true);
      case 'ini_brain_memory_compact': return text(await memoryCompact(args), true);
      case 'ini_brain_project_profile': return text(await projectProfile(args), true);
      case 'ini_brain_onboarding': return text(await onboarding(args), false);
      case 'ini_brain_explain': return text(await explain(args), false);
      case 'ini_brain_impact': return text(await impact(args), false);
      case 'ini_brain_generate_agent_guide': return text(await generateAgentGuide(args), true);
      case 'ini_brain_suggest_skills': return text(await suggestSkills(args), true);
      case 'ini_brain_generate_workflow': return text(await readText(path.join(getWorkspace(args), '.brain', 'workflow.md'), 'Run ini_brain_generate_agent_guide first.'), false);
      default:
        if (Object.prototype.hasOwnProperty.call(EXTRA_TOOLS, name)) {
          return text(await EXTRA_TOOLS[name].handler(args, ws), true);
        }
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    }
  }

  private requestRoots(): void {
    clientWorkspaceRoot = undefined;
    clientRootsUnresolved = true;
    this.settleRootsWait?.();
    const id = `roots-${++this.rootsSequence}`;
    this.rootsRequestId = id;
    this.rootsWait = new Promise(resolve => { this.settleRootsWait = resolve; });
    const body = Buffer.from(JSON.stringify({ jsonrpc: JSON_RPC_VERSION, id, method: 'roots/list' }), 'utf8');
    if (this.transportMode === 'lines') {
      process.stdout.write(`${body.toString('utf8')}\n`);
      return;
    }
    process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
    process.stdout.write(body);
  }

  private writeResponse(response: JsonRpcResponse): void {
    const body = Buffer.from(JSON.stringify(response), 'utf8');
    if (this.transportMode === 'lines') {
      process.stdout.write(`${body.toString('utf8')}\n`);
      return;
    }
    process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
    process.stdout.write(body);
  }
}

async function status(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  const trusted = (args as RequestArgs)[REQUEST_WORKSPACE]?.trusted ?? workspaceAllowed(args, workspace);
  const profile = trusted ? await new MemoryStore(workspace).buildProfile() : { totalMemories: 0 };
  const known = trusted ? [] : await listKnownProjects();
  return {
    workspace,
    workspaceTrusted: trusted,
    ...(trusted ? {} : {
      hint: 'The resolved path has no project markers (.brain, AGENTS.md, .git, package.json, ...). The MCP client launched the server outside the project. Call tools with the "workspace" argument set to the real project root, or set INI_BRAIN_WORKSPACE in the client MCP config.',
      ...(known.length ? { knownProjects: known } : {})
    }),
    client: detectedClient,
    serverVersion: SERVER_VERSION,
    connection: { serverScript: __filename, nodeExecutable: process.execPath, transport: 'stdio', explicitWorkspaceRequired: clientRootsUnresolved || !clientWorkspaceRoot },
    brainDir: path.join(workspace, '.brain'),
    hasBrain: trusted && await exists(path.join(workspace, '.brain', 'metadata.json')),
    hasAgentGuide: trusted && await exists(path.join(workspace, 'AGENTS.md')),
    memories: profile.totalMemories,
    generatedAt: new Date().toISOString()
  };
}

/**
 * Every workspace this server has legitimately served before, newest first.
 *
 * A stdio client that does not implement MCP `roots` — ZadLoop sends
 * `capabilities: {}` — gives the server no way to learn the current
 * conversation's folder, so the server resolves the host's install directory
 * instead. Recording each explicitly named, trusted workspace lets the server
 * offer the real projects back: when it cannot resolve one itself, the hint
 * carries these paths so the agent can re-call a tool with the right
 * `workspace` argument instead of guessing.
 *
 * The file lives under the user home, never inside a project or an application
 * directory, and holds only paths the user already opened.
 */
function projectRegistryFile(): string {
  return path.join(process.env.USERPROFILE || process.env.HOME || os.homedir(), '.ini-brain', 'projects.json');
}

async function listKnownProjects(): Promise<string[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(projectRegistryFile(), 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .filter(entry => isTrustedWorkspace(entry))
      .slice(0, 20);
  } catch {
    return [];
  }
}

export async function rememberProject(workspace: string): Promise<void> {
  if (!isTrustedWorkspace(workspace)) return;
  const file = projectRegistryFile();
  try {
    const existing = await listKnownProjects();
    const resolved = path.resolve(workspace);
    const next = [resolved, ...existing.filter(entry => path.resolve(entry) !== resolved)].slice(0, 50);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  } catch {
    // A registry failure must never break a tool call.
  }
}

async function getContext(args: Record<string, unknown>): Promise<string> {
  if (typeof args.task !== 'string' || !args.task.trim()) throw new McpError(ErrorCode.InvalidParams, 'task is required');
  const workspace = getWorkspace(args);
  const budgetChars = typeof args.budgetChars === 'number' ? Math.max(1000, Math.min(25000, Math.floor(args.budgetChars))) : 12000;
  return new ContextBuilder(workspace).build(args.task, budgetChars);
}

async function searchMemory(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof args.query !== 'string' || !args.query.trim()) throw new McpError(ErrorCode.InvalidParams, 'query is required');
  const workspace = getWorkspace(args);
  const limit = typeof args.limit === 'number' ? Math.max(1, Math.min(25, Math.floor(args.limit))) : 10;
  return { workspace, query: args.query, results: await new MemoryStore(workspace).search(args.query, limit) };
}

async function saveMemory(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof args.content !== 'string' || !args.content.trim()) throw new McpError(ErrorCode.InvalidParams, 'content is required');
  const workspace = getWorkspace(args);
  const entry = await new MemoryStore(workspace).save({
    content: args.content,
    kind: isMemoryKind(args.kind) ? args.kind : 'note',
    files: Array.isArray(args.files) ? args.files.map(String) : parseCsvList(typeof args.files === 'string' ? args.files : undefined),
    concepts: Array.isArray(args.concepts) ? args.concepts.map(String) : parseCsvList(typeof args.concepts === 'string' ? args.concepts : undefined),
    importance: typeof args.importance === 'number' ? args.importance : 7,
    source: 'agent',
    confidence: typeof args.confidence === 'number' ? args.confidence : undefined,
    expiresAt: typeof args.expiresAt === 'string' ? args.expiresAt : undefined,
    pinned: args.pinned === true,
    origin: typeof args.origin === 'string' ? args.origin : 'mcp'
  });
  return { workspace, saved: true, entry };
}

async function projectProfile(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  return {
    workspace,
    projectMap: await readJson(path.join(workspace, '.brain', 'project_map.json'), null),
    memoryProfile: await new MemoryStore(workspace).buildProfile(),
    architecture: (await readText(path.join(workspace, '.brain', 'architecture.md'), '')).slice(0, 6000)
  };
}

async function generateAgentGuide(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  const scan = await new ProjectScanner(workspace).scan();
  const brain = await new BrainStore(workspace).writeScan(scan);
  const result = await new AgentGuideGenerator(workspace).generate(brain);
  return { workspace, generated: true, stats: scan.stats, result };
}

async function suggestSkills(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  const brain = await new BrainStore(workspace).readBrain();
  if (!brain) return { skills: [], note: 'Run ini_brain_generate_agent_guide first.' };
  const skills = await readText(path.join(workspace, '.brain', 'skills.md'), '');
  return { workspace, skillsMarkdown: skills };
}

async function autoBrief(args: Record<string, unknown>): Promise<string> {
  const workspace = getWorkspace(args);
  const task = typeof args.task === 'string' && args.task.trim() ? args.task : 'general project understanding';
  const trusted = (args as RequestArgs)[REQUEST_WORKSPACE]?.trusted ?? workspaceAllowed(args, workspace);
  const auto = AutoBackground.for(workspace);
  const fresh = trusted && !autoBackgroundDisabled()
    ? await auto.ensureFresh().catch(() => ({ scanned: false, reason: 'error' }))
    : { scanned: false, reason: trusted ? 'disabled' : 'untrusted-workspace' };
  const agentsMd = trusted ? await readText(path.join(workspace, 'AGENTS.md'), '') : '';
  const compact = trusted ? await readText(path.join(workspace, '.brain', 'compact_context.md'), '') : '';
  const decisions = trusted ? await readText(path.join(workspace, '.brain', 'decisions.md'), '') : '';
  const tasks = trusted ? await readText(path.join(workspace, '.brain', 'tasks.md'), '') : '';
  const memoryStore = new MemoryStore(workspace);
  const recentMems = trusted ? await memoryStore.list(8) : [];
  const memCtx = trusted ? await memoryStore.buildContext(task, 2500) : '';

  const lines: string[] = [];
  lines.push('# INI Brain Auto Brief');
  lines.push('');
  lines.push(`Workspace: ${workspace}`);
  lines.push(`Connected MCP client: ${detectedClient.name}${detectedClient.version ? ' ' + detectedClient.version : ''}`);
  lines.push(`Task: ${task}`);
  if (!trusted) {
    const knownProjects = await listKnownProjects();
    lines.push('');
    lines.push('WARNING: no project was resolved for this call. The path below is NOT a project root:');
    lines.push(`  ${workspace}`);
    lines.push('This usually means the MCP client runs one server process for the whole application and this client did not report the conversation folder (a client without the MCP `roots` capability). Do NOT treat the path above as the project. Do NOT read or write project memory there.');
    if (knownProjects.length) {
      lines.push('');
      lines.push('Known projects this server served before, newest first:');
      for (const project of knownProjects) lines.push(`  ${project}`);
      lines.push('Use the one that is this conversation\'s project.');
    }
    lines.push('');
    lines.push('Required action: re-call this tool with the "workspace" argument set to this conversation\'s own project folder, then repeat the call for every other ini_brain tool in this session. Context below is unusable until then.');
    lines.push('');
  }
  lines.push(`Background scan: ${fresh.scanned ? 'started (' + fresh.reason + ')' : 'fresh'}`);
  lines.push('');
  lines.push('## Protocol (follow automatically)');
  lines.push(GOLDEN_PROMPT);
  lines.push('');
  if (agentsMd) {
    lines.push('## AGENTS.md');
    lines.push(agentsMd.slice(0, 3500));
    lines.push('');
  }
  if (compact) {
    lines.push('## Compact Project Context');
    lines.push(compact.slice(0, 3500));
    lines.push('');
  }
  if (decisions && !/Record durable/i.test(decisions)) {
    lines.push('## Recorded Decisions');
    lines.push(decisions.slice(0, 1800));
    lines.push('');
  }
  if (tasks && !/Add project-specific tasks/i.test(tasks)) {
    lines.push('## Pending Tasks');
    lines.push(tasks.slice(0, 1500));
    lines.push('');
  }
  if (memCtx) {
    lines.push('## Relevant Memories For Task');
    lines.push(memCtx);
    lines.push('');
  }
  if (recentMems.length) {
    lines.push('## Recent Memories');
    for (const m of recentMems) lines.push(`- [${m.kind}/${m.importance}] ${m.content}`);
    lines.push('');
  }
  lines.push('---');
  lines.push('Now plan, then call ini_brain_get_context for the focused brief, edit, and finally save what you learned with ini_brain_save_memory.');
  return lines.join('\n');
}

async function listMemories(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  const limit = typeof args.limit === 'number' ? args.limit : 20;
  const memories = await new MemoryStore(workspace).list(limit);
  return { workspace, total: memories.length, memories };
}

async function memoryStats(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  return { workspace, stats: await getMemoryStats(workspace) };
}

async function memoryCompact(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const workspace = getWorkspace(args);
  const preview = await compactMemories(workspace, { dryRun: true });
  if (args.apply !== true) return { workspace, applied: false, preview };
  return {
    workspace,
    applied: true,
    preview,
    result: await compactMemories(workspace, { dryRun: false })
  };
}

async function onboarding(args: Record<string, unknown>): Promise<string> {
  const workspace = getWorkspace(args);
  const brain = await new BrainStore(workspace).readBrain();
  if (!brain) return 'No brain index found yet. The background scan should create it shortly — try again in a few seconds.';
  return new InsightBuilder().buildOnboarding(brain);
}

async function explain(args: Record<string, unknown>): Promise<string> {
  if (typeof args.path !== 'string' || !args.path.trim()) throw new McpError(ErrorCode.InvalidParams, 'path is required');
  const workspace = getWorkspace(args);
  const brain = await new BrainStore(workspace).readBrain();
  if (!brain) return 'No brain index found yet. The background scan should create it shortly — try again in a few seconds.';
  return new InsightBuilder().buildExplain(brain, args.path).markdown;
}

async function impact(args: Record<string, unknown>): Promise<string> {
  const files = Array.isArray(args.files) ? args.files.map(String) : [];
  if (files.length === 0) throw new McpError(ErrorCode.InvalidParams, 'files must be a non-empty array of project-relative paths');
  const workspace = getWorkspace(args);
  const brain = await new BrainStore(workspace).readBrain();
  if (!brain) return 'No brain index found yet. The background scan should create it shortly — try again in a few seconds.';
  return new InsightBuilder().buildImpact(brain, files).markdown;
}

function getWorkspace(args: RequestArgs): string {
  if (args[REQUEST_WORKSPACE]) return args[REQUEST_WORKSPACE].workspace;
  return resolveWorkspace({
    explicitWorkspace: typeof args.workspace === 'string' ? args.workspace : undefined,
    clientWorkspace: clientWorkspaceRoot
  });
}

/** Explicit selection permits empty projects, but never bypasses unsafe-path checks. */
function workspaceAllowed(args: Record<string, unknown>, workspace: string): boolean {
  if (typeof args.workspace === 'string') return isSafeExplicitWorkspace(workspace);
  return !clientRootsUnresolved && (clientWorkspaceRoot !== undefined ? isSafeExplicitWorkspace(workspace) : isTrustedWorkspace(workspace));
}

function workspaceProperty(): Record<string, unknown> {
  return {
    workspace: {
      type: 'string',
      description: 'Current conversation project directory. Required on EVERY call when the host supplies no project roots/cwd, or multiple roots; never reuse another conversation selection.'
    }
  };
}

function withWorkspaceInput(inputSchema: Record<string, unknown>): Record<string, unknown> {
  const properties = typeof inputSchema.properties === 'object' && inputSchema.properties !== null
    ? inputSchema.properties as Record<string, unknown>
    : {};
  return {
    ...inputSchema,
    properties: {
      ...workspaceProperty(),
      ...properties
    }
  };
}

function readOnlyAnnotations(): Record<string, boolean> {
  return {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false
  };
}

function localWriteAnnotations(): Record<string, boolean> {
  return {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false
  };
}

function text(payload: unknown, pretty: boolean): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, pretty ? 2 : 0) }] };
}

function parseMessage(value: string): JsonRpcRequest {
  try {
    return JSON.parse(value) as JsonRpcRequest;
  } catch (error) {
    throw new McpError(ErrorCode.ParseError, `Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function toMcpError(error: unknown): McpError {
  return error instanceof McpError ? error : new McpError(ErrorCode.InternalError, error instanceof Error ? error.message : String(error));
}

function isMemoryKind(value: unknown): value is MemoryKind {
  return typeof value === 'string' && ['fact', 'decision', 'preference', 'bug', 'workflow', 'session', 'note'].includes(value);
}

function autoBackgroundDisabled(): boolean {
  return process.env.INI_BRAIN_DISABLE_AUTO_BACKGROUND === '1';
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function readText(file: string, fallback: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch {
    return fallback;
  }
}

async function readJson(file: string, fallback: unknown): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

new IniBrainMcpServer().run().catch(error => {
  console.error('[INI Brain MCP] fatal error', error);
  process.exit(1);
});

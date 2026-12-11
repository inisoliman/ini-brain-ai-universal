const assert = require('assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const Module = require('module');

let folders = []; let folderListener; let selectedFolder;
const commands = new Map(); const executed = [];
const onboardingViews = [];
const disposable = { dispose() {} };
const vscode = {
  workspace: {
    get workspaceFolders() { return folders; },
    onDidChangeWorkspaceFolders(handler) { folderListener = handler; return disposable; },
    getConfiguration() { return { get(key, fallback) { return ({ 'mcp.autoInstall': false, autoScan: true, 'autoUpdate.enabled': false })[key] ?? fallback; } }; }
  },
  window: {
    createOutputChannel() { return { ...disposable, appendLine() {} }; },
    registerWebviewViewProvider(_id, provider) {
      const view = { expectsOnboarding: folders.length > 0, messages: [] };
      view.completed = new Promise(resolve => { view.resolve = resolve; });
      const log = provider.log.bind(provider);
      provider.log = message => {
        log(message);
        view.messages.push(message);
        if (message === 'Automatic project context refresh completed.' ||
            message === 'Empty project brain initialized. Generate Project remains an explicit action.') view.resolve();
      };
      onboardingViews.push(view);
      return disposable;
    },
    async showWorkspaceFolderPick() { return selectedFolder; }
  },
  commands: {
    registerCommand(id, callback) { commands.set(id, callback); return { dispose() { commands.delete(id); } }; },
    async executeCommand(id) { executed.push(id); }
  }
};
const load = Module._load;
Module._load = function(name, ...args) { return name === 'vscode' ? vscode : load.call(this, name, ...args); };
const { activate } = require('../dist/extension');
Module._load = load;

function context() {
  return { subscriptions: [], globalState: { get(_key, fallback) { return fallback; }, async update() {} } };
}
async function waitForBrain(root) {
  await waitForOnboarding(onboardingViews[onboardingViews.length - 1]);
  await fs.access(path.join(root, '.brain', 'quality_gates.md'));
}
async function waitForOnboarding(view) {
  let timer;
  try {
    await Promise.race([
      view.completed,
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Project initialization did not complete: ${view.messages.join('; ')}`)), 8000);
      })
    ]);
  } finally { clearTimeout(timer); }
}
(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ini-extension-lifecycle-'));
  const contexts = [];
  let testFailure;
  try {
    const none = context(); contexts.push(none); await activate(none);
    folders = [{ uri: { fsPath: root } }]; folderListener();
    assert(executed.includes('workbench.action.reloadWindow'), 'first added folder activates project commands');
    const empty = context(); contexts.push(empty); await activate(empty); await waitForBrain(root);
    assert(commands.has('iniBrain.autoMode'));
    folders = []; folderListener();
    assert.throws(() => commands.get('iniBrain.autoMode')(), /Workspace changed/);
    for (const subscription of empty.subscriptions) subscription.dispose();
    const a = path.join(root, 'project-a'); const b = path.join(root, 'project-b');
    await fs.mkdir(a); await fs.mkdir(b);
    folders = [{ uri: { fsPath: a } }, { uri: { fsPath: b } }]; selectedFolder = folders[1];
    const multi = context(); contexts.push(multi); await activate(multi); await waitForBrain(b);
    await assert.rejects(fs.access(path.join(a, '.brain')));
  } catch (error) {
    testFailure = error;
    throw error;
  } finally {
    for (const item of contexts) for (const subscription of item.subscriptions) subscription.dispose();
    // The quality-gates file appears before adapter deployment finishes. Disposal
    // stops timers but does not await startup work; finish those writes before rm.
    try {
      await Promise.all(onboardingViews.filter(view => view.expectsOnboarding).map(waitForOnboarding));
      assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
      await fs.rm(root, { recursive: true, force: true });
    } catch (error) {
      if (!testFailure) throw error;
      console.error('Lifecycle cleanup also failed:', error);
    }
  }
  console.log('OK extension lifecycle: empty project, first folder, changed roots and explicit multi-root selection');
})().catch(error => { console.error(error); process.exitCode = 1; });

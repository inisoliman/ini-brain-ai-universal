import { AgentGuideGenerator } from './agentGuide';
import { BrainStore, INDEX_POLICY_VERSION } from './brainStore';
import { ProjectScanner } from './projectScanner';

type RefreshResult = { scanned: boolean; reason: string };

/** Refresh only inside a resolved request; never follow an obsolete global cwd. */
export class AutoBackground {
  private static readonly registry = new Map<string, AutoBackground>();
  private refreshInFlight: Promise<RefreshResult> | null = null;
  private constructor(private readonly workspace: string) {}

  static for(workspace: string): AutoBackground {
    let instance = this.registry.get(workspace);
    if (!instance) { instance = new AutoBackground(workspace); this.registry.set(workspace, instance); }
    return instance;
  }

  ensureFresh(maxAgeMs = 24 * 60 * 60 * 1000): Promise<RefreshResult> {
    if (!this.refreshInFlight) this.refreshInFlight = this.refresh(maxAgeMs).finally(() => { this.refreshInFlight = null; });
    return this.refreshInFlight;
  }

  private async refresh(maxAgeMs: number): Promise<RefreshResult> {
    const store = new BrainStore(this.workspace);
    const metadata = await store.readMetadata();
    const scan = await new ProjectScanner(this.workspace).scan();
    // Old clients may provide incomplete metadata. Preserve their compact context.
    if (metadata && !metadata.hashes) return { scanned: false, reason: 'legacy-metadata' };
    const unchanged = metadata?.hashes && Object.keys(scan.files).length === Object.keys(metadata.hashes).length &&
      Object.values(scan.files).every(file => metadata.hashes[file.path] === file.hash);
    if (unchanged && metadata.indexPolicyVersion === INDEX_POLICY_VERSION && Date.now() - Date.parse(metadata.generatedAt) < maxAgeMs) return { scanned: false, reason: 'fresh' };
    const brain = await store.writeScan(scan);
    await new AgentGuideGenerator(this.workspace).generate(brain);
    return { scanned: true, reason: metadata ? 'files-changed' : 'missing' };
  }

  async rescan(): Promise<void> { await this.ensureFresh(0); }
  stop(): void { /* Request-scoped refresh owns no persistent filesystem watchers. */ }
}

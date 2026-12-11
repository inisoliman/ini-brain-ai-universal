# Project continuation ledger

Target: INI Brain AI Universal 3.6.0.
State: fixes implemented, full local verification passed, VSIX inspected,
and detected installed INI Brain integrations updated and probed. Check GitHub
for publication and hosted CI status; running clients still need reload/restart.
Check the release tag and GitHub Actions for current publication and hosted CI
results. Machine-specific deployment reports and configuration backups belong
outside this public repository.

## Current work

The approved 3.6.0 follow-up fixes the native 0.9.0 CLI contract and ranks file
paths, symbols and dependency evidence for tasks, including limited Arabic
concept aliases. It preserves bounded context and explicit workspace identity.
Behavior regressions cover source definitions below summaries, explicit paths,
documentation examples, Unicode, no-match guidance and small context budgets.
Native fixture indexing, real source search, schema, trace and architecture were
tested against the installed engine. `npm run verify` passed, including native
contract limits/isolation, Unicode index-policy migration and all prior suites.
The real repository index returned source search, architecture and trace through
`provider=codebase-memory-mcp` without fallback. The VSIX excludes private and
generated metadata and its packed JavaScript matches the verified build.
VS Code and Antigravity IDE report extension 3.6.0; ten existing client profiles
passed independent handshakes using their saved command, matching version and
project. These probes do not establish vendor GUI reload or runtime adoption.
ZadLoop remains a manual edit of its existing launch inside the app; exact fields
are exported locally by the connection CLI. Backups and rollout evidence are
kept outside the repository and must not be uploaded.
Real client deployment and its private backups belong outside the repository.

## Previous release evidence

Phases P1-P8 of `docs/IMPLEMENTATION_PLAN.md` are complete for the local release.
The baseline worktree was clean. Baseline 3.4.1 compile, full smoke suite and
public audit passed during the preceding review, but custom audit probes exposed
path traversal, Arabic spec collisions, privacy, stale context, graph and updater
failures. Existing passing tests must remain intact.

## Implemented evidence

- New regression suite reproduced the baseline path bypass before the fix.
- Paths: normalized protected destinations, Windows aliases, outside links,
  explicitly granted existing/new external test directories; stale-preview
  rejection, injected apply failure rollback and backup-batch restoration pass.
- Arabic: two distinct feature names and duplicate names allocate separate specs;
  existing task completion survives regeneration. Path-traversal slugs are rejected.
- Privacy/index: ignore patterns, common secret redaction, local search filtering,
  changed-file hashes, graph imports and bounded quality/context sections pass.
- Session work paths survive compaction, remain isolated by project/session and
  never grant write permission. New/empty projects initialize after selection.
- Six real stdio subprocess profiles passed, including headers/newlines, roots,
  no roots, golden instructions/prompts and Arabic project/spec paths.
- VS Code API lifecycle harness passed first-folder, empty-project, changed-root
  rejection and explicit multi-root selection. No vendor GUI compatibility claim.
- Actual sidebar HTML rendered in Chromium with a mocked VS Code message bridge:
  Arabic draft/open state survived status updates and reload; 1000px and 340px
  captures inspected, no horizontal overflow or browser errors.
- Real connection CLI handshake reports version 3.5.0 and the requested project.
- Final `npm run verify` passed: compile, full smoke suite including all new
  regressions, and public release audit. `npm run package` passed. Package contents
  were inspected for local/private/generated leaks and required new files.
  Artifact: the previous 3.5.0 VSIX in the checkout root.
  Evidence logs are local `.release-*.log` files. Regenerate the package if any
  source or bundled documentation changes.

## Maintenance limits and next checks

CI is configured for Windows and Ubuntu; verify its results for the release commit.
Do not claim every vendor GUI was exercised. ChatGPT remote-only MCP surfaces need
an authenticated remote service, not this local stdio executable. Follow
`docs/CLIENT_COMPATIBILITY.md` and run the doctor against the installed server.

Secret filtering catches common formats and explicit ignore rules; it cannot
prove arbitrary text contains no secrets. External code-intelligence engines
have their own indexing policy. Hash freshness checks scan locally per scoped
request; benchmark very large repositories before adding incremental optimization.
Filesystem checks are not a sandbox against hostile concurrent OS-level link
replacement. Spec plans retain scaffold sections requiring agent/human design;
the generated tasks now derive from concrete checkbox requirements.

For future work, prioritize real-app acceptance on installed vendor versions and
large-project performance measurement. Preserve the completed behavior tests.
Arabic copy/paste continuation: `docs/CONTINUE_AR.md`.

## Resume prompt

Continue INI Brain AI Universal using AGENTS.md, docs/IMPLEMENTATION_PLAN.md and
docs/PROJECT_STATUS.md. Verify the current project with ini_brain_status and pass
workspace explicitly on every MCP call when roots are unavailable. Load the
auto-brief and focused context. Resume the first incomplete phase, implement and
test it, then update this ledger with evidence. Preserve per-request project
identity, session-scoped last work locations and approved external test roots.
Never infer write permission from a remembered path. Finish the prescribed
verification and package checks before claiming completion. Publish or modify
real client profiles only when the current user request authorizes it. Never
claim untested vendor compatibility.

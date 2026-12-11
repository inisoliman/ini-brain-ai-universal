# MCP connections and project continuity

Version: 3.5.0

## Find the exact executable and server

From the installed package or built checkout:

```powershell
node dist/mcp/connection.js
node dist/mcp/connection.js --check --workspace "C:/path/to/project"
```

This exports absolute Node/server paths and native Codex TOML, OpenCode JSON,
generic JSON and ZadLoop plugin fields. `--check` launches that exact server,
performs a real initialize/status exchange and verifies project identity and
version without initializing or modifying the project. It never edits profiles.
VSIX installations include `dist/mcp/connection.js` beside the packaged server.

OpenCode releases use either a direct `mcp` map or a nested `mcp.servers` map.
The export includes both variants; retain the structure used by the installed
version. Nested entries omit the older `enabled` option. The installer updates
an existing nested map without creating a duplicate direct entry.

The existing installer preserves client options, backs up changed files and
refuses unsupported/malformed configuration. Update manually configured server
paths after installing a new VSIX; a VSIX cannot update another app's profile.

## Compatibility boundary

| Client | Connection | Evidence and limits |
| --- | --- | --- |
| Codex | stdio, TOML, shared AGENTS.md and native skills | Config preservation and roots/no-roots protocol regressions |
| Claude Desktop / Claude Code | stdio MCP; Claude Code native skills | JSON export/installer and header-framed protocol regressions |
| OpenCode | native `mcp` map and command array, native SKILL.md | Native config/skills and protocol regressions |
| Cline / Kilo / Roo / Cursor / Gemini | supported installers/adapters | Isolated config fixtures; verify actual host version with doctor |
| Antigravity | generic stdio where provided; `.agents/skills/<name>/SKILL.md` | Generic transport and native skill layout verified; no guessed global profile edit |
| ZadLoop | manual dsh-mcp-client command/args, toolCallTimeoutMs | No-roots regression; per-call workspace required; doctor available |
| ChatGPT with a local tool runtime | connect through that runtime's supported MCP configuration | Depends on the particular surface and its tools |
| ChatGPT remote-only connectors | authenticated remote MCP service required | This local stdio package is not a remote service |
| Other agents | stdio JSON-RPC, instructions and prompts | Both newline and Content-Length transports covered |

Protocol fixtures simulate client handshakes. They do not establish that every
version of every vendor app has been exercised end to end. Hosts decide whether
models see server instructions and follow them. Use the `ini-brain-start` MCP
prompt or the explicit fallback below when a host ignores startup instructions.

Native skill layout reference: [Antigravity skills](https://antigravity.google/docs/skills).
Transport/product boundary reference: [OpenAI MCP documentation](https://developers.openai.com/codex/mcp).
The Antigravity adapter retains existing legacy flat files and user-edited managed
skills. Detected client adapters receive the shared startup skill on brain setup.

## New and empty projects

Status is diagnostic and never writes files. Select a safe existing project via
an explicit `workspace`, or one root advertised by the client. `auto_brief` then
initializes `.brain`, `AGENTS.md` and workflow/skill mirrors, including empty
projects. It does not generate application code. Unknown app cwd, home, ambiguous
roots and stale roots replies never silently select a project.

Without roots, pass `workspace` on **every** tool call. A new conversation cannot
be identified from a server's process-global last directory. Known-project hints
are suggestions only. Reverify status after project switches.

## External tests and resume

Keep `workspace` set to the original project when tests run outside it. Save the
existing absolute test directory and purpose with `ini_brain_work_location_save`
and a stable `sessionId`. Retrieve it using `ini_brain_work_location_get` with the
same project and session. The memory reports deleted directories instead of
recreating them, and never grants write access. New chats may intentionally resume
the same session identifier after verifying the original project.

Auto Mode permits explicitly approved external directories for the current apply
operation, checks canonical paths and shows the proposed files. Stored locations
never bypass approval or protective checks.

## Context privacy

The scanner reads `.gitignore` and `.brainignore` at each directory. Add private
files or directories there; common environment/credential/key filenames are
always excluded. Text summaries and local search redact common credential fields.
This is conservative filtering, not a guarantee of detecting every arbitrary
secret format. Review provider-bound content for sensitive projects. External
code-intelligence engines also have their own indexing/storage policy.

## Portable fallback prompt

```text
Use INI Brain for the current conversation's project. Verify ini_brain_status
with workspace=<current project>; then call ini_brain_auto_brief and
ini_brain_get_context for my task. Pass workspace on every call without roots.
Initialize a safe empty project through auto_brief. Preserve AGENTS.md and user
files. Keep project identity unchanged during external tests; use a sessionId to
save/resume the test directory. A remembered directory grants no permissions.
Follow project instructions, verify actual code, run checks and update the task
ledger and durable memory. Never adopt another conversation's last project.
```

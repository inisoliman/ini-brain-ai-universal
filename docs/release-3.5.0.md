# INI Brain 3.5.0

This release addresses the reliability audit and project/session continuity.

- Canonical path validation blocks normalized Git/brain paths, Windows path
  aliases and links escaping the permitted directory. Auto Mode external test
  paths remain available through an explicit grant for the current operation.
- Unicode specification slugs support Arabic, allocate distinct directories on
  collisions and preserve existing plans/tasks/clarifications on repeated calls.
- Work locations are durable project/session memories; retrieving one never
  redirects project identity or grants filesystem permissions.
- A safe explicit or single client-advertised empty project initializes through
  auto-brief. Diagnostic status still performs no project writes.
- Hash comparisons refresh changed indexes inside scoped requests, without a
  persistent loop tied to an earlier chat. Ignore files and common secret
  redaction apply to indexing and local context/search.
- Lite Graph resolves imports through the same dependency resolver as the project
  index. Context budgets reserve space for rules and rank files for the task.
- Auto Mode preflights all changes, detects edits after preview, backs up a batch
  and attempts rollback if application fails.
- Upstream application downloads at the verified commit and does not advance
  state after download failure. Incomplete checks fail visibly. Optional periodic
  checks notify about updates and retain explicit approval for applying them.
- Sidebar updates preserve composer state and support Arabic direction. Token
  dashboards explicitly distinguish recorded estimates from actual client usage.
- `ini-brain-start` is available as an MCP prompt as well as server instructions.
  The connection CLI exports exact paths/configs and checks a real stdio handshake.
- Regression suites cover the audit bugs and multiple protocol profiles. CI runs
  validation on Windows and Linux; actual vendor-app behavior remains subject to
  host support. See [client compatibility](CLIENT_COMPATIBILITY.md).

Maintenance: [implementation plan](IMPLEMENTATION_PLAN.md),
[continuation ledger](PROJECT_STATUS.md). Run `npm run verify` and `npm run package`
before distributing updates.

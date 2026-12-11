# Reliability and interoperability release — 3.5.0

Approved scope: the December 2026 audit and the user's requirements for Arabic,
project discovery, safe external test directories, continuity and MCP clients.

## Constitution

- Project identity belongs to the current request, never a process-global last path.
- Remembered working directories are hints scoped to a project and a session.
- External test locations remain usable through explicit scoped grants; remembering
  a location never grants permission to write there.
- Protect Git/brain internals after normalization and filesystem link resolution.
- Keep core independent of VS Code, providers optional, and existing integrations.
- Never report compatibility, savings or successful updates without evidence.
- Preserve user instructions and require explicit action for generated code writes.

## Acceptance criteria and work order

- [x] P1 Path containment, Windows/link protections and scoped work-location memory.
- [x] P2 Unicode specifications, safe slugs and preservation of existing documents.
- [x] P3 Shared privacy exclusions, fresh indexing, relevant budgeted context.
- [x] P4 Correct Lite Graph imports/impact and deterministic regression coverage.
- [x] P5 Honest pinned upstream updates, periodic checks and estimated savings UI.
- [x] P6 Stable sidebar state and safe transactional Auto Mode application.
- [x] P7 Empty/new-project initialization, request isolation, MCP connection doctor,
  golden protocol and truthful client compatibility documentation.
- [x] P8 CI, version 3.5.0, release notes, complete verification and VSIX inspection.

## Clarifications resolved

External experiments must not change the selected project. Save their location with
an explicit session identifier and purpose; show it on resume after project
verification. A fresh chat without roots must provide its project, not silently
adopt the last project of another chat. A remembered location can be missing;
report that fact rather than recreating it or changing projects.

Clients with stdio MCP can use the local server. ChatGPT surfaces that support only
remote MCP cannot launch a local stdio executable; document the limitation rather
than claim a native connection. Do not expose an unauthenticated network bridge.

## Validation

Add failing reproductions before fixes. Run focused regressions during each phase,
then compile, smoke:all, audit:public and package before delivery. Check package
contents for generated/private artifacts. Test protocol interoperability using real
stdio subprocesses; distinguish this from an end-to-end run of each vendor app.

## Maintenance and continuation

Read `docs/PROJECT_STATUS.md` first in every continuation. Update its completed
steps, concrete evidence, remaining limitations and next action after each phase.
Use `npm run verify` for the repeatable local maintenance gate; CI runs the same
checks on pushes and pull requests. No autonomous production writes or publishing.

For future feature requests: specify acceptance criteria, reproduce the issue,
make the smallest compatible fix, add regression coverage and update the ledger.

# Auto-Update

## What It Does
Checks the curated upstream list at the configured interval while VS Code is
running, when enabled. Incomplete checks are reported as failures. Downloads are
pinned to the checked commit and a failed download does not advance applied state.

## Sources
- ponytail
- caveman
- claude-token-efficient
- spec-kit
- superpowers
- graphify
- token-optimizer
- gstack
- codebase-memory-mcp
- delegate-skills

Checks notify only. Applying updates always requires an explicit action, including
when `requireApproval` was changed in older settings.

## Settings
- `iniBrain.autoUpdate.enabled` (default: false)
- `iniBrain.autoUpdate.intervalHours` (default: 168)
- `iniBrain.autoUpdate.requireApproval` (default: true)

## Commands
- `INI Brain: Check Upstream Updates`
- `INI Brain: Configure Auto-Update`

No API key required for public GitHub API checks.

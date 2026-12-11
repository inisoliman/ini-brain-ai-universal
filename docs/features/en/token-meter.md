# Token Meter

## What It Does
Estimates token counts and savings using a local heuristic.

## Commands
- `INI Brain: Show Token Savings Dashboard`
- `INI Brain: Measure Current File Tokens`
- `ini_brain_measure_tokens`
- `ini_brain_savings_status`

## Storage
Savings history is stored in `.brain/savings-stats.json`.

`ini_brain_record_comparison` explicitly records an estimate from supplied baseline
and optimized texts. Counts use a heuristic, not provider billing. No model price
is assumed: provide current `costPer1K` for a cost estimate. The dashboard does not
automatically observe Codex, Claude or other clients' actual token usage.

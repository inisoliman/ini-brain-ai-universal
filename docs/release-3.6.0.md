# INI Brain 3.6.0

This release fixes native Code Intelligence calls and improves how agents locate
the files relevant to a change.

- Focused context ranks file paths, exported symbols, classes and functions,
  including definitions below a file's short summary. CamelCase identifiers and
  Unicode words are searchable; exact file paths have priority.
- A small explicit vocabulary connects common Arabic programming requests such
  as login, password, settings and database to English code terms. This is a
  limited dictionary, not general translation or semantic AI search.
- Common request words no longer create relevance by themselves. No matching
  evidence returns guidance; arbitrary files no longer fill the result list.
- Strong matches can include bounded direct dependencies and dependents. Each
  result explains its symbol, path, summary or dependency evidence.
- Context preserves its character budget, secret redaction and rule sections.
  The scanner supports Unicode identifiers; existing hashed indexes refresh for
  the new extraction policy. Extraction remains lightweight, not a full parser.
- The optional `codebase-memory-mcp` adapter uses the native 0.9.0 CLI arguments,
  structured stdin, canonical project-path binding and native result shapes.
  Explicit indexing is required before advanced reads. The response's `provider`
  identifies the actual engine, and native failures retain their fallback reason.
- Unsupported native destination traces or explicit changed-file lists use the
  existing Lite Graph fallback rather than silently ignoring the user's inputs.
- ZadLoop documentation and generated instructions now agree on editing its
  existing launch inside the app. Export exact fields with the connection CLI;
  a VSIX update does not change an independently configured launch.

Recommended agent flow: status, auto-brief, focused context, targeted search when
needed, inspect selected code, then explain/impact around the change. Model
compliance still depends on the host. Local refresh checks and Lite Graph literal
search can scan eligible files; this release does not claim incremental disk I/O.

Run `npm run verify` and `npm run package` before distributing the VSIX. Tests
cover retrieval behavior, native CLI contracts, project isolation and fallback.
Installed client configurations require reload/restart to replace running servers;
protocol verification is distinct from testing every vendor GUI.

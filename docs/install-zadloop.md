# ZadLoop integration

Version: 3.6.0

ZadLoop manages MCP launches in its app. Update the existing INI Brain launch
there rather than adding a second entry to a harness YAML profile. Automatic
profile installation is unsupported because the app owns the active settings.

## Steps

1. Open the MCP launch settings in ZadLoop and choose **Edit launch** for the
   existing **INI Brain** entry. Record its previous command and working directory
   for rollback; keep unrelated launches unchanged.
2. Set **Command** to the absolute Node executable followed by the absolute server
   script, quoting each path that contains spaces. For example:

   ```text
   "C:/Program Files/nodejs/node.exe" "C:/path/to/ini-brain-ai-universal/dist/mcp/server.js"
   ```

3. Set **Working directory** to that installed package's directory, such as
   `C:/path/to/ini-brain-ai-universal`. Export the exact paths using
   `node dist/mcp/connection.js` from the built package. Installing a VSIX does
   not update an independent ZadLoop launch; replace old version paths explicitly.
4. Save the launch. If saving stops or disables it, enable it again. Do not add a
   duplicate launch or edit `cordis.patch.yml` behind the running app.
5. Keep the project's `workspace` explicit on every tool call; the package working
   directory is not the conversation's project. Do not globally pin
   `INI_BRAIN_WORKSPACE` to the app or to an unrelated project.
6. Check the configured script from the checkout:

```powershell
node scripts/doctor-zadloop.cjs --server "C:/path/to/ini-brain-ai-universal/dist/mcp/server.js" --workspace "C:/path/to/your-project" --expect-version 3.6.0
```

Expected: `Result: OK` and exit code 0. This checks the server and project
selection independently; also check the launch's connected status inside ZadLoop.

## Workspace on every call

The observed ZadLoop handshake identifies itself as `dsh-mcp-client` with `capabilities: {}` and sends no project roots. Every tool call on this host must therefore pass an explicit `workspace` (the conversation project's absolute path), including status, context and memory. Never reuse project A's workspace in project B; repeat status after switching projects. Unsafe/unresolved project calls fail closed.

## Evidence

The installed `@deepseek-ai/dsh-mcp-client` documentation lists `serverName`,
`transport`, `command`, `args`, `env`, `cwd`, and `toolCallTimeoutMs`;
`startupTimeoutMs` is not documented. The app's launch editor exposes the command
and working directory. MCP prompts are not supported by all host versions; use
the server instructions or the fallback in [client compatibility](CLIENT_COMPATIBILITY.md).
Shared root `AGENTS.md` remains the baseline; no ZadLoop-specific skills folder
is assumed. Protocol tests do not establish an end-to-end vendor GUI test.

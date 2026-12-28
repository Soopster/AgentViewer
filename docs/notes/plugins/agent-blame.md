# Agent blame

## Agent blame language server (`bin/agent-viewer-lsp.mjs`, `plugins/agent-blame`)

`agent-viewer lsp` is a dependency-free stdio language server. Editors spawn it directly, so it is plain Node.
It answers hovers (session, model, prompt, the file's cost, and the `agent-viewer session read` command) and code
lenses (one per run of agent-written lines) from a running daemon's `/api/provenance/blame` and `/api/line-cost`.
It computes nothing itself.

**VS Code, Cursor and Windsurf get it through an extension** (`editors/vscode-agent-blame/`), plain JS with no
dependencies and its own minimal LSP client, so the server stays the single implementation.
`agent-viewer lsp install <code|cursor|windsurf|vsix>` (`bin/agent-viewer-lsp-install.mjs`) packs the .vsix by
hand (a store-only zip plus manifest, so no packaging tool) and installs it with the editor's own CLI. The .vsix
records this copy's `node` and server script (`server.json`), so the editor runs the version it was installed
from; if that path is gone it falls back to `agent-viewer` on PATH, then npx. A server that keeps dying is
retried three times and then left alone until the restart command or a settings change: respawning per hover
would spawn a process per mouse move. Hover markdown is untrusted (`isTrusted = false`): it holds prompt text.

- **The daemon is found** from `--url`, then `AGENT_VIEWER_URL` / `AGENT_VIEWER_ATTACH`, then the daemon records,
  then port 3000. Only a listener whose `/api/version` names `agent-viewer` counts. If nothing answers, the editor
  is told once (`window/showMessage`) and every answer is empty. It never errors per keystroke.
- **Blame is cached per file for 10s and dropped on save.** It is read from disk, so unsaved edits shift lines
  until the file is saved.
- Prompt excerpts drop harness markup (`<local-command-stdout>`). The plugin is the per-editor setup guide
  (`lib/agentBlame/setups.ts`). VS Code-family editors need an extension, which is not shipped, and the guide says so.

`npm run agentblame:smoke`: the real launcher against a stand-in daemon (three mutations verified), and the
extension against a stand-in `vscode` module and the real server (`vscodeAgentBlameSmoke.mjs`, nine mutations).
The .vsix was installed by real VS Code into a scratch extensions directory; hovers inside a running VS Code were not checked. It was also
checked live against the dev server, and was not tried inside a real editor.

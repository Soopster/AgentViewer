# Open in IDE

## Open in IDE (`lib/ide/`, `lib/plugins/openInIde.ts`, `plugins/open-in-ide`)

Files open in the person's own editor (VS Code, Cursor, Windsurf, Zed, JetBrains, Sublime, or a GUI `$VISUAL`/`$EDITOR`) at the line.
The palette's "Open files in…" picks the editor, and the choice is saved as `ide` in tui.json, so the TUI and the web agree on it.

- **Every place that opens a file asks `routeFileOpen` first.** The plugin installs that route from its application module, and with
  the plugin off nothing changes. In the TUI the one entry point is `openEditorAt` (`app/slices/pluginSessionFor.ts`), and the `open-file`
  service, transcript links, Engineering `o`, Files ⇧E, changed files and Second Opinion all reach it. On the web, `OpenFileButton` (↗ on
  Read/Edit/Write/MultiEdit/file-change cards) and markdown file links (`file://…#L12`, or `src/a.ts:12` resolved against the session cwd)
  are drawn only while a route exists, so a dead link is never shown.
- **The TUI keeps its built-in editor until a person chooses another**; the web, which has none, uses the first editor it finds.
  A failed launch says why, and in the TUI it falls back to the built-in editor.
- **Argv only, never a shell string** (`lib/ide/launch.ts`). Detection stats PATH and the macOS app bundles' CLIs without spawning anything.
  A VS Code-family editor is also given the file's checkout (the nearest `.git`), so the file opens in that repository's window.
- **A terminal `$EDITOR` is refused**: a detached child has no terminal. Use the built-in editor (⌃G still edits the prompt in `$EDITOR`).
- **`POST /api/ide` `open` refuses any caller that is not a page served to this machine.** It needs a local `Origin` (a browser always
  sends one on a POST) as well as local trust, because a paired phone must not open windows on the desktop.

`npm run ide:smoke` covers argv per editor, validation, a real detached launch, both renderers' routes, the fallback and the origin guard
in `ideLaunchSmoke.ts`, and runs a real App click in `ideOpenSmoke.tsx`. Mutation-checked: dropping `-g`, dropping `+N`, dropping the
origin guard, dropping the fallback, and removing the TUI hook. Checked live: VS Code on macOS opened the repo window at the line. Not
verified: the web ↗ button in a real browser.

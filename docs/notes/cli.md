# Launcher and attach

`bin/brumby.mjs` is the published `bunx @soopster/brumby` entrypoint — it dispatches to OpenTUI (default), or `web` (Next.js). Adding flags or modes belongs here. `--attach <url|port>` connects the OpenTUI app to a running `brumby web` daemon (version handshake: `GET /api/version` + `lib/daemonProtocol.ts`; the client reports a mismatch and never restarts the daemon) instead of running the backend in-process (env `BRUMBY_ATTACH`, transport in `lib/tui/remote.ts`): turns run server-side, survive TUI restarts, and share the running-turn registry with the web UI. Git-based features (worktree tasks, checkpoints) stay local — attach assumes the daemon shares the machine/mounts. `brumby pair` mints a pairing code against a running daemon and prints a terminal QR (the headless path to adding a phone); `--host <address>` sets the web bind address explicitly instead of inferring it from whether remote access happens to be enabled.

**The launcher runs on Bun, and so does everything it starts** (`runScript`). Started by Node, as a hook or an MCP entry written by an earlier
version does (`node …/bin/brumby.mjs`), it hands the whole process over to Bun first, before it reads or removes any variable, so
the Bun process sees what the caller set. Keep `bin/brumby.mjs` and what it imports loadable by Node for that reason: no
`bun:` import and no TypeScript there. `brumby agent setup` replaces an old `node …` session hook instead of adding a second one.
**Publish with `npm pack`/`npm publish`**: `bun pm pack` leaves out files under a dot folder even where `files` in `package.json` names
them, 17 of them, among them the coordinator skill.

The package is `@soopster/brumby`; the command it installs is `brumby`. The plain `brumby` on npm is somebody else's project, so anything that says `npx` needs the scope.

## Preparing the terminal app

The launcher starts a bundle built from this checkout and builds one first when a source file has changed (~15s, `Preparing Brumby…`).

- **If a file changes during the build, the launcher starts the bundle prepared before it and says so**; the next launch builds again. It used to
  build again at once, silently: while something kept editing the checkout it never got past "Preparing Brumby…". Only a first launch, with no
  earlier bundle, builds twice.
- `BRUMBY_TUI_BUNDLE=0 bun run tui` runs the source instead. Half-built folders of a builder that is gone are removed (`pruneBundles`).

`brumby chat [--provider <name>] [--instance <id>] [--session <id>]` uses the same TUI bundle and attach handling. In a checkout, `npm run chat` and `bun run chat` use the same AOT-first bundle as the full TUI. Use `npm run chat:dev` or `brumby chat --source` to skip bundle preparation. Without `--provider`, chat opens a provider and account picker. Pass options with `npm run chat -- --provider codex`. The main entry branches before starting the full workspace and transcript worker. See `tui-terminal.md` for controls and scrollback behavior.

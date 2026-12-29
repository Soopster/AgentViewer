# Launcher and attach

`bin/brumby.mjs` is the published `npx @soopster/brumby` entrypoint — it dispatches to OpenTUI (default), `web` (Next.js), or `--legacy` (Ink). Adding flags or modes belongs here. `--attach <url|port>` connects the OpenTUI app to a running `brumby web` daemon (version handshake: `GET /api/version` + `lib/daemonProtocol.ts`; the client reports a mismatch and never restarts the daemon) instead of running the backend in-process (env `BRUMBY_ATTACH`, transport in `lib/tui/remote.ts`): turns run server-side, survive TUI restarts, and share the running-turn registry with the web UI. Git-based features (worktree tasks, checkpoints) stay local — attach assumes the daemon shares the machine/mounts. `brumby pair` mints a pairing code against a running daemon and prints a terminal QR (the headless path to adding a phone); `--host <address>` sets the web bind address explicitly instead of inferring it from whether remote access happens to be enabled.

The package is `@soopster/brumby`; the command it installs is `brumby`. The plain `brumby` on npm is somebody else's project, so anything that says `npx` needs the scope.

## Preparing the terminal app

The launcher starts a bundle built from this checkout and builds one first when a source file has changed (~15s, `Preparing Brumby…`).

- **If a file changes during the build, the launcher starts the bundle prepared before it and says so**; the next launch builds again. It used to
  build again at once, silently: while something kept editing the checkout it never got past "Preparing Brumby…". Only a first launch, with no
  earlier bundle, builds twice.
- `BRUMBY_TUI_BUNDLE=0 npm run tui` runs the source instead. Half-built folders of a builder that is gone are removed (`pruneBundles`).

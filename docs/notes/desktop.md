# Desktop app

`src-tauri/` is a small Tauri shell. It starts the packaged web server and shows it in a web view. The processes that server starts from its own files run on the system's Bun (1.5 or newer). Build with `bun run desktop:build`, or `bun run desktop:build -- --bundles app` for the app without a disk image.

- **One compiled program, two jobs.** `bin/brumby-desktop.ts` is the terminal app, or the AHP host when its first argument is `ahp`. Most of a compiled program is Bun itself (139 MB), so two programs carried that twice. `scripts/buildDesktopBinary.ts` compiles it with code splitting, because otherwise each worker carries its own copy of shared code, and starts every worker once before it is accepted.
- **No path of the build machine may matter in that program.** The published terminal bundle (`scripts/buildTuiBundle.ts`) writes such paths on purpose; the desktop build uses only its `portablePlugin`. A file found through `import.meta.url` does not exist inside the program. The syntax parsers are read from `tui/tree-sitter-assets` in the server's folder, and `prepareDesktopResources.mjs` copies all of them there: Next includes only the seven the code graph uses. Missing parsers show no error, only uncoloured code, so the build has the finished program colour two languages.
- **The server does not run inside the app.** It keeps `.brumby-data` in its working folder, so inside the app the data went with each update and broke the signature. `server_folder` in `lib.rs` makes `server/` in the user's application data, with links to the app's files, made again at each launch. `BRUMBY_WEB_ROOT` tells the server that folder. Windows still runs inside the app, because links need a privilege there.
- **The web server has no Bun of its own.** `buildDesktopWeb` (`scripts/buildWebProgram.ts`) compiles it into `brumby-web.aot`, which only the very Bun that built it accepts. `lib.rs` has the terminal app's program run it, through `BUN_BE_BUN=1`. The server's first act is to remove that variable: `claude` and other compiled Bun programs it starts would take it for themselves and be a plain Bun. There is no `server.js` to fall back to, so a build that cannot make the program fails.
- **`lib.rs` repeats the allocator settings of `lib/tuiAllocatorEnv.mjs`**; `scripts/tuiWorkerEntrypointsSmoke.ts` fails when they differ. The engine's are in `brumby-web.json`.
- **Claude Code is not in the app** (324MB). `BRUMBY_INSTALLED_CLAUDE` has the SDK use the one on PATH. Without it the app works only while it is inside this checkout, where the SDK finds `node_modules` further up: **test a copy from another folder**.
- **The AHP host starts with its first client**, through `BRUMBY_AHP_ON_DEMAND` (`lib/ahpSidecar.ts`).
- **`capture.m` uses `@available`**, which needs clang's own runtime library. `build.rs` links it; without it an optimised build fails with `___isPlatformVersionAtLeast`.
- **An app opened from inside `~/Documents` hangs on a blank page** until macOS's question about that folder is answered, because its own files are there. Test a copy from somewhere else. The server renames itself `next-server`, so look for it by port, not by `server.js`.

## Size

557MB, from 1127MB. `scripts/desktopResources.ts` does most of it, and each part has a reader that must keep up with it:

| What | Saved | Read by |
|---|---|---|
| Copilot's runtime compressed, each large file as `.zst` | 184MB | `lib/packedPackage.ts` unpacks it into `.brumby-data/unpacked/` for the first Copilot session after an update |
| Grammars compressed (126MB to 9MB) | 117MB | OpenTUI's parser worker, changed by `portablePlugin`; `lib/codeGraph/parse.ts` |
| Web server without Bun, and without the source of its functions | 96MB | `lib.rs` |
| `.nft.json`, and server code that only the program needs | 86MB | Helpers read what their own files name. Next reads each `*manifest.js` from disk |
| `.next/node_modules` copies replaced by files that pass on the package | 37MB | the server and its helpers |
| `sharp`, for Next's picture route | 18MB | nothing |

- Copilot's runtime cannot be left out: the SDK accepts one protocol version, and an installed CLI one release behind was refused.
- Most of what is left: Bun 139MB, the web server 137MB, Copilot 76MB, the terminal app 49MB, the TypeScript server 29MB, the page's files 26MB.
- Tried: one program for both servers is 495MB, because AOT then covers the terminal app too.

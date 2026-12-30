# AGENTS.md

> _"Ship with care, read before you write, and leave the codebase better than you found it. Every small, well-made change compounds."_
>
> _"Simplicity is the soul of efficiency — the best code is the code you didn't have to write."_
>
> _"Slow is smooth, and smooth is fast. Understand the problem before you reach for the keyboard."_
>
> _"Name things so the next reader needs no comment; the clearest code explains itself."_
>
> _"Delete more than you add. Dead code is a debt the next reader pays in confusion."_
>
> _"Make it work, make it right, make it fast — and never skip the middle step."_
>
> _"Leave a trail the next reader can follow; today's obvious choice is tomorrow's mystery."_
>
> _"Match the code around you; consistency is a kindness that outlives cleverness."_
>
> _"Test the seams, not the center; bugs hide where two certainties meet."_
>
> _"Fix the cause, not the symptom; a patched crack still runs to the foundation."_

Guidance for every coding agent in this repository. `CLAUDE.md` only imports this file: change this one.

## Commands

```bash
bun install                    # install dependencies (Bun 1.5 or later runs everything here)
bun run dev                    # Next.js dev server (http://localhost:3000)
bun run build                  # production Next.js build
bun run start                  # serve production build
bun run tui                    # primary OpenTUI terminal app (requires Bun on PATH)
bun run tui:dev                # OpenTUI with --watch
bun run tui:check              # type-check OpenTUI surface (`bun check` with tsconfig.opentui.json)
bun run tui:navperf            # session-navigation latency against your real local sessions
bun run tui:inputperf          # per-keystroke render cost for each navigation surface
bun run tui:streamperf         # CPU and render cost while a turn streams (reply, subagent, tool input)
bun fmt                        # format the code (settings in bunfig.toml, exclusions in .prettierignore); --check to only look
```

Three lockfiles coexist: `bun.lock` (the one used here and in CI), `package-lock.json` and `pnpm-lock.yaml` (for people who install with those). `pnpm-workspace.yaml` holds pnpm's policy and overrides — this is **not** a workspace/monorepo. **After changing any dependency run `bun run lockfiles:sync`**: npm resolves and the other two take its versions over, so all three hold the same packages. `bun run lockfiles` checks that, and CI runs it. All three refuse a release under 7 days old (`.npmrc`, `bunfig.toml`, `pnpm-workspace.yaml`); keep those the same, since a different rule is what made them drift.

## Verify a change

```bash
bun run verify                 # after every change: types, lint, unused code and format at once, then the smokes your change reaches, nearest first (seconds)
bun run smokes <text>          # only the smokes with that in their path, while you work on one area
bun run smokes                 # every quick smoke (minutes): only for a change that touches everything, such as a dependency or the runner
bun run smokes:slow            # the long ones
bun run smokes:browser         # the web app in Chrome, on the last `bun run build`
bun run break <file>           # makes small mistakes in copies of a file and lists those no test notices
```

- **Do not run whole bundles after an ordinary change**: `verify` is enough, and CI runs both on every push. Look at CI after pushing.
- A failure prints its output and the command that runs only that one again. `--since main` looks at a whole branch; `--list` only names them.
- **A test here is a smoke**: a `*Smoke.ts`, `.tsx` or `.mjs` file that throws when something is wrong. Write one with every fix, and see it fail without the fix. The runner finds it by its name; nothing has to be registered.
- One that takes over 10 seconds, or needs a login, a browser or your own sessions, goes in `scripts/smokes.json`, with the reason. `docs/notes/testing.md` has the rest, and the suites for those: `adapters:smoke` (every provider's reads on your real sessions), `tui:smoke` (real CLIs), `regression`.
- A lint error for a promise nobody awaits: show its failure, or write `void` when it handles its own. A file started by path rather than imported needs an entry in `knip.jsonc`.
- What only a build shows (a file missing from it, a compiled function) needs `bun run build` and `bun run start`.

`bin/brumby.mjs` is the published `bunx @soopster/brumby` entrypoint; new flags and modes belong there.

## Feature notes: read the one for your area first

This file holds only what applies everywhere. The design notes, with the traps already hit and the smoke that pins each one, are in `docs/notes/`. **Before changing an area below, read its note**; many of the defects described there still render as plausible output, so neither a typecheck nor a screenshot shows them. To find a note by symbol or file name: `grep -rl "<name>" docs/notes`. In a long note, grep the headings and read the part you need.

| Working on | Read (`docs/notes/`) |
|---|---|
| **Where to start** on a common change: tool card, provider, plugin, theme, palette entry, API action, keybinding, SDK message | `recipes.md` |
| **Tests**: writing a smoke, the bundles, what CI runs | `testing.md` |
| **Finding code**: what each large file holds; how the TUI root is split and what breaks when code moves | `code-map.md` |
| Launcher flags, `--attach`, pairing from a terminal, web bind address | `cli.md` |
| Session search and its SQLite index | `search-index.md` |
| Adapters, runtimes, mappers, raw frames, starting or stopping child processes | `providers.md` |
| Claude: warm pool, model list, permission asks, shell file diffs, policy diagnostics | `provider-claude.md` |
| Codex: thread reads and resumes, listing, sub-agents, approvals | `provider-codex.md` |
| OpenCode 1.x and 2.x | `provider-opencode.md` |
| Copilot reads | `provider-copilot.md` |
| ACP agents; a second account or instance of a provider | `provider-acp.md` |
| Web app: polling, event streams, timeline, web server CPU and memory, streaming markdown, browser preview | `web.md` |
| **Any plugin's data, workers or lists**: what runs outside the app and how to add to it, web and terminal | `plugin-architecture.md` |
| Themes and contrast | `theming.md` |
| Transcript views, View Studio, sidebar rules, composer strip and plugin strip items | `views.md` |
| Spaces and workspaces (`spaces.json`) | `spaces.md` |
| TUI rendering, syntax colours and grammars, the test renderer, repaint flags, slots and stores | `tui-rendering.md` |
| TUI speed: root renders, cells, streaming, browsing, animation, measuring | `tui-performance.md` |
| TUI memory, workers, the bundle, kept transcripts | `tui-memory.md` |
| Composer, live turn and hand-over to saved rows, slash commands, `@` ranking, stash, queues, git indicator | `tui-composer.md` |
| Key hints, chord help, mouse, clickable links | `tui-input.md` |
| Project editor, language servers | `tui-editor.md` |
| Windows, layouts, tabs, drag, popovers as windows, modal layers | `tui-windows.md` |
| SCROLLBACK view, sub-agent roster, tool cards, turn overview, opening a card's file | `tui-transcript.md` |
| Processes, shells, terminal scripting, user keys, daily summary, `brumby session` | `tui-terminal.md` |
| Coordinator: teams, mail, `coord_*` tools and CLI, daemon, long runs | `coordinator.md` |
| Git review, checkpoints history, asking about code | `git.md` |
| GitHub plugin, PR links, watches, guides, session inbox | `github.md` |
| Pairing, scopes, `proxy.ts`, other machines | `remote-access.md` |
| Phone app (`mobile/`, Nitro UI) | `mobile.md` |
| Desktop app (`src-tauri/`), what it bundles and how it starts the server | `desktop.md` |
| A feature plugin | `plugins/<id>.md`: `agent-blame`, `analytics`, `beads`, `chestertons-fence`, `chief-of-staff`, `code-graph`, `compound-engineering`, `comprehension`, `corrections`, `desk`, `feature-guide`, `focus-mode`, `goals`, `line-cost`, `matt-skills`, `multiplayer`, `open-in-ide`, `panels`, `project-memory`, `projects`, `pstack`, `schedules`, `second-opinion`, `skill-picker`, `spec-kit` |

**Keep it this way**: write a new finding in the note for its area, never here. Add a line here only for a rule that applies across areas, or for a new note. This file is sent with every session.

## Architecture

One UI, in a browser (Next.js 16, React 19) and in a terminal (OpenTUI under Bun), over five agent runtimes: **Claude** (`@anthropic-ai/claude-agent-sdk`), **Codex** (app-server), **OpenCode**, **GitHub Copilot** and **Pi**, plus any agent that speaks ACP.

- **Reads** go `lib/sessionReads.ts` → `lib/adapters/registry.ts` → one stateless adapter per provider. **Turns** go `lib/sessionBackend.ts` → `lib/extensions/providers/<id>/runtime.ts`. Mappers (`lib/<provider>Mapper.ts`) turn provider events into `SessionMessage` (`lib/types.ts`), and `lib/threading.ts` groups those into the blocks both UIs draw.
- **Web**: routes in `app/api/`, page in `app/page.tsx`, timeline in `components/MessageView.tsx`, cards in `components/MessageItem.tsx`.
- **Terminal**: `tui/opentui/`, with heavy work in `*Worker.ts` behind a `*WorkerClient.ts`. It reads through `lib/tui/service.ts` and formats cards with `tui/format.ts`. A change in `lib/` reaches web and terminal alike.
- **Plugins**: features live in `plugins/<id>/` behind a manifest and lazy loaders; see the `brumby-plugins` skill.
- **Local state** is in `.brumby-data/` (gitignored). Never commit it, and do not expect it on first run. Files there that hold credentials are written 0600 by temp-and-rename.

## Rules that apply everywhere

Reading files
- Search for the symbol first and read a 100-200 line window. Files over 1,000 lines include `components/MessageItem.tsx`, `components/MessageView.tsx`, `components/SessionList.tsx`, `plugins/editor/tui/EditorPopover.tsx`, `plugins/git/{tui,web}/GitPopover.tsx`, `lib/agentCoordination.ts`, `lib/sessionPersistence.ts`, `lib/extensions/providers/claude/runtime.ts`, `tui/format.ts` and `app/globals.css`.
- Never read `package-lock.json`, `pnpm-lock.yaml` or `bun.lock`; grep them for the package name.

Providers and reads
- **Providers are read only through their SDKs.** Never parse, stat or watch their transcript files.
- `lib/sessionBackend.ts` has no `provider === '…'` branches. An op a provider cannot do is an omitted adapter method, never a stub.
- `lib/sessionReads.ts` must not import `sessionBackend.ts`, a provider client or an SDK, and nothing on a boot, poll or browse path may load the send path or start a provider CLI. In `lib/tui/service.ts` go through `sendPath()`; reach the Claude pool only through `lib/claudePoolHandle.ts`.
- Reading or selecting a session must not change it, resume it or keep it loaded.
- An empty answer and a failed read must not look alike. Unknown is never reported as clean, free or zero.

Web
- Do not import the Claude or Pi SDKs, or any module that reaches Node APIs, from client components.
- A dynamic filesystem path needs `/* turbopackIgnore: true */`. `node:sqlite` is never imported statically, because bundling breaks it: keep the `(0, eval)('import("node:sqlite")')` form.
- Keep `proxy.ts`: it blocks cross-origin mutations. Every new route and method is declared in `lib/routeScopes.ts`, or `routes:smoke` fails.
- `offset` into a transcript is a position, not a stable cursor.
- Read JSON with `fetchJson`, `readJson` or `sharedJson`, never a bare `fetch`. Never write a `:has()` rule on `:root`, `html` or `body`.

Terminal
- The root declares no state. What one component draws is a cell (`tui/opentui/cell.ts`); root callbacks are `useStableEvent`, never `useCallback`, which leaks every past render.
- Streamed text never goes in root state or props. Before adding a poll or an animation, check that it neither renders the root nor draws a frame on each tick; movement uses `AnimatedCells`.
- No `startTransition`, no `React.lazy` (use `lazyComponent.tsx`), and no `<span>` inside `<text>` (use `<SpanText>`).
- Do not set `NODE_ENV` for the TUI, and never call `Bun.shrink()` on the render thread.
- `bun fmt` squeezes runs of spaces in JSX text, which the terminal shows. Write aligned text as a string: `{'01  BRIEF'}`.
- Use BMP-safe glyphs (`●` U+25CF, not `⏺`): astral characters are cut on Windows.
- Only the composer may hold focus while it is open, and no printable key may be a global shortcut ahead of it.
- Smokes import `testRender` and `act` from `tui/opentui/testRender.tsx`, never from the library.

Both
- Stop a child process with `killProcessTree` (`lib/processTree.mjs`), never a bare `kill()`.
- A file several processes write is a read-modify-write under `withFileLock` (`lib/fileLock.ts`).
- Run programs with argv, never a shell string. Text from GitHub, MCP servers, mods and other agents is untrusted: strip control characters and never render it as markup.
- Plugin code reaches the host only through the shell SDKs, never another plugin or a root. Its data comes from `pluginService(…)`, which runs outside the app; start a worker only with `startWorker`.
- Measure before and after a performance change, interleaved rather than batched.
- End a smoke's file name with `Smoke`, or nobody runs it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

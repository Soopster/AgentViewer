# CLAUDE.md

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

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install                    # install dependencies (uses both npm and bun.lock; bun is required for the OpenTUI runtime)
npm run dev                    # Next.js dev server (http://localhost:3000)
npm run build                  # production Next.js build
npm run start                  # serve production build
npm run tui                    # primary OpenTUI terminal app (requires Bun on PATH)
npm run tui:dev                # OpenTUI with --watch
npm run tui:check              # type-check OpenTUI surface (tsc --noEmit via tsconfig.opentui.json)
npm run tui:navperf            # session-navigation latency against your real local sessions
npm run tui:inputperf          # per-keystroke render cost for each navigation surface
npm run tui:streamperf         # CPU and render cost while a turn streams (reply, subagent, tool input)
npm run tui:ink                # legacy Ink TUI
```

Three lockfiles coexist: `package-lock.json` (npm, primary), `bun.lock` (Bun, used by `npm run tui`), and `pnpm-lock.yaml` (pnpm, optional). `pnpm-workspace.yaml` only declares pnpm `allowBuilds` policy — this is **not** a workspace/monorepo. Keep all three lockfiles in sync when bumping dependencies.

There is no test runner and no lint script. Type-checking is the verification step:

- Web/Next.js: `npx tsc --noEmit` (uses `tsconfig.json`)
- OpenTUI: `npm run tui:check` (uses `tsconfig.opentui.json` with `jsxImportSource: "@opentui/react"`)
- Legacy Ink TUI: `tsconfig.tui.json` covers `tui/**` + `lib/**`

`bin/agent-viewer.mjs` is the published `npx agent-viewer` entrypoint — it dispatches to OpenTUI (default), `web` (Next.js), or `--legacy` (Ink). Adding flags or modes belongs here. `--attach <url|port>` connects the OpenTUI app to a running `agent-viewer web` daemon (version handshake: `GET /api/version` + `lib/daemonProtocol.ts`; the client reports a mismatch and never restarts the daemon) instead of running the backend in-process (env `AGENT_VIEWER_ATTACH`, transport in `lib/tui/remote.ts`): turns run server-side, survive TUI restarts, and share the running-turn registry with the web UI. Git-based features (worktree tasks, checkpoints) stay local — attach assumes the daemon shares the machine/mounts. `agent-viewer pair` mints a pairing code against a running daemon and prints a terminal QR (the headless path to adding a phone); `--host <address>` sets the web bind address explicitly instead of inferring it from whether remote access happens to be enabled.

## Feature notes: read the one for your area first

This file holds only what applies everywhere. The design notes, with the traps already hit and the smoke that pins each one, are in `docs/notes/`. **Before changing an area below, read its note**; many of the defects described there still render as plausible output, so neither a typecheck nor a screenshot shows them. To find a note by symbol or file name: `grep -rl "<name>" docs/notes`. In a long note, grep the headings and read the part you need.

| Working on | Read (`docs/notes/`) |
|---|---|
| Adapters, runtimes, mappers, raw frames, starting or stopping child processes | `providers.md` |
| Claude: warm pool, model list, permission asks, shell file diffs, policy diagnostics | `provider-claude.md` |
| Codex: thread reads and resumes, listing, sub-agents, approvals | `provider-codex.md` |
| OpenCode 1.x and 2.x | `provider-opencode.md` |
| Copilot reads | `provider-copilot.md` |
| ACP agents; a second account or instance of a provider | `provider-acp.md` |
| Web app: polling, event streams, timeline, web server CPU and memory, streaming markdown, browser preview | `web.md` |
| Themes and contrast | `theming.md` |
| Transcript views, View Studio, sidebar rules, composer strip and plugin strip items | `views.md` |
| Spaces and workspaces (`spaces.json`) | `spaces.md` |
| TUI rendering, the test renderer, repaint flags, slots and stores | `tui-rendering.md` |
| TUI speed: root renders, cells, streaming, browsing, animation, measuring | `tui-performance.md` |
| TUI memory, workers, the bundle, kept transcripts | `tui-memory.md` |
| Composer, live turn and hand-over to saved rows, slash commands, `@` ranking, stash, queues, git indicator | `tui-composer.md` |
| Key hints, chord help, mouse, clickable links | `tui-input.md` |
| Project editor, language servers | `tui-editor.md` |
| Windows, layouts, tabs, drag, popovers as windows, modal layers | `tui-windows.md` |
| SCROLLBACK view, sub-agent roster, tool cards, turn overview, opening a card's file | `tui-transcript.md` |
| Processes, shells, terminal scripting, user keys, daily summary, `agent-viewer session` | `tui-terminal.md` |
| Coordinator: teams, mail, `coord_*` tools and CLI, daemon, long runs | `coordinator.md` |
| Git review, checkpoints history, asking about code | `git.md` |
| GitHub plugin, PR links, watches, guides, session inbox | `github.md` |
| Pairing, scopes, `proxy.ts`, other machines | `remote-access.md` |
| A feature plugin | `plugins/<id>.md`: `agent-blame`, `analytics`, `beads`, `chestertons-fence`, `chief-of-staff`, `code-graph`, `compound-engineering`, `comprehension`, `corrections`, `desk`, `feature-guide`, `focus-mode`, `line-cost`, `matt-skills`, `multiplayer`, `open-in-ide`, `panels`, `project-memory`, `projects`, `pstack`, `schedules`, `second-opinion`, `skill-picker`, `spec-kit` |

**Keep it this way**: write a new finding in the note for its area, never here. Add a line here only for a rule that applies across areas, or for a new note. This file is sent with every session.

## Architecture

One UI, in a browser (Next.js 16, React 19) and in a terminal (OpenTUI under Bun), over five agent runtimes: **Claude** (`@anthropic-ai/claude-agent-sdk`), **Codex** (app-server), **OpenCode**, **GitHub Copilot** and **Pi**, plus any agent that speaks ACP.

- **Reads** go `lib/sessionReads.ts` → `lib/adapters/registry.ts` → one stateless adapter per provider. **Turns** go `lib/sessionBackend.ts` → `lib/extensions/providers/<id>/runtime.ts`. Mappers (`lib/<provider>Mapper.ts`) turn provider events into `SessionMessage` (`lib/types.ts`), and `lib/threading.ts` groups those into the blocks both UIs draw.
- **Web**: routes in `app/api/`, page in `app/page.tsx`, timeline in `components/MessageView.tsx`, cards in `components/MessageItem.tsx`.
- **Terminal**: `tui/opentui/` (primary; heavy work in `*Worker.ts` with a `*WorkerClient.ts`), and the legacy Ink app in `tui/App.tsx`. Both read through `lib/tui/service.ts` and format cards with `tui/format.ts`. A change in `lib/` reaches web and terminal alike.
- **Plugins**: features live in `plugins/<id>/` behind a manifest and lazy loaders; see the `agent-viewer-plugins` skill.
- **Local state** is in `.agent-viewer-data/` (gitignored). Never commit it, and do not expect it on first run. Files there that hold credentials are written 0600 by temp-and-rename.

## Rules that apply everywhere

Providers and reads
- **Providers are read only through their SDKs.** Never parse, stat or watch their transcript files.
- `lib/sessionBackend.ts` has no `provider === '…'` branches. An op a provider cannot do is an omitted adapter method, never a stub.
- `lib/sessionReads.ts` must not import `sessionBackend.ts`, a provider client or an SDK, and nothing on a boot, poll or browse path may load the send path or start a provider CLI. In `lib/tui/service.ts` go through `sendPath()`; reach the Claude pool only through `lib/claudePoolHandle.ts`.
- Reading or selecting a session must not change it, resume it or keep it loaded.
- An empty answer and a failed read must not look alike. Unknown is never reported as clean, free or zero.

Web
- Do not import the Claude or Pi SDKs, or any module that reaches Node APIs, from client components.
- A dynamic filesystem path needs `/* turbopackIgnore: true */`. `node:sqlite` is never imported statically (see *Persistent search index*).
- Keep `proxy.ts`: it blocks cross-origin mutations. Every new route and method is declared in `lib/routeScopes.ts`, or `routes:smoke` fails.
- `offset` into a transcript is a position, not a stable cursor.
- Read JSON with `fetchJson`, `readJson` or `sharedJson`, never a bare `fetch`. Never write a `:has()` rule on `:root`, `html` or `body`.

Terminal
- The root declares no state. What one component draws is a cell (`tui/opentui/cell.ts`); root callbacks are `useStableEvent`, never `useCallback`, which leaks every past render.
- Streamed text never goes in root state or props. Before adding a poll or an animation, check that it neither renders the root nor draws a frame on each tick; movement uses `AnimatedCells`.
- No `startTransition`, no `React.lazy` (use `lazyComponent.tsx`), and no `<span>` inside `<text>` (use `<SpanText>`).
- Do not set `NODE_ENV` for the TUI, and never call `Bun.shrink()` on the render thread.
- Use BMP-safe glyphs (`●` U+25CF, not `⏺`): astral characters are cut on Windows.
- Only the composer may hold focus while it is open, and no printable key may be a global shortcut ahead of it.
- Smokes import `testRender` and `act` from `tui/opentui/testRender.tsx`, never from the library.

Both
- Stop a child process with `killProcessTree` (`lib/processTree.mjs`), never a bare `kill()`.
- A file several processes write is a read-modify-write under `withFileLock` (`lib/fileLock.ts`).
- Run programs with argv, never a shell string. Text from GitHub, MCP servers, mods and other agents is untrusted: strip control characters and never render it as markup.
- Plugin code reaches the host only through the shell SDKs, never another plugin or a root.
- Measure before and after a performance change, interleaved rather than batched.
- **A smoke in no script is run by nobody**: wire a new one into `package.json`.

### Persistent search index

`lib/sessionPersistence.ts` mirrors session metadata + messages into a SQLite database at `.agent-viewer-data/session-index/index.sqlite`. The file is large (~1570 lines) and load-bearing — it backs `/api/session-index/{search,rebuild,stats}` and the in-app session search UI. Key entry points: `syncPersistedSessions`, `syncPersistedSessionMessages`, `searchPersistedSessions`, `readPersistedIndexStats`, `removePersistedSession`, `clearPersistedSessionIndex`.

**`node:sqlite` import quirk** (load-bearing — see commit `5099252`): `node:sqlite` cannot be statically imported because Turbopack/Next bundling rewrites it and breaks the runtime. Use the existing `(0, eval)('import("node:sqlite")')` indirection inside `openDatabase()` to bypass the bundler — do not "clean up" this eval.

## Working with the large files

A handful of files dominate the codebase. **Don't `Read` these without `offset`/`limit`** — `Grep` for the symbol first to find a line number, then read a 100–200 line window around it.

| File | Lines | What lives there |
|---|---:|---|
| `tui/opentui/App.tsx` | ~185 | `OpenTuiApp`, `WorkspaceSelection` and `OpenTuiWorkspace`, which only calls its sections in order |
| `tui/opentui/app/workspace/*` | ~11,400 total | The workspace root, 28 sections (`shell`, `selection`, `composer`, `geometry`, `keys`, `layout`, …), each a hook owning one area; `layout.tsx` (~1370) is the JSX |
| `tui/opentui/app/*` | ~26,000 total | What the sections use, ~110 modules: top level (`TranscriptCard.tsx`, `SplitTranscriptPane.tsx`, `TranscriptWindowBody.tsx`, `transcriptRows.ts`, `liveStream.ts`, `inlineText.tsx`, `clipboard.ts`, `themes.ts`, `commands.ts`, `types.ts`, …); `keys/` (the key handler, one module per group of branches, called in order from `useKeyboard`); `overlays/` (overlay and chrome components); `actions/` (`sendComposerMessage`, `commandPalette`, `windows`, `sessionData`, …); `effects/`; `derived/` (memos and render-time values); `state/` and `slices/` (custom hooks holding runs of `useState`/`useRef`/event/memo declarations) |
| `components/MessageView.tsx` | ~2480 | Web timeline root: `MessageViewInner` wires state hooks, the virtual-scroll handlers (`handleTimelineScroll`, row measurement — kept inline, they run per scroll event) and the JSX shell. The rest lives in `components/message-view/` (below) |
| `components/message-view/*` | ~9,000 total | Extracted from MessageView.tsx: `types.ts`, `constants.ts`, `liveStream.ts`, `heightEstimate.ts`, `timelineRows.ts`, row/card components (`TimelineMessageRow`, `VirtualTimelineRow`, `PlanApprovalCard`, `AskUserQuestionPicker`), the big JSX blocks (`ComposerShell`, `TimelineBody`, `MessageViewTopBar`), `actions/` (`sendMessage`, composer, permissions, session actions), `effects/`, and `slices/` (hook groups). Same context-object pattern and pitfalls as `tui/opentui/app/` |
| `components/MessageItem.tsx` | ~6750 | Renderer for every threaded block — all tool cards (bash/edit/read/grep/glob/agent/etc.) live here |
| `tui/App.tsx` | ~2450 | Legacy Ink TUI root |
| `lib/extensions/providers/claude/runtime.ts` | ~2230 | Claude send path (pool turns, actions, fork/rewind); codex/copilot/opencode/pi runtimes sit beside it |
| `components/SessionList.tsx` | ~2330 | Sidebar: project grouping, search, tag filters, collapsible groups |
| `lib/sessionPersistence.ts` | ~1570 | SQLite mirror of sessions+messages; powers `/api/session-index/*` search/rebuild/stats |
| `plugins/git/web/GitPopover.tsx` | ~2370 | Web Git diff/branch view (Git plugin) |
| `plugins/git/tui/GitPopover.tsx` | ~2360 | OpenTUI Git review (Git plugin) |
| `plugins/editor/tui/EditorPopover.tsx` | ~5510 | Project editor: explorer, buffers, LSP, completion, search, highlighting, key handling |
| `plugins/analytics/tui/AnalyticsView.tsx` | ~1200 | OpenTUI analytics overlay (separate impl from the web one) |
| `plugins/analytics/web/AnalyticsView.tsx` | ~1240 | Recharts analytics |
| `components/CommandPalette.tsx` | ~1010 | Web cmd-K palette: provider switch, theme, session actions, navigation — single registry of user-facing commands |
| `app/globals.css` | ~1000 | All ~30 themes' CSS vars + base styles (each `[data-theme="…"]` block is contiguous) |
| `tui/format.ts` | ~2915 | `formatTranscriptCards` / `formatMessageExpanded` (shared by both TUIs) |
| `tui/theme.ts` | ~990 | LIGHT/DARK/CYBER palettes + `getProviderAccent` |

**The workspace root is a list of sections.** `OpenTuiWorkspace` calls one hook per area (`app/workspace/<section>.tsx`), in order; each takes the
section objects it reads (`{ shell, selection, later }`), destructures what it needs at the top, and returns what later ones use. New state, callbacks and
effects go in the section that owns the area, after everything they read; the root itself declares nothing (`pluginBoundarySmoke.ts`, which also
limits a section to 1,400 lines). A callback that needs something declared further down reads it from `later` (`later.ts`), at call time only: during render it is
still undefined, and a typecheck does not catch that. `later` is new each render, so async work keeps the values of the render it began in; do not make it a ref.
A type in `later.ts` that depends on itself is written out by hand.

**How the component was split (and how to keep it split).** Each extracted event, effect, memo, key branch group and overlay takes a context object holding exactly the variables it used from the root; the call site rebuilds that object from the current render's closure, so semantics match the inline code. Three things are not safe to move blindly: (1) a **memo or render-time value** whose callbacks reach a variable declared *later* in the component — building the context object reads it eagerly and throws a TDZ `ReferenceError` on first render (`pluginServices` stayed inline for this reason); (2) a **hook run** with the same problem; (3) **narrowing** — a prop typed from a variable that control flow had narrowed inside the original block must be passed with `!`/`as` at the call site. Typechecks do not catch (1) and (2): run a boot smoke (`composerStatusRowSmoke`) after every move. Cost measured on the full split: JS heap about +13% (more modules and context objects), tab-switch p95 about +1.5ms; composer typing and root render counts are unchanged.

`tui/opentui/app/` modules must never import `App.tsx` (no cycles). Module singletons (`perf.ts` render counter, `transcriptStyle.tsx` turn-summary opener, `diffCache.ts`, `clipboard.ts`) live in exactly one module and are written through functions (`noteRootRender`, `registerTurnSummaryOpener`), because an importer cannot assign to another module's `let`. Smokes still import a few names from `./App`, which re-exports them.

Recommended access patterns:

- Tool card rendering for tool `X` → `Grep "X" components/MessageItem.tsx` then read the matched range.
- Provider X behavior in the backend → `lib/extensions/providers/X/runtime.ts` (send) and `lib/adapters/X.ts` (read).
- A theme variable → `Grep "--<var>" app/globals.css`; each theme block is contiguous.
- OpenTUI key handling, scrollbox, or memos → `Grep` for the keyword in `tui/opentui/app/` (`useKeyboard`, `cardDisplayData`, `scrollbox`, `followTail`, `setSessionDetail`).
- `Explore` agent is worth it for cross-file searches that would otherwise need 3+ Greps; for a single known symbol, just Grep directly.

Also: never `Read` `package-lock.json` (~573 KB), `pnpm-lock.yaml` (~360 KB), or `bun.lock` (~248 KB) directly — `grep` them for the package name instead.

## Common changes — where to start

Concrete recipes for typical asks. Each lists every file you usually need to touch.

- **Add a new tool card** (e.g. a new SDK tool to render specially) → `components/MessageItem.tsx` for the web card, registered with `registerToolCard([...names], Component)` (`components/message-view/toolCardRegistry.ts`; a plugin imports it from `components/shell/sdk`, a later registration overrides a native card and unregistering restores it) and, for HTML export, `registerExportToolCard` in `lib/exportRegistry.ts`; for the terminal `registerTuiToolFormatter` (`tui/format/registry.ts`, consulted before the built-in formatting); a new kind of text block is a plugin `blocks` pattern or `registerBlockParser` (`lib/blockRegistry.ts`) → `plugin_block`; the full list of registries is `.agents/skills/agent-viewer-plugins/references/extension-points.md`; `tui/format.ts` for both TUIs (formats are shared); `lib/threading.ts` only if the tool needs new block-grouping logic. Tool color: add a `--t-<name>` var in each `[data-theme="…"]` block in `app/globals.css`.
- **Add a provider** → `npm run providers:scaffold -- <id> "<Name>"`, then implement its `manifest.ts`, `adapter.ts` (read path) and `runtime.ts` (send path) under `lib/extensions/providers/<id>/` — see `docs/provider-extensions.md`. `AgentProvider` is inferred from the catalog; no root, palette or backend switch needs an entry. Verify with `npm run providers:extensions:smoke` and `npm run adapters:smoke`.
- **Add a feature plugin** → `plugins/<id>/manifest.ts` (metadata only: surfaces, commands, services), one line in `lib/plugins/catalog.ts`, and one lazy loader per renderer in `tui/opentui/shell/pluginViews.ts` / `components/shell/pluginViews.ts`; views live in `plugins/<id>/{tui,web}/` and reach the host only through `tui/opentui/shell/sdk*.ts` / `components/shell/`. No root switch, palette entry or window-kind union changes. It appears in the plugin manager automatically. Verify with `npm run plugins:smoke` (the boundary check fails on a root, provider or cross-plugin import). See `docs/composable-plugin-architecture-plan.md`.
- **Add a theme** → add an entry to a theme pack's `themes` (`plugins/themes-*/manifest.ts`): `css` for the Web, `tui` (palette or swatches) for the terminal; or ship it from a mod. No union, `globals.css` or `tui/theme.ts` edits.
- **Add a command-palette entry** → `components/CommandPalette.tsx` (single registry of user-facing actions and keybindings).; the TUI palette's own commands are registrations (`tui/opentui/app/actions/hostCommands.ts`, groups in `actions/palette/`), and its theme menu, View Studio and worktree prompts are the `theme-picker`, `view-studio` and `worktree-tasks` plugins (pattern in `.agents/skills/agent-viewer-plugins/references/extension-points.md`)
- **Change polling cadence** → `app/page.tsx` (5s sessions list, 2s active-session messages with `offset` delta).
- **Add a session-level API action** → new folder under `app/api/sessions/[sessionId]/<action>/route.ts`; add a host entry point on `lib/sessionBackend.ts` that dispatches to a `ProviderRuntime` method (`lib/extensions/providers/types.ts`), implemented per extension; reflect via a `SessionCapabilities` flag in `lib/provider.ts` if the UI gates it; thread it through `lib/tui/service.ts` if the TUIs need it too.
- **Touch persistent search behavior** → `lib/sessionPersistence.ts` (SQL + aggregation), then the routes under `app/api/session-index/`. Don't import `node:sqlite` statically — use the existing `(0, eval)('import("node:sqlite")')` indirection.
- **Add an OpenTUI keybinding or modal** → `tui/opentui/app/keys/` for the key, `tui/opentui/app/workspace/layout.tsx` for the modal. Heavy work belongs in a new `tui/opentui/<thing>Worker.ts` + `<thing>WorkerClient.ts` pair, not on the render thread.

- **Handle a new Claude SDK message type** → `lib/claudeMapper.ts` (`normalizeSystemMessage` for `type:'system'` subtypes, `normalizeClaudeEventAsSystem` for top-level event types — the live-stream path passes the record flat, the history path nests it under `.message`, so both shapes must enrich); then the accent color + badges in `components/MessageItem.tsx`'s `ClaudeSystemCard`, and both `formatBlock`/`formatBlockExpanded` in `tui/format.ts`. Pin it in `scripts/claudeSdkSurfaceSmoke.ts`.

Verification after a change: `npx tsc --noEmit` (web) and/or `npm run tui:check` (OpenTUI). There is no test runner, but there are smoke suites: `npm run composer:smoke` (fast, no network), `npm run routes:smoke` (asserts the remote-access scope table covers every API route), `npm run adapters:smoke` (drives every provider's read path against your real local sessions; providers with no local sessions report SKIP), and `npm run tui:smoke` (slow, spawns real CLIs).

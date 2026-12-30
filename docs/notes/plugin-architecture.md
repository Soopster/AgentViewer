# Plugin architecture: what a plugin costs the app

A plugin is a manifest, a screen, and data. **Only the screen is in the app.** What a plugin loads, parses, caches and computes runs in another
process and ends with it, in the terminal and in the web server alike. `scripts/pluginBoundarySmoke.ts` ("Memory") refuses a plugin that breaks this.

| Part | Runs in | How |
|---|---|---|
| Manifest | app | metadata only; the view behind it is a lazy loader |
| Screen | app (terminal), browser (web) | `tui/index.tsx`, `web/index.tsx` |
| Data: files, databases, git history, indexes | the plugin process | `pluginService('<name>').method(...)` |
| Heavy computing on what the screen holds: highlighting, searching | the plugin process | `startWorker('<path>')` (terminal only) |
| State shared with a running turn | app | a *live* service, listed with its reason |

## Why a process and not a thread

- **Bun**: a `Worker` is a second JavaScript engine whose heap counts as the app's: 3-4MB each. A skill pack's worker and the activity island's
  were most of what "all plugins on" cost (4-5MB of a 50MB ceiling, and a fifth of the CPU).
- **Node**: memory a worker thread used is not given back when it ends. The web server settled at 209MB with threads and 78MB with a process (133MB before either).
- One process holds every service and worker. In the terminal it ends ~5s after the last use (3s for the service worker, 2s for the process), on the web 15s.
  While working it is 25-30MB (terminal, more for a heavy read), 130-180MB (web). **Whatever asks it something every few seconds keeps it alive for good.**

## Adding a service

1. Write `lib/<name>/service.ts`: plain async functions. Arguments and answers are copied between processes, so no functions, class instances or streams;
   an `AbortSignal` anywhere in the arguments is carried across.
2. Add one line to `lib/plugins/services/table.ts`: `<name>: () => import('../../<name>/service')`.
3. Terminal: `pluginService('<name>').read(cwd)` from `tui/opentui/shell/<name>Service.ts`. Web route: the same call, imported from `@/lib/plugins/services/web`.
   Neither may import the service module itself; types are fine.

- **Return what the screen draws, not what the store holds.** A review keeps every line of its patch; a screen needs one line number per hunk
  (`lib/review/service.ts`). Sending all of it back made garbage of 25MB on every open, and again with each 5s heartbeat.
- Calls that take a signal queue per method, and one nobody wants any more is dropped (sessions scrolled past). Others run at once.
- An error keeps its `name`, `message` and `code`. Nothing else survives.
- What a service remembers between calls is gone seconds after the last one. A cache that must last goes on disk.
- `lib/recentSessions.ts` is the pattern for a service that needs one fact from the app: the app passes in what is running, the process reads the rest.

## Live services

`LIVE_SERVICES` in `pluginBoundarySmoke.ts` names the ones that stay in the app and why: they start or follow turns, hold a lease, or act on this screen.
"It was easier" is not a reason. Loading the send path (`sessionBackend.ts`) costs 10-20MB: a list of sessions reads `sessionReads.ts`, in the process.

## Reads nobody asked for: `useBackgroundRead`

A composer strip, a chip or a corner widget is always there, and **each session has a composer of its own, so a strip is mounted again at every step
down the session list**. Spec Kit and Compound Engineering read on mounting: 42 calls in 20 steps, in a repository that used neither, and the 28MB
process never ended. With that and the island (below), the process tree settles at 71MB after browsing instead of 100.

| Who wants the answer | Hook | Reads |
|---|---|---|
| The person opened a view | `usePolledRead` (`steady.ts`) | at once, then every `every` ms while it is on screen |
| It is always on screen | `useBackgroundRead` (`lib/plugins/backgroundRead.ts`) | once the selection has stayed 400ms, 1.5s in a repository that does not use the plugin (`uses`) |

`useBackgroundRead` keeps the last answer of each session outside the component, so a strip shows at once when its session comes back, and `now` skips
the wait when the person asks (typing the plugin's command). Both never overlap a read and render only a different answer.

- `pluginBrowseSmoke.tsx` walks 30 sessions with **every** composer strip in the catalog mounted, and fails if one asks at a step nobody stopped at.
- `pluginBoundarySmoke.ts` refuses a timer of a plugin's own in React code, `setInterval` or a timeout that reads again. `OWN_TIMERS` is what was there before.
- **Time the work before giving it a worker.** The activity island copied transcripts to a worker of its own, every second or so while someone browsed. The
  summary takes under 1ms for the longest session here (274MB), and the worker kept a 22MB process awake. It is done in place now. A worker is for work that would hold up a frame (~8ms).
- **`bun run tui:surfaces:smoke` holds the total** (`scripts/pluginBudgetSmoke.ts`, macOS): the built program with every plugin on beside one with every plugin off, walked
  down 20 sessions and left alone. Plugins may add 6MB to the app and 10MB to the whole process tree at rest, and none may keep the plugin process awake. Measured: 0, 1 and never.

## Screens (terminal)

- **A list that can be long uses `WindowedRows`** (shell SDK), never `rows.map` in a scrollbox. Each mounted row is native memory that no heap snapshot
  shows, about 12KB. The project editor mounted every file of the tree: 58 → 43MB in this repository. Selection scrolls with `reveal`, not a ref on the row.
- **One element per line.** A diff row was seven elements, now two (`DiffCodeText`'s `gutter`), and the command palette's six, now two (3MB while open).
  Prefer spans in one `SpanText` to boxes in a row, and no box that only holds one text.
- **Diff views build only the layout that is read** (`diffViewOf`), and `DiffGeometry` stores one number per row. Read `rows` or `splitRows`, never both:
  one line that measured the line numbers from `rows` built an object per line for a layout nobody saw.
- **A window that is open but not on screen may be taken down** if nobody typed or clicked in it (`restingWindows.tsx`), and is built again when shown.
  What a screen must not lose without being touched belongs in a service or on disk.
- A viewport keeps a quarter screen of overscan; scrolling commits before the next frame (`diffScrollFrameSmoke.tsx`).
- A cache with an age limit needs a timer that empties it (`projectFiles.ts` kept eight projects' file names for good).

## Measuring

Open the screen in a **real repository with a large change**, not an empty folder: Git, the editor and messaging looked free in an empty one and cost
18, 18 and 20MB in this one. Read `ri_phys_footprint` of the app every 20ms (peaks last 100ms), and restart in the same folder: a pinned window is
restored and pays at launch. All 84 screens, 104 changed files, 290x75: peaks of 40-50MB, Git review 49-50, editor 42, messaging 41.
Browser, all plugins on: +2MB of page memory after 40 session switches; server +4MB.

## Where a contribution goes

New app functionality should be implemented through the plugin system. Read
`.agents/skills/brumby-plugins/SKILL.md` for authoring and customization.
Web and OpenTUI share manifests, enablement, identities, domain logic and behavior
contracts; renderer adapters remain separate. The shell owns layout, focus,
session identity, command dispatch and runtime lifetimes. Plugins own feature
presentation, scoped state and behavior through declared services/contributions.
Do not add feature-specific root state, renderer switches or palette callbacks
when a plugin contribution can own them. If the API lacks a capability, extend
a narrow shared host seam and consume it from the plugin in both renderers.
Current shared server hooks live in `lib/plugins/behavior.ts`, with static lazy
registration in `lib/plugins/serverBehaviors.ts`.
Executable command contracts live in `lib/plugins/commands.ts`; application
observers live in `lib/plugins/application.ts`. Their static renderer loader
lists are `components/shell/{pluginCommands,applicationPlugins}.ts` and
`tui/opentui/shell/{pluginCommands,applicationPlugins}.ts`. Prefer these shared
contributions over root-owned action implementations or hidden plugin views.
Composer accessories use `lib/plugins/composer.ts` and the two renderer
`composerPlugins.ts` loader lists. Keep feature polling, modal state and keys in
the accessory; the host owns bounded rows, target lifetime and send capabilities.
Session runtime controls use the shared `lib/plugins/diagnostics.ts` service
contract, with HTTP and native adapters. Plugin views own when those reads run.
Web dashboard contributions use `lib/plugins/dashboard.ts` and manifest
`dashboards`/command `webDashboard` metadata. Register pages through those
contributions instead of adding sidebar callbacks or dashboard rendering cases.
Cross-session messaging uses `lib/plugins/messaging.ts`; deliver by qualified
address, preserving provider-instance identity.
Playbook management uses `lib/plugins/playbooks.ts`; repository-scoped plugin
surfaces capture their opening cwd and own editor state and cancellation.
Run setup uses `lib/plugins/runLaunch.ts` and the Coordination plugin
`new-workflow` surface. Plugins own form state/keys; host adapters register
accepted sessions and watchers without selection-changing late callbacks.
Persistent plugin UI uses `widgets` (`lib/plugins/widgetHost.ts`, loader lists
`components/shell/widgetPlugins.ts` and `tui/opentui/shell/widgetPlugins.ts`).
Settled-turn behavior uses the `afterTurn` hook. ⌃K chords come from a command's
`tuiChord`; only window commands stay in `tui/opentui/shortcutKeys.ts`.
Every Web dashboard tab (including the default run dashboard) is a plugin
dashboard. Users' own mods load from `~/.config/brumby/plugins`
(`lib/plugins/localPlugins.ts`), never from a project directory. A mod with a
`provider` export is an agent backend: an instance of the `mod` provider
(`lib/modProvider.ts`). Mod views are data drawn by the bundled `mod-views`
plugin (`lib/plugins/modViews.ts`).

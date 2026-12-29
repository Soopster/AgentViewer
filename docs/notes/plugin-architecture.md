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
- One process holds every service and worker, and ends 15s after the last one is used. While working it is 40-90MB (terminal), 130-180MB (web).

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
- What a service remembers between calls is gone 15s after the last one. A cache that must last goes on disk.
- `lib/recentSessions.ts` is the pattern for a service that needs one fact from the app: the app passes in what is running, the process reads the rest.

## Live services

`LIVE_SERVICES` in `pluginBoundarySmoke.ts` names the ones that stay in the app and why: they start or follow turns, hold a lease, or act on this screen.
"It was easier" is not a reason. Loading the send path (`sessionBackend.ts`) costs 10-20MB: a list of sessions reads `sessionReads.ts`, in the process.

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

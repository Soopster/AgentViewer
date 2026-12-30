# Terminal memory

## The ceiling

**The app's own process stays under 50MB, however many sessions are open, peaks included.** Read it as Activity Monitor does:
`ri_phys_footprint` from `proc_pid_rusage`, ~7MB more than `footprint` prints. The provider's CLI and the processes below are other processes;
report theirs beside it (80-95MB at work, none of it held while idle except the transcript's).

- **Where it goes**: ~36MB at rest, of which ~9MB is the operating system's (linking the program) and ~8MB the renderer's screen buffers. A 290x75
  terminal costs more than a small one. That leaves ~14MB for sessions and screens.
- **What needs more than that is done by another process** and arrives small. Three kinds:
  the transcript's (`transcriptWorkerProcess.ts`: reads, threads and prepares sessions), the bulk reader (`bulkReadProcess.ts`, ends after 1.5s idle),
  and the worker process below. A heap that has held a 245MB transcript does not get small again, so collecting after is no answer.
- **A session's pages stay on disk until a row on them is drawn** (`deliveryFile.ts`): the app is told where each compressed page is, not sent it.
- **A guard watches the footprint** (`memoryCeiling.ts`): every 100ms, every 25ms at launch and when tight. It pulls one lever a look, cheapest first:
  collect (once a second from 44MB), take down open windows that are off screen and untouched, drop unshown transcripts, and at 49MB release this isolate's compiled code (`Bun.shrink`, the only place it may run
  while somebody is working; it does nothing in an ahead-of-time build). No guard on Windows, which has no reader in `footprint.ts`. `BRUMBY_TUI_CEILING=0`.
- **The bundle is compiled ahead of time** (`compile: { aot: true }`): machine code is mapped from the file and shared, where compiling while running
  made it the app's own. Falls back to bytecode, then to a loose bundle. The source starts at ~128MB, so only a bundle can hold the ceiling.
- **Mounted elements are native memory** that no heap snapshot shows: `heap -s <pid>` does. Long lists use `WindowedRows`; see `plugin-architecture.md`.
- **Buffers are freed where they are finished with, not at the next collection** (`transfer(0)`, `SourcePagePool.install`).
- **A picture is decoded at the size it is shown** (`thumbnail.ts`). `<image>` keeps every pixel it decodes: 8MB for a screenshot, 33MB for a 4K one.
  They are read one at a time, and not at all once their card is gone: eight at once took the app from 47 to 58MB.
  Never ask `imageInfo` for a size here: it decodes a JPEG whole to answer (6ms, +14MB, seen only by a 4ms sampler).
  `Bun.Image` (1.5) reads a size from the header, and shrinks on another thread: 4-7MB for a JPEG where the renderer's `NativeImage` took 13-33, 7-11MB for a PNG against 9-14, in a third of the time.
- **`forceMiniVMMode` is what leaves room** (`TUI_ENGINE_ENV`). It costs ~15ms on a session change.
- **Bun before 1.4.2 kept ~0.2MB of every worker that ended.** The launcher says so (`oldBunWarning`).
- **Measured** with `phys_footprint` every 20ms, 290x75, every plugin on, 40 real sessions of up to 23MB. Peaks: 250-400 session switches 45-46MB, 3,000-4,000
  rows streamed into a session 43-44, 30 tabs in four or six panes 49-50, all 84 plugin screens in four runs, each over the windows of the last, 44-50 (Git with
  104 changed files is the 50). Resting: 36-42. No run climbed. **Four panes and Git are at the line**: weigh what is added to either.
  `memoryCeilingSmoke.ts` pins the order and the helper, not the total.

### Options of Bun 1.5 that were measured and left out

On a 276MB session, app process: `trim` changes nothing while `allowCodeFromDisk` is on, which mods need. `functionSource: false` saves 40MB of file and
costs 0.5MB of memory. `aotOrder` cannot record on macOS. `smol` workers: no difference. The engine settings still pay: without `forceMiniVMMode` the app
is 5MB larger, without the three compiler ones 1-2MB.

### The worker process

`startWorker(path)` (`workerProcess.ts`) is how every worker but the transcript's starts, plugins' included. In a compiled program they are threads of
one other process, this program again with `BRUMBY_TUI_WORKER_PROCESS` set; it ends 2s after the last worker. From source, or with
`BRUMBY_TUI_WORKERS=thread`, they are threads of the app. A client cannot tell: `postMessage`, `onmessage`, `onerror`, `terminate`, `ref` and `unref` are
the same, except that nothing is transferred, only copied. If the process dies every worker in it gets `onerror`.
The build finds workers by their `startWorker('…')` and `tuiWorkerUrl('…')` calls, so the path must be a literal.

### Transcripts of any length

**Just after a compaction the Claude SDK holds the whole file**, at every read, until ~1MB follows it: it tries the last 2 and 4MB, and what those hold does not
pass its own checks. For a conversation of 269MB that was 413-548MB in the helper, every few seconds while it was being followed.

- `sessionMessages` (`lib/claudeBulkReads.ts`) is the one place that asks the SDK for messages. The helper watches its own memory during that call; past 48MB of
  growth it answers `heavy` and ends, and `bulkReadQueue.ts` asks another one with `streamed`: the SDK hands over one batch of rows at a time and
  `sinceCompaction` keeps what is shown. 33MB, and 0.8s of CPU instead of 0.4s, so the ordinary read is tried again after ten.
- **The web server has a helper of its own** (`lib/web/bulkReads.ts`, production only, from 12MB up, ends after 1.5s): both kinds share `lib/bulkReadQueue.ts` (asks) and
  `lib/bulkReadServer.ts` (answers). Opening the 8 longest sessions here took the server to 551MB, and earlier history to 956MB; with it 160MB. A first open of one costs ~150ms more, for starting it.
  The runner is on `globalThis`, because Next gives instrumentation and each route their own copy of a module. Without a helper (the Ink app) one costly read is found out by its size and the next ones stream (`claudeTranscriptPass.ts`).
- The two reads gave the same messages in 263 of 272 cuts over 44 real sessions; in 8 of the others the SDK's own whole read adds a false "Tool call interrupted".
- "Load earlier history" shows **three stretches at a time** (`docs/notes/web.md`, "a sliding view"). All 44 steps into a 276MB session: app 44-50MB, transcript process 29-46MB, 0.1-0.6s a step.
  One step is one pass that stops at its cursor (`append` throws, the only way to end the SDK's import) and brings the stretch's shell diffs with it. The newest stretch is kept while its revision holds (`newestStretch` in `lib/tui/reads.ts`).
- **A helper that ends does not want the app's engine settings** (`PASS_ENV` in `bulkReadClient.ts`). They collect for every few MB, and a pass makes hundreds of MB of garbage: 1.1s, three quarters of it collecting. Letting the heap double first: 0.4s, 40MB instead of 35.
- Measured opening the 12 longest transcripts here (269, 122, 87, 62MB...): app 44MB at most, helper 63MB.

### The program's icon

`giveIcon` in `scripts/buildTuiBundle.ts` sets `app/icon.png` on the built program for Finder, after it has passed its own test; Windows gets it from the compiler. macOS keeps it in the file's resource
fork, so `codesign --strict` complains while the check made at launch does not: never do this to the desktop app's program, which is signed and notarised inside a bundle that has its own icon.

### 9MB that the next Bun gives back

Every process of Bun 1.5.0 on macOS holds ~9MB of private copies of system library data: the executable exports its own `operator new`, and dyld points every use of
it in the shared cache there. `footprint` does not list it; `vmmap` calls it "unused but dirty shlib __DATA". Fixed in Bun PRs 51486 and 51500, not released as of 1.5.0.
A copy of the program without `MH_WEAK_DEFINES` measured what to expect: app peaks 40-46 → 33-38MB, the whole tree 110 → 80MB on average.
**Do not ship that patch**: Bun calls `std::string` functions in the system's C++ library, which would then free memory that Bun's allocator owns.

## OpenTUI memory patterns

The TUI's footprint is dominated by **parsed module code across isolates**, not by live objects. A
Bun `Worker` is a whole JS VM in the same process: it re-imports its entire graph, so anything the
main isolate and the transcript worker both import is paid for twice. At steady state, live JS is
~60MB (main) + ~65MB (worker) against a ~400MB physical footprint — the rest is module code, JIT
output, and allocator arenas.

- **The root's callbacks are `useStableEvent`, never `useCallback`** (`tui/opentui/useStableEvent.ts`).
  A memoized closure keeps the render scope it was made in, and in the root that scope holds
  every variable of its section, including that render's `sessionDetail`. Two
  callbacks recreated at different renders each keep a scope holding the other's older copy, so
  every past render stays reachable: browsing ~42 sessions retained one transcript per session,
  heap 1,052MB against 262MB once the ladder was broken (`sidebar-walk`, below). It came back unseen (2,050MB) through `useDerivedCell`, which kept the `read` of the render that made each cell. A cell now
  takes the newest `read` every render and a replaced one lets go of its own (`rootStateSmoke.tsx`; `browseMemorySmoke.ts` watches the whole app). Anything new
  that keeps a closure across renders must do the same. The heap snapshot
  showed one chain alternating `buildSidebarRow` and `jumpToTranscriptIndex` 42 times. A
  `useStableEvent` wrapper is made once outside the component's scope and keeps only the latest
  closure. `useMemo` values that hold closures or JSX can form the same ladder.
  `INPUT_FIXTURE_DISTINCT=1 INPUT_MEMORY=1 INPUT_SCENARIO=sidebar-walk` measures it (every session
  its own transcript, which the harness keeps none of), and `INPUT_HEAP_SNAPSHOT=<file>` writes a
  V8-format snapshot for retainer paths.
- **What a keystroke re-renders is countable**: `INPUT_COUNT_RENDERS=1` (with
  `INPUT_COUNT_HOOKS=OpenTuiWorkspace` and `INPUT_COUNT_TRACE=n`) prints commits per press, renders
  per component and which root state changed in each commit. A window's `j` was three commits,
  one of them the whole root, because the cursor was mirrored into root state that nothing drew;
  the cursor now lives in the workspace runtime unsubscribed (`readTranscriptCursorKey`). The
  harness also turns off React's development performance tracks (`INPUT_REACT_TRACKS=1` keeps
  them): they diffed every changed prop object and were half of every profile.
- **Idle polling is the app's largest allocator, and allocation rate is what a user sees as
  "it's using a gigabyte".** A JS engine keeps its allocator arenas mapped long after the garbage in
  them is collected: a full `Bun.gc(true)` drops the physical footprint from 180MB to 60MB and moves
  RSS *not at all*. So resident size tracks the high-water mark of churn, not what is live, and the
  only way down is to allocate less. Both steady-state polls therefore ask what a file **is** before
  reading what it **says**:
  `lib/claudeSessionReads.ts` gates the open session's 2s re-read on size + mtime + subagent set
  (3ms and no measurable allocation, against ~45MB to parse a 14.7MB transcript), and
  `lib/claudeSessionListCache.ts` refreshes the sidebar list from the SDK's newest entries (a full
  200-session page is ~44MB to derive — listing is not a metadata lookup, the SDK takes every entry's
  summary and first prompt from the transcript itself). Both take size and mtime from the SDK's own answers.
  One minute of idle polling with a session open: **+291MB RSS and 2.1s of CPU before, +45MB and
  0.35s after.** Each token is a gate, never a source — compared only against a previous token, and
  any doubt returns null and re-derives. **Before adding a poll, measure what it allocates**, and
  keep any cache's expiry rare: a 15s TTL on the list cache was itself worth a 45MB burst every
  fourth poll, which is the cost it existed to avoid.
- **The Claude list is refreshed from its newest entries, and only the SDK is asked** (`lib/claudeSessionListCache.ts`).
  A full `listSessions` is ~105ms and ~250ms of CPU here; the newest 20 are ~15ms and ~75ms. The list is ordered by
  last write and every listed field comes from a write, so a refresh reads that head and keeps the cached page from
  the first entry both have unchanged. **Do not stat, read or watch Claude's folder here**: it used to, and the user
  asked for it to go. The head cannot show a session that left from below it, so a full listing is taken for an
  explicit TUI refresh (`ListParams.freshness: 'full'`; a delete happens in the other isolate), a session the page
  did not have (one continued from another removes the other), this process's own delete, and every 5 minutes. A delete by
  another process can therefore show for up to 5 minutes. After three polls with no change the TUI's poll asks every
  ~15s, so a session started elsewhere can take that long to appear. The last page is kept in
  `.brumby-data/claude-session-list.json`: a new process opens on it plus a head, and lists in full within 30s.
  `claudeListHeadSmoke.ts` compares every step with the SDK's own listing.
- **A transcript read made on the render thread is answered by the worker** (`lib/sessionReadDelegate.ts`,
  installed by `tui/opentui/workerSessionReads.ts`; the web daemon installs none). Any code reaching
  `lib/sessionReads.ts` from the main isolate (plan review did, on every selection) parsed and indexed the
  transcript a second time there. Claude always delegates; another provider only until this isolate has
  loaded its runtime, because live turns are kept where they run. A window over `DELEGATED_WINDOW_MAX` stays
  local, since one scan would hold the serial worker against an open. The caller's provider instance travels with
  the read. Browsing 40 sessions: ~9.1s → ~7.8s of CPU. `scripts/sessionReadDelegateSmoke.ts`.
- **`BRUMBY_TUI_MEM_RAW=1` measures churn; `BRUMBY_TUI_MEM=1` measures retention.** Both
  live in `tui/opentui/workerHeapProbe.ts` and both write to `BRUMBY_TUI_MEM_LOG`. The
  retention probe collects before reading, so it can look perfectly flat while resident size climbs
  all night; the raw sampler does not, so a repeating step of the same size in its `objs` column is
  one periodic job, which is how the list cache's expiry was caught.
- **`tui/opentui/memPhases.sh` attributes a phase; `memRun.sh` reports one aggregate peak.** memRun
  hid that the ratchet was on the list path rather than in any one feature. memPhases drives a
  scripted `label:keys:reps:dwell` sequence (`PHASES=`) and prints footprint and RSS after each, so
  "analytics costs 55MB" and "nothing is released when it closes" are separate, visible facts. Run
  it with `MEM_CWD=$PWD` — in an empty temp dir the git, editor and composer phases do nothing.
- **Measure physical footprint, not RSS** — except when chasing churn, where RSS is the point
  (above). RSS counts the resident slice of Bun's own ~2GB binary,
  which is shared and file-backed; it swamps the app's real cost and swings 100MB between identical
  runs. `npm run tui:memrun` reports `vmmap`'s physical footprint, sampled throughout the run
  (a single reading lands wherever the collector happened to leave the heap and varies ~2x).
  `npm run tui:memperf` reports the same split under the test renderer, plus per-isolate JS heap;
  `BRUMBY_TUI_MEM=1` turns on `tui/opentui/workerHeapProbe.ts`, which is the only way to
  attribute memory to a specific VM.
- **The scenario decides what you measure.** Sidebar navigation alone never fetches session
  metadata; you have to Tab into the reader (`KEYS=$'j\t'`) before that path runs at all. A memory
  A/B against the wrong key sequence reports "no change" for a change worth 95MB.
- **A provider SDK must not load until that provider is used.** `lib/adapters/registry.ts` resolves
  adapters by dynamic import for exactly this reason — importing all eight cost ~88MB. The same rule
  applies to anything in `lib/sessionBackend.ts`'s graph: `claudePool` is loaded on demand behind
  `ensureClaudePool()` because it is the *send* path, and the transcript worker never sends a turn
  yet was paying ~31MB to hold a pool it could not use. Its call sites use the synchronous
  `claudePoolModule()` accessor, which **throws** rather than loading, so a use that is not behind a
  send-path entry point is loud instead of a stall on a hot path.
- **Don't spend a whole VM on a small answer.** Session model + context usage had its own Worker for
  isolation from a read that can block for over a second. That Worker re-imported the full provider
  graph — ~95MB of RSS for a model badge. It now runs in the transcript worker
  (`kind: 'metadata'`), which already holds that graph. The isolation survives because the read is
  I/O-bound: it awaits a provider round-trip and yields immediately, so it interleaves with a detail
  read rather than queueing behind one. That is what separates it from a `warm` prefetch, which is
  CPU-bound and must stay off the critical path.
- **Discarded transcripts are collected after 8MB, not after a cache's worth** (`DiscardedTranscripts` in
  `sessionCacheBudget.ts`, one tally per isolate). The limit used to be the cache size: the main isolate compared each
  single eviction with 32MB, so with ordinary sessions it never cleaned up at all. Settled footprint after browsing 24
  sessions, three interleaved pairs: 133-140 → 116-125MB, with `tui:navperf` unchanged and nothing evicted earlier. A cleanup is
  one 12-22ms pause on the render thread, 1.25s after navigation stops. Shrinking the cache itself to 8MB saved no more.
- **Evict every per-session cache together.** `lastFormattedByKey` (in both the worker and its
  client) is keyed by `${sessionKey}|${cardsVariant}`, not by session, so evicting a session from
  the threading cache used to leave its threaded transcript *and* its card array pinned. With four
  variants per session the worker could hold 24 whole transcripts while intending to hold 6.
  `dropLastFormattedForSession` runs alongside every threading-cache eviction; a new per-session
  cache must join it.
- **Load a rare renderer on demand.** `beautiful-mermaid` costs ~21MB to evaluate and `tui/format.ts`
  is imported by both TUIs *and* the transcript worker. It is now behind
  `ensureTuiMermaidRenderer()`, which the worker awaits only for a transcript that actually contains
  a Mermaid fence (`textNeedsTuiMermaid`); formatting itself stays synchronous. The legacy Ink TUI
  bumps a `mermaidEpoch` to re-run its memo once the renderer resolves.
- **Overlays load when first opened** (`tui/opentui/lazyComponent.tsx`). The root imported every
  popover, so Shiki (via `@pierre/diffs`), zod (via the review store) and the editor were evaluated
  on the render thread before the first frame: the App graph was ~150ms and 46MB, now ~65ms and
  32MB. **Not `React.lazy`**: React 19 throttles revealing Suspense content by ~300ms, so every first
  open waited on a timer for a module that arrives in milliseconds (appSmoke caught it). Transcript
  diff cards still need a patch parser and a file order at once; `tui/opentui/pierreLight.ts` loads
  just those files from beside the packages' entry points (~8MB against ~23MB), falls back to the
  entry points if a release moves them, and `pierreLightSmoke.ts` asserts it did not fall back and
  that the order matches `prepareFileTreeInput`. **It loads synchronously** (`require` of ESM): a
  top-level await there made the Git highlight worker drop the messages posted while its module was
  still evaluating. Highlighting imports the full package on demand.
- **Measure memory A/B on a frozen store, interleaved, against a worktree of HEAD.** The live corpus
  changes under you (other agents create sessions, the open one grows), and run-to-run noise was
  ±40MB — larger than most changes. Copy `~/.claude/projects` (plus `settings.json`) somewhere, point
  `CLAUDE_CONFIG_DIR` at it, reset the cwd's `.brumby-data` from a fixture before each run, and
  alternate base/new. On that setup this round measured settled footprint 236-244MB → 180-192MB.
- **A footprint reading is only comparable when `vmmap -summary` shows nothing swapped.** Under system memory
  pressure macOS compresses pages the allocator had already given up; they then count towards footprint and leave
  RSS, so one build reads ~240MB or ~400MB. Three runs in a row landed the high reading on one side of an A/B and
  looked like a regression. Read the SWAPPED column beside it, and rerun a pair in which it is not 0.
- **`memPhases.sh` measures the newest TUI it finds** (`pgrep -n`). With the user's own TUI open it
  used to measure that one, which produced a run where the old build looked 30MB *smaller*. Final
  frozen-store A/B for this round (three interleaved pairs, base = the commit before it): boot
  275-281 → 211-221MB, browse 242-251 → 187-192MB, git 270-285 → 214-225MB, settled 259-267 →
  211-215MB, and the analytics-close spike (290MB) gone.
- **Freed memory the allocators keep is the largest cost, and only the launcher can stop it** (`lib/tuiAllocatorEnv.mjs`). Both
  settings are read when the process starts, so every launcher sets them (`bin/brumby.mjs`, which `npm run tui` goes through, and
  `lib/terminalSession.ts`) and `main.tsx` then drops them, so shells and agents keep the user's environment.
  `MIMALLOC_PURGE_DELAY=0`: Bun's allocator returns freed pages at once (settled 174-184 → 131-136MB when it was added).
  `MallocLargeCache=0`: macOS keeps freed large blocks mapped for good, and reading one big transcript left 50MB there
  (`vmmap -summary`, "Malloc Large (empty)"). Footprint after visiting eight workspaces of four tabs, four pairs: 196-217 → 157-170MB; eight
  tabs in one: 199 → 139MB, peak 244 → 184MB; CPU unchanged. Collecting, `malloc_zone_pressure_relief` and mimalloc's other options free none of it.
  The variable is undocumented; a macOS that drops it just ignores it. `npm run tui:dev` runs without either. `inheritedIdentitySmoke.ts`.
- **The TUI runs a bundle built from this checkout** (`scripts/buildTuiBundle.ts`, chosen by `tuiEntrypoint` in `bin/tui-bundle.mjs`),
  only while every input file is unchanged; otherwise it is built again first. The bundle is what makes a revision of the
  code nameable, which the kept transcripts below need. It is one program with bytecode in it, so a launch parses nothing: first
  screen ~1.0 → 0.4s, launch CPU 1.45 → 0.6s. **In a compiled program `process.execPath` is that program**, and code here starts Bun scripts through it,
  which relaunched the app without end: the build writes the real Bun's path in its place. Packages left out are given by absolute path. The
  build runs the program once (`selfTest.ts`: the renderer and every worker load) and falls back to a script bundle if that fails.
- **JSC settings go with the bundle, never on their own** (`TUI_ENGINE_ENV`). **Bun refuses to start on a `BUN_JSC_*` name it does not
  know**, so the build tries each on that Bun and records the ones it accepts (`engine.json`); another Bun gets none.
- **A worker asked something now and then is stopped 3s after its last answer** (`createIdleStop`, `lib/idleWorker.ts`). Each is a JavaScript
  engine with its own heap; three sat idle beside the transcript worker. Starting one again is ~10ms on its own thread, and 40 restarts retained nothing.
  What a worker remembers goes with it, so its client must know (`workerHas` in the island widget). Settled footprint 88 → 81MB.
- **Image bytes stay out of the renderer's heap** (`sourceImages.ts`): a delivery carries each once, `installImages` files it in the page store and
  puts a getter where the base64 text was, in the message, the threaded message and the card. A new place that keeps image text must go through it, or
  every screenshot is in memory three times. The page store is an unlinked temporary file (`transcriptPageStore.ts`); the SQLite database it replaced cost 4MB.
- **What a session showed is kept on disk and shown again while the provider reports the same revision**
  (`lib/preparedTranscripts.ts`, `.brumby-data/prepared-transcripts`, 0600, 192MB in all). The revision is the SDK's own size and
  mtime plus sub-agents and artifacts (`readTranscriptRevision`; Claude only so far), the provider instance, the tool-card rules
  (`toolCardsRevision`, null when a mod draws cards) and the build. The TUI keeps the worker's whole delivery
  (`preparedDelivery.ts`), so its memory budget is 4MB rather than 32MB; the production web server keeps the last 2,000 messages
  (`lib/preparedWindows.ts`) and answers windows from them (`windowFromTail` must equal `windowForParams`). An unknown revision is always a
  full read. **Written only after the search index has the transcript**, since a kept one skips the sync. Off in dev and from source, and with
  `BRUMBY_PREPARED_TRANSCRIPTS=0`. `preparedTranscriptSmoke.ts`, `preparedWindowsSmoke.ts`, `tuiBundleSmoke.ts`.
- **A long session (16MB or more) is kept as first shown, without its shell diffs** (`provisional`), and the kept copy is replaced once it has been on
  screen 1.2s and they are known. Until then a repeat request is answered `unchanged`. A kept copy's key names the default instance: the first session
  after a launch carries none, and was read from scratch for ever.
- **The worker collects at the end of browsing, not after each session** (`createIdleCollector`'s `later`): a collection walks all that is live, ~17ms each time.
- **Whole-app measurements for the above** (120 real sessions, frozen store): TUI settled 167-170 → 92-99MB, launch 139-144 → 89-91MB, peak
  212 → 137MB, CPU to reopen 20 sessions 3.2 → 1.9s, first visits level. Production web, whole process tree after opening 15 sessions:
  382-392 → 157-167MB on a first run and 110-114MB on later ones; server CPU 4.0 → 4.6s and 3.9 → 2.6s. An empty OpenTUI app is 30MB.
  With the program, idle workers stopped, images set aside and names shortened, on a newer set of sessions: settled 153 → ~80MB, launch CPU 2.1 → 0.6s,
  first screen 1.2 → 0.4s, key to session 150 → ~75ms. **The engine keeps every identifier as a string, in each worker again**, so the build shortens names; traces go through its source map.
- **An open workspace or tab costs its transcript, and transcripts share one budget** (`mainTranscriptBudget`). A workspace's own state is
  ~0.1MB, session list included; footprint levels off after the first few visited. Heaps are ~35-60MB main and ~30MB worker by then, so
  compare `heapStats` with the footprint before looking for something retained.
- **Launching and browsing load neither the Claude SDK nor zod on the main isolate** (~13MB and ~3.5MB on their own).
  Session info goes to the worker for every provider until this isolate has loaded a runtime (`delegateForInfo`).
  Code a launch or a selection reaches checks its input by hand and imports a schema only to act
  (`lib/plan-review/service.ts`, `lib/tamagotchi/store.ts`). `browseSendPathSmoke.tsx` pins it with an
  allow-list (`LAUNCH_PACKAGES`): only the renderer, React and the light patch parser may load at launch. Real app at launch,
  interleaved: footprint 153-158 → 140-144MB, main-isolate heap 46 → 38MB, modules 1,094 → 981.
- **Settle a memory A/B on heap after a collection, not footprint.** A preload that runs `Bun.gc(true)` and reads
  `heapStats()` on a signal, after the same keys in the real app, agreed to 0.3MB between runs; footprint alone ranged
  over 90MB for one build. What is left on the main isolate is mostly code: importing the app is 14MB of heap,
  and live typed arrays outside the native renderer total 0.5MB.
- **Two things that look like levers and are not:** a full `Bun.gc(true)` in both isolates frees
  nothing measurable from the settled footprint (the retained arena is high-water, not garbage), and
  `--smol` changes nothing either. JSC's wasm tier flags (`BUN_JSC_useBBQJIT=0`) do shrink the
  tree-sitter grammars (~12MB), but Bun documents `BUN_JSC_*` as an unstable debugging API.
- **Do not set `NODE_ENV` for the TUI.** Bun leaves it unset, which costs React's development
  build — an `Error` allocated per JSX element for owner stacks, ~6,000 per session opened — and
  defaulting the spawn in `bin/brumby.mjs` to `NODE_ENV=production` did buy that back
  (~27MB peak / ~60MB settled, plus the churn). It also broke running the TUI, because `NODE_ENV`
  is not a React flag: every other module the app and its dependencies load reads it too. It has
  been removed from both `bin/brumby.mjs` and `npm run tui`. **React's production build is
  now reclaimed by a mechanism scoped to React alone:** `tui/opentui/reactProduction.ts` is a Bun
  runtime plugin that rewrites only the `react`, `react-reconciler` and `scheduler` entry shims to
  their production builds, and maps `jsxDEV` (which Bun emits, and React's production dev-runtime
  leaves undefined) onto the production `jsx`. It must run before anything imports React, so
  `main.tsx` installs it and then dynamically imports `start.tsx`. Measured on real sessions:
  boot footprint −27 to −63MB, browse −30 to −60MB, main-isolate heap peak ~120MB → ~80MB.
  Test-renderer smokes and harnesses import `App.tsx` directly and stay on the development build —
  `act()` does not exist in production React. `BRUMBY_TUI_REACT_DEV=1` opts out.
- **A provider's turn loads that provider's packages and no others.** `agentCoordination.ts` is on every turn path and used to import the
  converters that turn `coord_*` tools into each SDK's own form, so any turn loaded the Claude, OpenCode and ACP SDKs, zod and TypeBox, and the
  review store brought `@pierre/diffs`. The Coordinator now records only who a session is (`coordinatorProviderBindings.ts`), and
  each client builds its tools from that (`agentCoordinationSdkTools.ts` for Claude, `coordinatorCopilotTools.ts`, `coordinatorPiTools.ts`).
  App footprint with a Claude composer in use: 182 → 155MB; a Codex turn loads no package. `providerRuntimeBoundarySmoke.mjs` refuses
  any package not listed for the provider.
- **Keep the send path out of read-path modules.** `lib/adapters/claude.ts` is a read adapter and
  was importing `claudePool` for a single `peekClaudeSession` — 30MB of send-path pool in every
  isolate that reads a session, the transcript worker included. It now asks through
  `lib/claudePoolHandle.ts`, which **is the only module that imports the pool**. That handle's
  read-path answer is exact rather than approximate: a warm entry cannot exist unless the pool has
  been loaded, because only the send path creates one and the send path loads it — so "not loaded"
  and "no warm entry" are the same answer, and the caller's existing cold path is correct. Don't
  reintroduce a direct `import … from './claudePool'`; go through the handle.
- **This graph is cycle-laden, so single-module deferrals measure as zero.** `lib/agentCoordination.ts`
  imports `lib/sessionBackend.ts`, which imports every provider's client, which import the
  coordination tools — so almost any one module, imported alone, drags in nearly the whole layer.
  Three separate deferrals were once measured and abandoned because of it (cutting the edges together, above, is what worked): the Claude Agent SDK, the
  coordination SDK tools, and the non-active providers' clients each have a **marginal cost of
  ~0.1MB** inside the full graph, despite costing 30-57MB in isolation. The costs only separate when
  a whole class is excluded at once: with the other providers' clients out, the Claude SDK is 29.5MB
  and zod/typebox (via `agentCoordinationSdkTools`) is 15.5MB. **Always measure the marginal cost in
  the real graph before deferring anything here** — an isolated `import` number will lie to you.
- **The read path is its own module, and the send path loads on demand.**
  `lib/sessionReads.ts` holds every adapter-routed read (list, info, title/tag,
  delete, transcript window, subagents, models, composer options, slash commands,
  diagnostics) plus the shared tail each read ends with — provider-instance
  provenance, inbox ordering, the search-index mirror, and `windowForParams`.
  **Nothing in it may import `lib/sessionBackend.ts`, a provider client, or a
  provider SDK**; adapters load lazily, so a process materializes only the
  providers it talks to. `lib/tui/reads.ts` is the TUI's three read wrappers over
  it (plus the `--attach` HTTP path). `sessionBackend.ts` and `lib/tui/service.ts`
  re-export both, so existing callers are unchanged.

  This is what lets the two isolates stop paying for each other's work:
  `tui/opentui/threadingWorker.ts` imports `lib/tui/reads.ts` rather than
  `lib/tui/service.ts` (72MB → 16MB before its adapter loads), and `service.ts`
  reaches `sessionBackend` and `agentCoordination` only through `sendPath()` /
  `coordination()` loaders, so the main isolate boots without the send path at
  all. Measured on a browse-only run: peak footprint 547MB → 372MB.

  The send path arrives on first use — composer prewarm, a turn, an interrupt —
  and costs one ~94ms import, off the keystroke path. Keep new send-path calls in
  `service.ts` behind `sendPath()`; a static import there silently restores the
  whole graph. `subscribeTuiProtocolRunChanges` is the one synchronous caller: it
  must return an unsubscribe immediately, so it subscribes once the loader
  resolves and its disposer cancels a subscription still in flight.

- **A deferral is only worth what its callers respect.** The live-turn registry
  read (`lib/sessionActivity.ts`) describes turns but is squarely on the *read*
  path: the TUI polls it from boot, every few seconds, to drive live-turn
  reattach and the attention inbox. While it lived in `sessionBackend.ts` that
  poll loaded the whole send path within seconds of startup, so a read-only
  session paid the composer's footprint anyway and the `sendPath()` deferral
  bought nothing. It now answers from `lib/sessionRuntime.ts` and
  `lib/brumbyAttention.ts` alone; `sessionBackend` registers a reader for the
  pending-prompt/permission payloads, which are its own state, and until it does
  there are none — exact, not approximate, because nothing can be pending before
  a turn has run. Browsing now never loads the send path at all (verified by
  tracing the loader), worth ~35MB settled on top of the split.

  **When adding a poll or a boot-time read, check what it pulls.** One
  `sendPath()` call on a timer undoes the whole thing, silently.

# Terminal performance

## OpenTUI performance patterns

- **Poll fingerprint bail-out** in `setSessionDetail`: return `prev` when `rawMessages.length`, last UUID, model, and title are unchanged so React's identity bail-out skips a full transcript reformat on idle 2s polls.
- **`cardDisplayData` useMemo** pre-computes landmarks, bodyLines, diffText, headerMeta for all cards; the render `.map()` reads from this stable cache rather than recomputing per render.
- **Rows are spent on content, and the defaults are compact.** The empty composer
  dock is four rows (`COMPOSER_MIN_HEIGHT`: borders plus two of draft) and grows
  with the draft; a sidebar session is one row outside `comfortable` density,
  with its age right-aligned and the activity glyph standing in for the word;
  the pane title carries state (`● LIVE`, `READING`), not the theme's name.
  The rail's `SESSIONS · PROVIDER` header is painted into its top border (an
  absolute box at `top: -1`, because a `title` string cannot carry the badge or
  the click that toggles the sort), and the first group has no blank row above
  it. Its bottom border carries the sort (`↕ by project`, clickable) on the left
  and the count (`58 of 59`) plus why sessions are hidden on the right — the same
  absolute-box trick at `bottom: -1`, so the filter chips never wrap a note. Marks sit before the age so ages form one flush column.
  The coordinator rail follows the same form: `COORDINATOR · n runs` on top, a
  search row (runs by title, agents by name or task; `/` and Esc as for
  sessions) and the agent-state filter as a chip (`f` cycles it), then the rule;
  its bottom border counts agents and who waits on you (`3 agents · !1 · ✓1`).
  A run is a project-style header — status glyph, title in sentence case, a
  rule to its agent count, then its age, which is what tells apart runs that
  share a prompt. An agent is one row — tree glyph, name in its provider's
  colour, then state glyph and task, the tree and task in the quiet grey. Role
  and provider are not spelled out, and an idle agent with no task says nothing.
  Agents waiting on you are lifted into a NEEDS YOU group at the top (key
  `needs:` + the agent's; the selection follows a row across the lift). Runs sit
  under the sessions rail's date buckets, and This month / Older start folded. A
  run starts folded to its heading once it has ended or has been quiet for a day
  — nothing finalizes many runs, which then say "running" for weeks. A click on a
  heading flips it; `e` opens everything or restores the defaults; a search
  unfolds all. Levels step one column each: bucket, run, agents (tree glyph under
  the run's status glyph). `shapeEntries` in the store does all of it.
  The search, filter and folds live in `coordinatorStore`, so the root's only
  coordinator subscription is the run count for the title.
- **Only the focused surface has a lit border.** The composer dock used the
  focused-pane border colour whenever it was merely open in a stream view, so
  two frames looked focused at once; it is accented only when routed or when it
  can take a key (`composerActive && !composerFocusBlocked`).
- **Place static content outside `scrollbox`** — the scrollbox has a fixed `height: transcriptViewportRows` budget. The live-mode spinner intentionally lives outside it.
- **OpenTUI has one focus slot, and the composer must own it while open.** A renderable mounting
  with `focused` true takes it: the transcript scrollbox remounting after a new session's first
  turn left the textarea reading FOCUSED while dropping every key. Nothing else may be `focused`
  while `composerActive`, and no printable key may be a global shortcut ahead of the composer
  branch (⇧O swallowed drafts containing "OK" — `composerWrapSmoke.tsx` types a capital O).
- **Module-level constants** for static option arrays (e.g. `PROVIDER_SELECT_OPTIONS`); not inside the component body.
- Use **BMP-safe glyphs** (e.g. `●` U+25CF, not `⏺`) — terminal renderers truncate astral chars on Windows.
- **A prefetch must not compete for the threading worker.** The sidebar neighbour prefetch warms the
  worker's own threading/card caches (`warmTranscriptAsync` → the worker's `kind: 'warm'` request)
  and deliberately gets no transcript back. Building and posting a full detail response is most of
  the cost of a read — ~311ms of worker time for eight first-visit sessions against ~47ms to warm the
  same eight — and the worker is serial, so a prefetch shaped as a `detail` spends that time holding
  the queue against the open the user is actually waiting on. The worker's `THREADING_CACHE_LIMIT`
  must stay ≥ reader + panes + `NEIGHBOR_PREFETCH_RADIUS × 2`, or a prefetch round evicts the session
  being read and the cache thrashes itself.
- **Read-ahead makes a kept copy, not a warm cache** (`prepareAhead` in `threadingWorker.ts`). As shipped (`prefetch: 'next'`) the one
  session being walked towards is read once this one is drawn, and its delivery is stored where a reopened session's is
  (`lib/preparedTranscripts.ts`), so opening it is a file read and nothing more is held in memory. Key to finished screen on a first
  visit: 94 → 46ms, CPU level. The older settings (one or two each side) also fill the worker's caches; that is why read-ahead was
  once off altogether, which nothing said and no test noticed. `readAheadSmoke.ts`, `preparedTranscriptSmoke.ts`.
- **The open debounce is adaptive, and that is the point.** `DETAIL_OPEN_DELAY_MS` protects against
  loading a transcript for every session scrubbed past; a session whose detail is already cached and
  mtime-fresh does no read and no reformat, so it opens on the next tick
  (`DETAIL_OPEN_CACHED_DELAY_MS`) instead of paying a wait for work that will not happen. The
  `opensFromCache` test must keep mirroring `refreshSelectedSessionDetail`'s cached-and-unchanged
  fast path — if they drift, the debounce is skipped for opens that really do read.
- **The mounted card window must not depend on which pane has focus.** Browsing used to cap the
  transcript to a small preview and the focused reader mounted `READER_CARD_WINDOW`, so every Tab
  between the sidebar and the reader mounted or unmounted the difference and re-laid it out — 91% of
  commits during focus toggling missed the 60fps budget, worst frame 46ms, against zero over budget
  and 13ms once the window was held fixed. Holding it fixed costs nothing on open because browse-mode
  cards all render collapsed (`expandedKeysForRender`), so a mounted card's cost there is bounded by
  density, not by how many are mounted. (Scrubbing once unmounted the transcript while the selection ran
  ahead of the open session; since every window became a transcript window nothing does, and
  `sidebar-scroll` measures what scrubbing costs now.)
- **Measure with `bun run tui:inputperf`** (`tui/opentui/inputPerf.tsx`) for anything that changes what
  the reader mounts or how a keystroke renders. It drives each navigation surface at key-repeat speed
  and reports the app's own frame canary: commits, how many blew the 60fps budget, and the worst one.
  Each scenario runs in its **own process** — a scenario that leaves the app in an unexpected mode
  (a stray escape on the exit confirm, a `/` reaching the composer instead of search) silently
  mismeasures every scenario after it, and it reads as an app regression rather than a harness bug.
  It is **not deterministic across runs**: scenarios drive the real sidebar, so a run measures
  whichever sessions sit at those positions, and a 12-card session and a 263-card one are not
  comparable. The `cards` column reports what the selected window was actually holding (its
  `readerWindowTotal` gauge) — check it before
  believing any before/after, and interleave A/B runs rather than batching them.
- **A switch to another session mounts a seed, not the whole window** (`READER_OPEN_WINDOW`, 48
  cards around the focus, grown to `READER_CARD_WINDOW` by the ordinary 8-card steps, anchored like
  a slide). An earlier note here said window size did not matter for switching and that growing
  "bought nothing"; once the card pipeline and root were cheap, the cost *was* the mount —
  `BRUMBY_READER_WINDOW` 240/120/60 measured 34.6/25.8/18.1ms of render per switch, with
  `createInstance` the largest share of samples. With the seed: tab-switch worst render 34.6 → 12.9ms
  and over-budget commits 67 → 8; `NAV_PATTERN=tabs` select-to-paint p50 32-35 → 13-16ms
  (interleaved A/B). More, smaller frames follow while the window grows. `tabReaderPositionSmoke` and
  both `readerWindowSmoke` views pass unchanged, which is what says the restore anchors survive.
  The harnesses cannot resolve a few ms against their own variance; profile, below, and A/B
  interleaved.
- **A streaming turn is shape in the root and content in `tui/opentui/liveTurn.tsx`.** The root holds which live
  messages exist, whether a tool has its result and whether there is any text yet (`hasLiveText`,
  `hasLiveReasoning`, `speakingSubagentIds`); the text itself is in a store only the window or preview drawing it
  reads (`useLiveContent`, `useLiveComposerValue`, both paced to the flush interval). The root's copy catches up
  every `LIVE_SETTLE_MS`, for search, the outline and copy. Held in root state, each flush re-rendered the whole
  workspace, and subagent text and tool input were not batched at all. **Do not put streamed text back in root
  state or pass it down as a prop.** A structural change still commits through a functional updater, so a removal
  queued in a transition stays with the persisted reply that replaces it. `bun run tui:streamperf` at 100 deltas/s,
  root renders per second: reply 83 → 8, subagent 101 → 0.6, tool input 200 → 8; CPU ms/s 622 → 515, 505 → 236,
  773 → 527. `liveTurnSmoke.tsx` pins it.
- **A growing reply is drawn by the saved reply's own view** (`card.streaming` → `<markdown streaming>`), never as lines with its code blocks listed below
  them. That older form drew code out of order, and each block's short text was a slice that kept the whole reply as it stood then: 100MB for a 200KB reply.
  Give `<markdown>` the same `tableOptions` / `taskMarkers` objects each render: a new one restyles every block already drawn. At 200KB with 1,000 code
  blocks: heap held 175 → 84MB, CPU 647 → 466 ms/s, frames 43 → 56 a second. `liveMarkdownSmoke.tsx`.
- **What a running turn tells the root goes through one pace** (`turnBurst` in `tui/opentui/turnBurst.ts`). A tool call
  changes the turn when it starts and when it ends, and two stores (the live messages and `liveToolActivities`) each rendered the
  whole root for each. The first event after a quiet spell goes straight through, with everything else its tick changes; the rest
  of a burst arrives together every `TURN_BURST_MS`. **A removal never waits**: it is the handover to the saved transcript and must
  commit in its caller's transition. New turn state the root reads takes the pace too (`useComposerSessionState`'s last argument),
  or its renders come back. At 100 finished calls a second: root renders 199 → 21 per second, CPU 713 → 426 ms/s; at 20 a second
  40 → 21 with CPU about level. `liveTurnSmoke.tsx`.
- **A running turn's cards are formatted once per message** (`createLiveCardFormatter`, `app/liveCards.ts`). The live list
  keeps every message of the turn, so formatting it per flush cost more the longer the turn ran and gave every card on screen
  a new object. A message is replaced when anything in it changes, so its identity is the key: never edit one in place.
  `STREAM_TURN=200` gives the harness's turn that many finished tool calls. CPU and peak footprint, with 200 calls (four pairs, both orders): 408 → 255 ms/s and 514 → 266MB; a turn with none is unchanged.
  They go through the saved transcript's own pipeline, expanded text left unformatted until it is read (`deferTranscriptCardSearchText`):
  1,000 finished calls retain 16MB rather than 35MB. `STREAM_KIND=tools`, `STREAM_SESSIONS=n` and `STREAM_MEMORY=1` measure the rest.
- **What one component draws is a cell, not root state** (`tui/opentui/cell.ts`). The root has the whole app under it, so each
  value it holds as state is a render of everything; it now holds 130, from 292, and `pluginBoundarySmoke.ts` fails above that
  (lower the limit as state moves out). State stays in the root only when the root lays out from it: sessions and selection, windows,
  focus, view, provider, theme. The rest: `useCell` (`useSteadyCell` for a poll, `useWorkspaceCell` / `useComposerSessionCell` for what is
  kept), handed on as the cell.
  - Handlers and effects `get()`. A component draws with `useCellValue`, `<Drawn from={[cells]}>` or `drawn(cells, …)`. The root reads only
    a fact (`useDerived`, a primitive) or a small collection (`useDerivedData`). `useDerivedCell(cells, read, deps)` works a value out.
  - **List every cell the code reads.** One left out never updates the screen. Tests throw for that, and for a plain `get()` while the
    root renders. The perf harness turns both checks off (`guardRootReads(false)`): they cost ~4ms a tab switch, which read as a regression.
  - **A derived cell stays the same cell when its value comes out equal**, so one changed dep at the head of a chain stops there. Without it
    every rail row rendered on each tab switch. So never return a fresh `{}` as a
    "something changed" signal: it is equal to the last one (the strip kept a disabled plugin's item). Return what it stands for.
  - **A cell notifies before the render its caller also asked for.** A request that is answered once (open this, then clear it) stays state, or
    its effect runs against the previous render. `useCellEffect`'s `alsoOn` is only for an effect that is right to run twice.
  - A hook that would subscribe the root goes in a component that draws nothing (`StripItemsFeed`). A plugin service that changes often is a
    `liveService` (`shell/liveServices.ts`): only surfaces declaring it render.
  - Root renders: typing in the session search 49 → 0, the command palette 48 → 0, the `/` menu 47 → 8. Render time per key 3.2 → 1.3ms,
    3.0 → 0.6ms and 3.2 → 0.8ms. Browsing is level; a tab switch and a workspace switch cost ~0.4-0.6ms more, for the ~50 `Drawn` regions
    visited whenever the root does render. `rootStateSmoke.tsx`.
- **A step along the rail moves a highlight, not the selection** (`app/railBrowse.ts`). The selection is the root's, so a step used to render
  the whole app to move one row's colour, and again when the session opened. The highlight is a cell; the session it rests on is
  selected, placed in its window and drawn in one render, once its transcript is read (or 150ms later). A step on its own opens at once; steps closer than 200ms
  are one movement, and only its end opens. **Any key but a rail step selects the
  highlighted session first** (`flushSync` at the top of the root's key handler), and `setSelectedSessionKey` ends the browsing, so
  new code never sees a highlight ahead of the selection. Render per step with `j` held 6.4 → 1.9ms, per session opened ~22 → ~16ms; what
  is left of that is mostly the new transcript's cards. `railBrowseSmoke.tsx`.
- **A window mounts two screens of cards until it is read** (`read` in `SplitTranscriptPane.tsx`: focused, or scrolled up), then the six that
  reading needs. With more than two panes the focused one keeps two screens and a slide, and one that only follows its end a single screen (`GRID_MARGIN_ROWS`).
  Browsing used to build the other four for every session passed. The window's row budget is also held through small changes of
  height (`heldRowsRef`): a dock opening moved its far edge by a card, which can be a hundred rows of Markdown. Cards added above hold the
  text still unless the view is **at the bottom**, never merely `followTail`, which the wheel leaves set. `openedWindowSmoke.tsx`.
- **A card is as few renderables as its look needs.** A box that only pads becomes a margin on the text or padding on the card, and the
  scroll markers are one text, not a box and a text per row (a fifth of what an open built). With the above: render per session opened
  16.6 → 11.2ms, per tab switch 11 → 8ms. Check a change to a card with `viewSpecParitySmoke.tsx`.
- **Setting state to an equal value usually still renders the component once**, so the root's state hooks are `useDistinctState`,
  whose setter skips equal values (`useWorkspaceState`'s does too). Root renders
  per selection or tab switch 3 → 2, per view change 1.5 → 1, and commits per streamed delta 3 → 2. `INPUT_COUNT_SETS=1` with `INPUT_COUNT_RENDERS=1`
  lists who sets state and whether to an equal value. `liveTurnSmoke.tsx`.
- **`tui:streamperf` runs React's production build**, as the app does; `STREAM_REACT_DEV=1` gives render times.
- **Everything that moves steps on one clock** (`app/animationClock.ts`), so markers of a kind move together. Beats fall on
  multiples of their period, so use a multiple of `ANIMATION_STEP_MS`. Never `setInterval` a frame counter: use `AnimatedCells`.
- **An idle app must not re-render its root, and must not animate fast.** The live-turn registry
  poll (every 1.5s from boot) stored fresh `waiting`/`attention` arrays per poll, re-rendering the
  root — mounted transcript included — 20 times per 30s idle with nothing changing; equal arrays
  now keep their identity (`idleRenderSmoke.tsx` reads `readRootRenderCount()`). And every spinner
  step was then a whole OpenTUI frame (see `AnimatedCells`), so the "on standby" idle
  ticker ticks at `IDLE_TICKER_FRAME_MS` (400ms), not an in-progress spinner's 80ms. Together:
  settled idle CPU 1.45s → 0.49s per 30s. **Before adding a poll or an animation, check it does
  not commit the root or paint on every tick.**
- **Browsing hands one window from session to session** (`tui/opentui/previewWindow.ts`). A session selected
  from the rail is shown in a window without being a tab. That window was dropped the moment the selection
  moved and rebuilt when the next session opened: the pins, split tree and measured height each changed twice,
  and the tab strip closed and reopened, so the transcript jumped two rows up and back. The last preview now
  waits, with its tab, until the next session takes its place. Root renders per selection 10 → 5 (`sidebar-walk`).
  **Anything derived from the pins must tolerate a pin that is neither a tab nor the selection.**
  `previewWindowSmoke.tsx` samples every frame between, because the settled frame is identical.
- **Only a renderable on the screen can ask for a frame** (`frameRequests.ts`, installed in `start.tsx` and `testRender`).
  OpenTUI also drew one after every React commit, while building a renderable and while throwing one away. Setters, `add` and
  `remove` ask for their own, so nothing else is needed, except by something drawn from refs (a post-process painter, a frame
  callback): that calls `useFrameOnChange` or it paints stale. The hover highlight waits 120ms after the last wheel tick; lighting
  each passing row had added frames. Wheel over a real transcript: 50 → 31 frames for 30 ticks. `frameRequestsSmoke.tsx`.
  `tui:streamperf` reports frames per second and how many changed nothing (`STREAM_DEBUG_FRAMES=1` says what asked): a turn that is
  only waiting draws none; a reply at 20 deltas/s, 43 → 24 unchanged of about 170-190.
  `ThemedBoxRenderable` (`borderThemes.ts`, the app's `<box>`) also ignores a border or background equal to the one it has: OpenTUI compares
  a border array by identity and a background not at all, so `border={['top']}` or an `RGBA` made in render asked for a frame every render.
- **What moves writes its own cells and draws no frame** (`AnimatedCells` in `app/cellAnimation.tsx`; tab strip in
  `app/tabSpinner.ts`). OpenTUI has no partial repaint, so each step used to redraw the whole scene: on a quiet session 50 of
  the 53 frames drawn every 20s were the idle ticker's. A step writes the run straight to the terminal (`nativeSession.write`),
  and any real frame paints that same look. **A step also spoils the renderer's record of its cells**: frames send only what
  differs from that record, so a marker stopping on the last painted look would be left as it was (`cellAnimationTerminalSmoke.ts`, a real PTY). It covers spinners,
  pulse and flash statuses, tool markers, tabs, notices, the pet, the island's bars, the desk's tape, and clocks (`ClockCells`, with
  `useBeatValue` re-rendering its owner only when the time changes width). A new mover uses `LiveCells`; assert it with `watchCells`. **The hit test decides whether a cell is visible**, so
  nothing is drawn over a menu or a modal's dimming.
  Without RGB or the mouse it falls back to frames. `captureCharFrame` does not see steps: a smoke counts the writes. A
  `<text>` ignores `renderAfter`, so the run is a box over it (`selectable` lets a selection start there), and cells of a painted buffer
  hold pool ids for non-ASCII characters, never code points. `cellAnimationSmoke.tsx` (four mutations verified). The idle ticker also stops
  while the terminal reports it is blurred (`useTerminalBlurred`).
- **An open composer is not a composer in use** (`useComposerEngagement`, `sessionPrewarm.ts`). "Open" is saved and restored with the
  workspace and survives a switch, and taking it for intent started a Claude CLI, each MCP server it configures (~650MB of processes)
  and the send path (~45MB) at launch, and resumed the session, with nobody typing. A session is warmed when its composer is opened by
  the person or takes a key; every provider follows the one rule. `composerEngagementSmoke.tsx` (three mutations verified).
- **Browsing must not start send-path runtimes that selection does not need.** Composer
  affordances (slash commands, options) read on the main isolate where they share a warm runtime
  (Claude pool, Copilot/Pi session, Codex app-server); OpenCode has none, so its affordances read
  in the transcript worker (`readTuiComposerAffordancesAsync`) and the main isolate's
  `opencode serve` (~500MB) starts at composer engagement. Every provider warms on
  composer engagement (`shouldPrewarmTuiRuntime`): warming Pi on selection loaded Pi's SDK into the
  main isolate (~130MB) for a cold open that now measures 0.2-0.6s.
  **Codex too**: its prewarm is the first send-path import, so warming on selection evaluated the
  whole send-path graph on the render thread at every launch. And the **Teammates badge**
  (`TeammatesAttention.tsx`) observes a conversation's Coordinator only once the read-only ledger
  says it has a team (`readTuiHasSessionCoordinator`) — observing loads `agentCoordination.ts`, and
  it did so for whichever conversation was selected. Together: TUI footprint −35-40MB, boot CPU
  −0.3-0.7s. `browseSendPathSmoke.tsx` traces module resolution through launch and browsing; each
  of the two was verified to fail it on its own.
- **A switch hides the workspace left and shows the one returned to** (`KeptWorkspaces.tsx`, React's `Activity`). It keeps one hidden workspace, for
  2 minutes; a resize, closing it, or leaving it mid-something (`runtime.passing`: a menu, a drag, a streaming reply; add new transient root state there)
  builds it again. Hidden, effects are off, so **an effect's cleanup must be undone by running the effect again**, and `findDescendantById` skips it.
  Plugin views still mount afresh (`WorkspaceVisitContext`). State from the spaces goes through `useSpacesState`, which holds still for a workspace that is not
  on screen. Between two workspaces of 120 sessions: render per switch 26-29 → 8.2-8.5ms, for ~2MB of heap. `keptWorkspacesSmoke.tsx`.
- **The last tabs stay mounted, hidden** (`KeptWindows.tsx`): six at most, two minutes, 8MB of transcript together, never a running session or one only
  browsed past. `scope` is all that a hidden transcript would not be told of; add to it whatever else changes how one is laid out. A tab switch costs
  ~40% less CPU for ~6MB. `keptWindowsSmoke.tsx`.
- **`layout-changed` fires before `node.height` is current**: read `getLayout()` there, or measure on the next `frame`. A row window that measured late
  mounted and dropped the same rows for ever, a whole core for as long as a 40KB list reply was on screen. `longListReplySmoke.tsx`.
- **A first visit remounts the whole root, so a remount must not re-learn what the workspace
  already knew.** State a mount re-derives (measured sizes, `bootstrapped`, the restored reader
  state, the live-turn registry's last answer, reported models, provider instances) is
  `useWorkspaceState(key, initial, false)`, and setters fed by a re-read keep the old value when it
  is equal — a fresh empty array is a root re-render. The surface-geometry epoch bumps only while a
  surface window exists. Measured with `INPUT_SCENARIO=workspace-switch` (`INPUT_COUNT_PROPS=<Component>`
  names the props that changed): commits per switch 16 → 10, frames over budget 18-22 → 11-12 for
  18 switches. What remains is the mount itself: ~17ms of render on the fixture. The 60-80ms outliers are full
  garbage collections of the harness's heap (`BUN_JSC_logGC=1` prints one beside each), so do not judge a change by
  the worst render.
- **The session rail always mounts a window of its rows** (`VirtualSidebarRows`), with 8 rows past each edge. It used to
  mount every row up to 160 sessions, and beyond that a whole viewport each way, so each workspace switch built ~110 of
  120 rows; now ~40. **A virtual list must not sync before its first layout** (viewport height 0): it dropped the rows it
  had just mounted and built them again on the layout event, transcripts included. `virtualSidebarSmoke.tsx`.
- **`tui.json` is on the save path of every session visit**, so reader states are kept small:
  default states are not stored and the rest are capped (`MAX_TUI_SESSION_READER_STATES`), merged
  inside the synchronous read-modify-write (`tuiStateSmoke.ts`).
- **`bun --cpu-prof --cpu-prof-md` is how to attribute a frame, and `inputPerf`'s render/commit
  split is how to decide what to profile.** `INPUT_DEBUG_PROFILE=1` prints every over-budget frame
  as `actual=` (React render CPU) against `commit=` (everything after the commit: OpenTUI's apply,
  Yoga layout, paint). On a real-session `tab-switch` run the split is unambiguous — 879.6ms actual
  against 25.7ms commit on the worst frame, 55.5/0.4 on a typical one — so the switch cost is React
  rendering the root, **not** the terminal painting it. Do not read the aggregate profile the other
  way round: OpenTUI's `onLifecyclePass`, `bufferDrawBox` and `yogaNodeCalculateLayout` dominate a
  profile by sample count because they run every frame in the render loop, which says nothing about
  what makes one frame long. Two more traps in that output: rank by **sample count**, never by the
  attributed self-time (a single sample landing before a long native call is credited the whole
  gap — `readContextForConsumer` showed 1.51s from one sample), and the edge counts under
  "Called by"/"Calls" are samples, not invocations, so 645 there was 18 real `git` spawns.
- **`findDescendantById` is a full-subtree walk, and the reader used to call it on a timer.**
  OpenTUI 0.9.19 recurses through each level in layout order; under a mounted transcript that is the interior of every card. The scroll-slide and
  tab-restore fixups call it up to `READER_FIXUP_MAX_TRIES` times on a 16ms timer, and it profiled
  at **9.7% of all CPU** during tab switching. `findReaderCard` scans to
  `READER_CARD_SEARCH_DEPTH` instead, which is where a card box actually sits, and falls back to the
  full search. `scrollChildIntoView(id)` does the same walk internally. With a mounted row ref,
  pass the renderable directly. OpenTUI also reapplies the request after layout, so `VerticalTabs` needs
  neither a timer nor a root layout listener (`verticalTabsSmoke`). **This is a CPU reduction, not a measured frame win**:
  interleaved A/B on `tab-switch` and `reader-scroll` could not resolve a difference in worst frame
  or over-budget count either way, which is what you would expect from work that runs on a timer
  between commits rather than inside one. Do not re-litigate it with those harnesses; the profile is
  the measurement of record.
- **A poll that reads layout must skip when nothing moved.** The sticky-header poll walked every
  mounted card's `child.y` (a native layout read each) eight times a second; at the tail that is the
  whole card window, and it was the largest share of main-thread samples while a session sat open.
  It now compares scrollTop, content height, viewport height and child count with its last run
  first. With a transcript growing once a second: 2.28s → 0.99s of process CPU per 31s.
- **No `startTransition` in the terminal UI.** From OpenTUI 0.9.19 a transition is a real one: it renders in slices and starts over
  whenever another update lands meanwhile, so an opened transcript could show up to ~6s late while a turn streamed (before, it ran at
  once). Updates made in one callback already commit together, which is all it was used for; `pluginBoundarySmoke.ts` refuses it.
- **Coloured runs are read, not mounted: `<SpanText>`, never `<span>` in a `<text>`** (`tui/opentui/SpanText.tsx`). Each span
  was two React fibers and an OpenTUI text node, walked again on every change, and a transcript held more of them than of all else
  together: on the streaming fixture text nodes and their strings 1,408 → 290. (Fewer objects, not faster frames: render time per press was level in the six `tui:inputperf` scenarios compared.) It takes the same children, builds the runs from the
  elements and sets them as `content`, keeping the old object when nothing differs; a component among the children falls back to
  `<text>`. A plain string on a hot path goes in `content=`. `spanTextSmoke.tsx` compares both cell for cell;
  `pluginBoundarySmoke.ts` refuses new spans in core and plugins.
- **A reader card's body lines share one `<text>` per background** (`groupLinesByBackground`).
  Each line was a box and a text, and mounting renderables is what a window slide spends its time on
  (`createInstance` was a quarter of the samples). Spans carry each line's colour and `<a>` links
  still paint link cells inside them. Worst React render: split-reader 62.9 → 42.1ms, sidebar-scroll-alt
  41.9 → 32.1ms, card-page 11.5 → 7.0ms. The same rule then went to the reader's diff rows (seven
  texts a row → three: the bar and note marker stay apart, being unselectable) and the plain-diff,
  markdown-fallback and stream diff-preview lines: 9.0 → 7.5 renderables a card on the card fixture,
  card-wheel-sustained over-budget commits 27-35 → 8-10. `INPUT_COUNT_NODES=1` (and
  `INPUT_DUMP_CARD`) shows what a card is made of. In the stream views a body that is one paragraph of
  plain text, `**bold**` and `` `code` `` skips `<markdown>` entirely (`isPlainMarkdownParagraph`): the
  inline span renderer draws it identically, and `plainMarkdownSmoke.tsx` compares the two cell for cell
  (characters, colours, attributes) on every accepted sample and checks the constructs they draw
  differently are refused — `_`/single-`*` emphasis, `~~`, links (styled cyan by one, underlined by the
  other), entities, blocks. The reader card's markdown branch takes the same gate (card fixture: markdown 129 → 22, code 151 → 44,
  1,797 → 1,690 renderables). Stream fixture: markdown renderables 180 → 30, code renderables 225 → 75,
  wheel ticks that moved the transcript +8% (stream) / +15% (transcript). The link-target and bracket
  checks overlap on purpose; removing either alone still refuses links. Per-tool row boxes remain:
  they are click targets.
- **Leaving the collapsed preview expands the tail first** (`READER_EXPAND_FIRST` 16 cards, then
  `READER_EXPAND_STEP` 40 per frame). The reader's first focus flips every default-expanded card at
  once — ~130 bodies, a 39-43ms commit (counted with a memo comparator: `isExpanded` and `display`
  are the props that change; giving collapsed cards a null `syntaxStyle` changed nothing, so that
  is not it). Staged only while following the tail, where sticky scroll holds the bottom:
  `INPUT_FOCUS_TRACE=1` reads 0 rows from the bottom on every frame through the stages. focus-toggle
  worst render 42.6 → 15.3ms. Staging needs the viewport actually at the bottom, not just
  `followTail`: the preview scrolls under the wheel without clearing it, and staging there drifted
  the view down over several frames. Scrolled up, the expansion lands in one commit and anchors the
  first visible row through the slide fixup (`kind: 'anchor'`) — before this the view jumped 132
  cards on that commit. `readerFirstFocusSmoke.ts` runs both cases through `INPUT_FOCUS_TRACE`
  (`1` and `detached`); removing the anchor was verified to fail it.
- **What is left in sustained stream scrolling is OpenTUI's native frame, not this app.** Profiled
  after the changes above: `sceneFrameStep` (native layout + paint) is ~40% of samples and React
  ~19%; the mounted window does not matter (160 and 240 cards measured the same). The harness itself
  was ~10% (a `findDescendantById` per press, now cached). Further gains here need OpenTUI's paint
  or fewer cells changing per frame, not a smaller React tree.
- **A tab switch selects and places the window in one render** (`switchToTab`). An effect used to move the
  session into the window after the selection had rendered. Only plain tab switches may use it: callers of
  `selectTabSession` that also change the layout would place from the layout before their change (it reopened a
  window being closed). What was restored for a reader is a ref (`restoredReaderStateRef`), since only effects read
  it. Commits per switch 14.2 → 9.3, root renders 4 → 3 (`INPUT_COUNT_RENDERS=1`,
  tab-switch at 500ms a press). No smoke pins the count: a paused reader's own restore render hides the difference.
- **The transcript scrollbar's thumb never steps one row back on a height correction** (`steadyThumb` in
  `app/ScrollMarkers.tsx`). A window slide can find the transcript a row longer than estimated, a frame after the
  scroll, and rounding moved the thumb against the wheel. `readerWindowSmoke` failed on it about one run in six under
  load; reproduce such a failure with four copies at once.
- **A workspace switch draws its transcript in the mount's own render**: `sessionDetail` starts from the workspace's
  loader entry instead of null, which had cost a second whole-root render to fill an empty window. 19 switches at 600
  messages: root renders 39 → 19, commits over budget 28 → 19, render time 496 → 414ms. **Measure it with
  `INPUT_FIXTURE_MESSAGES=600`**: the default 10,000-message fixture is larger than `TRANSCRIPT_CACHE_BYTES`, so it is
  evicted as its window unmounts and always reloads (real sessions here are 0-19MB). `previewWindowSmoke.tsx`.
- **What an open asks of a whole transcript is answered from what the worker sent with it**, never by walking the messages
  on the render thread: history is delivered packed, so one walk decodes every page. Per page, `rawHeaders` / `threadHeaders`
  (prices, prompts, tasks, whether it was compacted); per transcript, the pull request it opened. A new question becomes a header
  and a getter on `RawDocument` / `ThreadDocument`; `.array()` in an open path is the bug. `transcriptSourcePagesSmoke.ts` counts pages decoded.
  Slowest tenth of root renders while browsing: 4.6-7.5 → about 3ms.
- **Rank root costs in the real app, not the harness.** With React's production build a root render is ~1.5-2ms, and hooks are little of it.
- **Never call `Bun.shrink()` on the render thread.** It throws away all compiled code as well as garbage. The clean-up of discarded transcripts called
  it, and the next root render took 25-40ms to compile everything again: that was the stall every ~8s of browsing, long blamed on the engine and on
  the root's size. `Bun.gc(true)` frees the same transcripts: slowest root render 34-42 → 6-7ms and CPU ~15% lower over 30 sessions, footprint level. The
  collection is itself a 12-22ms pause, once navigation settles. When a render is slow once, log what ran just before it.
  `sessionCacheBudgetSmoke.ts`.
- **The app-state file for outside readers is written at most every 2s** (`PUBLISH_EVERY_MS` in `lib/plugins/useModAppHost.ts`): it is encoded and
  written on the render thread, and was written for each session passed. Plugin views still see each change at once.
- **A Claude session's model comes from the transcript read** (`withTranscriptModel` in `lib/tui/reads.ts`). Claude's
  model listing always answers null, so every session opened spent a worker request and a root render to show
  `model:auto`. The composer's own request is only for a target whose transcript nobody is reading. Root renders per
  session browsed 4 → 3. `transcriptModelSmoke.ts`. It is for display and cost only; a turn still sends the override.
- **Plugin code renders only when what it is given changes** (`lib/plugins/steady.ts`). Every host that mounts a plugin's
  component, terminal and Web, does it through `steady(View, events)`: named callbacks keep one identity and call the
  host's latest, and a small record rebuilt with equal contents (`services`) counts as unchanged. Before this, an open view was
  rendered whole on every root render, since each passed new closures. Name only callbacks that are called later, never one called
  while rendering. Core chrome that takes many callbacks uses it too (`SidebarFilters`, `WorkspaceTabs`); it costs ~5-10us itself, so
  a component that small is better left alone. A plugin polls with `usePolledRead` and reads the app with `useAppValue`;
  something always on screen uses `useBackgroundRead` (plugin-architecture.md); `pluginBoundarySmoke.ts` refuses a timer of a plugin's own, and `steadySmoke.tsx` mounts the real hosts.
  The shell overview is `useSteadyValue`, so the bar renders for a difference in it, not for each thing it is made from.
  `INPUT_COUNT_RENDERS=1` now says which renders changed nothing on screen, `INPUT_OPEN=git,editor` measures with those windows open,
  and `bun run tui:surfaceperf 0 1` reports what each surface costs at rest.
- **`tui:inputperf`'s frame time leaves out `yieldFrame`.** OpenTUI's loop yields after each frame callback and React
  commits land there, so every commit was also counted as a slow frame: tab-switch read 41-48 frames over budget
  and has 3-4. Frame numbers recorded before December 22, 2026 carry that error; commit numbers do not.
- **`tui:inputperf` samples the scene with `lastSceneTimeMs`**, not by wrapping `root.render`: 0.6
  removed the JS paint pass, and every scenario had been exiting before measuring anything.
- **Measure with `bun run tui:navperf`** (`tui/opentui/navPerf.tsx`) before changing any of this. It
  mounts the real root against your local sessions and reports the metrics logger's `nav.*` rollup:
  `select-to-open` (debounce), `open-to-detail` (worker read), `detail-to-paint`, and
  `select-to-paint` — the number the user feels. It lists every project; scoped to its scratch folder it had one session and reported `n=1`. `NAV_PATTERN=down|pingpong|scrub|tabs` covers
  first visits, cached revisits, fly-by scrubbing, and switching between open tabs. Current settled navigation is ~50–85ms p50, from
  ~210ms. The harness flushes on a frame cadence on purpose: React's scheduler is driven by `act()`
  under the test renderer, so a single flush followed by a long sleep reports every state update as
  taking the whole sleep.

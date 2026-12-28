# Coordinator

## Interactive Coordinator in the TUI

`⌃K t` opens `tui/opentui/TeammatesPopover.tsx` for the conversation the reader is on — the TUI's
counterpart to the web's `CoordinatorConversation`. It is **session-scoped where
`CoordinationPopover` (`⌃K a`) is run-scoped**: promoting a chat to lead of a Coordinator run is a
property of that chat, so the two answer "who is helping me here" and "what is every run doing".
Enable/turn off, the continuation toggle, delivery reconciliation, teammate recovery and the roster
all go through `lib/tui/service.ts`'s `readTuiSessionCoordinator` / `sendTuiSessionCoordination`,
which mirror `app/api/sessions/[sessionId]/coordination/route.ts` action for action so the daemon
(`--attach`) path is the same request.

- **The delivery half was already done.** `streamTuiSessionTurn` goes through
  `withCooperativeInbox`, so teammate mail, the lead context and the shell fallback client reach a
  TUI turn exactly as they reach a web one, and `sweepInteractiveCoordinator` drives automatic
  continuation server-side. What was missing was only the control surface.
- **State lives in `tui/opentui/interactiveCoordinatorStore.ts`**, following `coordinatorStore.ts`:
  the panel subscribes and is `memo`'d, and the root's only subscription is the open/closed boolean
  (`isInteractiveCoordinatorOpen`), which its key dispatcher reads imperatively. A coordinator
  refresh must never reach the root.
- **Worktrees are a run setting the lead can flip** (`w` in the panel, the checkbox on the web): `configureInteractiveCoordinator({ useWorktrees })` updates the run row and the live controller. It applies to teammates started afterwards; a running teammate keeps its checkout.
- **The feed starts on open, not at boot.** Reading coordination state loads
  `lib/agentCoordination.ts`, which imports the send path; a surface the user may never open must
  not be what pulls ~56MB in. The read itself is assembled from `lib/sessionActivity.ts` rather than
  `readViewSessionRunning` for the same reason.
- **Session rows carry their team's mark, read from the ledger alone** (herdr's rollup: the
  sidebar says which chat's team needs you without opening anything). `tui/opentui/teamAttentionStore.ts`
  polls `readTuiInteractiveAttention` from boot, so it goes through `lib/coordinatorLedger.ts` — a
  read-only ledger open plus the row mappers and snapshot windows `agentCoordination.ts` also uses —
  and **must never reach `coordination()`**: that would load the send path for every browse-only
  session. `teamAttentionLedgerSmoke.ts` traces module resolution to pin it and checks the light
  summary agrees with the Coordinator's. Results carry ids, and each client subtracts its own
  reviewed markers (TUI files, web `coordinator:seen:v1:*`) — counting raw results left a
  permanent `✓ n` on every team that had ever finished a task.
- **A close keeps the session and its last read**, so reopening the same conversation paints its
  roster immediately; switching conversations drops the read, because another chat's roster under
  this one's heading is worse than a blank one.
- **Teammate notifications fire on transitions, never on what a read already held**
  (`lib/coordinatorSignals.ts`, herdr's rule). The store baselines each conversation's first read,
  so launching the TUI or selecting an old chat replays nothing; a user taught that notifications
  are noise stops reading them. Quiet requires positive evidence of looking: the panel open on that
  conversation AND the terminal not known to be blurred (unknown focus counts as focused). The
  root subscribes with `subscribeInteractiveCoordinatorNotifications`, which pushes events without
  touching root state. A claimed task with no observed turn for `COORDINATOR_START_STALL_MS` reads
  as stalled — "nothing observed", never "not delivered". Delivery waits `COORDINATOR_NOTIFICATION_DELAY_MS`
  and re-checks the signal and focus when it fires (herdr's toast delay), so an approval answered
  within a second never interrupts anyone. Both rosters sort by `coordinatorRosterOrder` (herdr's
  priority panel), so **TUI selection is by teammate id, never index** — a reorder would otherwise
  retarget `m`/`r` to whoever moved into the row. Opening a teammate's transcript reviews its results.
  `backgroundAgents` (from the Stop hook's waiting registry) keeps a teammate working after its turn
  ends — background subagents/monitors and scheduled wake-ups count, **a background shell alone does
  not** (herdr #3414: a dev server would otherwise hold it "working" forever). Copilot feeds the same
  registry from `tasks.list()` (`refreshCopilotBackgroundTasks`, on turn end and on
  `session.background_tasks_changed`); it must never mark a session with a live turn, and the
  running check **after** the RPC is the load-bearing one. Alert delivery is herdr's `ui.toast.delivery`:
  `l` in the panel cycles desktop → in-app → off, persisted in `tui.json`, and a non-default mode is
  stated in the panel header (the footer drops hints when narrow). `i` interrupts the selected
  teammate: a **managed** teammate's turn runs in this process, so the external cancel flag would
  never be read — `interruptInteractiveAgent` interrupts its live session instead, and the task stays
  owned. `p` cycles which provider staffs the **next new** teammate (web: a select); the set is
  durable per conversation (`teammate_providers`, schema v23) because failover after a restart must
  know what the team may staff, and a provider choice never re-provisions an existing teammate.
- **A roster row is a sentence, and the lead heads the roster.** State glyph in
  its colour, name, the teammate's task and how that stands, then what the host
  last saw. With the task on the row the TASKS list keeps only tasks no row
  shows. The lead's row can be moved onto and opened but is never `selected`:
  every roster action is something the lead does to a teammate. "this
  conversation" marks the agent whose chat the panel was opened from, which is
  a teammate when it was opened from a teammate's transcript. Below 70 columns
  the rows stack instead — a status cut to fit says nothing.
- **From `SPLIT_MIN_WIDTH` the panel is two panes**: roster and task board on
  the left, the teammate under the cursor on the right (whole task title, paths,
  last word, what to press), then the run and settings. Both panes are built as
  pre-fitted `PaneRow`s (`wrapWords`), so the height is counted rather than
  estimated. Below that width it is the stacked layout, which is what the
  smokes drive (110 columns and narrower). The body reserves one column for
  the scrollbar: laid out to the full width, an overflowing panel shrank each
  row's first cell — `resumingCODEX`, a warning glyph with no space after it.
- **A reused box keeps the padding of what it replaced.** The roster box sits in
  the slot the "none asked yet" row occupies until the first teammate exists;
  OpenTUI left that row's `paddingTop` on it, a stray blank row no source line
  explains. State the zero.
- **The panel's height follows its content**, with a floor of 12: the scrollbox has its own 6-row
  minimum, and below that the footer draws *outside* the border. `bodyRows` mirrors the sections, so
  a section added without updating it costs a blank row or a scrollbar — not the twenty empty rows a
  fixed height cost. Both bounds are pinned in `teammatesPopoverSmoke.tsx`, in the empty state (where
  the floor bites) and with a roster (where the cap does). Reviewed-result markers persist in
  `lib/tui/coordinatorReviewed.ts`; in memory, a restart re-flagged every result. Pinned by
  `scripts/coordSignalsSmoke.ts` and the store smoke.
- **A lead is woken once its teammates' mail settles** (`INTERACTIVE_LEAD_WAKE_SETTLE_MS`, 2.5s
  after the newest message). Teammates given work together finish together; waking on the first
  result spent a lead turn on it and a second on the rest half a second later — results the lead had
  usually already read through `coord_status`. Measured live with a Codex lead: two automatic turns
  per round became one. A window cannot cover teammates finishing seconds apart, so while another
  teammate is still on its task the wake also waits for it, at most
  `INTERACTIVE_LEAD_WAKE_MAX_HOLD_MS` (45s) after the oldest unread result.
  `coordInteractiveSmoke.ts` pins both. **Verify sweep changes against a fresh
  process**: `next dev` hot-reloads route code but the old module's sweep timer keeps running, so a
  live check against a long-running daemon measures the previous build.
- **Host ownership comes from a user, never from a sweep.** `sweepMailboxes` starts at module load in
  every process that imports `lib/agentCoordination.ts` — the AHP sidecar `agent-viewer web` spawns
  included — and resolving a lead identity claims the run. So `sweepInteractiveCoordinator` works only
  runs this process already owns: a team enabled from the TUI, whose TUI then exited, was taken over
  by the always-running sidecar, and the restarted TUI and the web both showed "Running in another
  host" with nothing to act on. A dead owner is adopted by a **UI read** instead
  (`adoptOrphanedInteractiveHost`, called only from the coordination route and the TUI read), which
  never displaces a live owner. `coordInteractiveHostsSmoke.ts` runs a real sweeping sidecar process.
- **An unconfirmed request locks the panel.** The idempotency key makes a *replay* safe; it cannot
  make a second, different mutation safe while the first's outcome is unknown. A failed action is
  kept verbatim and only `r` (replay the same `requestId`) or `e` (discard) may follow it — the
  web panel's `locked` rule, and the easiest thing to lose in a port.
- **The panel owns every keystroke while it is up**, like every other popover here: a `⌃K` sent into
  it is swallowed, not re-armed. `appSmoke.tsx` pins the chord and that Escape closes it;
  `teammatesPopoverSmoke.tsx` pins enable, roster activity, inspect, drafts, continuation, the
  unconfirmed gate and turn-off against a real seeded run.
- **A modal is a scrim plus a panel, and the panel must sit above it**
  (`tui/opentui/layers.ts`). While any modal in that list is up the root's scrim box dims and
  desaturates everything painted below it (`paintModalScrim`, run as the box's `renderAfter`, so
  it is a pass over the frame so far rather than a colour laid on top); a panel left at a lower
  z-index is dimmed with the rest and reads as disabled rather than foregrounded.
  `modalScrimSmoke.tsx` reads the painted colours (three mutations verified). This shipped once, because the char frame is byte-identical either
  way — only the colours differ — so `teammatesPopoverSmoke.tsx` asserts the ORDER, not the pixels
  (verified to fail when the panel is put back below the scrim). Adding a modal to the scrim's
  condition without raising its panel is the whole bug; use the constants rather than a literal.
  **A `PluginSurfaceHost` overlay that can be detached is wrapped in a frame at the host's `zIndex`**
  (default 50), and a z-index only ranks siblings: the panel's own 70 then ranks it inside a frame
  that sits under the scrim. Every host whose surface turns the scrim on passes
  `zIndex={MODAL_CONTENT_Z_INDEX}` (Teammates did not, and read as disabled); `modalScrimSmoke` checks it.
- **The spaces bars sit just under the modal scrim** (`NAVIGATION_Z_INDEX`, `layers.ts`): above the
  composer window, so a workspace can be switched with a draft open, and below the scrim, which
  must dim every cell behind a modal (`modalScrimSmoke`). Full-screen popovers (editor, Git, pull
  request, file viewer, desk) draw from the top row, so the bars drop beneath them while one is
  open (`under`, from `fullScreenPopoverOpen`) — above them they hid the editor's title border.
- **Contrast is a hierarchy, not a default.** Rendering a whole panel in `theme.dim` is the easy
  mistake here and it reads as broken: content the user acts on is `theme.text`, secondary is
  `theme.muted`, and `dim` is for separators and chrome alone. Key glyphs carry `theme.cyan` so the
  footer can be scanned, and the header's status is the only coloured word on its line. The footer
  drops whole hint entries **from the middle** when it will not fit, because the last one is how to
  leave — the same escape-hatch rule the ⌃B/⌃K chord hint follows, and the smoke pins it.

## The MCP bridge and the tool contract are two definitions of one tool set

`bin/agent-viewer-mcp.mjs` registers each `coord_*` tool by hand (zod); in-process sessions build
theirs from `lib/coordinatorToolContract.mjs`. An argument the contract has and the bridge lacks is
**stripped without an error**, so the call succeeds and does something else: the skill and the
Coordinator's own rejection both told agents to call `coord_read_inbox(unresolved=true)`, the
bridge had no such field, and the "recovery" read acknowledged the inbox instead. `coord_wait`'s
`agent`/`until` filter was lost the same way, and the bridge required receipt-decision fields the
Coordinator treats as optional. `mcpBridgeSmoke.mjs` now asserts every contract field, string
limit and enum exists on the bridge tool (the receipt's flattened fields are the one listed
exception) — add a tool or argument to both, and to `COORDINATOR_MCP_TOOL_NAMES` /
`COORDINATOR_READ_ACTIONS`. Descriptions have one source: the bridge calls `bridgeDescription(name)`,
which reads the contract's, so an in-app teammate and a CLI are told the same thing (a suffix
carries what only a stdio CLI needs). Guidance belongs in the tool description, because the
contract's field specs carry no per-argument text across its five converters. The skill (`.agents/skills/coordinate-agents/SKILL.md`) is served as
an MCP resource under a pinned 1,700-word budget; depth goes in `references/`, where
`protocol-and-hosts.md` maps each rejection message to its fix — keep that table in step with the
`throw new Error` strings in `lib/agentCoordination.ts`.
**A tool result is read by a model, so its size is a correctness property.** `coord_status`
kept 100 findings in view with their full detail, and a finding carries up to 32,000 characters —
30 of them made every status call 970KB. Event detail is now an excerpt in status (600) and wait
(2,000), `coord_query_context` returns the best match whole and the rest within a budget, and an
in-app `coord_wait` drops the board the stdio bridge already dropped. The full text stays reachable
through a specific query; `coordStatusBoundSmoke.ts` pins both halves (two mutations verified).
`coord_resume` takes run and agent ids and reads the saved credential itself: a restarted CLI was
otherwise asked for a token it is told never to read, and a failed resume used to clear a binding
that was working.

**The skill is in this repository's checkout and nobody else's.** Preambles named
`<cwd>/.agents/skills/coordinate-agents/SKILL.md` "if it exists" and forbade looking elsewhere, so
in any other project a coordinated agent ran on the preamble alone. `bin/agent-viewer.mjs` exports
`AGENT_VIEWER_COORD_SKILL_PATH` (the shipped copy) and `skillGroundingLine` / the worker's
`tickPrompt` name it as the fallback. Launched outside the bin entrypoint (`npm run dev`) the
variable is unset and the line is as before.

## Teams outlive the window, and a script can drive a run

Two of herdr's promises, measured against its 0.9.3 docs: work survives the client, and the whole
CLI is the API.

- **`agent-viewer --daemon` hosts the work in a background daemon and attaches to it**
  (`bin/agent-viewer-daemon.mjs`; `daemon status|start|stop`). The daemon is the ordinary
  `agent-viewer web`, detached, using the production build when one exists (0.5s to answer, against
  the dev server's many seconds). A port is classified before anything is started: only a listener
  answering `GET /api/version` as `agent-viewer` is attached to, and one that answers as anything
  else is refused rather than started over. `stop` kills only a daemon it has a pid record for — one
  started by hand is not its to kill. It is **not the default**: attached reads go over HTTP, and the
  navigation numbers in `tui-performance.md` were all measured in-process.
- **Quitting an attached TUI is a detach.** `confirmExit` used to interrupt every running turn on
  the way out, attached or not, so `--attach` stopped the daemon's work in every other client's view
  of it. Attached, it drops only its own stream; the dialog says the turns keep going, and unattached
  it names `--daemon`.
- **Adopting a dead host's team resumes its teammates** (`resumeAdoptedTeammates`), staggered 100ms
  as herdr spaces restored agents. It runs only where `adoptOrphanedInteractiveHost` actually took a
  run over — a UI read — and **never from the maintenance sweep**, which cannot tell a turn that died
  with its host from one between frames. Each teammate passes the checks `r` does and is tried once
  per task per process. It is a per-conversation setting (`u` in the panel, a checkbox on the web;
  `auto_resume`, schema v27, on by default) under a machine-wide switch,
  `AGENT_VIEWER_COORD_AUTO_RESUME=0`, which the two smokes pinning the manual path set.
  **The tries are counted on the task** (`auto_resume_count`, cap `INTERACTIVE_AUTO_RESUME_CAP` = 2),
  not in memory: a host that dies every time it resumes a task would otherwise replay it on every
  restart. Past the cap the teammate stays in recovery and the panel says why; `r` resets the count,
  because a person has looked. **Only a teammate that died between turns is resumed.** One cut off
  mid-turn has an unresolved execution attempt — its turn may already have acted — and the recovery
  hardening forbids replaying that unseen; it waits for `r` and the panel says why
  (`autoResumeUncertain`). The two rules once contradicted each other and auto-resume silently never
  fired. `coordAutoResumeSmoke.ts` runs each case in real processes.
- **`agent-viewer coord run|join|status|delegate|send|inbox|wait|runs|whoami|tools|call`**
  (`bin/agent-viewer-coord-cli.mjs`) is the same `/api/agent-protocol/external` endpoint the MCP
  bridge uses. `call <tool>` builds its request from `COORD_TOOL_SPECS`, so a tool added to the
  contract is scriptable without touching the CLI. JSON on stdout; exit 1 with a JSON error, 2 for
  usage, 3 for a `wait` that timed out. A run binds the **directory** it was started from, so later
  commands need no identity flag; the token is saved 0600 beside the bridge's and never printed. The
  launcher keeps its own copy of the verb list (importing the CLI would load the contract on every
  launch) and `coordCliSmoke.mjs` asserts the two agree.
- **An OpenCode 2 worker turn runs `opencode run --standalone`.** Without it `run` attaches to
  OpenCode's shared background service, which never read the worker's `OPENCODE_CONFIG`, so the
  teammate silently had no `coord_*` tools whenever that service was up. 1.x has no such flag; the
  major comes from `opencode --version`. `coordWorkerSmoke.mjs` pins both.
- **A caller that omits `provider` is identified, not assumed to be Codex.** The bridge reads the
  MCP client's name (measured: Claude Code, `codex-mcp-client`, `copilot-cli`, `pi-mcp-<server>`,
  and OpenCode 2.0.8's bare `cli`); the `coord` CLI reads Claude Code's and Codex's shell markers,
  which the launcher hands on as `AGENT_VIEWER_CALLER_PROVIDER` before scrubbing them. The CLI binds
  the directory a command was *typed in*, not `--cwd`, and a `join` never takes a directory bound to
  another participant of the same run.
- **`npm run coord:agents:live` is the agent-experience check** (`scripts/coordRealAgentsLive.mjs`):
  real Codex, Copilot and OpenCode CLIs join a run through the stdio bridge, claim, work and
  complete with no `provider` argument, and each must end by saying no tool result confused it.
  It spends a little model usage per agent; `COORD_LIVE_AGENTS` narrows it. With
  `scripts/coordInteractiveLiveSmoke.mjs` (chat-led teams) it is what to run after changing tool
  descriptions, results or errors — a smoke proves the shape, only an agent proves it was usable.
- **`daemon start` uses `.next` only when the build is newer than every file in `app/ lib/
  components/ bin/`**; otherwise it starts the dev server and says why. In a working checkout an
  old build silently served the previous code to every agent told to start a daemon.
- **`coord worker --acp-command "<cmd>"` drives any agent that speaks ACP** (Gemini CLI, Goose, …),
  not just the two with a built-in adapter. `runAcpProviderTick` already took a command; the worker
  now passes the user's, records it in the identity file so a bare `--identity` restart keeps it,
  and holds the worker on ACP whatever its provider says. The command is argv (a command line with
  simple quoting, or a JSON array — `lib/acpCommand.mjs`, shared with the session pool) and never
  reaches a shell. Given only a command, the worker joins as provider `acp` (below), so the roster
  shows it as what it is. `acpCustomAgentSmoke.mjs` runs a whole tick against a hand-written agent.
- **Command hooks are the user's, never the project's** (`lib/coordinatorCommandHooks.ts`,
  `<coordinator home>/hooks.json`). The webhooks in `.agent-viewer/hooks.json` can only receive
  data; a command read from a cloned repository would run its author's code the first time a run
  finished there. `run` is argv, not a shell string, so event text cannot become syntax; the event
  arrives on stdin and as `AGENT_VIEWER_HOOK_*`, and a hook is killed after 10s.

## Coordinated transcripts read as who said what

A coordinated agent's transcript is mostly text the Coordinator wrote, and raw it
is a screen of instructions, a run of `[team message <uuid> from … kind=…
priority=…]` headers, and kilobytes of JSON. `lib/coordinatorTranscript.ts` finds
those regions and `lib/threading.ts` turns them into two blocks both UIs render.

- **`coordinator_mail`** is teammates' mail: a lead's `--- Coordinator delivery
  <id> ---` envelope, or a bare header steered into a live turn. It renders as
  sender · kind and the body; the message id and routing metadata are dropped,
  and `reply required` / `urgent` are kept because they oblige the reader.
- **`coordinator_brief`** is the standing instructions at the top of a delivered
  turn (the lead's, or a teammate's `Continue Coordinator run … as NAME (role).`).
  It is named and folded, not printed; the web card expands it, the TUI has RAW.
- **The parser and `formatInbox` are two halves of one wire format.** Change
  `formatProtocolMailboxMessage` and `MAIL_HEADER_RE` together.
  `scripts/coordinatorTranscriptSmoke.ts` builds its mail with the real
  `formatInbox` rather than a typed-out fixture, so it fails when they drift.
- **A card with these blocks has no `markdownContent`.** An expanded card renders
  that string *instead of* its lines, and it is built from text blocks alone —
  it showed the prompt and silently dropped the mail.
- **A `coord_*` call arrives three ways and reads as one** (`coordinatorCall` in
  `tui/format.ts`): an MCP tool, a bare tool where the provider drops the server
  (Codex — arguments under `value`, result the MCP content array itself, typed
  `inputText`), and a shell command running the session-bound `client.mjs` in a
  conversation that predates its binding. Its result is digested to
  `accepted · running · 3 tasks · 2 active · 1 done`.
- **A call's header and result are a format the renderer reads back.**
  `coordinatorHeader` writes `verb[ → who][ · qualifier…]  said` for every tool
  in the contract and `coordinatorResultDigest` the row under it (what came
  back, then what it obliges: replies owed, unread, plans to review). OpenTUI's
  `coordinatorHeaderSegments` / `coordinatorResultSegments` colour those by
  splitting on the two spaces and the ` · `, so change them together. A result
  cut off by its transport does not parse and reads `running · result cut
  short`, never the first hundred characters of JSON. `system` tone on any line
  of a call marks the whole call `▲`, so it is kept for a reply owed or urgent
  mail.
- Not covered: the web still shows `coord_*` calls as generic tool cards, and the
  structured worker preambles (`You are teammate "…" in a coordinated run`) are
  left as prose because they carry the task itself.

## Coordinator run rollup, overlap, cancel and merge preview

What an engineer running several agents needs to see before it goes wrong.

- **`snapshot.rollup` (`lib/coordinatorRollup.ts`) is computed server-side over every task**, not the
  windowed `snapshot.tasks` — totals over a window shrink as the run ages. Usage is the number the
  budget gate enforces (`budgetUsageSync`), cached per run on the event cursor because a snapshot is
  read on every poll and summing usage walks every usage event the run ever logged.
- **Overlap is judged on a finished task's reported `filesChanged`, not its grant.** A completed task's
  `paths` are usually wider than what it touched; reporting the grant cries wolf. Whole-tree grants
  (`**`) never count, failed/cancelled work cannot collide, and two *finished* tasks that touched one
  file are history (`live: false`), not a risk. The lead sees live overlaps in `actionable.overlapWarnings`
  on every mutation result — it is the one who can still reassign — and the TUI/web show them under RUN.
- **Cancel task ≠ interrupt.** `i` stops a turn and the teammate starts again; `⇧X` / "Cancel task"
  (`cancelInteractiveTask`) ends the task, releases its locks, fails its dependents and frees the
  teammate. It confirms first, cancels *before* interrupting (an interrupt that ends a turn on an open
  task is what the sweep re-dispatches), and the confirm line keeps its consequence on a narrow
  terminal. `coordCancelTaskSmoke.ts`, `teammatesPopoverSmoke.tsx` (110 and 60 columns).
- **Result review previews the merge** (`previewMergeConflicts`: `git merge-tree --write-tree`, which
  touches neither checkout) and blocks integration with the conflicting file names instead of letting
  `mergeWorktreeTask` fail and restore. Exit 1 also means "refused to merge" (unknown ref), so only a
  tree id on the first line proves git actually merged; otherwise the answer is *unknown*, never clean.
  It reads the branch's committed tip, so uncommitted worktree changes are not in the preview.

## Long and wide runs: what is bounded, and how to check

`npm run coord:scalebench` (`TASKS=300 EVENTS=6000`) reports per-call cost on a big run; it found the
costs below, and each now has a smoke (`coordEventCostSmoke.ts`, `inboxBoundSmoke.ts`).

- **An event costs the same on any run.** `appendProtocolEvent` rebuilt the run artifacts (every task
  re-read and re-parsed) and read a whole snapshot back per event. Now telemetry types skip the rebuild
  (`ARTIFACT_NEUTRAL_EVENTS` — add a type there only if nothing the capsule, phase reports or learning
  candidates read can change), and in-process callers use `recordProtocolEvent`, which returns nothing;
  only the HTTP route needs `appendProtocolEvent`'s snapshot. 15.7ms → 2.8ms per event at 160 tasks; a
  heartbeat or finding is ~0.08ms flat.
- **Usage totals are memoized** on (newest event rowid, the run's task stamps) — `budgetUsageSync` walked
  every usage event on each snapshot, dispatch and completion.
- **Overlap detection is indexed by path.** The pairwise form was 41% of CPU on a 160-task board and ran
  on every snapshot; `coordRollupSmoke.ts` checks the indexed version against the pairwise definition on
  300 random boards.
- **What an LLM reads is bounded by run size, not run age.** `formatInbox` caps a message (6k chars) and a
  delivery (30k) — reply-required and urgent mail is budgeted first and nothing is dropped silently;
  `formatTaskBoard` lists every open task and the newest 12 finished ones, collapsing the rest to a count
  (a finished task an open one depends on stays as a line); `coord_status` drops dispatch policy and
  strips old finished tasks to an id, title and one-line outcome. Unbounded, each of these grew until it no
  longer fit in a context window, hours into a run.
- **A message wakes its recipient once** (`MAX_MAIL_WAKES`). Mail stays undelivered until the
  recipient reads its inbox, and an undelivered message woke an idle recipient on every 5s sweep —
  so a teammate that never reads (an agent with no working way to call `coord_*`) was re-run
  forever: 12 turns and 190k input tokens in 90 seconds, measured with Copilot. The sweep's wake also
  reset the turn-end nudge counter, which is why `MAX_TURN_NUDGES` never stopped it. Unread mail
  now rides whatever turn the recipient gets next. A wake is counted when dispatch is attempted,
  so one that starts no turn is still spent.
- **The mailbox sweep runs on the TUI's render thread** once the send path has loaded (a composer
  warm-up loads it), and its queries are synchronous. On a long-lived ledger (41 stale runs, 2,350
  undelivered messages, nearly all to external participants) each 5s sweep stalled the UI ~100ms.
  A run this process does not host now skips external recipients' mail in SQL (nothing could
  steer or wake them), and `deliverMessagesLive` yields every `DELIVERY_YIELD_EVERY` messages.
- **A serial write queue is `createSerialQueue` (`lib/serialQueue.ts`), never a `tail = tail.then(job)` that something runs on
  a timer.** React's development build records each promise with the one it waited for, so such a tail kept every sweep since
  start: a day-old dev server held 12GB of heap. The queue drops its tail when it is empty. The hook is installed by the first page
  render, so reproduce with one (`GET /`), not with API calls alone. `serialQueueSmoke.ts` (under `tsx`; Bun has no `async_hooks` hooks).
- **An unread reminder is not sent again in a run this process does not host** (`leadAlreadyPinged`). One run abandoned mid-task was
  sent a supervision checkpoint every 90s for months: 19,884 unread messages. `coordAbandonedRunSmoke.ts`.
- **The AHP sidecar's timer reads runs only for a connected client, after a ledger write** (`CoordinatorAhpHost.poll`,
  `protocolLedgerVersion`), and at least every 5s then. It read up to 100 whole snapshots twice a second with nobody connected:
  0.75 → 0.04s of CPU per 15s on 41 empty runs. `ahpPollSmoke.ts`.
- **The AHP sidecar is started by its first connection** (`lib/ahpSidecar.ts`). The web server holds the port and pipes to a sidecar
  on a free one; most servers never have a client, and an idle sidecar was 23MB. It watches the server (`AGENT_VIEWER_PARENT_PID`).
  The launcher then has nothing to supervise, so for `web` and the TUI it *becomes* the program (`become`, `process.execve`; a
  supervised child where that is missing) rather than sitting beside it (15MB). `ahpSidecarSmoke.ts`.
- **The open-task cap** (`AGENT_VIEWER_COORD_MAX_OPEN_TASKS`, default 120) stops a runaway lead flooding
  the board; finished work is not counted. Known gap: a server-managed (non-chat) run whose process
  restarts is not re-driven — it reads as running with nothing moving. It is not fixed, but it is no longer
  silent: an unfinished run with no event or agent sign of life for `AGENT_VIEWER_COORD_IDLE_WARN_MINUTES`
  (30) gets an idle warning under RUN (and counts for attention), so stop it and start again.

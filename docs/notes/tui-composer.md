# Terminal composer and turns

**Pasting asks Bun for a picture first** (`clipboardPicture.ts`, `Bun.Image.fromClipboard`, macOS and Windows), read in the helper process because a copied
screenshot is tens of MB decoded. It used to ask `osascript`, `swift`, `pngpaste` and `osascript` again before the text, and Swift ran into its own 10s limit:
every paste of plain text took 10.2s. Now ~60ms, nearly all of it one `osascript` that looks for a file copied in Finder.

## Composer turns: live overlay, reconcile, and parity

A turn renders from the live stream, then hands over to the persisted transcript
(`awaitingPersistedTurn`, "Syncing transcript…"). Each rule below was a visible
defect found by driving the real TUI in a PTY against each provider and timing
it against the native CLI (see the composer flow harness in memory).

- **Live rows carry the ids and blocks their saved rows will have**, for every provider. `lib/liveTurnRows.ts` maps OpenCode,
  Copilot, Pi and ACP frames; `lib/liveTurnFeed.ts` holds one whole turn for the Web, Claude and Codex included. Text that streams
  under one id per turn put each reply over the last one, so key it by message. Sub-agent frames (`parent_tool_use_id`) are dropped:
  their block indexes also start at zero. The overlay goes only when the last live reply is among the saved rows.
  `liveTurnRowsSmoke.ts` and `liveTurnFeedSmoke.ts` replay turns recorded from each provider (`scripts/fixtures/live-turns/`), and
  `webLiveTurnsSmoke.mjs` replays them in Chrome, checking every frame drawn.
- **A provider's step is not its turn.** Copilot's `assistant.turn_end` closes one model step; a Codex `error` with `willRetry`
  is sent as `turn-retry`, never `error`; OpenCode's session status must be asked for the session's directory, or a quiet tool reads as idle.
  Every stream sends heartbeats (`lib/streamHeartbeat.ts`), and the clients' stall guard arms on the first. `turnStreamsSmoke.ts`.
- **A plugin cannot change the text of a `!command`** (`applyPluginBeforeTurn`): context added to it was run by the shell.
- **A read never finalizes a turn this client is still streaming.** Codex persists
  the user row at turn start; a foreground read that saw it (and no live reply
  yet) deleted the baseline and cleared the overlay mid-turn, so the stream's end
  had nothing to reconcile against and every first Codex turn sat in Syncing for
  the 12s escape hatch. Both reconcile sites check `streamStillOwned`.
- **A pending session's baseline is empty**, and the displayed detail is used as a
  baseline only when its rows belong to the target — a pending session never
  loads detail, so it still shows whatever was viewed before.
- **A turn with no reply still lands**: once the stream has ended, two or more new
  persisted rows settle it (`persistedTurnSettled`) — a user `!command` is an
  input row and an output row, both user-role.
- **The overlay drop and the persisted detail commit in one transition**, or the
  reply blinks out for a frame between them.
- **Every delta coalescer passes text on at once after a quiet spell, then on a timer** (`lib/deltaPace.ts`) (Claude `CLAUDE_DELTA_FLUSH_MS`,
  Codex `DELTA_FLUSH_MS`, Pi `PI_DELTA_FLUSH_MS`; OpenCode's harness already had
  one). They only flushed on a non-delta event or 4000 buffered chars, so a reply
  shorter than that appeared all at once when its block ended — Codex showed
  nothing for 18s of a 300-line answer. Coalescing is for render cost, never for
  holding text back. `claudeDeltaFlushSmoke.ts` pins Claude's.
- **A plan approval carries its mode in the approval itself** (`updatedPermissions:
  setMode`). Allowing ExitPlanMode leaves plan mode by restoring the pre-plan mode,
  which overwrote a separately sent `setPermissionMode` — "approve · auto-accept
  edits" went on asking for every edit. Both composers pass `permissionMode` on
  `respondPermission`; `claudePlanApprovalSmoke.ts` pins the shape.
- **CLI built-ins that are views run in the TUI** (`runTuiLocalCommand`): `/clear`
  and `/new` open a fresh session in the same folder for every provider; for
  Claude, `/status`, `/todos`, `/memory` and `/export` open or write what the CLI
  would, where the SDK only answered "isn't available in this environment" (or,
  for `/todos`, sent it to the model). A Claude local command's `<synthetic>`
  output also ends the turn at once — it may persist nothing the SDK returns, so
  waiting for rows only ended at the 12s escape hatch. The Enter-picks-highlighted
  rule only completes a prefix of what was typed, or `/status` became `/codex:status`.
- **Views every CLI has map onto TUI surfaces, for every provider**: `/diff` opens
  the Git panel, `/mcp` diagnostics, `/copy` copies the last reply, `/export`
  writes the conversation, `/resume` focuses session search, `/exit` asks to quit.
  ⇧Tab cycles each provider's own mode — Claude permission modes, Copilot
  interactive/plan/autopilot, OpenCode primary agents. OpenCode 2.0.8's
  `agent.list` omits the built-in `build`/`plan` it still runs, so the adapter adds them.
- **`/model <name>` is the composer's choice, not the provider's.** The composer
  sends its model with every turn, so the SDK's own `/model` was reverted by the
  next send; the TUI resolves the name against the listed models (Claude also
  takes its aliases verbatim) and sets the override. Bare `/model` opens the picker.
  Nothing may clear that override after a turn: a post-turn "follow the server's
  model" reconcile, written for the SDK's own `/model`, reverted every local
  switch the moment a command turn ended.
- **`/fork` continues in a copy** (`forkTuiSession` → `forkViewSession`) for every
  provider that can fork; the TUI had no fork at all. Codex's `/skills`, `/hooks`,
  `/ps` and `/stop` answer from the app-server (`skills/list`, `hooks/list`,
  `thread/backgroundTerminals/*`); `/mention` opens the `@` picker; `/btw <text>`
  queues behind the running turn instead of steering into it.
- **`/rewind` returns the conversation to just before an earlier prompt** and puts
  that prompt back in the composer (Claude Code's rewind, Codex's backtrack).
  Codex and OpenCode rewind in place; the Claude SDK has no in-place rewind, so
  Claude continues in a fork taken at the message *before* the prompt — the fork
  is inclusive, and forking at the prompt keeps the very turn being rewound
  (`rewindTargetsSmoke.ts`). The prompt reaches a fork as that session's draft,
  since opening a session restores its own draft over anything set earlier.
  Files are left alone; ⇧U checkpoints restore code.
- **Claude `/skills`, `/hooks`, `/permissions`, `/add-dir` answer instead of "isn't
  available in this environment".** `/skills` lists the non-`builtin` commands the
  SDK reports (skills, user/plugin/MCP commands — the flag is carried through
  `readSlashCommands`); `/hooks` and `/permissions` open diagnostics, which lists
  both. `/add-dir` has no live control, so the directory rides every turn as
  `additionalDirectories` and a change recycles the warm entry (the CLI gets
  `--add-dir`). The recorded system prompt does not learn about it mid-conversation,
  so the model may still decline a path it has not been told about; permissions
  already allow it.
- **No native command ends in "cannot run", and none reaches the model as text.**
  A sweep of every provider's own command set found three ways one could:
  the provider has no handler (Codex's ~25 terminal-UI commands; Pi's `/hotkeys`,
  `/settings`, `/tree`, which were *sent to the model as a prompt*), the SDK says
  "isn't available", or the call throws. `TUI_COMMAND_EQUIVALENTS` answers a
  terminal-UI command with the TUI surface that does the same job (theme picker,
  shortcut guide, composer settings, pager, teammates) or says why there is none.
  Codex's `/experimental`, `/rollout`, `/apps`, `/plugins`, `/memories`,
  `/personality`, `/subagents`, `/agent`, `/feedback` and `/logout` call the
  app-server; `/side` forks and sends the aside there.
- **Codex 0.158 sub-agents are recorded on the parent, not listed.** `thread/list`
  returns only legacy `thread_spawn` children; a `multi_agent` child appears as
  `subAgentActivity` items (`agentThreadId`, `agentPath`) in the parent's own
  turns, which is what `/subagents` and `/agent <name>` read.
- **A Copilot command the CLI refuses is that command's answer, not a failed
  turn.** `commands.invoke` *throws* for "Unknown slash command" and for one that
  cannot run now; handled as an error it evicted the warm session and put the text
  back in the composer, where the next command was typed in front of it and the
  pair went to the model as one prompt. Every result kind is handled
  (`select-subcommand` lists its options, `add-timeline-entry` may prefill the
  composer, `show-dialog` opens the model picker, `set-model` applies), and a
  command that outlasts the wait is reported as still running.
- **A staged OpenCode revert hides its messages on read.** `/undo` stages a
  revert that the next turn commits; until then `session.messages` still returns
  the reverted turn, so the adapter cuts at `session.revert.messageID` as
  OpenCode's TUI does, and `/redo` (`unrevert`) brings it back.
- **Pi rewinds like Claude** — its fork is inclusive of an entry, so `/rewind`
  and `/tree` fork at the entry before the prompt (`providerMessageId`).
- **⌃R, ⌃G and ⌃T follow the native CLIs**: ⌃R finds the newest earlier prompt
  containing what is typed (again for the next older), ⌃G opens the prompt in
  `$VISUAL`/`$EDITOR`, ⌃T toggles the task list. ⌃R used to toggle bridge
  routing; it still turns routing *off* while routed, and turning it on is the
  bridge panel's ⌃R or the palette.
- **codex-cli 0.158 removed `thread/rollback`** for `thread/revert { beforeTurnId }`
  (the web's rollback broke with it). Reverting needs the thread loaded in that
  app-server — "thread not found" otherwise — so the backend resumes first, and
  the TUI drops its cached mtime or the re-read is skipped as unchanged.
- **Codex Plan mode is a collaboration mode, sent on the turn.** ⇧Tab toggles
  Plan/Default and `/plan [goal]` enters it; the composer sends
  `collaborationMode` whenever one was chosen (it is sticky on the thread), with
  `developer_instructions: null` to keep the preset's own instructions. A plan
  turn emits a `plan` item and edits nothing.
- **A multi-line command result is transcript output, not a notice.** A notice is
  one line, so a listing rendered as its first line; it now lands as a
  `local_command_stdout` row, as the native CLIs print it.
- **An SDK Claude session gets the task tools the CLI has.** Without
  `CLAUDE_CODE_ENABLE_TODO_TOOLS` the init frame lists only `Task`/`TaskStop`
  (CLI 2.1.283) and the model reports it cannot track work; `CLAUDE_QUERY_ENV`
  sets it unless the user already has.
- **Native slash commands answer, never "cannot run".** Codex `/status` reports the
  thread's model, effort, approvals and directory; `/init` runs its built-in
  AGENTS.md prompt as a normal turn. OpenCode `/help` and `/models` (TUI views, not
  server commands) are answered locally instead of "not available on this server".
- **The composer's keys follow the native CLIs.** ↑ in an empty prompt opens the
  prompt history; ↑/↓ move through the `/` and `@` menus; Enter on a partial
  command name picks the highlighted entry. That last one lives in the textarea's
  submit callback — the textarea handles Enter before the app's key handler.
  `filterSlashCommands` ranks name matches (exact, prefix, word, substring) above
  description mentions, which `composerInputSmoke.ts` pins.
- **A draft is saved with the content behind its placeholders.** A multi-line
  paste collapses to `[Pasted ~N lines]`; saving only the text restored that
  placeholder with nothing behind it (after a restart or a session switch), and
  sending it sent the placeholder literally. `drafts.json` entries carry `parts`,
  restored only while their marker is still in the text (`composerDraftSmoke.ts`).
- **A turn blocked on the user says so.** The status row reads "Waiting for your
  answer/approval" while a question or permission is pending, not a busy phrase.
- **Whatever error follows our own abort is the interrupt.** Claude answers an
  interrupt with an error frame for the cut-off turn, which can land before the
  abort does; handled as a failure it restored the old prompt and reattached to
  the dying turn, so the next prompt waited ~30s. The catch checks
  `controller.signal.aborted` first.
- **An `error` frame is the turn's outcome, not a lost stream.** The registry can
  still list the turn while it tears down; treating the error as a dropped stream
  "reattached" and hid the reason (OpenCode's `Agent not found`) behind a turn that
  then produced nothing.
- **OpenCode 2 agents are sent by `id`** ("build"), never the display `name`
  ("Build") — v1's `name` was the identifier (`opencode2Client.ts`).
- **A pooled Pi session is not automatically the newest record.** A pool entry in
  a read-only isolate (the transcript worker opens one for composer options) froze
  at open and never saw turns the main isolate appended, so every Pi follow-up sat
  in Syncing for 12s. Reads take the pooled branch while it streams, otherwise the
  longer of it and the file (the branch is append-only; a new session has no file
  until its first flush).
- **User command output is conversation, not operational chrome.** `!command`
  output (Claude `bash-output` frame; Codex `source: 'userShell'` items, OpenCode 2
  `shell` messages, Pi `bashExecution` records and Copilot `tool.user_requested` +
  `isUserRequested` completions all mapped to two bash-mode rows; Copilot runs `!`
  through the SDK's `shell.executeUserRequested`, not as prompt text) and Claude local slash-command output render inline like the
  native CLIs. Claude persists local-command output as a system row the SDK
  returns *without content*, so `/context`'s output is kept from the stream's
  `<synthetic>` assistant frame (`localCommandOutputs`) until that session's next
  send — it does not survive a reload.
- **Codex item ids are not all v7.** A user shell's id is v4; decoding its random
  leading bits as a timestamp dated the card year 8979 and sorted it last.
  `codexSchemaAlignmentSmoke.ts` pins both.

## Frecency, the stash, and the supersede queue

Three patterns taken from opencode in September 2026 (survey: `docs/opencode-survey-2026-09-12.md`).

- **Frecency ranks file pickers, and it breaks ties rather than winning them.**
  `lib/tuiFrecency.ts` scores a path as `frequency / (1 + ageInDays)` — frequency
  alone pins a file you have finished with, recency alone forgets the file you
  return to every day. It orders the editor's quick-open and the composer's
  `@`-mention list, and **a typed query must still find a file that has never
  been opened**: the sort is match quality first, frecency second. The mention
  worker tiers its matches (exact basename, basename prefix, basename substring,
  path substring, subsequence) precisely so frecency has a tie to break.
  **Ranking happens in the worker, before the result limit.** A bare `@` matches
  every file, so slicing to twelve first would hand back whatever the file walk
  produced and leave frecency nothing to order — which is the one case where it
  matters most. The table is JSONL, appended on use and compacted once per
  process, so a crash costs the last line rather than the history; a key is
  `frecencyKey(root, relativePath)` with separators normalized, because on
  Windows `path.resolve` and a string join disagree and the symptom would be
  every file silently scoring 0.
- **The composer stash is durable.** `composerStash` was `useState`, so a
  shelved prompt died with the process — and a prompt is shelved precisely
  because the user is not ready to send it, which outlives one session. It is
  written by `commitComposerStash` in the originating interaction and flushed
  immediately, the same rule the follow-up queue follows, because a stash that
  does not survive an immediate exit has not survived anything. Both files go
  through one `createJsonListStore` in `lib/tuiComposerState.ts`: a torn write of
  either reads back as unparseable JSON, which is indistinguishable from "nothing
  stored" and silently discards work the user believed was kept.
- **`tui/opentui/latestWorkerQueue.ts` supersedes, and only an idempotent read
  may go through it.** A newer request for the same key replaces a pending older
  one instead of queueing behind it. The shape it exists for is a surface that
  re-asks the same question on every keystroke: without superseding, a slow
  answer makes the queue grow while the user types, and every answer but the
  last is computed and discarded — the worker spends its time on questions
  nobody is waiting for any more, which is exactly when the one the user *is*
  waiting for arrives late. A superseded caller is resolved with the newer
  answer, which is sound only because it answers the same question of newer
  state. **A dispatched request is never superseded** (it has already been
  posted; a request arriving during `run` starts a new slot), and a rejecting
  `run` is reported through `onError` rather than escaping — an unhandled
  rejection is fatal under Bun, and the smoke caught exactly that.
- **`supersede` is required, because superseding *drops* a request.** Nothing
  will ever dispatch it, so an owner whose requests carry a promise must settle
  it there. Omitting it is not a missing optimization, it is a caller that waits
  forever with no error and no failing frame — the threading smoke caught it as
  a test timeout rather than an assertion. A queue whose requests are pure side
  effects passes an explicit no-op.
- **`createKeyedWorkerQueue` serializes per key and lets keys run concurrently**
  — the shape of opencode's `SessionRunCoordinator`. A single global queue would
  be the wrong trade: two sessions' reads share no state to race over, so
  serializing them would give up the overlap of their disk I/O for nothing.
  Idle instances are dropped, or the map grows with every key ever seen, and
  those keys carry a session id and a display variant.

The composer's mention filter uses the plain queue; `threadingWorkerClient.ts`
uses the keyed one for `detail`, `warm` and `format`.

- **The key is the whole question, and that is what makes superseding sound.**
  A superseded caller is handed the replacement's answer, so the key must carry
  everything that would make the two answers different: the session *and* the
  display variant for a detail or a warm, plus the threaded array's identity for
  a format. Answering a `balanced` read with `dense` cards, or a format with
  another transcript's cards, would render a different number of cards than the
  caller has messages. The threaded identity is minted per array in a `WeakMap`
  rather than derived from contents — this runs on every density toggle and the
  arrays are the transcript.
- **The delta baseline is captured inside `run`, at the moment of posting.**
  Capturing it when the caller enqueued would reintroduce exactly the staleness
  the queue removes: the baseline maps are updated on *response*, so a request
  that waited behind another would carry a baseline the worker had already
  superseded.
- **What this is worth:** the worker handles each message in its own async task,
  so two reads for one session interleaved there. Both sides guard their
  baselines with tokens, so an overlap was never *wrong* — it fell back to
  shipping the whole transcript. On the 10,000-message benchmark in
  `transcriptDeliverySmoke.ts` that fallback is **42.6MB and a 49.3ms clone**
  against **5.1KB and 0.007ms** for the suffix it should have sent. The reachable
  case is a foreground detail landing while a background refresh for the same
  session is in flight: `refreshSelectedSessionDetail` guards foreground loads
  against each other and background polls per key, but not one against the other.
- **`App.tsx` keeps its own coalescing, deliberately.**
  `foregroundLoadInFlightRef` / `pendingForegroundLoadRef` are the same
  serialize-and-supersede shape hand-rolled one layer up, and the neighbour
  prefetch already yields to a foreground open between warms — so prefetch
  starvation is bounded to one in-flight warm (~6ms), not worth a priority
  queue. The client-side queue is a backstop for the paths that slip past those
  guards, not a replacement for them.

## The composer's git indicator is spawn-bound, not CPU-bound

`fetchGitSummary` runs one `git --no-optional-locks status --porcelain=v2 --branch --show-stash -u`
behind the composer's branch/dirty indicator (three commands on git older than 2.35, which prints no
`# stash` line). One launch matters on Windows, where each costs ~10x what it does on macOS, and
`--no-optional-locks` keeps the poll from holding `index.lock` against an agent's own git. The Git
view's watch mode likewise asks `readGitWatchFingerprint` (one status plus a stat of each changed
file) before its ten-launch full read, which it then does only on a change or every fifth poll. **Measure it in process spawns, not
milliseconds.** On this repo one poll costs ~26ms wall but only **~4ms of main-thread CPU and under
1ms of event-loop lag** — the work is in the child processes, on other cores. A CPU profile makes
this look far worse than it is: `lib/gitNodeProvider.ts`'s node was credited 929.7ms, 562.8ms of
which came from a *single* sample inside `node:child_process`, and its "645 calls" were 645 samples
against 18 real spawns. Do not go looking for a render-thread stall here; there isn't one.

What is real is the spawn rate. `tui/opentui/gitSummaryCache.ts` keys by **cwd rather than by
session**, which is what collapses the waste: the composer effect fires immediately whenever
`composerWorkingDirectory` changes, so switching between two sessions in the same repository — the
common case, and the point of tabs — used to re-spawn all three commands per switch against an
answer milliseconds old. The cache also single-flights, so concurrent readers share one spawn rather
than thirty. Its TTL is deliberately **shorter than the poll interval**: this deduplicates
back-to-back readers, it does not slow the poll, and a cache outliving the interval would make the
working-tree indicator stale on purpose. `peekGitSummaryCached` is not TTL-gated for the opposite
reason — a stale branch name for the moment before a refresh lands beats a blank one.
`gitSummaryCacheSmoke.ts` asserts the reuse by timing (a cached read must be far under a real ~26ms
one), because spawn count has no other observable.

The poll itself backs off while the answer does not change (5s doubling to 30s,
`COMPOSER_GIT_SUMMARY_IDLE_POLL_MS`), and snaps back to 5s on any change. At a fixed 5s an idle TUI
spawned three `git` processes (one now) every five seconds indefinitely — a fifth of its idle main-thread
samples — and 90s idle measured 4.56s of CPU with its children against 4.04s with the backoff.

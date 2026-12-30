# Claude

## Claude warm-pool reuse rules

`lib/claudePool.ts` keeps one warm `query()` subprocess per session. What forces a respawn is deliberate:

- **Live-applied, no respawn:** `model` (`setModel`), `permissionMode` (`setPermissionMode`), and `effort` between two *named levels* (`applyFlagSettings({ effortLevel })` — the only path that accepts the session-scoped `'max'`). A failed live apply sets `pendingRecycleReason` instead of recycling immediately, so it can't kill a live turn.
- **Fast mode is live-applied and billed** (`applyFlagSettings({ fastMode })`). It is per chat, starts off, is not kept after a
  restart, and `undefined` (a prewarm) means "no opinion", never "off". Whether a model has it is the provider's own list
  (`supportsFastMode`; Codex: a `priority` service tier, sent as `serviceTierForTurn`). A result that says the turn was not fast raises a
  notice (`lib/fastMode.ts`). `claudeNativeSpareSmoke.ts` and `fastModeSmoke.tsx` pin it.
- **Still respawns:** `cwd`, `taskBudget`, `resumeSessionAt`/`forkSession`, and any effort transition touching `off`/`minimal` — those map to a `thinking` config, and thinking has no live control method. Dropping that distinction would leave a warm entry thinking after the user turned it off.
- **A usage-limit wait is not a retry.** `api_retry` with `usage_limit.resets_at` can hold a turn for hours, so its live status is
  `usage-limit:<epoch>` and says when it resets (`lib/liveTurnStatus.ts`). `session_writes_lost` (a full disk) also raises an attention note,
  since the chat it hits may not be on screen. The SDK's history returns system rows without content, so compaction
  sizes and these cards show only for turns watched live.
- **A change of Coordinator binding respawns too** (`claudeCoordinatorBindingCurrent`). The run-bound `brumby` MCP server and `strictMcpConfig` are spawn-time options, so a session warmed before it became a lead kept the user's own MCP config — whose brumby bridge has no identity — and every `coord_*` call answered "Join, create, or resume" for the rest of the chat. The registry keeps one record per identity (`registerCoordinatorMcpServer` is a no-op for the same run/agent/token), because every lead delivery re-registers and a fresh object per turn would respawn per turn. Pinned in `scripts/coordClaudeBindingSmoke.ts`.
- **A Claude login about to end raises one attention note per login and process** (`loginEndingText`, from a result's
  `credential_expires_at`). The date can be up to 3 days late, so it warns 5 days ahead. API keys carry no date.
- **`worker_shutting_down`** marks the entry doomed (`pendingRecycleReason`) so `acquire`/`peek` never hand it out for a new turn. An in-turn doomed entry is still reused — recycling it there kills the live turn out from under its SSE stream.
- **The system prompt is recorded for the conversation** (`snapshot: true` on both send paths). That is what keeps the API prompt-cache prefix stable across turns and resumes, and stops a prompt that shifted between launches from discarding extended thinking's earlier reasoning. Its cost is deliberate: a live `setModel` no longer re-renders the prompt, so a mid-session model switch inherits the recorded one until compaction or a new session. **Both paths must pass it** — a cold first turn that records a prompt the pooled turns decline to reuse is worse than neither doing it.
- **A re-run of an interrupted turn is marked, or it reads as a duplicate.** When
  a worker restart interrupts a turn the CLI re-runs it automatically, and SDK
  0.3.270 stamps `resume_reason` on the re-run's first reply frame. Without it the
  transcript shows one prompt apparently answered twice with nothing to say why,
  and the reattach path cannot tell which attempt it is watching. It is a
  **wrapper-level sibling** — never inside `message.content`, so it is not
  replayed to the model — and rides `SessionMessage.resumeReason` through
  threading to a badge on the web card and the TUI card's header meta. Both mapper
  paths must carry it (the live stream delivers it flat, history nests the payload
  under `.message`), or a reload loses the explanation while keeping the
  duplicate-looking turn. `claudeSdkSurfaceSmoke.ts` pins each link of that chain
  independently.
- **A permission ask carries presentation constraints, and they are not the same thing as the
  decision.** `canUseTool`'s options include `suppressAlwaysAllowRule` (the always-allow rule this ask
  would write grants more than the ask's own action, so the affordance must not be offered at all) and
  `defaultToNo` (approve must not be one stray keystroke away). Both ride the
  `permission.requested` frame — a reattaching surface re-derives its card from that frame alone, so
  withholding them server-side would put the button back. `extractClaudePermission` folds
  `suppressAlwaysAllowRule` into `canApproveAlways` (it **outranks** having suggestions to offer, which
  is what the old code derived the flag from) and exposes `defaultToNo` as `defaultToDeny`;
  `defaultPermissionOptionIndex` opens the TUI card on Reject and the web card leads with it. Neither
  removes an option — withholding the decision the user wants is worse than making them confirm it.
  Getting either wrong is invisible in a screenshot, so `scripts/claudeSdkSurfaceSmoke.ts` pins both
  (two mutations verified to fail it).
- **An MCP ask says which server it came from, and trust keys on `source`, never the name**
  (SDK 0.3.274 `mcpServer`). `sdk` is a server this host registered in-process; anything else —
  including a source value we do not recognise — is configuration, and a configured server can pick
  any name, `brumby` included. The name is untrusted text, so `readMcpServerProvenance` escapes
  it with `revealRuleText` before `permissionMcpServerLabel` puts it on either card. The same `source`
  labels the ⇧D MCP rows. Pinned in `claudeSdkSurfaceSmoke.ts` and `permissionMcpSmoke.tsx`.
- **Read-only queries declare `permissionPrompts: 'none'`** (`lib/sdkControlQuery.ts`, `lib/claudeModels.ts`). They run no tools and install no `canUseTool`, so a prompt there could only park the control queue on a question with no surface to answer it; rules, hooks and the permission mode still decide, and anything that would prompt is denied with a message saying why.
- **The model list is cached, and listing starts no MCP servers** (`lib/claudeModels.ts`). It belongs
  to the install, yet it was read on every session opened; each read spawned a Claude CLI that booted
  every configured MCP server. The list is now cached per instance (`CLAUDE_MODELS_CACHE_TTL_MS`, served
  stale while refreshing, empty answers never cached), in memory and in `.brumby-data/claude-models.json`,
  and the listing CLI runs with `strictMcpConfig` and no servers (the list is identical). The file replaced a
  warm CLI the web server held from boot (~45MB) so its first reader need not wait. Plugin hooks still run on that
  start — skipping them would mean skipping settings, which can change the list.
  `bun run claude:models:live` counts processes; three mutations were verified to fail it.
- **Spawning resumes, and resuming rewrites the transcript** — identical bytes, new mtime, which is what `listSessions` reports as `lastModified`. Since the pool is prewarmed when a session is *selected*, merely navigating to one would jump it to the top of every list ordered by last activity. Read-only control queries dodge this with `persistSession: false` (`lib/sdkControlQuery.ts`); a pool entry cannot, because the turn it is warmed for must persist. `lib/claudeResumeTouch.ts` instead records the touch during prewarm and subtracts it in the Claude adapter's `listSessions`/`readSessionInfo`. The override is pinned to the exact post-resume mtime *and* file size, so any real write drops it on the next read — it can only hide a timestamp we caused. Codex's `thread/resume` was once checked to leave `updatedAt` alone; on codex-cli 0.157 it bumps it (see `provider-codex.md`).

**Long transcripts**: ask for messages through `lib/claudeBulkReads.ts` only. The SDK can hold the whole file (tui-memory.md, "Transcripts of any length").

## Files Claude changes from the shell

Claude edits mostly through Bash (heredocs, `python3 -`), and Claude Code records each call's file diffs beside
its result (`tool_use_result.bashEditDiff`). `lib/shellFileChanges.ts` turns that into `ToolResultBlock.fileChanges`;
a Bash call that has it is a diff card in both UIs, and its line counts are exact instead of guessed from the command.

- **`getSessionMessages` drops the sidecar**, so saved sessions get it from `lib/claudeShellEdits.ts`, a second pass over
  the SDK's store import. Each call is looked up once, and never when its command only reads (`lib/shellSummary.ts`).
- **That pass reads the transcript from its start, so while a turn runs passes are spaced by what the last one cost** (one per finished
  command was 23% of a core on a 121MB session). A turn's end, or 8 waiting calls, is looked up at once, and a read still owed diffs is
  `provisional`: it is never kept on disk.
- **In a transcript that takes 100ms to pass over, that is one pass a minute while tools run** (`LONG_PASS_MS`): at one every five seconds
  the passes were most of what following an agent cost, not the read itself. The web stream remembers the first row it sent without
  its diff (`owedFrom` in the events route) and sends from there once they are known. Following an agent in a 121MB session for
  21s: 1.84s of CPU originally, 0.73 now. `diffsFollowSmoke.ts`.
- **A turn run here reports its own Bash diffs** from its stream (`lib/claudeShellEditNotes.ts`), so its end needs no pass. A read that leaves diffs for
  later says `provisional`, and the TUI asks again until it does not. The TUI's first look at a session of 16MB or more, and each prefetch, pass
  `diffsMayFollow`.
- **The report is what changed in the checkout while the command ran**, not proof the command did it: another
  agent's edits in the same checkout land in it. Do not feed it to provenance as authorship.
- Claude Code keeps at most five files' diffs per call; the rest are counted (`more`) and said so.

`scripts/claudeShellEditsSmoke.ts` (in `composer:smoke`).

## Session policy diagnostics

Three sections in the ⇧D diagnostics surface, from Claude SDK 0.3.270
(`lib/claudeSessionPolicy.ts`). Diagnostics was the right host because both UIs
already render provider-supplied sections generically — no new chrome.

- **Context rows are classified on `kind`, never on their English name.** The SDK
  says so explicitly. The names are localized display strings, so a reader that
  matched on them would count free space as used the first time one was
  re-worded — a meter reading near-full on an empty session, with no error.
  `deferred` rows are out-of-window tool schemas and are excluded from usage math;
  folding them in overstates the meter by every tool the session has not loaded.
  A row with no `kind` (an older CLI) gets its own heading rather than a guess.
- **`listPermissionRules` and `getHooksListing` are implemented by the SDK but
  NOT declared in its public `sdk.d.ts`.** That is why every read here
  feature-detects and catches: diagnostics fans out a dozen control RPCs and must
  not lose the other eleven because an undocumented one changed.
- **A permission rule is stored verbatim and may carry invisible characters by
  design.** `revealRuleText` escapes them to `\uXXXX` rather than stripping them:
  two rules differing only by a zero-width space are *different* rules, and an
  audit of why an allow rule is not matching would otherwise show a rule that
  looks exactly right. A bidi override can reorder a rule on screen to read as
  something else entirely.
- **The rule list is capped, and it says so.** A real project has dozens (112 on
  this repo). A silent cap is the wrong trade on an audit surface — the reason to
  open it is usually a rule you cannot find, and a truncated list that does not
  announce itself answers "that rule is not here" when it is. Deny rules are never
  withheld: they are the ones that explain a refusal.
- **The panel scrolls now (`⌃u`/`⌃d`), and the per-section `slice(0, 10)` is
  gone.** Fifteen sections never fitted the 28-row overlay, so everything past
  roughly the MCP list was never drawn and the panel looked complete. The slice
  existed only because the panel clipped anyway; keeping it would be a second,
  silent truncation on top of the one the adapter announces. A scrollbox needs an
  explicit row budget — given `flexGrow` it laid itself over the title row.
  Pinned by `diagnosticsPanelSmoke.tsx`, which first asserts its own fixture does
  not fit (or scrolling proves nothing).
  **Known, pre-existing:** the overlay's cells stay painted after it unmounts —
  React stops rendering it, but the frame still shows it. Reproduces with the
  original plain box, so it is not the scrollbox.

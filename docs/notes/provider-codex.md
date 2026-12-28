# Codex

## Codex sub-agents ask under their own thread

Codex's `multi_agent` (on by default in codex-cli 0.157) runs each `spawn_agent` sub-agent in its
own thread, and its approval requests carry **that** thread's id. The send path claims approvals
per thread, so a sub-agent's ask went unclaimed, `CodexAppServerClient` answered it "method not
supported", and Codex refused the command without the user ever being asked — verified live.
The client now learns parentage from every record of a spawn (a `subAgentActivity` item on the
parent's thread is what 0.157 actually sends; the child's `thread/started` source and a
`collabAgentToolCall`'s receivers are also read) and a turn claims approvals from any thread
`threadDescendsFrom` its own. The OpenCode harness has the same rule for child sessions (see
above). `scripts/codexThreadParentsSmoke.ts` pins the parentage records;
`npm run codex:subagent:live` drives a real sub-agent through an approval end to end.

## Codex reads must not hold threads loaded

Codex reports a thread's model only from `thread/resume`, and a resume **loads** the thread: the
app-server starts every configured MCP server for it (~160MB of child processes per thread on
codex-cli 0.157) and keeps them until the thread is unsubscribed — measured: never, otherwise. The
read path used to resume in `readSessionInfo`, which runs for every read and every neighbour
prefetch, so each Codex session browsed stayed loaded for the app-server's lifetime (1.3GB of
descendants after browsing eight sessions). `lib/codexThreads.ts` now separates *knowing* a model
from *holding* a thread:

- **`readSessionInfo` never resumes**; it reports `knownCodexThreadModel` (null until learned).
- **`readCodexThreadModel`** (models, diagnostics) resumes once, remembers the model, and
  unsubscribes unless a turn or prewarm holds the thread; the app-server unloads it ~60s later.
- **Prewarm holds one idle thread** (`CODEX_IDLE_PREWARM_LIMIT`). Selecting another session
  releases the previous one; a thread a turn has used is *claimed* and never released by prewarm.
- **A resume makes that app-server the thread's writer.** In the TUI each isolate runs its own
  app-server, so a resume from the transcript worker made the main isolate's prewarm and turns
  fail with `already has an active writer`. So the worker never resumes (`disallowCodexModelResume`):
  it answers Codex metadata from learned models and reports an unknown one as `null`, and only then
  does the main isolate read — and resume (`readTuiSessionMetadataAsync`). Browsing sessions whose
  models are known starts no app-server on the main isolate at all (~170MB).
- **Resume with `excludeTurns: true`.** Callers read only the model; the full response carried the
  transcript — 230KB and ~224ms per resume against 3KB and ~17ms — serially ahead of `turn/start`.
- **A learned model is persisted and keyed on the thread's last turn** (`codexThreadActivityAt`,
  `.agent-viewer-data/codex-thread-models.json`). Even a released resume boots the thread's MCP
  servers for a minute — ~1.1s of child CPU per selection — so a thread already seen must not be
  resumed again to show a model it has not changed. **Not `updatedAt`: codex-cli 0.157's
  `thread/resume` bumps it**, so a key on it made every learning resume invalidate its own answer.
  `recencyAt` equals the last turn's start and survives resume. Re-browsing: 22 processes / 1.35GB
  → 10 / 0.74GB. (`lastModified` still maps from `updatedAt`, because the TUI's cached-open fast
  path needs it to move when a turn *finishes*, which `recencyAt` does not — but a resume's own
  bump is subtracted: `resumeCodexThread` records the `updatedAt` it left in
  `.agent-viewer-data/codex-resume-touches.json` (`lib/codexResumeTouch.ts`), and a listing that
  still sees exactly that value reports `recencyAt`. A file, because the TUI resumes in the main
  isolate and lists in the worker. Before this, opening a Codex session made it read as active a
  minute ago. `codexResumeTouchSmoke.ts`; verified live against codex-cli.)

`npm run codex:resume:live` asks the app-server itself (`thread/unsubscribe` answers `unsubscribed`
only for a subscribed thread); four mutations were verified to fail it.

## Codex polls read the thread index

`thread/list` rescans every rollout to repair its state database (~250ms in the app-server, on every
sidebar poll); `useStateDbOnly: true` answers in ~6ms. `lib/codexThreadList.ts` scans on the first
listing and every 60s behind a poll, and reads the index otherwise. The index resolves symlinks in
`cwd`, so the scan's spelling is kept, and a folder-scoped listing always scans because that filter
matches paths exactly.

## Codex can answer its own approvals

With automatic approval review (`approvals_reviewer` in the user's Codex config, and the default for some sessions from
0.180) a second model allows or refuses an action and no approval request is sent. `lib/codexApprovalReviews.ts` posts an
attention note for a refusal, a review that timed out, and a turn moved to another model; approvals stay quiet. Overriding a
refusal (`thread/approveGuardianDeniedAction`) is not offered: it wants Codex's internal event, which is not in the schema.
`thread/prediction/request` is in the 0.180 schema, but the server answers "not implemented yet".

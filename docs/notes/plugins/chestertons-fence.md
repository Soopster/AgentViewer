# Chesterton's Fence

## Chesterton's Fence (`lib/fence/`, `plugins/chestertons-fence`)

Before an agent removes lines another session wrote in the last `FENCE_MAX_AGE_MS` (14 days), it is told who wrote
them and the prompt behind them, from the provenance index. On by default: it makes no model calls.

- **A hold is a `permission` deny, shown once** per session, file and set of owning edits (`warningKey`). The reason
  says to retry the same edit if removal is still right, and the retry goes through to the ordinary approval. Any
  doubt (unreadable file, unindexed edit) lets the edit through: the fence never blocks on its own failure.
- **The deny fires only when the provider asks.** Accept-edits and bypass modes ask nothing, so `afterTurn` reports
  reverts that landed as attention notes (each assistant message judged once), saying whether the agent was warned.
- **Ownership is the newest edit that added a line.** Before the edit it is `attributeFileLines` against the file; after
  it, the file no longer holds the line, so it is the newest record that added it. A line the actor or an old edit wrote
  last is not defended, and a removed line the turn re-added elsewhere is a move, not a revert.
- **Whole-file writes are checked only before the edit**: the call does not say what it replaced, so after the fact
  there is nothing to compare. Codex approvals carry a path→change map, translated by `codexApprovalAsFileChange`.
- Lines under 8 characters or without an alphanumeric (`}`, `return`) are not reasons. What has been shown is
  process-local memory (`__agentViewerFenceMemory`, bounded), so a restart may show a reason again.

`npm run fence:smoke` (a real index; seven mutations verified to fail it). Not verified live with a real agent.

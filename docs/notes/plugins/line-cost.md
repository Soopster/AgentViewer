# Cost of code

## Cost of code (`lib/lineCost/`, `plugins/line-cost`)

What each file in a repository cost the agents to write, how much of that spend is still in the code, and which
model wrote it. It joins two things the index already holds: per-message usage, and line ownership from provenance.
Nothing is new in the index, and it makes no model calls.

- **The cost model is in `lib/lineCost/model.ts` and nowhere else.** A *turn* is a session's messages split at each
  `is_prompt` row. A turn's cost is shared by the edits recorded in it, weighted by lines added. A file's
  *surviving* spend is the sum, over its current lines, of their owning edit's per-line cost. A turn that edits
  nothing is *unattributed* and is never put on a file.
- **Unknown is not free.** A turn whose messages carry no usage, or a model with no listed price
  (`knownPriceForModel`), is unpriced, and its edits are counted as unpriced. Codex rows record no usage at all
  today, which is why the views print a coverage note instead of a smaller total.
- **One API message is one usage.** Claude writes an API message as one row per content block, and each row repeats
  the message's usage. 2,067 of 4,823 rows here were such repeats, so Analytics was overcounting too. The mapper now
  keeps the API message's `id` and `model` on `ApiMessage`, and `mapPersistedMessages` records usage on the first row
  only. Schema v6 forces the re-sync.
- **Sessions belong to a repository through any checkout** (`git rev-parse --git-common-dir`, cached per directory).
  Edit paths are made relative to the checkout they were made in, so a worktree's edit lands on the main checkout's
  file. Paths outside the checkout, and `.agent-viewer-data/`, are not this repository's cost.
- Reports are cached per repository until the index moves (`readLineCostSignature`: newest edit and message rows) or
  an edited file's size or mtime changes. At most `LINE_COST_MAX_FILES` files are read, busiest first.
- **Codex usage is recorded by the send path, because Codex keeps none.** `thread/read` and `thread/turns/list`
  carry no tokens, and `account/usage/read { threadId }` answered `threadUsage: null` here (it is filled only where
  the account's billing route allows). The rollout JSONL has `token_count` events, but providers are read only
  through their SDKs. So `emitTurnSpend` saves each turn's `createCodexTurnSpend` result
  (`lib/codexTurnUsageStore.ts`, per thread), and `mapCodexThreadToMessages` puts it on the turn's last assistant
  message with the model. Turns run in the Codex CLI itself stay unpriced. **The index signatures include a usage
  tally** (`messagesUsageTally`), and the append path rewrites a prefix whose tokens changed: usage reaches a turn's
  rows after they were indexed, and a signature of the last row alone never moved. GPT-6 models have no listed
  price, so their turns record tokens and stay unpriced.
- Sonnet 5 had no price entry and fell to the bare `/sonnet/` rule, which has no cache rates, so every cache read was
  priced as full input (10x). It is now priced as Sonnet 4.

`npm run linecost:smoke`: a real index and repository (eight mutations verified to fail it), plus the TUI view.
Checked live against this repository's index, re-synced in a copy. Not verified: the web view in a browser.

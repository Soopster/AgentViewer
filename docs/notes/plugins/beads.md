# Beads

## Beads (`lib/beads/`, `plugins/beads`)

A native, dependency-aware issue tracker per repository, modelled on gastownhall/beads (no `bd` interop). See `docs/beads.md`.

- **State is derived** (`indexBeads` in `lib/beads/model.ts`, browser-safe): ready/blocked/waiting are never stored.
  All changes go through `applyBeadOperation`; the store (`store.ts`) is a locked read-modify-write, one file per repository root.
- **Plugin MCP tools do not reach in-app agents**, so `beforeTurn` briefs them to use the daemon-free `agent-viewer beads`
  CLI (`AGENT_VIEWER_BIN`). It stays quiet until a repository has open issues, and briefs a session once per set of linked issues.
- **The Coordinator bridge** (`coordinate.ts`) layers a playbook from `index.blockers`, which includes blockers inherited
  from parent epics; layers computed from direct edges alone put a dependency in its own wave. Team results are written
  back by task title `[id]`, read through the read-only ledger.

- **A silent claim earns one follow-up** (`session.ts`, `afterTurn`): once per claim, never after another follow-up, an
  interrupt or a reply ending in a question, never for a person's or a team's claim; `AGENT_VIEWER_BEADS_REMIND=0` turns it off.
  A compaction since the briefing, or a typed `/compact`, briefs again. Claude's SDK history shows compaction only as the
  "continued from a previous conversation" user row; Copilot's automatic compaction is not detected.
- **In-app Claude sessions get the tools** (`inAppTools` → `lib/claudePluginTools.ts`), called through the plugin host with the
  session, so claims and new issues link themselves. Servers are spawn-time: a warm session keeps what it started with.
- **Outside the panel:** board calls are summarised in both transcripts (`activity.ts`, same tokenizer as GitHub's), linked
  sessions carry `◈` in both rails (`marks.ts`, re-parsing only changed boards), and commands hand drafts to an open or
  opening panel through `plugins/beads/seed.ts`.

- **A claim belongs to a session** (`claimedBy`): two agents of one provider share an assignee name. `import` validates
  like the operations do (enums, parent and blocking cycles).
- **A plugin follow-up carries the session's directory** (`pluginFollowUpBody`): without it the provider used the
  server's own, and in-app tools had no repository.
- **A new team lead is sent a first turn** (`coordinateEpic`): a chat that never had one cannot be woken, and the
  second wave stalled. A CLI `dispatch` refuses approvals nobody can answer, notes it on the issue, and exits.
  A CLI `coordinate` stays running until stopped.

`npm run beads:smoke`. Checked live (Dec 2026): CLI, TUI and Web views, real Claude and Codex turns (briefing, claim,
one follow-up; re-briefing after `/compact` on Claude), dispatch, a two-wave team, external MCP tools and a `gh:pr` gate
against public pull requests. The team lead turn and the dispatch exit have no smoke.

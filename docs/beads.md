# Beads

A dependency-aware issue tracker per repository, inspired by
[gastownhall/beads](https://github.com/gastownhall/beads). It is native: it does not run `bd` or read its database.

## Where to find it

- TUI: ⌃K j, or "Beads" in the palette. `1`–`4` switch Board, Graph, Epics, Timeline; `?` lists the keys.
- Web: "Beads" in the command palette or toolbar.
- Shell: `agent-viewer beads help`.
- `/beads` opens it; `/beads <title>` starts an issue. "Beads: new issue from the last reply" drafts one from the conversation.
- Sessions linked to open issues show `◈` in the session lists, and board commands in a transcript are summarised.

In the TUI, `e`/`E` edit title and description, `B` removes a blocker, `S` squashes, `F` saves a formula,
`X` burns and `C` compacts. On the Web graph, drag one issue onto another to add a dependency; click an edge to remove it.

## Model

Types: task, bug, feature, epic, chore, gate. Priority 0 (critical) to 4. Dependencies that block: `blocks`,
`parent-child`, `conditional-blocks` (runs only if the blocker failed), `waits-for`. `related`,
`discovered-from`, `duplicates` and `supersedes` only record. Ready, blocked and waiting are computed.

Formulas (`feature`, `bugfix`, `release`, or `*.formula.json` in `.agent-viewer/formulas` or
`~/.agent-viewer/beads/formulas`) pour into molecules: an epic with dependent steps that closes with its last
step. Gates wait for a person, a timer or a pull request (`gh`, checked on request).

## Agents

- In-app sessions are briefed before a turn once the repository has open issues, and again after compaction.
  Claude sessions get the `beads_*` tools; other providers use the CLI.
- An agent that ends a turn holding an issue it has not closed or commented on gets one follow-up turn asking it to
  (`AGENT_VIEWER_BEADS_REMIND=0` turns this off).
- External CLIs get `beads_*` tools through `agent-viewer mcp`.
- Dispatch starts a new chat on a ready issue. "Hand to a team" turns an epic into a Coordinator playbook.
- A claim belongs to one session; a second session needs `--force`, even under the same agent name.
- `agent-viewer beads dispatch` stays until the turn ends. It refuses any approval, since nobody there can answer,
  and says so on the issue. `coordinate` stays until you stop it, and the team stops with it.

## Storage

One JSON board per repository root in `~/.agent-viewer/beads` (`AGENT_VIEWER_BEADS_DIR`). Move issues with
`agent-viewer beads export` and `import` (JSONL).

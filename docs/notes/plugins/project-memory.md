# Agent memory

## Agent memory (`lib/project-memory/`, `plugins/project-memory`)

Agents keep a memory per project across sessions and providers, in the same store and panel as the notes people
write and approve. Agent notes are recalled with no approval step. People can edit them (which makes the note theirs,
and puts it back into review), delete them, or turn agent memory off for the project (`m` in the TUI panel, a checkbox
on the web; `agentMemory`, which is on when the field is missing).

- **There are two write paths, because in-app sessions have no MCP bridge.** An in-app turn learns the protocol on its
  first turn and writes `<memory title="…" kind="…">…</memory>` / `<forget title="…"/>` in its reply. The `afterTurn`
  hook saves the tags, keyed on the reply's message uuid, so a turn observed twice saves once. Tags inside code fences or
  inline code are not memories. An agent in another program gets the `project_memory_recall|remember|forget` plugin
  tools. The bridge sends its own project directory (`bridgeCwd`) with each call, and handlers receive it as
  `context.cwd`; a `project` argument overrides it.
- **Recall is per session, not per turn.** A session's first turn in this process gets the protocol and an index of
  titles. Every turn gets the bodies of matching notes that session has not been shown (`id@version`), and nothing when
  there are none, so a long conversation does not collect copies. An updated note counts as new.
- **An agent upserts by title and only ever touches its own notes.** Remembering a title that is already used (case and
  whitespace ignored) updates that note. A person's note with the same title is left alone. Forgetting a person's note is
  refused. Agent notes are capped at `AGENT_NOTE_LIMIT` (200); past that a write is refused with a way forward, and
  nothing is evicted.
- **The store is keyed on the repository root**, so worktrees and subdirectories share one memory. A store kept under
  the exact directory, from before this change, is still used when the repository has none. Projects with no store are
  answered by `peek`, which creates nothing.
- The injected block and the tags are drawn as cards through the manifest's `blocks`. The recalled block comes first
  and swallows the protocol text inside it.

`npm run project-memory:smoke` covers all of this against a real git repository and worktree. Dropping the
per-session dedupe, dropping the person-note guard, and keying on cwd were each verified to fail it.

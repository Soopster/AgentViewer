# GitHub Copilot

## Copilot reads must not activate the session

Resuming a Copilot session to read it costs **1.4-7.8s** and appends a synthetic
`session.resume` event to the history it then hands back — so browsing a session
changed what the session was made of, and the sidebar paid a multi-second stall
per open. SDK 1.0.13's `sessions.readPersistedEvents` reads the durable journal
directly (1-7ms, no activation), and `lib/adapters/copilot.ts` uses it for the
transcript, `readSessionInfo`, and the model badge; `peekCopilotSession` returns
a pooled runtime without spawning one, so a read can *decorate* its answer from
a live session without bringing one up to find out.

- **A cold read reports no context tier, and that is not a gap to fill.** The
  journal records the model (`session.model_change` / `session.start`) but never
  the tier, which is runtime state. The composer sends its tier back on every
  send, so inventing a `default` here would silently downgrade a long-context
  session on its next turn — `selectedCopilotContextTier` is therefore
  `null`-until-known in `MessageView.tsx`, and an omitted tier lets
  `sessionBackend` resolve the session's real one.
- **Diagnostics and `readComposerOptions` still activate**, deliberately: status,
  tool lists and the permission/agent mode are runtime state with no journal
  equivalent, and both are reached by an explicit user action rather than by
  selecting a session.
- Guarded by `bun run copilot:sdk:smoke`, which asserts no read leaves a runtime
  behind and that the journal maps to the same transcript as the activating
  reader (verified to fail when the persisted path is disabled).

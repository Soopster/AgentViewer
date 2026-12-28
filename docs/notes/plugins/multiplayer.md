# Multiplayer

## Multiplayer sessions (`lib/multiplayer/`, `plugins/multiplayer`)

Who has which session open, and comments on a session, shared by every client on the machine and every paired
device. Two files under `.agent-viewer-data/multiplayer/`: `presence.json` is rewritten under `withFileLock` and
pruned of entries past `PRESENCE_TTL_MS`, and `comments.jsonl` is appended to. The TUI writes them in process
(`client.tui.ts`), and browsers and phones go through `/api/multiplayer/*` (`client.web.ts`), so a terminal and a
phone on the same daemon see each other. Sessions are keyed by `sessionIdentityKey` in both renderers.

- **The ambient half is the application module** (`watchMultiplayer`): it heartbeats the snapshot's `selectedKey`,
  and gives a notice when someone opens that session or someone else comments. The first look at a session is a
  baseline, so nothing already there is replayed. **Beats are serialized**, and a caller arriving mid-beat waits for
  that beat. Skipping it instead let a test, or a quick select, act before the baseline existed.
- **A device is named from the request's credential** (`requestDevice`), never from the body. A client chooses only
  its display name.
- Presence `POST` is `read` scope (being present is part of reading), and comments `POST` is `write`.
- The service lives in `lib/multiplayer/client.*.ts`, and the shell service files re-export it, because an
  application module cannot receive plugin services.

`npm run multiplayer:smoke`: the real store and routes, two clients and a watcher (six mutations verified), plus the
TUI panel. Checked in headless Chrome: the panel opens, and the tab's presence reaches the file. Not verified: two
people on two machines, and anchoring a comment to a message (the API takes `messageUuid`; neither UI sets it yet).

# List panels

## List panels (`lib/panels/`, plugins `chat-import`, `friction-issues`, `semantic-search`, `session-trash`)

One service (`panels`), one view per renderer (`PanelView`): rows plus actions, a `confirm` action takes two presses.
Each panel is a module in `lib/panels/` and a CLI verb in `bin/agent-viewer-tools.ts`.

- **Trash hides, it does not delete**: `listViewSessions` and the reports filter `~/.agent-viewer/archive/trash.json`;
  only delete/empty touches a provider's store. `prune` moves matches to the trash.
- **Semantic search sends nothing until an endpoint is configured**; text is secret-redacted first. The TUI builds
  the index in a child process.
- Imported chats are searched in their panel and in semantic search, and counted in the Analytics reports.
- `usage-import` (Cursor Admin API, xAI CSV) becomes imported report records (`usageImport.ts`). `report hour|day|digest`
  (`periodExport.ts`) is why usage buckets carry `at`. `sync` also takes `s3://` (aws CLI) and `sync pull <host>`
  (`ssh host agent-viewer sync dump`). Session labels and parents are `lib/sessionAnnotations.mjs`.
- `raw export|upload` (`rawSession.ts`) takes a Claude session's entries from the SDK's `importSessionToStore`, never
  from its files; other providers have no raw form.
- `lib/i18n/` translates report and panel titles and labels (never rows or names); `agentsview.json` is vendored by
  `scripts/vendorAgentsViewMessages.mjs` (MIT), the rest is `extra.json`. Plugin `language`.
- `session-filter` is AgentsView's list filters as search words (`min:3 status:unclean -single`), also `agent-viewer find`.
- `project-map` holds folder → project name rules (`projects.json`). Records are relabelled when reports read them
  (`applyProjectRules`), never when scanned; git outcomes still read the real folders.
- `session-recall`, `image-search` and `archive-sync` are panels too. Recall entries need a cited message and are
  briefed only once accepted; image text is read by a local `tesseract`; sync writes each machine's records into a
  shared folder, and this machine's record wins a clash.
- Chat import also takes other agents' history folders (`historyImport.ts`): messages are recognised by shape, into
  the import store, never as a provider. The five providers are still read only through their SDKs. Agent SQLite
  databases are read the same way (zstd blobs included); protobuf stores are not read. Imports are report records
  too (`imported: true`, so no row links to a live session).
- `replica postgres <url> --records` pushes whole records; `AGENT_VIEWER_ARCHIVE_DATABASE=<url>` makes any host's
  reports include them (a shared web view). Records hold titles, paths and friction excerpts. `--transcripts` also
  pushes what was said (secrets redacted, no tool calls or output), read in that host's Chat import panel.
- `replica postgres|clickhouse` pushes content-free rows, `db` compacts the app's SQLite files, `capture` reports one
  fresh `claude -p` / `codex exec --json` run's usage. `scripts/archiveToolsSmoke.ts` covers these.

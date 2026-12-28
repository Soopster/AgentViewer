# OpenCode

## OpenCode 1 and OpenCode 2 are one provider over two APIs

OpenCode 2 ships as a different npm package (`@opencode/cli`, with `@opencode/client` for the
SDK) serving a different HTTP API: routes moved under `/api`, `POST /session` became `POST
/api/session`, a session's directory moved to `location.directory`, an assistant message's parts
became an inline `content[]`, and the event stream turned from cumulative part snapshots into
lifecycle edges plus deltas. Both majors install side by side and either may be what `opencode`
resolves to, so **the version is asked of the server, never assumed** — `openCodeApiGeneration`
in `lib/opencodeClient.ts` reads `GET /api/info`. `/session` cannot be the probe: on a 2.x server
that path serves the *web app*, so it answers 200 with HTML and a status-code check alone would
call every 2.x server a 1.x one.

**A 2.x server is adapted at the transport boundary, not at each call site.** `lib/opencode2Client.ts`
presents the OpenCode 1 client surface this app already calls (~30 operations across the adapter,
the harness and the send path) backed by `@opencode/client`; `lib/opencode2Mapping.ts` holds the
shape translation and `lib/opencode2Events.ts` turns the v2 stream into v1 events. Everything
above keeps one vocabulary, which is what lets the web renderers, the TUI, `lib/permissions.ts`
and the SSE pumps stay untouched — they all key on v1 event and part shapes.

- **Part ids are derived, and both paths must derive them identically.** v2 content blocks carry
  no ids, so a text/reasoning block is keyed by its `ordinal` and a tool block by its call id. If
  the live translator and the history read disagree, a streaming card and the persisted card it
  settles into are two different cards.
- **Renamed tools are normalized or they render as raw JSON.** v2's `shell` is v1's `bash`, its
  `subagent` is `task`, and `read`/`write`/`edit` renamed `filePath` to `path` — the cards select
  on the v1 names. Sessions migrated from a 1.x install keep the *old* names, so both spellings
  appear on one server and the mapping must be additive rather than a rename of everything.
- **A failed turn emits its error before its idle.** The send stream stops at whichever arrives
  first, so the other order drops the reason and shows a turn that ended for no stated cause.
- **Sharing is the one op v2 dropped**, so the capability is gated per session (on the server's
  own `version`, via `capabilitiesFor` in `lib/opencodeMapper.ts`) rather than per provider — a
  user on 1.x keeps the button.
- **A subagent asks from its own session, and both halves of answering it must know that.** A
  `task` subagent runs in a child session, so its permission asks and questions carry the
  child's `sessionID` while the turn the user watches streams the parent's. `lib/opencodeHarness.ts`
  learns parentage from `session.created`/`session.updated` (and looks it up only for sessions
  that are asking something) and delivers **request events only** to every ancestor's subscribers
  and snapshot — a child's messages are its own transcript. The reply is sent on the asking
  session: under the chat's id OpenCode answers `PermissionNotFoundError` and the turn stays
  waiting. Before this, the ask reached no surface and the turn hung "working" with nothing to
  answer (verified live on 2.0.8; herdr tracks OpenCode's session family the same way, #4357).
  `opencodeSubagentRequestsSmoke.ts` pins it hermetically, `npm run opencode:subagent:live`
  end to end.
- **A user `!command` has no execution edge in v2.** It runs outside any execution and queues
  its output for the model's next turn, so no idle arrived and the send stream hung until its
  30s watchdog. `session.shell.ended` is the turn's idle — unless an execution is running, since
  a shell started inside one is the agent's own. Pinned in `opencode2CompatSmoke.ts`.
- **A session outlives its folder.** After a worktree is removed the server answers `Location not found`, so project-level
  reads (models, agents, commands, diagnostics) go through `readAtOpenCodeSessionLocation`, which asks again without the
  location. `opencodeMissingFolderSmoke.ts`.
- **Todos have no v2 endpoint**: the `todowrite` tool call is the only record, read live off the
  event and cold off the transcript.
- **A 2.x server needs the 2.x coordinator plugin.** A 1.x plugin is a file exporting a hook
  factory; a 2.x plugin is a *directory* whose entrypoint default-exports `{ id, setup }`, and
  each major refuses the other's shape. `lib/opencodePlugin/agentViewerCoordinator2/` is the 2.x
  build — its tools declare plain JSON Schema, so unlike the 1.x file it imports no plugin SDK.
  The choice is made from `opencode --version` because the config is an environment variable on
  the spawn, decided before the server exists to ask.

`npm run opencode:harness:smoke` ends with `scripts/opencode2CompatSmoke.ts`, which pins the tool
normalization, the id agreement, the delta channels, the failure ordering and the form/question
round trip against fixtures recorded from a real 2.0.8 server. Seven mutations were verified to
fail it; every one of those defects renders as plausible output rather than an error.

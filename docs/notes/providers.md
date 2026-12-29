# Provider backend

## Multi-provider session backend

The app is a unified UI over five separate agent runtimes: **Claude** (`@anthropic-ai/claude-agent-sdk`), **Codex** (app-server), **OpenCode** (`@opencode-ai/sdk` for 1.x, `@opencode/client` for 2.x — see `provider-opencode.md`), **GitHub Copilot** (`@microsoft/copilot-sdk`), and **Pi** (`@mariozechner/pi-coding-agent`). Do not re-introduce direct JSONL parsing — providers are accessed only through their SDKs.

Each provider follows the same pattern in `lib/`:

- `<provider>Client.ts` — SDK wiring, server-singleton client, session listing/resume
- `<provider>Mapper.ts` — translates provider-native events into the shared `SessionMessage` shape
- `<provider>Tags.ts` / `<provider>Metadata.ts` — local-only tag/title overrides for providers that can't mutate their own metadata (stored under `.brumby-data/`)

`lib/sessionBackend.ts` is the unified facade: it reads the active provider from `lib/providerState.ts` and routes to that provider's implementation. `lib/provider.ts` declares per-provider `SessionCapabilities` (which controls reflect in the UI: fork, rewind, rollback, delete, share, summarize, etc.).

**Read path — `lib/adapters/`.** Every read/metadata op (list, session info, title/tag, delete, transcript, subagents, models, composer options, slash commands, diagnostics) goes through a `SessionAdapter` (`lib/adapters/types.ts`), one file per provider, resolved by `lib/adapters/registry.ts`. `sessionBackend.ts` keeps the shared work — instance decoration, inbox ordering, search-index sync and removal, message windowing — and adapters return only the provider's own data.

Two rules make this safe to extend:

- **An op a provider cannot do is an omitted method, never a stub.** How an omission behaves is documented per method in `types.ts`: some ops have a genuine empty answer (a provider with no subagents has none), others raise, because an empty transcript and an unreadable one must not look alike.
- **`registry.ts` asserts capabilities and adapters agree** at module load, so a `SessionCapabilities` flag cannot drift away from the method backing it. Add new pairs to `CAPABILITY_METHODS` as ops move behind the interface.

Adapters must stay stateless — they are resolved per *provider instance* (`lib/providerRequest.ts`), so two Claude instances with different `CLAUDE_CONFIG_DIR`s cannot share state. Warm resources belong in the existing per-instance pools. Keep each adapter file under ~800 lines; split by concern before it grows past that.

**Send path — `ProviderRuntime` per extension.** Turn streaming, creation, prewarm, actions, fork, rewind/rollback and close live in `lib/extensions/providers/<id>/runtime.ts` (ACP transports share `transports/acpRuntime.ts`; shared turn plumbing is `runtimeCore.ts`). `lib/sessionBackend.ts` is a ~160-line host facade: it resolves the provider once, starts the checkpoint, checks permission tokens, and dispatches to `getProviderRuntime(provider)`. It has no `provider === '…'` branches — do not add any. `npm run providers:extensions:smoke` asserts each runtime loads only its own SDK in a cold isolate and that the facade loads none.

Supporting modules split out of `sessionBackend.ts` so both paths can share them without an import cycle through the registry: `lib/mappedMessagesCache.ts` (LRU transcript cache), `lib/liveTranscripts.ts` (Copilot/Pi in-flight turn buffers), `lib/codexThreads.ts` (thread read/resume/error classification), `lib/opencodeSessions.ts`, `lib/claudeSessionReads.ts`, `lib/claudeModels.ts`, `lib/withTimeout.ts`, and the composer vocabularies in `lib/adapters/shared.ts` / `lib/copilotComposer.ts` / `lib/piComposer.ts`.

`lib/types.ts` defines the canonical wire format. Every provider must produce `SessionMessage { type, uuid, session_id, message: ApiMessage|SystemMessagePayload, parent_tool_use_id, timestamp?, origin?, provider? }`. `lib/threading.ts` `buildThreadedMessages()` then groups tool_use/tool_result pairs and parses XML tags into the renderer-ready blocks consumed by `MessageItem.tsx` and the TUI formatters.

## Stopping a child stops what it started

Every stop goes through `killProcessTree` (`lib/processTree.mjs`). Windows has no process groups or signals: a bare
`child.kill()` there ends a `cmd.exe` or npm shim and leaves the real program (an OpenCode server, a language server, an agent's
MCP servers) running, and `process.kill(-pid)` does nothing at all. It runs `taskkill /T /F`; without `/F` a console
program refuses, which had left dev servers running after the TUI exited. POSIX signals the group of a `detached` child, else the child.
`processTreeSmoke.ts` refuses a new bare kill outside its short list and runs the Windows path against a stand-in `taskkill`
(four mutations verified). Not verified on a real Windows machine. Not covered: children whose parent has already exited or crashed,
such as the MCP servers of a Claude CLI that closed by itself. Only a Windows Job Object could end those.

**A provider's own server ends with the process that started it, and when only read from it stops after 3 idle minutes**
(`lib/providerServer.ts`). An `exit` handler does not run for a terminated worker or a SIGKILL, which left OpenCode servers behind for days
(~100MB each). `spawnOwnedServer` keeps the server on a pipe held by its owner (POSIX only; Windows is a plain spawn). `createServerIdle` counts
requests: one that is not a read (a turn, a resume, an open event stream) keeps the server. A new app-server read method goes in `READS`
(`lib/codexClient.ts`), or that server is never stopped. `providerServerSmoke.ts`.

## Raw provider frames

`lib/rawFrames.ts` keeps the provider's original frame beside every message the mappers normalize,
so "the card rendered wrong — what did the SDK actually send?" is answerable. Served by
`GET /api/sessions/[sessionId]/messages/[uuid]/raw` (full scope only — a frame carries whatever the
provider sent) and surfaced as the `RAW` action on a transcript row. The terminal app never reads one and
records none (`stopRecordingRawFrames`): they were 11MB of its transcript worker.

Deliberate boundaries: a frame is never a field on `SessionMessage`, never reaches the SQLite index,
and lives only in this process. **Retention is pinned to the mapped-message cache** — frames are
recorded by the mappers, and `lib/mappedMessagesCache.ts` serves an unchanged transcript *without*
re-running its mapper, so a session that is cached but whose frames were dropped would never record
them again. Bucketing per session under the same cap keeps the lifetimes aligned; a 404 means
"no longer retained", which is normal, not an error.

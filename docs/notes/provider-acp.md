# ACP agents and provider instances

## ACP-transport providers (`claude-acp`, `codex-acp`, `acp`)

Sibling provider ids that drive `claude-agent-acp`/`codex-acp` over the Agent Client Protocol (`session/new → session/prompt → session/update`) as an alternate transport for the same two SDKs — not a `transport` flag on `'claude'`/`'codex'`, and not something OpenCode/Copilot/Pi get (no upstream ACP agent exists for them). `lib/acpAgentSpawn.ts` resolves the subprocess command (env override `CLAUDE_AGENT_ACP_PATH`/`CODEX_ACP_PATH`, else bare command on `PATH`) — the coordinator's `bin/agent-viewer-acp-client.mjs` hand-duplicates this table rather than importing it, since it runs under vanilla `node` with no TS loader. `lib/acpClientPool.ts` is the singleton subprocess/session pool (modeled on `lib/claudePool.ts`): buffers push-based `session/update` notifications into a monotonically indexed array so `lib/sessionBackend.ts`'s poll+offset message model can slice it, queues `session/request_permission`/`elicitation/create` for a real UI round-trip, and reaps idle/stalled subprocesses. `lib/acpMapper.ts` maps buffered ACP updates to `SessionMessage`. `lib/permissions.ts` bridges the pool's pending-request queue into the same `PendingPermission` UI every other provider uses.

**`acp` is the third ACP id: whatever agent the user configured a command for** (Gemini CLI, Goose,
…). It is the same adapter, pool and mapper as the two built-in transports — nothing in them knows
which agent it is talking to — with the command resolved in `lib/acpAgentSpawn.ts` instead of from a
table. The default instance reads `AGENT_VIEWER_ACP_COMMAND`; further agents are provider instances
(`.agent-viewer-data/provider-instances.json`, `provider: "acp"` with the command as `executable`),
which is why `acp` joins Claude and Codex as a provider that may have more than one instance.

- **Caches and pooled subprocesses are keyed by `acpAgentKey`, not by agent kind.** Two instances
  share the kind `custom`; keyed by kind, one agent's session list is served as the other's and
  every session in it opens empty. The capability probes run under the calling instance's context.
- **An unconfigured agent is answered without a spawn.** The sidebar polls every 5s, and the `all`
  view fans out to every instance — `acp` included, unlike the two built-in transports, whose
  sessions the native adapters already list. A turn against it fails with what to set.
- **A managed `acp` teammate gets its `coord_*` tools from an MCP server it spawns itself**
  (`lib/coordinatorAcpMcp.ts`). An ACP agent is a separate process that takes tools only as MCP
  servers named in `session/new`; the full bridge needs the web API, which a TUI-hosted run does not
  have, so this is a dependency-free stdio server, materialized beside a 0600 binding, that calls the
  local Coordinator bridge's `/participant`. The credential is in that file, never in the agent's
  argv, environment or prompt. **Servers cannot be added to a live session**, so a chat that became
  a lead after it started keeps what it had and is given the shell fallback client instead, as Codex
  and OpenCode are.
- **An agent is free to ignore the MCP server, so a teammate is also given the shell client.**
  GitHub Copilot's ACP mode never starts a stdio server it is handed (verified: the server was not
  spawned at all), and its teammate ended every turn saying it had no `coord_*` tools. Each `acp`
  teammate dispatch therefore also names the session client (`lib/coordinatorSessionClient.ts`),
  which reaches the same bridge as the same participant.
- **Its approvals go to the human, except the session client's own calls.** A managed teammate's
  permission requests queue for the UI like any ACP session's. The one exception is a shell command
  that is *exactly* one call of that session's client (`isCoordinatorClientInvocation`: the
  host-supplied prefix, one `coord_*` name, at most one single-quoted argument — nothing can follow
  or be substituted), which the pool answers `allow_once` through a per-session rule
  (`setAcpPermissionRule`). The Coordinator authorizes each such call as that participant anyway.
  **It matches the command, never the title**: the title is the agent's own prose ("Check
  coordinator run status"). MCP-tool asks are not pre-allowed — no agent tried here asks for them,
  so there is no real request shape to match.
- **A session is read and prompted through the agent that listed it** — the rule for every
  provider instance, see *Provider instances in the TUI* below. Naming `acp` and no agent lists
  every configured agent's sessions, each row under its agent's name.
- **In the merged view a session the native adapter also lists is shown once** (`dropAcpDuplicates`):
  `opencode acp` and `copilot --acp` list the very sessions the OpenCode and Copilot adapters do.
- **A model is the agent's `model` config option, and it is the only place a model list exists.**
  `session/new` returns `configOptions`; the pool keeps them current (`config_option_update`, and
  the reply to `session/set_config_option`) and the adapter's `readModels` reads the one whose
  category is `model`, flattening grouped options. The composer's model is applied before each
  prompt and is a no-op when unchanged. **A model the agent did not offer is refused before it is
  sent** — an agent may accept an unknown value and fail the prompt instead. A session exists only
  once a turn has started, so a chat not yet live is offered the agent's last list with no current
  model. This was found against a real agent: OpenCode's ACP mode starts on a model the account
  could not use, and with no way to choose another every turn failed.
- **A teammate is staffed from a provider instance, and named after it.** The interactive state
  carries `staffing` (`readCoordinatorStaffing`): one choice per instance, which is what the TUI's
  `p` cycles and the web select lists, so a configured agent is chosen as "Gemini" rather than as
  `acp`. An `acp` instance with no command is not offered. `coordinatorInstanceLabel` names a
  teammate after its instance in both rosters and returns null for a default instance, whose
  provider name already says it.
- Not done: a pooled session reaped after 15 idle minutes starts a fresh ACP session, as it does
  for the built-in transports.

`acpProviderSmoke.ts` runs a hand-written agent through a turn, a model change, two instances,
per-instance listing and routing, a teammate staffed from a named instance that reads the board as
itself, and one that ignores its MCP server and asks before each shell call; 24 mutations were
verified to fail it. `npm run acp:live` does the same against a real agent (`ACP_LIVE_COMMAND`,
`ACP_LIVE_MODEL`) and passes against `opencode acp` 2.0.8, `claude-agent-acp` and `copilot --acp`,
with no approval reaching a person in any of the three. It leaves its sessions in the agent's store.

## Provider instances in the TUI

A provider may have further instances (`.agent-viewer-data/provider-instances.json`): a second
Claude or Codex account, each configured ACP agent. The TUI's provider menu (`p`) lists each under
its provider. **The bare provider row means all of its instances** (`everyInstance` on the listing;
rows are then labelled by instance), an instance row only that one, and a new chat goes to the
instance the list is narrowed to, else the selected session's. The choice is saved in
`provider.json` beside the provider, which is also what an attached daemon's routes fall back to.

- **A session is read and prompted through the instance that listed it** (`lib/sessionInstances.ts`).
  Most TUI calls name a provider and a session id, never an instance, so they reached the default
  instance, which has no such session, and the chat opened empty. The pairing is recorded at
  listing and creation — in a file, because the transcript worker is another isolate that never ran
  the listing — and from any session row that carries its instance (`noteTuiSessionInstance`),
  which covers a session no listing has seen yet. The read path consults it in
  `lib/sessionReads.ts`; the send path takes no instance from its callers, so `lib/tui/service.ts`
  scopes it (`asSessionInstance`). **An instance the caller named is never overridden**, and the key
  carries the provider, since an id is only unique within one provider's stores.
- **Claude's store reads run under the instance's environment, not just its listing.** The SDK
  finds the store from `process.env.CLAUDE_CONFIG_DIR` at call time. Only `listSessions` used to
  swap it in, so a second account's sessions were listed and then read from the first account's
  store: every one opened empty, on the web too.
- **Swapping `process.env` is process-wide, so reads for two accounts must not overlap**
  (`withProviderProcessEnvironment`). A default-instance read starting while another instance's
  read held the swap looked in the wrong store and found nothing — 16 of 60 interleaved reads,
  measured, and the merged listing raced itself the same way. Unswapped reads run freely among
  themselves, queue only while a swap is waiting or running, and a swap waits for the ones under
  way. The call is re-entrant: a wrapped read calling another would otherwise queue behind itself.
  Only callers that go through it are protected; an SDK store call added outside it is not.

`providerInstanceReadsSmoke.ts` runs two hand-written Claude stores through listing, narrowing,
routing and 80 interleaved reads (six mutations verified to fail it); `acpProviderSmoke.ts` covers
the picker's choices, the saved selection and a row's own instance on the send path (four more).
Not done: a turn on a second Claude account was not run (it needs a second login); the Codex
adapter's reads were not checked against a second `CODEX_HOME`; and under `--attach` a session
from an instance other than the saved one is read through the saved one.

**ACP session persistence is advertised per agent, and the advertisement is a claim rather than a guarantee** (`lib/acpCapabilities.ts`). The protocol gates `session/list`, `session/load`, `session/resume`, `session/delete` and `session/fork` on the agent advertising them in its `initialize` response — which the pool used to discard, so this was long assumed to be "ACP cannot". Measured: claude-agent-acp 0.70.0 advertises `loadSession` plus session `list`/`resume`/`fork`/`delete`/`close`; codex-acp 1.6.2 the same minus `fork`. A capability is read by PRESENCE (`{}` means yes, absent or `null` means no) except `loadSession`, which is a plain boolean — `scripts/acpCapabilitySmoke.ts` pins both rules, since reading either wrong fails silently in one direction or the other.

**Listing is gated on history actually being replayable, not on the advertisement.** codex-acp advertises `loadSession: true` and then fails every `session/load` with `Internal error … thread <id> already has an active writer` — verified across six of its newest threads, on fresh connections that had issued no other request, so the lock is not connection-scoped and no client action releases it. Gating on the advertisement alone would have put 250 codex sessions in the sidebar of which every one opens empty, which is strictly worse than the transient behaviour it replaced. `verifyAcpHistoryReadable` therefore loads the newest listed session once per agent and lists nothing if that fails; the check needs its own connection, because `session/list` itself takes the writer. It is self-correcting in both directions. The remaining ops (delete, fork, resume, model listing) are still absent by design rather than faked.

Reads spawn a short-lived agent — listing is agent-scoped, so it cannot ride the session pool — which is why the answers are cached, single-flighted, and served stale while a refresh runs. Without that the 5s sidebar poll would spawn an agent every five seconds. A live pooled session always wins over a replay: `session/load` returns what the agent has persisted, which lags the turn currently streaming. `createAcpStream` (the send-message path) polls the pool's buffer every ~200ms and emits delta frames until the turn's `stop` update arrives — coarser than native providers' token-level streaming, an accepted v1 trade-off matching `lib/acpAgent.ts`'s own precedent.

`lib/acpClientPool.ts`'s `cleanupChild` kills the full descendant tree on close/reap, not just the direct subprocess: both agents spawn their real worker in its own session that escapes a plain process-group signal — `claude-agent-acp` execs the actual `claude` CLI as a separate-session child, and `codex-acp`'s app-server spawns its sandboxed exec helper the same way, sometimes moments *after* the initial signal (its own reaction to `session/cancel`/shutdown). A `detached: true` spawn + one `process.kill(-pid, sig)` alone verifiably leaves these orphaned. The fix walks the live tree via `pgrep -P` (`collectDescendantPids`, recursive) and re-polls + re-kills every ~500ms across a 3s SIGTERM window before a final SIGKILL sweep, instead of a single snapshot-then-kill. Verified E2E for both providers with the pool's own process kept alive throughout the check (no pipe-close masking a real leak).

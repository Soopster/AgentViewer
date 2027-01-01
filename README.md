# Brumby

Brumby is a local workbench for coding agents. It reads the sessions every agent CLI on your machine has already recorded — Claude Code, Codex, OpenCode, GitHub Copilot, Pi, any Agent Client Protocol agent and LM Studio — and lets you browse, search, continue, review and coordinate them from one place.

It runs as:

- a **terminal app** (OpenTUI, the default `brumby` command)
- a **web app** (Next.js, `brumby web`), usable from a paired phone or second browser
- an optional **desktop shell** (Tauri, `bun run desktop:dev`) around the web app
- a native **phone app** (Nitro UI, [`mobile/`](mobile/README.md)) paired with your computer; new, and built from source for now

They all share the same backend. Sessions are always read and driven through each provider's own SDK, CLI or protocol; Brumby never parses provider transcripts itself, and keeps its own state (tags, titles, inbox, search index, layouts) under `.brumby-data/`. It is built for one developer's machine, not hosted multi-user use.

## Quick start

Needs [Bun](https://bun.sh) 1.5 or later, which runs everything here. Node is not needed.

```bash
bun install
bun run tui        # terminal app
npm run chat       # lightweight chat, shared compiled TUI bundle
npm run chat:dev   # chat directly from source
bun run dev        # web app on http://localhost:3000
```

Chat opens a provider picker. To skip it, run `npm run chat -- --provider codex`. Press Left in an empty composer to open recent sessions. Ctrl+T opens a tab. Click a tab or use Ctrl+N and Ctrl+P to restore its transcript and draft. Ctrl+W closes the current tab. Use `/provider`, `/model` and `/view` to choose an agent, model and transcript and composer style.

The commands below use `brumby`. Run `bun link` in a checkout to put it on your `PATH`. From a published package the same entry points are `bunx @soopster/brumby` (terminal) and `bunx @soopster/brumby web` (web daemon).

To keep agent turns running after the terminal closes, host them in a background daemon and attach to it:

```bash
brumby --daemon              # start (or reuse) a daemon and attach the TUI to it
brumby daemon status|start|stop
brumby --attach 3000         # attach to a `brumby web` already running
```

Choose the startup provider with `BRUMBY_PROVIDER` (`claude`, `codex`, `opencode`, `copilot`, `pi`, `claude-acp`, `codex-acp`, `acp`, `lmstudio` or `all`). The in-app picker remembers the choice in `.brumby-data/provider.json`.

## Features

### Sessions and transcripts

- One session list across every provider and every configured account, grouped by project and date, with **NEEDS YOU**, **RUNNING** and **PINNED** groups lifted to the top.
- A session inbox: pin, settle, reopen, snooze, tag, rename, and link a pull request so the session settles itself when the PR merges.
- Full-text search over titles, tags, working directories and message text, backed by a local SQLite index.
- Live-updating transcripts with tool cards for every tool, diffs, reasoning, subagent conversations, Coordinator mail and raw provider frames (`RAW`) for when a card looks wrong.
- Composable **views**: 13 built-in transcript presets (stream, scrollback, engineering, …) and a View Studio for building your own. Custom views are shared between the web and terminal apps.
- Over 180 themes on the web and in the terminal, all of them on the phone too, including every palette from [Wes Anderson Palettes](https://wesandersonpalettes.tumblr.com); the terminal can follow the terminal emulator's light/dark mode or use its own palette.

### Multi-model runs

Open **Multi-model runs — compare models** from the command palette in the main Git checkout. Give two to four distinct account/model pairs the same prompt. Leave a model blank to use its account default. Each turn consumes provider quota and starts on its own branch at the same committed HEAD. Local edits and ignored files are excluded. Worktrees separate Git changes but share the machine and repository. Use trusted providers.

Review the answers, elapsed times, estimated costs when available, changed-file counts and diffs. Open a session for tool output or approvals. After all turns settle, review the winning diff and confirm **Stage this result**. The original checkout must be clean and still on the starting branch and commit. Large or binary patches require manual Git review. Staging leaves the final commit to you and retains every worktree. No automatic test runner or model judge picks a winner.

In OpenTUI, press **p** for the prompt, **Esc** to finish editing, ↑/↓ to select a row, ←/→ to change account, **l** to load then cycle models, **m** for a model ID and **r** to run. Use **[** and **]** for history, ←/→ to compare, **o** to open, **d** to review and **s** twice to stage. Closing the view leaves turns running in the host. Run records including prompts and answer excerpts persist in `.brumby-data/model-runs/`. The picker shows the latest 20 comparisons for the checkout. Restarting the host does not replay prompts.

### Continuing a conversation across providers

In Web or OpenTUI, enter `/switch-provider` or choose **Switch provider in this conversation** from a session. Choose an enabled account and review the context (press **p** in OpenTUI) before continuing. The new provider opens in the same workspace. Your next message sends the original task and recent conversation text with tool status, with a 32,000-character budget for the records. Review sensitive text before switching accounts. Attachments, raw tool results and private reasoning stay behind.

Each provider keeps its native session. Brumby stores linked text snapshots under `.brumby-data/conversations/` across restarts. Opening the switcher from an earlier session offers to return to the latest one. Use `/handoff` for a copyable brief.

### Composer

- Send, steer a running turn, queue follow-ups, interrupt, and keep per-session drafts and a durable stash.
- Native permission and question prompts, plan approval, model / effort / permission-mode switching where the provider supports them.
- Each CLI's own slash commands answer in place (`/model`, `/rewind`, `/fork`, `/diff`, `/mcp`, `/export`, `/plan`, …), `!command` shell mode, `@` file mentions ranked by frecency, prompt history and ⌃R search.
- Saved prompt templates, session goals that keep working until done, voice input (on-device; see [docs/voice.md](docs/voice.md)).
- Route the composer into a Claude Code session open in another terminal (channel bridge) or act as the IDE for one (IDE bridge).

### Workspace (terminal app)

- **Spaces** per project and **workspace tabs** per working set; each keeps its own windows, layout, drafts and undo history, and restores after a restart.
- Tiling windows: tmux-style `⌃B` splits, stacks, grids, tabs, floating windows, zoom, drag-and-drop with the mouse, saved layouts and undoable layout changes.
- Any tool can be a window, a tab or a docked side panel: shells, dev-server logs, files, diff, editor, pull request, browser, analytics and more.
- Broadcast one prompt to several sessions, jump to whichever window needs attention, and watch a whole agent team as a workspace.

### Code and review

- **Git**: working tree, diff review with notes and per-hunk accept/reject, commit and branch workspace, sibling worktrees and paused merges.
- **Checkpoints**: a working-tree snapshot per agent turn, restore, and per-file history you can scrub through and undo a hunk from.
- **Editor**: a real terminal editor with language servers, incremental syntax highlighting, quick open, symbol search and safe saves.
- **Pull requests and GitHub** through `gh`: PR review, inbox, issues, Actions runs and logs, releases and security alerts, with guarded merge.
- **Code provenance**: which session and prompt wrote a line.
- Agent-driven review: agents can read and annotate an open review through MCP (`review_read`, `review_apply`, `review_reload`).

### Interactive browser and window capture

- In the Web or desktop **Browser** panel, open a trusted local dev server and choose **Interactive preview**. This starts a separate 1080 × 720 Chrome tab on the agent host. Install Google Chrome there or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to a Chromium executable. The regular URL view still works without Chrome.
- Click and type in **Browse**. **Pick** captures an element's CSS selector and text. **Mark** lets you drag a rectangle. Add a note and choose **Attach screenshot** to put the marked image and context into your draft. **Record** saves up to one minute of the preview to your device, without audio.
- **Share with agent** inserts instructions for an agent with shell access on that host. Send the draft to grant the agent the ability to inspect, click, navigate, type and take screenshots in the same tab. The instructions include a temporary bearer key. Anyone on the host with that key can use it while shared. **Take control** revokes it. Exit closes the tab. Don't share credentials or sensitive pages.
- Interactive mode accepts loopback URLs only and restricts network requests to the starting origin. Apps using a separate API origin or external sign-in may need the regular browser. Use a trusted development server, since controls can perform real actions.
- In OpenTUI's Browser, enter `preview 5173` for a live accessibility tree. Use `click #submit`, `type hello`, `key Enter`, `goto /path`, `pick 120 60`, `note Fix this`, `share`, `take` and `exit`. Plain addresses still launch your usual browser.
- In the macOS desktop tray, choose **Capture window…** with a session open. Select a visible window and optionally include accessibility text. Review the image and labels before adding them to your draft. Screen Recording permission is required. Accessibility permission is needed for labels. Screenshots can include private information.

### Recovering interrupted turns

Open **Recover interrupted turns** from the command palette in Web or OpenTUI (Session alerts plugin). Use **Open session** to check what the provider already completed. Reopen recovery with that same account and session selected to insert the prompt into your draft. Review it and reattach any files before sending. Dismiss the record once resolved. An interrupted command may already have run.

The shared send path stores a local receipt under `.brumby-data/turns` before dispatch, keyed by provider, instance, original session and request ID. Set `BRUMBY_RECOVERY_DIR` to use a different private directory. The journal stores up to 32,000 characters of prompt text, which may be sensitive. It does not save attachment bytes or replay tool calls. A normal stream close or dismissal clears the prompt. Daily cleanup on use removes concluded receipts after one day and unresolved records after seven days. Requests with the same identity are blocked while a receipt exists. Separate sends of identical text with fresh IDs remain independent.

### Multiple agents

- **Coordinator**: turn any chat into the lead of a team of teammates on any provider, with a shared task board, typed mailbox, path locks, isolated git worktrees, plan approval, completion gates, budgets, merge previews and durable recovery.
- Unattended workers (`brumby coord worker`) that supervise a CLI session through a run and survive crashes and restarts.
- Cross-session messaging, and teams on other machines listed beside your own (`brumby machines`).

### Insight

- Per-session analytics (tokens, tools, timing, health score), diagnostics (context usage, permission rules, hooks, MCP servers), task lists, file and tool insights.
- A daily summary of what every agent did, a Bloomberg-style "desk" over all sessions, recaps for sessions that went quiet, and alerts when a session needs you.

### Access from elsewhere

- Pair a phone or second browser with a QR code (`brumby pair`, or `brumby pair --app` for the phone app), with per-device revocation and `full` or `read-only` scopes; Tailscale addresses are offered when available.
- Script everything: `brumby session …`, `coord …`, `terminal …` and `review …` (see [Command line](#command-line)).

## Supported providers

| Provider | Accessed through | Notes |
|---|---|---|
| Claude | `@anthropic-ai/claude-agent-sdk` | Fork, rewind, file checkpoints, diagnostics, subagents, multiple accounts via provider instances |
| Codex | `codex app-server` (the `codex` CLI on `PATH`) | Rollback/revert, plan mode, sub-agents, multiple accounts |
| OpenCode | `@opencode-ai/sdk` (1.x) and `@opencode/client` (2.x) | Server version is detected; a managed server is started if none is running |
| GitHub Copilot | `@microsoft/copilot-sdk` | Auto-starts the Copilot CLI |
| Pi | `@earendil-works/pi-coding-agent` | Session branches for forking |
| Claude (ACP), Codex (ACP) | `claude-agent-acp` / `codex-acp` over the Agent Client Protocol | Alternate transports for the same two agents |
| ACP | Any agent that speaks ACP (Gemini CLI, Goose, `opencode acp`, `copilot --acp`, …) | Configure the command; each agent can be its own instance |
| LM Studio | LM Studio's OpenAI-compatible server | Local models; `LMSTUDIO_BASE_URL` (default `http://localhost:1234/v1`) |
| All | — | Merges every provider and instance into one list |

The UI is capability-driven: an operation a provider cannot do is hidden or disabled for that session rather than failing late.

## Architecture

```text
            Web (Next.js)        OpenTUI terminal        Desktop (Tauri)
                 │                      │                      │
           app/api/* routes      lib/tui/service.ts      (wraps the web app)
                 └──────────┬───────────┘   --attach ──► web daemon over HTTP
                            ▼
       lib/sessionReads.ts (read path)   lib/sessionBackend.ts (send path)
                 │                                │
       lib/adapters/<provider>.ts        lib/extensions/providers/<id>/runtime.ts
                 └──────────────┬─────────────────┘
                                ▼
               provider SDKs, CLIs and protocols (server-side only)

   Shared: lib/types.ts (wire format) · lib/threading.ts (render blocks)
           lib/sessionPersistence.ts (SQLite index) · plugins/* (features)
```

- **Providers are extensions** under `lib/extensions/providers/<id>/`: a manifest (capabilities, composer), an adapter for reads (list, transcript, models, diagnostics…) and a runtime for sends (turns, fork, rewind, interrupt). Every provider produces the same `SessionMessage` shape, and `lib/adapters/registry.ts` checks at load time that declared capabilities and implemented methods agree. Scaffold a new one with `bun run providers:scaffold -- <id> "<Name>"` ([docs/provider-extensions.md](docs/provider-extensions.md)).
- **The read path never loads the send path.** Browsing sessions does not start provider runtimes, and provider SDKs load only when that provider is used. This keeps the terminal app's memory and startup cost low.
- **Session identity is provider + provider instance + session id**, because native ids overlap across runtimes and accounts.
- **Features are plugins** under `plugins/<id>/`: a metadata-only manifest plus a web view and/or a terminal view that reach the host only through the shell SDK. Plugins contribute surfaces (panel, window, overlay), commands, composer accessories and before-turn hooks; the host owns layout, focus and session identity. Start with the [plugin authoring skill](.agents/skills/brumby-plugins/SKILL.md); [docs/plugin-shell-audit.md](docs/plugin-shell-audit.md) records what has migrated.
- **The terminal app** (`tui/opentui/`) runs under Bun, keeps heavy work (threading, formatting, metadata) in a worker isolate, and renders a bounded window of transcript cards so cost does not grow with conversation length.
- **Protocols**: an MCP server for Claude/Codex/other CLIs (`brumby mcp`), the Microsoft Agent Host Protocol for Coordinator runs (`brumby ahp`), an optional A2A 1.0 facade, and an ACP agent endpoint so editors such as Zed can drive any provider through Brumby (`brumby acp`).

### Local mods

Local mods can read live app context and navigate sessions, files and plugin surfaces in Web and OpenTUI. Declare `appServices: ["data", "navigation"]` in the mod manifest. See [mod app services and inspection](docs/mod-app-services.md) and the [live sessions example](docs/examples/mods/live-sessions).

```sh
brumby mods create my-mod --path ./my-mod
brumby mods test ./my-mod
brumby mods configure my-mod
brumby mods reload
brumby mods check /path/to/mod --json
brumby mods check /path/to/trusted-mod --render --json
brumby mods status --json
brumby app status --json
```

`--render` executes trusted mod code in bounded child processes. Status reports distinguish each Web tab and OpenTUI instance; `--instance <id>` selects one.

Portable views support inputs, selects, tables, progress and code blocks. A manifest
configuration schema generates settings surfaces in both renderers. See the
[mod SDK guide](docs/mod-sdk.md) for types, author fixtures, secret references and limits.
Local mods can also declare [panels and named widget slots](docs/mod-contributions.md),
observe [runtime events](docs/mod-runtime-events.md), compose [permission policies](docs/mod-permissions.md),
[reload explicitly](docs/mod-reload.md), and use [pinned local packages](docs/mod-distribution.md).

### Bundled plugins

| Plugin | What it does |
|---|---|
| analytics | Token, tool, timing and health views over a session |
| bridges | Claude CLI channel bridge and IDE bridge panels |
| browser | A local dev server or any URL beside the transcript |
| checkpoints | Per-turn working-tree snapshots, restore, rejectable hunks |
| composer-context / composer-tools | Expand attached references before sending; reuse the last prompt |
| coordination | The agent control center and a conversation's teammates panel |
| desk | Bloomberg-style monitor over every session |
| diagnostics | Runtime status, context, permission rules, hooks, MCP servers |
| editor | Project editor with language servers and highlighting |
| file-history | Scrub a file through turn checkpoints, undo a hunk |
| files | Project tree and previews |
| git | Working tree, diff review with notes, commits and branches |
| github | Inbox, PRs, issues, Actions, releases, security, through `gh` |
| goals | A session goal that keeps working until done |
| messaging | Send from one session to another |
| prompt-library | Saved prompt templates with fill-in fields |
| pull-requests | PR diff, notes, discussion and checks |
| recaps | One-line recap and suggested next message for quiet sessions |
| session-alerts | Notify when a session needs input or finishes |
| session-insights | Files touched, tool timing, facet search, rail badges |
| subagents | Captured subagent conversations (terminal) |
| tab-manager | Pin and reorder tabs |
| tasks | A session's todos and background tasks |
| terminal | Dev-server processes with logs, and interactive shells |

### Repository map

| Path | Contents |
|---|---|
| `app/`, `components/` | Web routes, API routes (`app/api/`) and React UI |
| `tui/opentui/` | Primary terminal app; `tui/opentui/app/` holds its extracted modules |
| `tui/` | Legacy Ink terminal app and shared card formatters (`tui/format.ts`) |
| `lib/` | Provider clients and mappers, adapters, backend facades, persistence, Coordinator, remote access |
| `lib/extensions/providers/` | One extension per provider |
| `plugins/` | Bundled feature plugins |
| `bin/` | `brumby` CLI, MCP/AHP/ACP entry points, Coordinator and session CLIs |
| `channels/` | Claude Code channel and IDE bridge servers |
| `src-tauri/` | Desktop shell |
| `mobile/` | Phone app, with its own dependencies |
| `scripts/` | Smoke tests, live checks and benchmarks |
| `docs/` | Design notes, audits and protocol mappings |
| `lib/codex-schema/` | Generated Codex protocol types (do not edit by hand) |

## Provider setup

### Provider instances

Several Claude or Codex accounts, and any number of ACP agents, can be configured in `.brumby-data/provider-instances.json` (local and gitignored):

```json
{
  "version": 1,
  "instances": [
    { "id": "claude-work", "provider": "claude", "displayName": "Claude · Work", "environment": { "CLAUDE_CONFIG_DIR": "/path/to/work" } },
    { "id": "codex-personal", "provider": "codex", "displayName": "Codex · Personal", "executable": "codex" },
    { "id": "gemini", "provider": "acp", "displayName": "Gemini", "executable": "gemini --experimental-acp" }
  ]
}
```

A session is always read and prompted through the instance that listed it. Inbox state lives in `.brumby-data/session-inbox.json`, so identical native ids stay distinct across instances.

### Claude

Supports listing, reading, sending, renaming, tagging, deleting, forking, resuming from a message, file rewind, diagnostics, models, context usage and subagent transcripts. Diagnostics can add or remove session MCP servers, reload plugins and skills, and search a redacted hook timeline.

- **SQLite session store** (optional): `BRUMBY_CLAUDE_SESSION_STORE=sqlite` mirrors transcripts into `.brumby-data/claude-session-store/index.sqlite` (or `BRUMBY_CLAUDE_SESSION_STORE_PATH`). Store-backed sessions keep durable resume but not file rewind.
- **Remote workers over SSH**: set `BRUMBY_CLAUDE_SSH_HOST` and `BRUMBY_CLAUDE_SSH_COMMAND` (optionally `_USER`, `_PORT`, `_IDENTITY_FILE`, `_KNOWN_HOSTS_FILE`, `_LOCAL_ROOT`, `_REMOTE_ROOT`). Strict host-key checking is used, and Claude secrets are not forwarded unless `BRUMBY_CLAUDE_SSH_FORWARD_SECRETS=1`. Custom transports can register a spawner with `registerClaudeProcessSpawner` (`lib/claudeProcessSpawner.ts`).

#### Channel bridge to a running Claude Code CLI

Route the composer into a Claude Code session open in another terminal. Start the CLI from `channels/` so its `.mcp.json` loads the bridge:

```bash
cd channels
BRUMBY_CHANNEL_SESSION_ID=<claude-session-id> \
  claude --resume <claude-session-id> \
  --dangerously-load-development-channels server:brumby
```

Then enable **Route composer through bridge** in the Channel Bridge panel. Delivery is at-least-once with duplicate suppression: unsent messages are persisted and replayed in order, and each shows queued, accepted or processed (Claude confirms processing by calling `ack_delivery`). The bridge defaults to `http://127.0.0.1:8790`; `BRUMBY_CHANNEL_PORT` / `BRUMBY_CHANNEL_URL` run several, `BRUMBY_CHANNEL_TOKEN` enables loopback auth, and `BRUMBY_CHANNEL_STATE_DIR` relocates its state.

### Codex

Spawns `codex app-server --listen stdio://`; `codex` must be on `PATH`. Titles are written through the app-server, tags are stored locally. Reads avoid loading threads, so browsing Codex sessions does not start their MCP servers.

### OpenCode

Tries `OPENCODE_BASE_URL`, then `OPENCODE_SERVER_URL`, then `http://127.0.0.1:4096`, and otherwise starts a managed server (`OPENCODE_PORT`, `OPENCODE_START_TIMEOUT_MS`). OpenCode 1.x and 2.x are both supported; the version is asked of the server. For a password-protected server set `OPENCODE_SERVER_PASSWORD` (and `OPENCODE_SERVER_USERNAME` if not `opencode`). If managed startup fails, run `opencode serve` yourself and set `OPENCODE_BASE_URL`.

### GitHub Copilot

Microsoft Copilot SDK v2 starts its bundled runtime over stdio. To use a different runtime, set `COPILOT_CLI_PATH` to a protocol-4 executable or `COPILOT_CLI_URL` to a protocol-4 TCP endpoint such as `tcp://localhost:3000`. Set `COPILOT_AUTO_TIER` to `efficiency`, `balance`, `intelligence`, or `fast` to select an Auto model tier. Titles and tags are stored locally.

### Pi

Uses Pi's session manager; set `PI_SESSION_DIR` if sessions live outside the default location. Titles and tags are stored locally; forking uses session branches.

### ACP agents

`claude-acp` and `codex-acp` drive `claude-agent-acp` / `codex-acp` (install separately, or point `CLAUDE_AGENT_ACP_PATH` / `CODEX_ACP_PATH` at them). The generic `acp` provider runs any ACP agent: set `BRUMBY_ACP_COMMAND` for the default instance, or add `provider: "acp"` instances. Listing, history and models are used where the agent advertises and actually supports them; operations ACP lacks (rewind, rollback) are unavailable.

### LM Studio

Start LM Studio's local server and select `lmstudio`. Set `LMSTUDIO_BASE_URL` if it is not on `http://localhost:1234/v1`.

## Coordinator

The Coordinator runs teams of agents across providers on one SQLite-backed ledger: a lead plans and delegates, teammates claim tasks, and everyone talks through a durable mailbox.

**From the apps**: press `⌃K t` in the terminal app (or open the Teammates panel on the web) to make the current chat a lead, `⌃⇧N` to launch a coordinated workflow, and `⌃⇧A` for the Agent Operations board. Teammates work in isolated git worktrees by default; plan approval, completion gates (e.g. `bun check`) and teammate count are set when the run starts.

**From other CLIs** over MCP. Start the daemon, then register the bridge:

```bash
bunx @soopster/brumby web --port 3000
claude mcp add brumby -- bunx @soopster/brumby mcp --attach 3000
codex mcp add brumby --env BRUMBY_ATTACH=http://127.0.0.1:3000 -- bunx @soopster/brumby mcp
```

The CLI then gets session tools (`search_sessions`, `list_sessions`, `message_session`, `get_session_transcript`, `set_bookmark`, `post_attention`), review tools (`review_read`, `review_apply`, `review_reload`) and the `coord_*` tool set. One client calls `coord_create_run`, others `coord_join_run`; identities are kept in mode-0600 files and never shown to the model. Leads assign work with `coord_delegate`. The bridge speaks MCP `2026-07-28` (and older initialize-based clients) and supports MCP Apps (a run dashboard), Skills over MCP, resource subscriptions for push updates, progress, and experimental Tasks for long waits.

**Unattended workers** supervise a provider session through a run, heartbeat, retry with backoff and hand work back when they fail:

```bash
brumby coord worker --start "Implement the release" --playbook release --name lead --provider codex --max-agents 4 --attach 3000
brumby coord worker --join <run-id> --name reviewer --provider claude --attach 3000 --detach
brumby coord worker --join latest --name gemini --acp-command "gemini --experimental-acp"
brumby coord workers | logs <name> -f | restart <name> | doctor
```

**Scripting** a run from a shell: `brumby coord run|join|status|delegate|send|inbox|wait|runs|whoami|tools|call <tool>` prints JSON, binds to the directory it was started in, and exits 3 when a `wait` times out.

**Other transports**: Coordinator traffic uses a persistent AHP WebSocket on the web port plus one (`--ahp-port`, `BRUMBY_AHP_PORT`, `--no-ahp`); `brumby ahp [--listen|--ws host:port]` serves the Agent Host Protocol standalone ([docs/ahp-coordinator.md](docs/ahp-coordinator.md)). An A2A 1.0 facade is off by default:

```bash
BRUMBY_A2A_ENABLED=1 BRUMBY_A2A_TOKEN='long-random-token' bun run dev
```

It advertises `/.well-known/agent-card.json`, serves JSON-RPC at `/api/a2a` (bearer auth, `A2A-Version: 1.0`), and works on existing runs only — it never creates runs or launches processes.

Workflow guidance for agents lives in the bundled skill, [`.agents/skills/coordinate-agents/SKILL.md`](.agents/skills/coordinate-agents/SKILL.md). User-level command hooks for run events go in `<coordinator home>/hooks.json` (default `~/.brumby/coordinator/`, or `BRUMBY_COORD_HOME`).

## Command line

| Command | Purpose |
|---|---|
| `brumby` | Terminal app (`--attach <port>`, `--daemon`, `--no-mouse`, `--full-repaint`) |
| `brumby web` | Web app and daemon (`--port`, `--host`, `--production`, `--ahp-port`, `--no-ahp`) |
| `brumby daemon status\|start\|stop` | Manage a background daemon |
| `brumby pair [--scope read-only] [--app]` | Pair a phone or browser via QR code; `--app` opens the [phone app](mobile/README.md) |
| `brumby machines list\|add\|remove` | Show other machines' Coordinator teams in the rail |
| `brumby session list\|get\|read\|prompt\|wait\|interrupt\|report\|explain` | Script ordinary chats |
| `brumby terminal list\|read\|send\|keys\|run\|wait` | Drive the shells a running terminal app holds |
| `brumby review read\|reload\|apply` | Agent controls for an open Git or PR review |
| `brumby coord …` | Coordinator runs, workers and scripting (see above) |
| `brumby mcp` | MCP bridge for other CLIs |
| `brumby ahp` / `brumby acp` | Agent Host Protocol host / ACP agent endpoint for editors |

## Terminal app essentials

| Key | Action |
|---|---|
| `?` | Command palette |
| `/` | Search sessions; `/` in a window searches its history |
| `v` | Choose a transcript view (`n`/`e` opens the View Studio) |
| `p` | Provider and instance picker |
| `⌃B` then `?` | Window keys: `%` split, `o` focus, `x` close, `w` layouts, `m` zoom, `u` undo, `p` switcher, `b` broadcast |
| `⌃B S` | Spaces and workspaces manager |
| `⌃K` then a key | Tools: `t` teammates, `s` daily summary, `b` desk, `l` processes, `v` page the transcript in `$PAGER` |
| `⇧O` | Side panel (browser, shell, files, diff, PR, agents) |
| `⇧D` | Diagnostics; `⇧U` checkpoints |
| `⌃⇧N` / `⌃⇧A` | Launch a team / Agent Operations board |

Hesitating after `⌃B` or `⌃K` shows the available keys. `⌃K` chords and custom commands can be rebound in `~/.config/brumby/keys.json` (or `$BRUMBY_KEYS_FILE`).

Choose **Nerd Font**, **Powerline**, **Diamond**, **Slanted**, **Pixelated** or **Flame** from the `v` menu, or use **View Studio → Icons** to set the default for your current view. The toolbar, session tabs, session rail, transcript, composer, shared window and popup controls, and workspace switcher can each inherit that default or use their own icon set. Select a Nerd Font Mono face in your terminal, such as MesloLGM Nerd Font Mono, and check the Studio sample before saving. Choose **Standard** if icons appear as boxes or misalign. [Font installation and terminal setup](https://ohmyposh.dev/docs/installation/fonts)

**View Studio → Composer** also shapes the strip on the composer's bottom border: the provider badge (filled, bracketed, dotted, text or off), the separator, entry colour (own, muted, accent or bright), label length, how context reads (including a bar), whether settings or the folder lead, the folder name alone or with its parent, which of model, effort, context, cost and folder show, the git detail, and the idle key hints. Permission-mode warnings, and context or plan-limit meters that need attention, always show.

The strip can also show Claude plan limits (closest to full, or all), the linked pull request, the newest reply's tokens, the prompt cache hit ratio, estimated lines changed and active time, on one row or two. All but the closest limit are off by default, and a reading with no data is left out.

The web View Studio draws the strip too, along with the composer frame, transcript styling, session tabs, borders and rail settings. Fields marked **terminal** in the web Studio (icon sets, the card cursor and other terminal-only features) are saved with the view but only change the terminal.

**View Studio → Plugins** opens settings from enabled plugins such as Omni Bar, Adaptive UI and Session Alerts. Closing the plugin editor returns you to your transcript view draft.

**View Studio → Panels → Border theme** picks the lines a view's window borders are drawn with: square, rounded, heavy, double, double rails, dashed, heavy dashed, dotted or ASCII, or **none** to hide borders. Focus and emphasis frames keep their heavy or double lines in every theme. These need no Nerd Font.

The segmented sets follow the separator families of [Oh My Posh themes](https://ohmyposh.dev/docs/themes): Powerline arrows (agnoster, paradox), Diamond caps (atomic, bubbles), Slanted (blue-owl), Pixelated (slimfat) and Flame (nu4a). Chosen as the toolbar's icon set, each joins the Omni Bar's segments with its separator. Under **Tabs → Tab style**, **Powerline**, **Bubbles**, **Slanted**, **Pixelated** and **Flame** draw the same shapes on the session tabs. **Tabs → Workspace switcher** can follow that choice or use its own style. **Composer icons** covers the prompt and the footer’s model, effort, folder, and Git labels.

Rendering knobs: `BRUMBY_TUI_MAX_FPS` (10–240; default 120, 60 on Windows), `--full-repaint` for terminals that leave stale fragments, `--no-mouse` to hand selection back to the terminal (useful in tmux and over SSH), `BRUMBY_DISABLE_TERMINAL_BROWSER=1` to open URLs in the desktop browser instead of a `terminal-browser` split. Inside tmux, `⌃B` belongs to tmux — use the command palette or send the prefix through.

## Remote access

Remote access starts disabled. The CLI and packaged desktop server listen on loopback by default, including after you enable pairing. Local clients can still use HTTP on localhost, 127.0.0.1 or [::1].

For other devices, enable **Tailscale Serve** in Remote Access, or set `BRUMBY_REMOTE_ORIGIN=https://brumby.example.org` before starting the server. This variable advertises an existing HTTPS origin. You must configure the TLS proxy separately on the same machine, forward to the loopback listener, preserve the original host, overwrite `X-Forwarded-Proto` with `https` for TLS requests and set `X-Forwarded-For` to the client address. Keep the backend port private. Never pass client-supplied forwarding headers through unchanged.

Use `brumby pair --scope read-only` or the Remote Access panel to generate a single-use QR code. Choose **Phone app** in the panel, or add `--app`, for a code the phone app opens. Each device gets a separate revocable credential. The server stores its hash. Full access permits session controls and read-only access follows `lib/routeScopes.ts`. Revoke old HTTP pairings and pair again over HTTPS. Remove and re-add stored machines that still point to LAN HTTP addresses.

## Local data

`.brumby-data/` (gitignored) holds the selected provider, provider instances, local titles and tags, the session inbox, saved layouts, remote-access state and the search index at `.brumby-data/session-index/index.sqlite`. Deleting it resets Brumby; provider-owned sessions are untouched. Terminal-app preferences live in `tui.json` alongside.

The index refreshes as sessions are read. Disable it with `BRUMBY_DISABLE_SESSION_INDEX=1`, or use the API:

```text
GET  /api/session-index/search?q=term&provider=all
GET  /api/session-index/stats?provider=all
POST /api/session-index/rebuild
```

## Development

Desktop builds require Rust 1.92 or later. The Security workflow runs npm and Cargo audits, CodeQL and pull request dependency review. Dependabot groups weekly updates. Check all three JavaScript lockfiles together when reviewing dependency changes.

Run `bun run regression` for synthetic provider event and transcript replay, process-exit recovery, route permissions, plugin boundaries and local Chrome integration tests. The focused commands are `bun run provider:replay`, `bun run recovery:smoke` and `bun run browser:smoke`. The GitHub Actions regression workflow also checks Web and OpenTUI types and macOS capture syntax. Provider fixtures use no live accounts.

```bash
bun run dev          # Next.js dev server
bun run build        # production build (bun run start serves it)
bun run tui          # OpenTUI app; tui:dev watches
bun run desktop:dev  # Tauri desktop shell
```

There is no unit-test runner; verification is type-checking plus smoke suites:

```bash
bun run check               # web and shared code
bun run tui:check           # OpenTUI
bun run composer:smoke      # fast, no network
bun run security:smoke      # pairing, remote scopes, plugin permissions and native guards
bun run routes:smoke        # remote-access scope table covers every route
bun run adapters:smoke      # every provider's read path against your local sessions
bun run mobile:smoke        # phone app's network code
bun run plugins:smoke       # plugin boundaries
bun run mods:sdk:smoke      # mod SDK, configuration, scaffolding and author fixtures
bun run mods:sdk:tui:smoke  # portable controls and settings with native input
bun run mods:sdk:web:smoke  # browser interactions with real mod server actions
bun run mods:smoke          # mod app services, inspection routes and OpenTUI rendering
bun run tui:smoke           # terminal app (slow)
```

Performance and memory harnesses for the terminal app include `tui:navperf`, `tui:inputperf`, `tui:editortypingperf`, `tui:memrun` and `tui:memphases`. Contributor guidance, including the load-bearing design rules, is in [CLAUDE.md](CLAUDE.md), with a design note per area in [docs/notes](docs/notes).

### Packaging checks

Run `bun run prepack` to check npm's file selection and `bun run security:smoke` to test nested workspace folders, static assets and symlinks. Use `bun run build` to assemble the standalone distribution. Raw Next output can contain local files until the final packaging step runs. For desktop releases, run `bun run desktop:build` from a clean checkout; `bun run desktop:build -- --bundles app` skips the disk image. The staged server is checked before it is bundled.

Distribute only freshly built artifacts. Running a server creates local data inside its working directory. On macOS and Linux the desktop app keeps its data in the user's application data folder instead. Avoid repackaging a previously launched app or an old Cargo target directory.

## Troubleshooting

- **Bun error on launch**: install Bun and open a new terminal so `PATH` is updated.
- **Web app odd after switching branches**: delete `.next/` and rebuild.
- **OpenCode won't start**: run `opencode serve` and set `OPENCODE_BASE_URL`.
- **Copilot won't start**: check that the bundled runtime is installed, or point `COPILOT_CLI_PATH` or `COPILOT_CLI_URL` at a runtime that supports SDK protocol 4.
- **Pi sessions missing**: set `PI_SESSION_DIR`.
- **ACP agent missing**: check the binary resolves on `PATH`, or set its path variable / command.
- **Search looks stale**: rebuild the index from the command palette or `POST /api/session-index/rebuild`.
- **Attached TUI reports a version mismatch**: restart the daemon (`brumby daemon stop && brumby daemon start`).

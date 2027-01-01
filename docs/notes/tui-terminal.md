# Processes, shells, scripting and the daily summary

## Processes and logs, and the daily summary

**The surface panel sits beside the reader or under it** (`|` while it is focused, or the palette;
kept in `tui.json` as `surfacePanelPlacement`). Under the reader it is sized in rows (`+`/`-`, at
least `SURFACE_PANEL_READER_MIN_ROWS` left to the reader) taken out of `mainContentHeight`, spans the
reader's width, and the rail runs down beside it. **The main row must not grow back into those rows**
(`flexGrow` 0 there, a spacer holds them in flow): the reader's frame stretches with its row, so a
grown row put the transcript's bottom border under the panel. `surfacePanelPlacementSmoke.tsx` checks
the laid-out frames, which is the only place an overlap shows.

**The panel and its Terminal tab work with the mouse alone** (`surfacePanelMouseSmoke.tsx`): bar
buttons (under/beside, expand, close), a draggable inner border, clickable process/shell tabs, and
every hint is a button. Three OpenTUI facts shaped it:

- **A renderable outside its parent's bounds is painted but takes no mouse events.** That is why the
  under-the-reader panel is laid out in flow in its reserved rows, not positioned out of the main row.
- **An empty box is not hit-testable, and a drag is captured by whatever is under the pointer at the
  first motion event.** A one-cell border is left on that first move, so the handle (which redraws the
  border glyphs to be hittable at all) only starts the resize; a transparent full-screen layer at the
  root (`surfacePanelResizing`) takes the rest of the drag. Its text is `selectable={false}`, or the
  release copies a run of `─` to the clipboard.
- **In a row of `<text>`s each one's leading space is dropped**, so a label built from two texts reads
  `❯sh`; one text with spans keeps it.

A shell program that asked for the mouse (DECSET 1000/1002/1003, SGR 1006) is sent clicks, drags and
the wheel (`encodeTerminalMouse`); otherwise the wheel scrolls back, or sends arrows to a full-screen
program, and a click gives the shell the keyboard.

The surface panel's **Terminal** tab is the Terminal plugin (`plugins/terminal/tui/ProcessPane.tsx`;
`⌃K l` opens it; the stores stay host code behind `tui/opentui/shell/sdkTerminal.ts`): long-running processes
and their output. A repository declares them in `.brumby/processes.json`
(`{ "processes": [{ "name", "command", "cwd" }] }`, comments and trailing commas allowed); without
one, `processConfig.ts` suggests package.json's `dev`/`start`/`serve`/`watch` scripts (runner chosen
by lockfile), `docker compose logs -f` and Procfile entries. Suggestions are listed, never started.

- **Processes live in `processStore.ts`, not in the view.** Closing the panel or switching its tab
  must not kill a dev server; the TUI exiting does (`process.once('exit')`).
- **Each process is its own group, and stop signals the group** (`detached` + `kill(-pid)`, SIGKILL
  after 3s). `bun run dev` is three processes deep; signalling the shell left the server on its port.
- **Output is notified at most every 100ms, and lines are copied per notification, not per chunk.**
  Only the pane subscribes — never the root. ANSI is stripped and a `\r` keeps the line's last state.
- **A scrolled-back log is anchored to an absolute line** (dropped lines counted), so arriving
  output does not drag it; reaching the newest line follows again.
- `e` hands the newest trace to the composer (`lib/stackTraces.ts`: Node/Bun, Python, JVM, Go, Rust,
  tsc, Ruby frames, or a `path:line` on an error line), with the project's own frames listed first;
  `t` only finds it. File:line references are `<a>` links into the editor, through the same
  `parseTuiLineTokens` the transcript uses.

**`o` opens an interactive shell in the same tab**: a login `$SHELL` on a real PTY (the python3
`pty.fork` shim, now `lib/ptyBridge.ts` and shared with the web terminal) whose output is parsed by
`@wterm/core` — the headless emulator the web terminal draws — and painted cell for cell
(`shellScreen.ts`, `ShellView.tsx`). `cd`, `export`, history, colours, `vim` and `less` work.

- **While a shell has the keyboard it gets every key**, the panel's Escape, ⌃W, ⌃N, ⌃P, ⌃T, `=`
  and ⇧O included, because a shell needs each one. **⌃] hands the keys back** (telnet's escape;
  bound by no shell or editor). The pane reports `none | input | terminal` and the root routes on it.
- **Keys are re-encoded, never forwarded.** The TUI asks its terminal for the kitty keyboard
  protocol, so a raw ⌃A arrives as `CSI 97;5u`; `lib/terminalKeys.ts` turns name + modifiers back
  into the legacy xterm bytes a shell reads (DECCKM arrows, xterm modifier params, tilde keys).
  Pastes are bracketed when the program asked, with any end marker inside the paste removed.
- **The PTY is the pane's size** (`resizeShell` on every layout change) and device queries are
  answered by the emulator. The core reports no soft wraps, so text read for traces rejoins a row
  filled to its last column with the next.
- Shells live in `shellStore.ts` like processes: hiding the panel keeps them; SIGHUP on TUI exit.
  The test renderer exits on ⌃C unless told not to (`exitOnCtrlC: false`, as `start.tsx` runs).

`⌃K s` opens `DailySummaryPopover`: what every agent did today, yesterday or this week (`t`/`y`/`w`),
grouped by repository (`findRepoRoot`, so worktrees join their repository), as the markdown `c`
copies; `a` drafts a status update in the composer. `lib/dailySummary.ts` groups and formats (no Node
imports); `lib/dailySummaryReader.ts` reads the index, then per repository `git log --all
--author=<user.email>`, `git status` and `gh pr list --author @me`.

- **The index now records which user rows are prompts** (`messages.is_prompt`, schema v5). A tool
  result is a user-role row and only the payload tells them apart. The migration forces a re-sync, so
  older sessions gain it as they are read again; until then an edit's own `prompt` still names its
  turn.
- **A session whose store moved past its last indexed message is reported as not indexed**, never
  as having done nothing. A `gh` that is missing or logged out is stated, never read as "no PRs".
- Waiting items come from the attention inbox and are filed under their session's repository, with
  dirty working trees and open PRs (draft, changes requested, approved but unmerged).

`processPaneSmoke.tsx` and `dailySummarySmoke.tsx` (a real index under a temporary cwd, a real
repository with a colleague's commit) pin these; seven mutations were verified to fail them.
`shellPaneSmoke.tsx` drives a real `/bin/sh` through the pane and `shellRoutingSmoke.tsx` through the
App's key routing with kitty-encoded input.

## herdr parity: scripting, seen state, user keys, terminal agents

Taken from herdr (November 2026), after the Coordinator overlap in `docs/coordinator-herdr-comparison.md` was exhausted.

- **`brumby session <verb>`** (`bin/brumby-session-cli.mjs`) scripts ordinary chats over the daemon's own routes: `list|get|read|prompt [--wait]|wait --until|interrupt|report|explain`. State is *derived*: blocked while an SDK turn has a pending permission or question (that outranks everything), else a live self-report, else working/idle from `/running`. The launcher mirrors the verb list (`sessionCliSmoke` pins it). `explain` is offline and imports the engine below.
- **A self-report is a claim with a lifetime** (`lib/sessionReports.ts`, `/api/sessions/reports`): `seq` orders a source's reports and a lower one is ignored; `ttlMs` makes it lapse. Process-local, like viewer attention.
- **`seenAt` lives on the session's inbox state**, and `seen` never moves it backwards. The TUI writes it only when it clears a real finished-turn notice (navigating must not touch the file) and drops notices older than the `seenAt` it reads off the listing, so a second client clears the same mark.
- **keys.json is the user's, never the project's** (`tui/opentui/userKeys.ts`, `$BRUMBY_KEYS_FILE` else `~/.config/brumby/keys.json`): `chords` rebinds a ⌃K letter to a palette command id (null unbinds), `commands` runs argv as a managed process in the Terminal view. Installed once in `start.tsx`; `portableCommandChord`/`portableChordCommand` and `COMMAND_CHORD_MAP.sections` (a getter) follow it, so the hint, notice and overlay never describe the other table. Problems surface as one notice at boot, never a chord that silently does nothing. Interactive TUIs (lazygit) need a PTY and are not yet run this way.
- **Terminal-agent detection is `lib/terminalAgentDetect.mjs`** — pure data and one function (herdr's manifest rules reduced to regions, predicates and priority; `.mjs` so the bin CLI shares it). A rule that matches too much is worse than none: blocked rules name the region and footer only the agent draws, and no match is `unknown`, which keeps the last known state. `shellAgentState.ts` polls only while a shell runs and sets state only on change; the shell tab shows ●/▲/○. Manifests exist for Claude and Codex only. `terminalAgentDetectSmoke.ts` (impersonation and menu-cursor negatives; the blocked-form region guard verified by mutation).

- **`brumby terminal list|read|send|keys|run|wait`** drives the terminals a running TUI holds, through a Unix socket on the TUI (`tui/opentui/terminalControl.ts`, `terminal-<pid>.sock` in a 0700 `$XDG_RUNTIME_DIR`/tmpdir `brumby-<uid>` directory, socket 0600; `BRUMBY_TERMINAL_CONTROL=0` turns it off). **It is not a daemon route on purpose**: shells and processes live in the TUI process, which the web daemon cannot see. One JSON line per request; `shellStore`/`processStore` load on the first request, so an unscripted TUI never pays for the PTY bridge. `run` takes argv and quotes it (`shellQuoteArgv`), so a value cannot become syntax; a multi-line `send` is one bracketed paste; `wait --until working|blocked|idle` reads an agent running in the tab through `terminalAgentDetect`, `exited` the shell itself. Only existing terminals are addressable — a shell made here would have no workspace owner and appear in no pane. `terminalControlSmoke.ts` runs a real PTY shell through the real CLI (argv quoting verified by mutation).

- **Windows terminals are ConPTY behind the shim's interface** (`lib/ptyBridge.ts`). POSIX keeps the python3 `pty.fork` shim; on `win32` `spawnPty` returns a `ConPtyProcess` over `@lydell/node-pty` (an *optional* dependency with prebuilt binaries — no provenance, so it was added deliberately; `PTY_SUPPORTED` is true on Windows exactly when it installed). It quacks like the shim's child (`stdin`, Buffer `stdout`, `pid`, `kill`, one `exit`/`close`; `stderr` is null because a pseudoconsole has one stream), so `shellStore` and `terminalSession` do not know which they got. A bare program name is searched along PATH×PATHEXT first (`resolveWindowsExecutable`) because the pseudoconsole will not. The shell is `hostShell` (pwsh → Windows PowerShell → cmd), and **quoting is per shell** (`lib/shellQuote.ts`: posix/powershell/cmd; cmd refuses a word holding `"` or `%` rather than quote it wrong) — `terminal run` and keys.json commands pick the dialect from the shell. `windowsPtySmoke.ts` drives the real adapter from any OS against a fake ConPTY module (two mutations verified). **Not verified on a real Windows machine**: the ConPTY module itself, PowerShell startup, and the named-pipe control channel.

## Native scrollback chat

`brumby chat --provider codex` opens an OpenTUI split footer on the main screen. Omit the provider to choose an agent or account with ↑/↓ and Enter. The saved choice is highlighted, and Esc quits. Give `--instance <id>` to narrow the choice. Add `--session <id>` to show up to 20 recent messages and continue that session. A new session is created on the first send. Chat enables mouse reporting while the tab strip is visible. Use the terminal’s selection modifier to select text while reporting is active.

Press Left in an empty composer for sessions in descending activity order. Page Up and Page Down move by a page. Enter opens the selected chat in another tab or focuses its existing tab. Ctrl+T opens a fresh tab with the same provider and folder. Click a tab or use Ctrl+N and Ctrl+P to switch. Ctrl+W closes an idle tab. Each tab owns its draft, session, model and active turn. Switching clears the visible terminal and redraws the selected tab’s retained turns, including background replies. Saved terminal scrollback is left intact so earlier shell output survives. A diamond indicates unread activity and ! indicates a pending approval.

`/provider` lists providers and accounts. `/provider codex` switches directly. A switch requested during a turn waits for it to settle. Each provider uses a separate session, so switching back restores that conversation without sharing messages with a different provider.

`/view` lists built-in and saved View Studio presets. Try `/view antigravity`, `/view claude-code` or `/view codex`. `/view native` restores the chat default. Changing view redraws the retained conversation (up to 20 turns, with the initial history counted as one) and restyles the composer in that tab. Chat uses the TUI card projection, prompt fills, tool summaries, spacing, prose width and composer settings for borders, size, fill, status, prompt and placeholder. Workspace panels and navigation stay in the full TUI.

Enter sends, Shift+Enter adds a line, Ctrl+C interrupts an active turn or closes the idle tab. Use ↑ and ↓ from an empty composer to recall up to 50 prompts sent in this chat. `/copy` copies the latest reply as Markdown. `/tools` prints the last turn’s full shell commands without running them. Other commands include `/help`, `/session` and `/exit`. Standard approvals take `/allow` for one request or `/deny`. Use the full TUI for structured questions, plans and elicitation. An in-process chat runs independently of a full TUI, so interrupt before switching or use a shared daemon with `--attach`.

Ctrl+O toggles a scrollable preview of the latest turn’s provider summaries, file reads and shell commands with up to four lines of shell output. Use ↑ and ↓ to scroll and Esc to return to the draft. Runs of six or more successful reads and commands show the first two and last two actions in scrollback. Failed and pending actions stay visible. The ruled composer grows to four lines for multiline drafts.

Scrollback commits are irreversible. Keep streaming text in the footer until the shared live feed reconciles the final rows. Send those rows once to a temporary scrollback surface and destroy it after the commit. `nativeChatSmoke.ts` checks captured commits, session handover, decisions and interruption with a simulated provider.

`nativeChatTranscriptSmoke.ts` covers narrow and wide terminals, saved history, live previews, command summaries and copy. Suppress only one matching user echo per send. Keep separate identical prompts in history and hide trailing project memory and corrections in the display only. For fenced code, the preview uses the line tokenizer while the opening fence is visible. Settled replies and history wait for the shared display worker before committing the scrollback surface. The code panel keeps its literal source for plain text, unsupported languages, blocks over 100,000 characters, timeouts (1.5 seconds) or captures that fail to reproduce the source. The copied reply retains its original Markdown.

The live footer follows up to eight wrapped lines and returns to five rows after a turn. Follow OpenTUI's `line-info-change` event so changing the terminal width keeps the newest words visible. The preview styles a bounded tail, and only settled replies enter scrollback. Footer and transcript colours follow terminal light/dark mode. Previously printed scrollback keeps its original colours.

Type `/` to browse chat and provider commands. Use ↑ and ↓ to select, Tab to complete, Esc to dismiss. Enter completes a partial command or file, and submits an exact command. `@` uses the project file list and shared mention ranking worker after a short debounce. An accepted file becomes a mention attachment when sent. The textarea keeps focus. Ignore late search results after dismissal or a change of token.

- `/model` opens the provider model list. Select with ↑ and ↓, then Enter or Tab. `/model <name>` picks directly and `/model default` drops the override. The composer sends the selected ID with every turn until reset, `/new`, `/resume` or exit. Before the first local send, discovery uses the provider catalog without creating a session. When attached without a session, supply the ID directly or open the picker after the first turn.
- `/new` starts fresh on the next send. `/history` lists prompts sent during this chat process.
- `/recent` lists up to ten sessions for the provider. `/resume 2` or `/resume <ID>` reads the selected session and shows its latest 20 messages. Only replace the active session on a successful read.
- `/find <text>` and `/bookmarks` show up to ten matches from recent saved messages. `/diagnostics` shows session and model details.
- `/git` shows branch tracking and up to two paths per group. A file with changes in both the index and working tree counts in both groups. `/git all` lists every path once. `/diff` previews up to 80 lines of staged and unstaged tracked changes with source line numbers and syntax colours. Deleted lines use the old file’s numbering. All run on demand.

`nativeChatCompletionSmoke.ts` exercises these commands with a temporary repository and simulated sessions. `nativeChatTranscriptSmoke.ts` checks actual foreground colours in live and committed OpenTUI buffers.

// What's new in Brumby: a curated list of recent features and how to use
// them, newest first. This is product copy, not the repository's history (the
// `whats-new` plugin reads git for that), so it is written by hand when a
// feature ships. No Node imports: both renderers and the smoke read it.
//
// Adding a feature: put an entry at the top of FEATURE_GUIDE with the date it
// shipped. `command` is a palette command id the TUI can run for "try it";
// `plugin` is the plugin that must be on for it to work.

export type FeatureArea = 'Agents' | 'Review' | 'Composer' | 'Workspace' | 'GitHub' | 'Customize' | 'Automation'

export type FeatureGuideEntry = {
  readonly id: string
  readonly title: string
  /** ISO date (YYYY-MM-DD) the feature shipped. */
  readonly added: string
  readonly area: FeatureArea
  /** One or two sentences: what it does and why you would want it. */
  readonly summary: string
  /** How to use it in the terminal app. Empty when it is Web-only. */
  readonly tui: readonly string[]
  /** How to use it in the Web app. Empty when it is terminal-only. */
  readonly web: readonly string[]
  /** Worth knowing: limits, defaults, where its settings live. */
  readonly notes?: readonly string[]
  /** The plugin that provides it, when there is one (it must be on). */
  readonly plugin?: string
  /** A TUI palette command that opens or starts it. */
  readonly command?: string
}

export const FEATURE_GUIDE: readonly FeatureGuideEntry[] = [
  {
    id: 'workspace-overview',
    added: '2026-12-30',
    title: 'Every workspace at a glance',
    area: 'Workspace',
    command: 'window-switcher',
    summary: 'The workspace overview shows each workspace as a tile with what is open in it, and is now on the Web too.',
    tui: [
      '⌃B p opens it. Each tile draws its windows where they are on the screen, and lists the hidden ones below.',
      '←→ goes between workspaces, ↑↓ through the windows of one, Enter opens the choice.',
    ],
    web: [
      'Alt+Shift+↑, or the button beside SPACES in the sidebar. Click a tile to go to that workspace, or a session to open it there.',
      'Type to find a session in any workspace.',
    ],
  },
  {
    id: 'phone-app',
    added: '2026-12-28',
    title: 'Brumby on your phone',
    area: 'Workspace',
    plugin: 'remote-access',
    summary: 'A native app that follows the agents on your computer: read conversations as they happen, answer approvals, and start or continue a session.',
    tui: ["With `brumby web` running, run `brumby pair --app` in a terminal and scan the code with the phone's camera."],
    web: ["Open Remote access, choose “Phone app” and scan the code with the phone's camera."],
    notes: [
      'It is not in the app stores yet. Build it from the `mobile` folder of the repository; its README has the steps.',
      'The phone must reach the computer over HTTPS, for example with Tailscale Serve.',
    ],
  },
  {
    id: 'brumby',
    added: '2026-12-28',
    title: 'The app is now called Brumby',
    area: 'Workspace',
    summary: 'One name everywhere: the terminal app, the Web app, the desktop app, the phone app and the command line.',
    tui: ['Start it with `brumby`. Every subcommand keeps its name, such as `brumby web` and `brumby session`.'],
    web: ['Start it with `brumby web`. Preferences kept in the browser start fresh under the new name.'],
    notes: [
      'Pair phones and other devices again.',
      'Settings read from the environment now start with BRUMBY_.',
      'Scripts and MCP settings that ran the previous command need the new one.',
    ],
  },
  {
    id: 'preview-page-tools',
    added: '2026-12-28',
    title: 'Agents can use a page’s own tools in the browser preview',
    area: 'Agents',
    plugin: 'browser',
    command: 'window-browser',
    summary:
      'If the local app you preview registers WebMCP tools, an agent you share the preview with can list and call them instead of clicking through the page.',
    tui: [
      'Open the Browser panel, type “preview” and your dev server’s port, then “share” to give the agent control. It is told how to list and call the page’s tools.',
    ],
    web: ['Open the Browser panel, start the interactive preview of a localhost address, then press “Share with agent”.'],
    notes: ['WebMCP is an experimental browser feature: the page registers tools with document.modelContext. Pages that register none work as before.'],
  },
  {
    id: 'subagent-roster',
    added: '2026-12-27',
    title: 'Subagents at work, listed under the composer',
    area: 'Agents',
    command: 'view-studio-edit',
    summary: 'See each running Claude subagent with its type and what it is doing now, and how many the chat is still waiting for after its turn ends.',
    tui: [
      'Pick the Claude view (v). Agents appear under the composer while they work; click one to read its transcript.',
      'For any other view, open View Studio and set “Subagents at work” and “Waiting for subagents” in the Agents section.',
    ],
    web: ['Pick the Claude view, or turn the same two settings on in View Studio. Clicking an agent opens Subagent transcripts.'],
    notes: [
      "It also follows a Claude chat running in another terminal. There the activity is each agent's latest tool call, read every few seconds, and an agent whose terminal was killed stays listed for up to 12 minutes.",
    ],
  },
  {
    id: 'fast-mode',
    added: '2026-12-23',
    title: 'Fast mode for Claude and Codex',
    area: 'Composer',
    command: 'fast-mode',
    summary: 'Run the same model faster for one chat, on the Claude and Codex models that offer it.',
    tui: [
      'Type /fast (or /fast on, /fast off) in the composer, or run “Toggle fast mode” from the command palette. The composer shows fast:on while it is on.',
    ],
    web: ['Open ⋯ in the composer and tick Fast mode, or send /fast. A Fast chip stays beside the composer while it is on.'],
    notes: [
      'It uses more of your plan or costs more per token, so it starts off in every chat and is not kept after a restart.',
      'If a Claude turn ran at standard speed anyway, a notice says why.',
      'Codex now also takes the Extra high and Max effort levels its models list.',
    ],
  },
  {
    id: 'projects',
    added: '2026-12-21',
    title: 'Projects: one conversation, many threads',
    area: 'Agents',
    plugin: 'projects',
    command: 'projects',
    summary:
      'Talk to one coordinator about a piece of work. It hands parts to threads, each a full session on its own branch with any provider, and shows which of them need you.',
    tui: [
      'Run “Projects” from the command palette, press n to name one (its menu also takes a goal, files, repositories and the coordinator), then m to tell the coordinator what you want.',
      'The conversation stays on the left. Threads sits beside it, grouped by what they need: ⏎ reads one there, t replies, o opens its session, x resolves it, R twice goes on in a new session. ? lists every key.',
      'Type /project <message> in any chat to write to the selected project, or start a project from the session you are in.',
    ],
    web: [
      'Open Projects from the toolbar or command palette, create a project, then write to its coordinator. Threads appear beside the conversation; click one to read it and reply.',
      'Context holds instructions, repositories, files and shared memory; Schedules, Usage and Settings have their own tabs. The button beside Close puts the side away.',
    ],
    notes: [
      'It runs on this machine and does not sync with projects on claude.ai.',
      'Settings has a setup command that runs in each new worktree, such as `npm ci`.',
      'Brumby must be running for threads to start and report.',
      'Deleting a project keeps sessions, pull requests and any worktree with work in it.',
    ],
  },
  {
    id: 'earlier-history',
    added: '2026-12-12',
    title: 'Read Claude history from before a compaction',
    area: 'Review',
    command: 'earlier-history',
    summary:
      'Claude sessions normally show only what follows their newest compaction. Load earlier history brings back the conversation before it, one compaction at a time, and puts the parts nearest the end away so memory stays flat.',
    tui: [
      'Click “↑ Load earlier messages” above a compacted transcript, or run “Load earlier history (before compactions)” from the command palette. Each press goes back one compaction and reports how many messages are showing, or that the conversation was never compacted. “↓ Load later” beside it brings back what was put away.',
    ],
    web: [
      'Press “Load earlier history” at the top of a compacted Claude transcript, and again to go further back. A row marks where later parts were put away; its button brings them back.',
    ],
    notes: ['Claude only; other providers keep their full transcript. Three parts are held at a time, beside the newest one, which always stays.'],
  },
  {
    id: 'archive-cli-extras',
    added: '2026-12-12',
    title: 'Custom pricing, automated-session patterns and agent setup',
    area: 'Automation',
    summary:
      'Shell commands to price models yourself, mark sessions as automated, record failures from outside agents, search past sessions and install the past-conversation search skill.',
    tui: [
      '`brumby pricing set|alias|remove|list` sets per-million-token prices, or borrows another model’s price for a gateway name. Reports apply them when read.',
      '`brumby automated add|remove|list` defines first-prompt patterns that mark a session automated. `brumby friction append` records a failure from outside a session.',
      '`brumby agent setup` installs the search skill, MCP server and Claude session-start hook (`--check`, `--force`, `--print`). Search accepts words, meaning or both, project and date filters, and `--context` for the messages around each hit.',
    ],
    web: ['Run these commands from a shell on the Brumby host; the reports show the result.'],
  },
  {
    id: 'time-machine',
    added: '2026-12-13',
    title: 'Replay repository history with Time Machine',
    area: 'Review',
    plugin: 'time-machine',
    command: 'time-machine',
    summary: 'Scrub through Git commits and agent checkpoints, inspect the prompt and changes, or explore an earlier state in an isolated worktree.',
    tui: [
      'Open Time Machine. Drag Scrub, click a provider marker, or pick a moment from a ◆ group. Zoom with the wheel. Drag the A and B tracks or press A and B, then C to compare. Tab moves between panes. Use [ and ] for files, D for split or unified diffs, V for file versions, Q to draft a question or W to branch.',
    ],
    web: [
      'Open Time Machine. Drag the timeline or select a moment. Pin A and B and choose Compare. Changes shows the diff and both file versions. Branch from here creates a separate checkout after confirmation.',
    ],
    notes: [
      'The latest 60 checkpoints are shared across worktrees. Capture is best effort. A checkpoint precedes its prompt, so changes through the next retained snapshot may include unrelated edits.',
      'For older checkpoints with uncertain checkout identity, Changes shows edits already present before the prompt relative to its base commit. Nearby checks provide context only. Git history follows first parents.',
    ],
  },
  {
    id: 'chat-import',
    added: '2026-12-11',
    title: 'Import and search Claude.ai, ChatGPT and other agents’ conversations',
    area: 'Review',
    plugin: 'chat-import',
    command: 'chat-import',
    summary:
      'Bring conversations from a Claude.ai or ChatGPT export, or another agent’s history folder (such as ~/.gemini), into Brumby to search and read them.',
    tui: [
      'Open “Import and search Claude.ai / ChatGPT chats” from the command palette. Press i and enter the path to conversations.json, the export ZIP or a history folder.',
    ],
    web: ['Open “Import and search Claude.ai / ChatGPT chats” from the command palette, then choose Import and enter the path on the Brumby host.'],
    notes: [
      'Imported conversations are counted in the Analytics reports.',
      'For a team view, push with brumby replica postgres <url> --records --transcripts (omit the last flag to share reports only) and start brumby web with BRUMBY_ARCHIVE_DATABASE set to that URL.',
    ],
  },
  {
    id: 'chat-sync',
    added: '2026-12-11',
    title: 'Sync Claude.ai and ChatGPT from Chrome',
    area: 'Review',
    plugin: 'chat-import',
    command: 'chat-import',
    summary:
      'A Chrome extension copies your web conversations into Imported chats, fetching only what changed. It talks to Brumby through Chrome native messaging; nothing is sent anywhere else.',
    tui: ['Run `brumby chrome setup`, load the folder it prints in chrome://extensions, then press Sync in the extension. The chats appear in Imported chats.'],
    web: ['The same setup; open “Imported chats” from the command palette to search them.'],
  },
  {
    id: 'semantic-search',
    added: '2026-12-11',
    title: 'Search all sessions',
    area: 'Review',
    plugin: 'semantic-search',
    command: 'semantic-search',
    summary:
      'One search over agent sessions and imported chats: full text, hybrid or semantic. Add project:name or since:7d to narrow, and sort by relevance or recency.',
    tui: [
      'Open “Search all sessions” from the command palette. m switches the mode and s the sort. For semantic search, press c to enter an embeddings URL and model, then b to build the index.',
    ],
    web: ['Open “Search all sessions” from the command palette. Use Configure and Build index to add semantic search; full text works without it.'],
    notes: ['Queries and redacted conversation text are sent to the configured endpoint. A local embeddings server keeps that traffic on your machine.'],
  },
  {
    id: 'archive-extras',
    added: '2026-12-11',
    title: 'Billed usage, machine pulls and period exports',
    area: 'Review',
    plugin: 'archive-sync',
    command: 'archive-sync',
    summary: 'Add Cursor and Grok usage to the reports, read another machine over SSH or through S3, and export closed hours for other tools.',
    tui: [
      'In a shell: `brumby usage-import cursor`, `brumby report day 2026-12-10`, `brumby session label current ticket=42`.',
      'In “Machine sync”, press s to pull a host over SSH.',
    ],
    web: ['Imported usage appears in Analytics. Open “Machine sync” to pull over SSH or choose an s3:// folder.'],
  },
  {
    id: 'language',
    added: '2026-12-11',
    title: 'Reports in eight languages',
    area: 'Review',
    plugin: 'language',
    command: 'language',
    summary: 'Show reports and list panels in English, Spanish, French, Japanese, Korean, Chinese or Azerbaijani.',
    tui: ['Open “Report language” from the command palette, select a language and press u.'],
    web: ['Open “Report language” from the command palette and press use. `BRUMBY_LANG` overrides the choice.'],
    notes: ['Only reports and list panels are translated; the rest of the app is English.'],
  },
  {
    id: 'session-filter',
    added: '2026-12-11',
    title: 'Filter every session',
    area: 'Review',
    plugin: 'session-filter',
    command: 'session-filter',
    summary: 'Find sessions by agent, project, prompt count, status, label or linked pull request.',
    tui: ['Open “Find sessions” from the command palette, press / and type filters such as `min:3 status:unclean -single`. Press l to label a session.'],
    web: ['Open “Find sessions” from the command palette and type filters in the search box. The shell has `brumby find`.'],
  },
  {
    id: 'project-map',
    added: '2026-12-11',
    title: 'Merge and rename projects in reports',
    area: 'Review',
    plugin: 'project-map',
    command: 'project-map',
    summary: 'Report the sessions under several folders as one named project. Rules change grouping only; nothing is moved.',
    tui: [
      'Open “Project mapping” from the command palette. Select a project and press r to rename or merge it, a to add a “folder = name” rule, x twice on a rule to remove it.',
    ],
    web: ['Open “Project mapping” from the command palette, then rename a project or add a rule.'],
    notes: ['From a shell: `brumby projects map ~/work/api backend`.'],
  },
  {
    id: 'session-trash',
    added: '2026-12-11',
    title: 'Trash and restore sessions',
    area: 'Review',
    plugin: 'session-trash',
    command: 'session-trash',
    summary: 'Move sessions out of lists and reports while keeping them available to restore from Session trash.',
    tui: ['Open “Session trash” from the command palette. Press t to trash the open session, or select a trashed session and press r to restore it.'],
    web: ['Open “Session trash” from the command palette. Use Trash the open session or select a row and choose Restore.'],
    notes: [
      'Delete permanently and Empty trash remove sessions from the provider’s history after confirmation.',
      'From a shell, run `brumby prune --help` for filters. Add `--yes` to move the displayed matches to trash.',
    ],
  },
  {
    id: 'friction-issues',
    added: '2026-12-11',
    title: 'Turn recurring friction into GitHub issues',
    area: 'GitHub',
    plugin: 'friction-issues',
    command: 'friction-issues',
    summary: 'Review repeated corrections and other friction across sessions, then file an issue or link an existing one.',
    tui: [
      'Open “File recurring friction as GitHub issues” from the command palette. Select a pattern to review its draft, then use f to file or l to link an issue.',
    ],
    web: ['Open “File recurring friction as GitHub issues” from the command palette. Review a pattern and choose File GitHub issue or Link issue.'],
    notes: ['Open Analytics → Quality to scan your sessions if the list is empty. Filing shows a confirmation and redacts credentials from the issue text.'],
  },
  {
    id: 'session-recall',
    added: '2026-12-11',
    title: 'Recall lessons from past sessions',
    area: 'Agents',
    plugin: 'session-recall',
    command: 'session-recall',
    summary: 'Extract proposed lessons from a session and approve the ones you want in a reusable task brief.',
    tui: ['With a session open, choose “Recall lessons from past sessions” from the command palette. Press e to extract, then a to accept a selected lesson.'],
    web: [
      'With a session open, choose “Recall lessons from past sessions” from the command palette. Use Extract from open session, then Accept on a lesson to include it in the task brief.',
    ],
    notes: ['Extraction uses model tokens. Open an accepted lesson to find the session it came from.'],
  },
  {
    id: 'image-search',
    added: '2026-12-11',
    title: 'Search for text inside session images',
    area: 'Review',
    plugin: 'image-search',
    command: 'image-search',
    summary: 'Use local OCR to find text in screenshots and other images from your sessions and open the source message.',
    tui: ['Open “Search text in session images” from the command palette. Press s to scan, then search for words from an image.'],
    web: ['Open “Search text in session images” from the command palette. Choose Scan images, then search the results.'],
    notes: ['Install Tesseract on the Brumby host. Image recognition runs locally.'],
  },
  {
    id: 'archive-sync',
    added: '2026-12-11',
    title: 'Combine session reports across machines',
    area: 'Review',
    plugin: 'archive-sync',
    command: 'archive-sync',
    summary: 'Publish archive records to a shared folder so Analytics can include sessions from multiple machines and count duplicates once.',
    tui: ['Open “Sync reports across machines” from the command palette. Press c to choose the shared folder, then p to publish this machine.'],
    web: ['Open “Sync reports across machines” from the command palette. Choose the same shared folder on each host, then use Publish this machine.'],
    notes: ['Published records include session titles and report data. The folder must be accessible to each host that reads or publishes reports.'],
  },
  {
    id: 'archive-cli-tools',
    added: '2026-12-11',
    title: 'Export archive metrics, check databases and capture run usage',
    area: 'Automation',
    summary: 'Shell commands can send session metrics to a database, inspect local databases and record usage from one non-interactive agent run.',
    tui: [
      'From a shell, use `brumby replica postgres|clickhouse <url>` to publish session metrics.',
      'Use `brumby db stats` or `brumby db check` to inspect the local databases. Compaction requires `brumby db compact --yes`.',
      'Use `brumby capture --help` to see how to capture usage from a fresh Claude or Codex run.',
    ],
    web: ['Run these commands from a shell on the Brumby host.'],
    notes: ['Replica rows include project paths, counts and usage metrics. PostgreSQL replication requires psql on PATH.'],
  },
  {
    id: 'session-reports',
    title: 'Reports across every session: cost, dashboard, activity, quality, health, edits and secrets',
    added: '2026-12-11',
    area: 'Review',
    plugin: 'analytics',
    command: 'analytics-reports',
    summary:
      'Analytics now covers every session of every agent as well as the open one (Dashboard, Usage, Activity, Quality, Edits, Secrets), with Session export beside it: cost with pairwise comparison, an activity calendar and timeline, session shape, velocity, tools, skills, agents and git outcomes, concurrency, health grades, a daily friction log, model-written insights, per-session tool-failure sequences and leaked credentials.',
    tui: [
      '⌃K u opens Analytics across all sessions; ⌃A opens it on the current session. s and S step through the sections.',
      'Scroll with ↑/↓, Page Up/Down, Home/End, the mouse wheel or the scrollbar. Tab and Shift+Tab move between filters and report rows, j/k select rows, and Enter opens the selection. Click a filter or chart control to choose a value. Press ? for shortcuts.',
      'Quality → Insights: G twice asks a model about your history (spends usage).',
      'From a shell: brumby report usage|dashboard|activity|quality|edits|secrets|session|insight|statusline|export (--help lists options; --json for scripts).',
    ],
    web: [
      'Open "Analytics: all sessions" from the command palette, or Session stats, and pick a section along the top. Charts, the treemap and the tables are clickable where they name a session.',
      'Pick a custom window with the From and To dates, or click a day in the activity calendar.',
    ],
    notes: [
      'The first open reads every session once; later reads only what changed.',
      'Costs are estimates at list price. Codex records usage only for turns sent from Brumby; the Agent coverage page shows what is counted.',
      'Secrets are stored redacted, never in full. Publishing a gist takes two presses.',
      'Agents can read the same data through the analytics tools (reports, sessions, session_analytics, data, refresh).',
      'Export everything with `brumby report data --out all.json` or `report all --csv`; refresh with `report refresh`, the Refresh button, or R in the terminal.',
    ],
  },
  {
    id: 'view-studio-glyphs-and-tabs',
    title: 'View Studio: choose the glyphs, borders and behaviour of a view',
    added: '2026-12-09',
    area: 'Customize',
    plugin: 'view-studio',
    command: 'view-studio-edit',
    summary:
      'Around sixty new settings let a view change how a transcript, the session rail and the composer look and behave: marker and status glyphs, card and table borders, tool names and colours, time format, rail marks and names, queue markers, wheel scrolling, whether new output is followed, and which cards start open. A glyph you pick follows the icon set, so ✔ becomes the Nerd Font check mark in a Nerd Font set.',
    tui: [
      'Press v then e to edit the current view, or v then n to make a copy. Click a tab or use Tab and Shift-Tab to move between categories. Keys 1 to 9 jump to the first nine.',
      'Press / to search all settings by name, category or help text. Press Enter to browse matches and Esc to clear. Press c to review changed settings and u to reset the selected setting.',
      'Use Layout for the theme, density and transcript width. Panels controls borders, focus and side panels. Scroll controls the cursor, wheel speed, new output and sticky prompts.',
      'Content controls visibility, thinking and timestamps. Messages styles prompts and replies. Text covers typography, code and tables. Cards controls spacing, borders and folding.',
      'Tools controls grouping and labels. Diffs controls previews and layout. Agents sets subagent visibility and markers.',
      'Composer controls the input. Activity covers live tools, streaming and working indicators. Strip sets the footer layout and session details. Stats selects the usage and timing figures shown there.',
      'Use Rail and Tabs for session navigation, Icons for icon sets and Behaviour for polling, loading and notifications.',
    ],
    web: ['Web uses the same categories. Enable web only to hide terminal settings and categories with no web controls.'],
    notes: ['Existing views keep their settings. A glyph with no icon equivalent, such as » or ▎, is drawn as chosen in every icon set.'],
  },
  {
    id: 'plugin-strip-items',
    title: 'Plugins can add readings to the composer strip',
    added: '2026-12-09',
    area: 'Customize',
    summary:
      'A plugin can put a short reading in the status line under the composer, next to the model, cost and branch, and make it clickable to open a popover with the detail behind it.',
    tui: [
      'Focus Mode is the example: start a block with /focus 45m and its countdown appears in the strip; click it for the time left and what is held.',
      'Esc or a click elsewhere closes a popover.',
      'Hide every plugin reading from View Studio → Composer → "Strip plugin items".',
    ],
    web: ['The same readings sit in the strip above the composer; click one to open its popover.'],
    notes: ['Disabling the plugin removes its readings.', 'Plugin authors: see Strip items in the brumby-plugins skill. Mods cannot add strip items yet.'],
    plugin: 'focus-mode',
  },
  {
    id: 'composer-strip-readings',
    title: 'Composer strip readings: sessions and schedules at a glance',
    added: '2026-12-09',
    area: 'Composer',
    summary:
      'The status line under the composer also says how many sessions are running or waiting on you and when the next scheduled run is. Click either for the list behind it.',
    tui: [
      'Look at the right of the strip once another session is running or needs an answer: "1 waiting · 2 running".',
      'Click it for the sessions, grouped by who needs you; Esc closes it.',
      'The next scheduled run shows as "Standup in 12m"; click for the upcoming and failed runs.',
    ],
    web: ['The same two readings sit in the strip above the composer; click one to open its popover.'],
    notes: [
      'They show nothing when nothing is running or scheduled.',
      '"Strip plugin items" in View Studio hides all plugin readings; turning the plugin off removes these two.',
    ],
    plugin: 'composer-strip',
  },
  {
    id: 'code-graph',
    title: 'Code Graph: ask who calls it instead of grepping',
    added: '2026-12-06',
    area: 'Agents',
    summary:
      'Indexes the repository into a local graph of symbols and who calls whom, so an agent answers "where is X, what calls it, what breaks if I change it" in one tool call. The same graph shows you your hot spots and how much of each an agent wrote.',
    tui: [
      'Open it from the palette: "Code Graph — symbols, callers and hot spots".',
      '1 status, 2 hot spots, 3 search (or /), ⏎ opens a symbol, c callers, l callees, i impact, o opens the file.',
      'r syncs changed files; R rebuilds the whole index.',
    ],
    web: ['Command palette → "Code Graph — symbols, callers and hot spots", then Status, Hot spots or Search; Sync and Rebuild are in the header.'],
    notes: [
      'TypeScript, JavaScript, C#, Python, Go and Rust. A link marked ~ is matched by name only; files that failed to parse are listed, and callers inside them are unknown, not absent.',
      'Agents get code_graph_explore and friends as tools, and are told once per session when a question looks structural. From a shell: brumby graph explore "<question>".',
      'Python, Go and Rust resolve by receiver and container, not by import; expect more ~ links there than in TypeScript and C#.',
    ],
    plugin: 'code-graph',
    command: 'open-code-graph',
  },
  {
    id: 'herdr',
    title: 'Herdr: inspect and coordinate your terminal agents',
    added: '2026-12-06',
    area: 'Agents',
    plugin: 'herdr',
    command: 'herdr',
    summary:
      "See the agents running in Herdr beside your Brumby sessions: read a pane's conversation, review its worktree in Git, focus it, and start a Coordinator team from it.",
    tui: [
      'Enable Herdr in Plugins, then palette → "Open Herdr agents".',
      'j/k pick an agent, ←/→ switch the conversation, terminal and worktree tabs, / searches, s and t and i cycle session, state and instance, r refreshes, ? lists the keys.',
      'f focuses the pane in Herdr; g opens its worktree in Git; Enter opens the conversation in Brumby.',
    ],
    web: [
      'Enable Herdr in Plugins, then use "Open Herdr agents" from the command palette or the dashboards.',
      'Pick an agent, read its conversation and worktree, focus it, or create a team from its worktree.',
    ],
    notes: [
      "Link the companion once with `herdr plugin link <brumby>/plugins/herdr` (Herdr 0.9.5 or later, macOS or Linux); Herdr's action palette then offers Brumby, Inspect conversation and Open team.",
      "Transcripts need the pane to report its native session id through Herdr's Codex, Claude Code or OpenCode integration. Previews, focus and worktree review work without it.",
      'Create team makes a separate Brumby lead linked to the source conversation; an uncertain launch is retried safely, never duplicated.',
    ],
  },
  {
    id: 'advisor',
    title: 'Advisor: a second model for decisive moments',
    added: '2026-12-06',
    area: 'Agents',
    plugin: 'advisor',
    command: 'advisor',
    summary:
      'The agent doing the work can ask a stronger second model for advice before a consequential decision, when it is stuck, or before it says it is done. It only advises; the agent keeps the work. Adapted from pi-advisor.',
    tui: [
      'Enable Advisor in Plugins (it is off until you choose it), then palette → "Advisor".',
      'j/k move through the settings and ←/→ change one: which model advises, a fallback, how much conversation and how many repository changes are sent, secret redaction, the per-session call limit.',
      "a asks the advisor now (press twice: it sends this session's context to another model); c puts the answer in the composer; y/n accept or dismiss an agent's suggested setting.",
      'In-app Claude calls the advisor_ask tool; other in-app providers are told to run `brumby advisor ask` from their shell.',
    ],
    web: [
      'Enable Advisor in Plugins, then open "Advisor" from the command palette or a session\'s menu.',
      'Step each setting with the arrows, type what the advisor should focus on under Ask now, and send the answer to the composer.',
    ],
    notes: [
      'Every consultation sends transcript, diff and rules text to the advisor model and spends its usage. Secret redaction is on by default.',
      'Settings live in ~/.brumby/advisor/advisor.json and are never read from a repository. Agents can read them but cannot change them.',
      'Gates (all off by default): plan review, three failed tool calls in a row, a claim of completion, and a repeated identical tool call. They advise, never veto, once per trigger. The loop gate only fires where the provider asks permission, so it does nothing in bypass or accept-edits modes.',
      'Advisors: Claude, Codex, Pi and Copilot. Pi and Copilot run one tool-less turn through their own CLI in an empty directory; OpenCode cannot advise yet because it keeps every run as a session. Usage and cost are not recorded for advice.',
      'An agent can suggest changing the advisor, the call limit or a gate with advisor_suggest_setting; it appears at the top of the panel and changes nothing until you press y (or Accept). Settings that control what is sent can never be suggested.',
    ],
  },
  {
    id: 'compound-engineering',
    title: 'Compound Engineering, built in',
    added: '2026-12-06',
    area: 'Agents',
    plugin: 'compound-engineering',
    command: 'compound-open',
    summary:
      "Every's brainstorm, plan, work, review and compound loop for every provider, with nothing to install. Plans and learnings stay in your repository.",
    tui: [
      '/ce <idea> brainstorms it; /ce /plan, /ce /work, /ce /code-review and /ce /compound run the loop.',
      'Palette → "Compound Engineering" for plans, ideas, learnings (/ filters), strategy and every skill; t plans a team run, e edits a document.',
      '/ce /run <idea> runs the gated pipeline; approve each gate with /ce /next.',
    ],
    web: ["The same /ce commands and composer strip; Compound Engineering under the composer's + button or in the command palette."],
    notes: [
      "Upstream's scripts are not shipped: peer-model passes, session-history mining and Compound Packs are skipped. A team run starts agents only after you launch it.",
    ],
  },
  {
    id: 'matt-skills',
    title: 'Updated Matt Pocock skills and code review',
    added: '2026-12-06',
    area: 'Agents',
    plugin: 'matt-skills',
    command: 'matt-skills-open',
    summary:
      'Use Matt Pocock skills for TDD, debugging, code review, grilling and domain modelling with any provider. The updated two-part review checks coding standards and spec coverage, including untracked files and other uncommitted changes.',
    tui: [
      '/matt <task> lets the router pick a skill. /matt /<skill> <task> runs one directly.',
      'Open “Matt Pocock skills” from the palette and press Enter on a skill to put its command in the composer.',
    ],
    web: ['Use the same /matt commands, or open “Matt Pocock skills” from the command palette.'],
  },
  {
    id: 'pstack',
    title: 'Updated pstack skills and playbooks',
    added: '2026-12-06',
    area: 'Agents',
    plugin: 'pstack',
    command: 'pstack-open',
    summary:
      'Use pstack engineering skills with your choice of provider and model for each role. The refreshed bundle includes no-prose and updated poteto-mode guidance.',
    tui: [
      'Type /pstack <task>, or /pstack /<skill> <task> to pick a skill directly.',
      'Open “pstack” from the palette to set model roles or press i to install the Arena and Interrogate Coordinator playbooks.',
    ],
    web: ['Use the same /pstack commands, or open “pstack” from the command palette to configure roles and install playbooks.'],
  },
  {
    id: 'did-you-know',
    title: 'Discover project facts from a session',
    added: '2026-12-05',
    area: 'Review',
    plugin: 'did-you-know',
    command: 'did-you-know',
    summary: 'Did you know? finds project facts in the selected session and shows the transcript excerpts that support each one.',
    tui: [
      'Open a session and choose “Did you know? Project facts” for a popover or “Did you know? Open in side panel” to dock it.',
      'Press r to refresh or use a numbered source link to jump to its transcript message.',
    ],
    web: [
      'Open a session and choose “Did you know? Project facts” for a popover or “Did you know? Open in side panel” to dock it.',
      'Use Refresh now to update the list and View source to jump to a message.',
    ],
    notes: [
      'Facts are generated with Claude Haiku from recent messages, even when the session uses another provider. Generating facts requires a Claude login.',
    ],
  },
  {
    id: 'tamagotchi',
    title: 'Tamagotchi: a companion for your coding sessions',
    added: '2026-12-05',
    area: 'Customize',
    plugin: 'tamagotchi',
    command: 'tamagotchi',
    summary:
      'Hatch an animated companion that grows through conversations, transcript interactions, and observed checks. It reacts to failures and recoveries, and its profile shows the traits you have earned together.',
    tui: [
      'Enable Tamagotchi in Plugins, then open it from the palette or click it in the composer footer. Press Enter to hatch.',
      'a pats, f feeds, p plays, and m toggles speech. s opens the profile and i checks in on the latest observed check.',
      'Use the window button to keep the companion open beside your work.',
    ],
    web: [
      'Enable Tamagotchi in Plugins, then open it from the palette or the companion in the composer footer.',
      'Use Hatch, Pat, Feed, and Play. Profile shows earned traits, and Check in surfaces the latest observed check.',
    ],
    notes: [
      'One companion is shared across sessions on the same Brumby installation. It naps without losing progress.',
      'Check reactions use supported results already recorded in your sessions. Check in uses that local history.',
    ],
  },
  {
    id: 'compact-memory-transcript',
    title: 'Compact cards for project memory and corrections',
    added: '2026-12-04',
    area: 'Customize',
    command: 'plugins',
    summary: 'Compact Memory Transcript shows recalled project memory and learned corrections as short, labelled cards in the conversation.',
    tui: ['Search for “Compact Memory Transcript” in Plugins. With it enabled, open a transcript containing recalled memory or corrections to see the cards.'],
    web: ['The same cards appear in the Web transcript. Find the switch in Plugins.'],
    notes: ['Open Shared Project Memory or Correction Memory to browse the saved entries.'],
  },
  {
    id: 'cli-transcript-views',
    title: 'Claude, Codex and Antigravity transcript presets',
    added: '2026-12-04',
    area: 'Customize',
    command: 'view-studio-edit',
    summary:
      'Claude shows slim prompts, compact tool counts and turn summaries. Codex shows shaded prompts, command previews and timed dividers. Antigravity adds tree-style tool previews and thought duration.',
    tui: ['Press v to choose a preset. Press v then e to customise the active view in View Studio.'],
    web: ['Open the transcript View menu, choose Views — customise, and select a preset. View Studio marks terminal-specific settings.'],
  },
  {
    id: 'spec-kit',
    title: 'Spec Kit, built in',
    added: '2026-12-04',
    area: 'Agents',
    plugin: 'spec-kit',
    command: 'spec-kit-open',
    summary:
      "GitHub's spec-driven flow (specify, plan, tasks, implement) for every provider, with no CLI to install. A strip above the composer shows the feature and the next step.",
    tui: [
      '/speckit <what to build> writes the spec; the strip composes or sends the next stage.',
      'Palette → "Spec Kit" for the board: tick tasks, answer clarifications, e edits any artifact, t plans a team run.',
      '/speckit /run <feature> runs specify → plan → tasks → implement, stopping at each gate for /speckit /next.',
    ],
    web: ["The same /speckit commands and strip; Spec Kit under the composer's + button or in the command palette."],
    notes: [
      "Uses upstream's .specify/ and specs/ layout, so it works beside the specify CLI. Presets, extension templates and workflow files are not applied.",
      'A team run starts agents only after you launch it.',
    ],
  },
  {
    id: 'beads',
    title: 'Beads: issues your agents can plan with',
    added: '2026-12-04',
    area: 'Agents',
    plugin: 'beads',
    command: 'beads',
    summary:
      'A dependency-aware issue tracker per repository, inspired by gastownhall/beads: ready work, a kanban board, a dependency graph, epics, a burn-up timeline, formulas and gates. Agents are briefed on it, and an issue can be dispatched to a new chat or a whole epic handed to a Coordinator team.',
    tui: [
      '⌃K j, or the palette: “Beads”.',
      '1-4 switch board, graph, epics and timeline. n creates, c claims, x closes, ? lists every key.',
      'd dispatches an issue to a new chat; t hands an epic to a team (both press twice).',
      '/beads <title> starts an issue; the palette can draft one from the last reply. e/E edit, B removes a blocker.',
      'From a shell: brumby beads ready, create, graph, prime.',
    ],
    web: [
      'Command palette or toolbar: “Beads”.',
      'Drag cards between board lanes; open one for dependencies, comments and dispatch.',
      'On the graph, drag one issue onto another to add a dependency.',
      'Pour a formula to create a ready-made dependency graph.',
    ],
    notes: [
      'Boards live in ~/.brumby/beads, outside the checkout. In-app agents are only briefed once a repository has open issues.',
      'It does not read or write a bd database; use export/import (JSONL) to move issues.',
    ],
  },
  {
    id: 'activity-island-across-sessions',
    title: 'The activity island keeps track of every session you have going',
    added: '2026-12-03',
    area: 'Workspace',
    plugin: 'dynamic-island',
    command: 'activity-island',
    summary:
      'A turn that ends in a session you are not looking at stays in the island as "to review" until you open it. Each row says which project and agent it is, how long it has run, and what a paused session is waiting on. The capsule shows the two most urgent counts, such as "1 needs input · 2 running".',
    tui: [
      'Click the island, or Palette → "Toggle activity island".',
      '↑↓ picks a row and ⏎ goes to that session in the workspace that has it open, or opens it here if none does. m replies, v reviews its changes, d dismisses the selected item and D dismisses all visible items.',
    ],
    web: [
      "Click the capsule in the header, then use a row's buttons. A session open in another workspace is shown there. Use Dismiss all to clear the visible items.",
    ],
    notes: ['"Turn ended" does not claim the turn succeeded.', 'Background commands show only for sessions that are running or waiting.'],
  },
  {
    id: 'view-studio-plugin-settings',
    title: 'Plugin settings and My Default in View Studio',
    added: '2026-12-03',
    area: 'Customize',
    command: 'view-studio-edit',
    summary:
      'View Studio opens settings for enabled plugins such as Omni Bar, Adaptive UI and Session Alerts. My Default is a terminal preset with a two-row composer status strip, an Explorer rail and split diffs.',
    tui: [
      'Press v then e and open Plugins. In Omni Bar, choose the background fill, icon set separators and bottom border.',
      'Press v and choose My Default to apply the preset.',
    ],
    web: ['Open View Studio from the transcript View menu, then choose Plugins. Omni Bar settings include its background fill.'],
    notes: ['Omni Bar changes save as you make them. Closing plugin settings returns you to your transcript view draft.'],
  },
  {
    id: 'plugin-manager-open',
    title: 'Open a feature from Plugins',
    added: '2026-12-03',
    area: 'Customize',
    command: 'plugins',
    summary: 'Launch an enabled feature directly from the plugin manager whenever it has an open command available in your current session or repository.',
    tui: ['Open Plugins from the palette, highlight a plugin and press Enter when Open is shown. Space toggles the selected plugin.'],
    web: ['Open Plugins from the command palette and click Open on the feature’s row.'],
  },
  {
    id: 'workflow-packs',
    title: 'Workflow Packs for repository playbooks',
    added: '2026-12-02',
    area: 'Automation',
    plugin: 'workflow-packs',
    command: 'workflow-packs',
    summary:
      'Add reusable Coordinator playbooks for deliberate development, systematic debugging, test-driven development and independent reviews. You can also import a workflow pack from JSON.',
    tui: ['Open “Workflow Packs” from the palette, choose a pack, press p to preview and i to install.'],
    web: ['Open “Workflow Packs” from the command palette, choose a pack, then select Preview installation and Install missing workflows.'],
    notes: ['Installation keeps existing playbooks. Launch an installed playbook when you are ready to run it.'],
  },
  {
    id: 'omni-bar-every-command',
    title: 'Every command is in the Omni bar search, and long results scroll',
    added: '2026-12-01',
    area: 'Workspace',
    plugin: 'omni-bar',
    command: 'omni-bar-search',
    summary:
      'Typing > in the Omni bar search now finds every command the command palette has, not just the ones that open a view. Each row shows its category and key. Results are no longer cut off at eight rows: the list scrolls and has a scrollbar.',
    tui: [
      'Palette → "Search sessions by title" (or click the search box), type > and part of a command\'s name, category or key, then Enter.',
      '↑↓ moves through the whole list, and ↑ from the top goes to the last result. The wheel or a click on the scrollbar scrolls it. The title shows where you are, such as "Search · 14 of 40".',
    ],
    web: [
      "Click the search box in the header and type >. The palette's own actions are there too: sidebar, right-panel views, maximize and fullscreen, scope, worktrees, providers and spaces.",
      'The arrow keys keep the highlighted row in view as the list scrolls.',
    ],
    notes: ['A command runs exactly as it does from the palette.', 'Searches return up to 200 commands or sessions, and up to 50 files or history matches.'],
  },
  {
    id: 'adaptive-ui-paging',
    title: 'Page through Adaptive UI from the keyboard',
    added: '2026-12-01',
    area: 'Customize',
    plugin: 'adaptive-ui',
    command: 'adaptive-ui',
    summary: 'PgUp, PgDn, Home and End now move through whichever Adaptive UI pane has focus, and the selected rule stays in view as the list changes.',
    tui: [
      'Palette → "Adaptive UI". In the list, PgUp/PgDn move a page of rules and Home/End go to the first or last. With the detail focused (Tab), they scroll the detail.',
    ],
    web: [],
    notes: ['Its ⧉ window button now stays on the top border and takes clicks.'],
  },
  {
    id: 'correction-memory',
    title: 'Correction Memory: agents learn from the times you pushed back',
    added: '2026-12-01',
    area: 'Agents',
    plugin: 'corrections',
    command: 'corrections',
    summary:
      'When you correct an agent ("no, use the existing helper"), that prompt is noted, whichever provider you were using. Learning turns those prompts into rules. A rule two sessions agree on is shown to every provider before a turn it applies to, and the panel counts whether the mistake comes back.',
    tui: [
      'Palette → "Correction Memory". Press l twice to learn from the prompts waiting there.',
      'a accepts a proposed rule, m mutes, e edits, g switches between this repository and everywhere, ⏎ opens the session it came from.',
      'A ▲ rule is not working: agents were shown it and still had to be corrected. Press p twice to write it into CLAUDE.md or AGENTS.md.',
    ],
    web: [
      'Palette → "Correction Memory". Use "Learn from N waiting", then accept, mute, edit or promote each rule.',
      'Click a piece of evidence to open the conversation it came from.',
    ],
    notes: [
      'Finding pushback is free. Learning sends only the flagged prompts and the end of the reply before each one to a model (BRUMBY_CORRECTIONS_MODEL).',
      'A rule seen in one session stays proposed until you accept it.',
      'Rules are guidance agents read, not something enforced. A daily schedule to learn automatically ships disabled.',
    ],
  },
  {
    id: 'omni-bar-command-center',
    title: 'The Omni bar can stop a turn, pin any command and search more than sessions',
    added: '2026-11-30',
    area: 'Workspace',
    plugin: 'omni-bar',
    command: 'omni-bar-pin',
    summary:
      'Stop appears while the selected turn runs. Pin any command that opens a view, search commands, files or history from the search box, act on Git from ▾ beside the repository, and give a Space its own bar.',
    tui: [
      'Click Stop twice to interrupt the turn.',
      'Palette → "Pin a command to the omni bar": type to filter, Enter pins or unpins.',
      'Palette → "Search sessions by title", then start with > for commands, @ for files or # for history.',
      'Click ▾ beside the repository for Git actions. In Customize omni bar, press s to give this Space its own layout.',
    ],
    web: [
      'Click Stop twice to interrupt the turn.',
      'Customize omni bar → "Pin a command…". The same dialog has "This Space has its own layout".',
      'In the search box, start with > for commands, @ for files or # for history.',
      'Turn on the repository item to get its ▾ Git actions.',
    ],
    notes: [
      'More shortcuts can be switched on: Schedules, 2nd opinion, Summary, Chief, Teammates (terminal), Skills and Focus.',
      '"Ask the agent to commit" only fills the composer; nothing is sent.',
      'History search needs two characters and covers sessions that have been indexed.',
    ],
  },
  {
    id: 'omni-bar-items',
    title: 'Plugins and mods can add to the Omni bar',
    added: '2026-11-30',
    area: 'Customize',
    plugin: 'omni-bar',
    command: 'omni-bar-settings',
    summary:
      'Other plugins and your own mods can put items in the Omni bar. The first two are a Focus block countdown and the next schedule, which turns red when one has failed.',
    tui: ['Palette (⌃P) → "Customize omni bar", then Space to switch an item on and ⇧↑↓ to place it.'],
    web: ['Right-click the bar, tick an item and move it with ↑ ↓.'],
    notes: [
      'Focus countdown and Next schedule start off, because their corner widgets show the same thing.',
      'A mod adds one with barItems in plugin.json and a widgets function in its server module.',
      'On a narrow bar, an item you switched on takes room before the shortcuts do. One that still does not fit is left out.',
    ],
  },
  {
    id: 'omni-bar-live',
    title: 'The Omni bar jumps to what needs you, and shows the pull request and usage',
    added: '2026-11-30',
    area: 'Workspace',
    plugin: 'omni-bar',
    command: 'omni-bar-waiting',
    summary:
      'The running and needs-input count now opens the session that has waited longest. The bar also shows the selected session’s pull request with its next step, and its context, cost and plan limit.',
    tui: [
      'Click the count to jump; click it again for the next one. ▾ beside it lists them all when more than one is waiting.',
      'Click the pull request to do its next step, and the usage reading to open Analytics.',
    ],
    web: [
      'Click the count to jump, or ▾ for the list.',
      'Click the pull request: work for the agent is put in the composer, never sent. Ready and merge open the review.',
    ],
    notes: [
      'Pull request and usage readings need room: they are hidden on a narrow bar. Cost, and a limit under 75%, show only on a wide one.',
      'In the terminal, plan limits and context are what the composer has read, for Claude through a warm session.',
      'Right-click the bar to turn any item off.',
    ],
  },
  {
    id: 'tui-dynamic-island',
    title: 'The terminal’s activity island looks like the Mac’s',
    added: '2026-11-30',
    area: 'Workspace',
    plugin: 'dynamic-island',
    summary:
      'The island at the top of the terminal is a black notch with a short count, such as 1 needs input or 3 running. Open, the list hangs straight from it, with a tile for each state.',
    tui: ['Click the notch, or palette (⌃P) → "Toggle activity island". ↑↓ picks a row, the row’s keys act on it, Esc closes.'],
    web: [],
    notes: [
      'With the Omni bar on, the notch sits inside its row and takes no row of its own.',
      'A setting switched on and off now leaves one notice, saying where it ended up.',
    ],
    command: 'activity-island',
  },
  {
    id: 'web-one-header',
    title: 'One header on the Web, and filters when you need them',
    added: '2026-11-30',
    area: 'Workspace',
    summary:
      'The Omni bar and the session toolbar are now one header. The transcript search and filters open from the end of the tab row, so more of the window is conversation.',
    tui: [],
    web: [
      'The header has back and forward, session search, Files, Terminal, Review and ⋯, plus Live.',
      'Review holds Review changes and Review plan. ⋯ holds view settings, layout buttons, Session stats, Diagnostics, Analytics and the session actions.',
      'The search button at the end of the tab row opens the transcript search and filters. They stay open while one is on.',
      'The branch, session and New items of the Omni bar start off here; right-click the bar to turn any of them on.',
      'Activity is a Mac-style island in the middle of the header, with a short count such as 1 needs input or 3 running. Click it and it grows into the list.',
    ],
  },
  {
    id: 'agent-blame-vscode',
    title: 'Agent blame in VS Code, Cursor and Windsurf',
    added: '2026-11-30',
    area: 'Review',
    plugin: 'agent-blame',
    summary:
      'The Agent blame extension brings the same hovers and code lenses to VS Code-family editors: who wrote a line, the prompt behind it, and what the file cost.',
    tui: ['In a terminal: `brumby lsp install code` (or cursor, windsurf), then reload the editor window.'],
    web: ['Palette → "Agent blame in your editor" → VS Code, Cursor, Windsurf: the command to copy.'],
    notes: ['Brumby must be running.', "Without the editor's command-line tool, `brumby lsp install vsix` writes a .vsix to install from the Extensions view."],
    command: 'open-agent-blame',
  },
  {
    id: 'comprehension-diffs',
    title: 'Reading a diff counts as reading the code',
    added: '2026-11-30',
    area: 'Review',
    plugin: 'comprehension',
    summary:
      'Comprehension debt now counts what you read in diff reviews: the added lines on screen in the Git review, Checkpoints & review (⇧U), pull requests and the Engineering inspector count as read once the view holds still for a moment.',
    tui: ['Scroll a diff in the Git review, ⇧U or a pull request; what stays on screen is recorded.'],
    web: ['The same in the Git review, Checkpoints & review and pull request views.'],
    notes: ['Only lines wholly on screen count, after about a second and a half.'],
    command: 'open-comprehension',
  },
  {
    id: 'codex-usage',
    title: 'Codex turns now have a cost',
    added: '2026-11-30',
    area: 'Review',
    plugin: 'line-cost',
    summary:
      'Codex keeps no token usage in its history, so Brumby now records each Codex turn it runs. Those turns count in Analytics and Cost of code instead of showing as unpriced.',
    tui: ['Nothing to do: run Codex turns from Brumby as usual.'],
    web: ['Nothing to do: run Codex turns from Brumby as usual.'],
    notes: ['Turns run in the Codex CLI itself are still unpriced.', 'A model with no listed price (GPT-6, for one) records tokens but no dollar figure.'],
    command: 'open-line-cost',
  },
  {
    id: 'web-composer-tidy',
    title: 'A smaller, clearer composer on the Web',
    added: '2026-11-30',
    area: 'Composer',
    summary:
      'The composer now has one toolbar and one status line. Settings say what they are, and a risky permission mode turns amber. Attachments and composer tools are listed by name under ＋.',
    tui: [],
    web: [
      '＋ holds attachments, both bridges, the prompt library, Better prompt and Add teammates. The Chat and Teammates tabs appear once there is a team.',
      '⋯ holds the token budget, Workflow and Codex roll back. One that is on also shows as a chip you can click off.',
      'To rewind files, use "Rewind files" on one of your messages, then Apply rewind in the preview.',
      'Keyboard hints show while the empty box has focus.',
      'Click the context ring for context use by category, cost, tokens, lines changed, active time and plan limits.',
    ],
    notes: ['The status line follows your view’s strip settings; model and effort are in the toolbar instead.'],
  },
  {
    id: 'popover-mouse',
    title: "Every popover's controls take clicks",
    added: '2026-11-30',
    area: 'Workspace',
    summary:
      "The rest of the terminal app's panels can be driven with the mouse too: form fields, steppers, checkboxes, date ranges and Save/Cancel buttons all respond to clicks, and long lists scroll with the wheel.",
    tui: [
      'In New Workflow, click a field to focus it, click ‹ › or − + to step a value, and click a checkbox or provider chip to toggle it.',
      'In Daily summary, click today, yesterday or this week.',
      "Hint lines in What's new, chord help, View Studio, Teammates, Focus mode, Second opinion and the other panels are buttons.",
    ],
    web: [],
    notes: ['The Teammates panel no longer looks dimmed and disabled when it opens.'],
  },
  {
    id: 'multiplayer',
    title: 'Pair on a session: see who else is here, and comment',
    added: '2026-11-30',
    area: 'Agents',
    plugin: 'multiplayer',
    summary:
      'Everyone with a session open — in a terminal, a browser or a paired phone — is shown on it, and anyone can leave comments on the session. You get a notice when someone opens the session you are on or comments on it. Turns and approvals were already shared, so anyone here can steer or answer.',
    tui: ['Palette (⌃P) → "Pair on this session". c writes a comment (⏎ sends), n sets the name others see.'],
    web: ['Palette → "Pair on this session": who is here, the thread, a comment box, and your name.'],
    notes: ['A paired device is named by its pairing, not by what it says about itself.', 'Presence lapses 30 seconds after a client stops checking in.'],
    command: 'open-multiplayer',
  },
  {
    id: 'agent-blame',
    title: 'Agent blame in your own editor',
    added: '2026-11-29',
    area: 'Review',
    plugin: 'agent-blame',
    summary:
      'Hover a line in Neovim, Helix, Sublime Text or a JetBrains IDE to see which agent session wrote it, the prompt behind it and what the file cost. Code lenses mark each run of agent-written lines. It is a language server, `brumby lsp`, reading from the running Brumby.',
    tui: ['Palette (⌃P) → "Agent blame in your editor" lists each editor\'s setup; j/k picks one, c copies it.'],
    web: ['Palette → "Agent blame in your editor": the same setups with a Copy button.'],
    notes: [
      'Brumby must be running (brumby --daemon, or the web app).',
      'VS Code, Cursor and Windsurf: `brumby lsp install code` (or cursor, windsurf) installs the extension.',
    ],
    command: 'open-agent-blame',
  },
  {
    id: 'comprehension',
    title: 'Comprehension debt: which agent-written code no person has read',
    added: '2026-11-29',
    area: 'Review',
    plugin: 'comprehension',
    summary:
      'Every line agents wrote is tracked as read or unread. A line counts as read once it has stayed on screen in the editor or in an open edit card, or when you mark its file read. The view ranks files by unread agent code and opens the next one at the unread lines.',
    tui: [
      'Palette (⌃P) → "Comprehension debt". ⏎ opens a file at its longest unread run, r twice marks a file read, d groups by directory.',
      'Reading in the editor counts by itself: keep a view still for a moment.',
    ],
    web: [
      'Palette → "Comprehension debt". Files and Directories, the unread line ranges, and Mark read.',
      'Open edit and write cards in a transcript count as read.',
    ],
    notes: [
      "Read-ness follows a line's text: moving or re-indenting it keeps it read, rewriting it makes it unread again.",
      'It is a signal, not proof of understanding. Turn it off in the plugin manager (Comprehension debt) to stop recording.',
    ],
    command: 'open-comprehension',
  },
  {
    id: 'open-card-file',
    title: 'Open a file from the transcript in the editor',
    added: '2026-11-29',
    area: 'Workspace',
    summary: 'A transcript card that read, edited or wrote a file opens that file in the editor.',
    tui: [
      'Select the card and press ⌃E: the editor opens at its file. Press ⌃E again on the same card for its next file. The card\'s footer says "⌃E open file" when it has one.',
    ],
    web: ["✎ on a Read, Edit, Write or file-change card opens the file in the app's editor; ↗ (with Open in IDE) still opens it in your own editor."],
    notes: ['On the Web the file must be inside the project the editor is open on.'],
  },
  {
    id: 'line-cost',
    title: 'Cost of code: what each file cost the agents to write, and how much of it survives',
    added: '2026-11-29',
    area: 'Review',
    plugin: 'line-cost',
    summary:
      'Every file agents edited in the repository, with what the turns that wrote it cost, how much of that spend is still in the code today, how much went on lines later thrown away, and which model wrote it. Grouped by file, directory or model.',
    tui: [
      'Palette (⌃P) → "Cost of code". j/k move, d groups by directory, m by model, s changes the order (most spent, most thrown away, most rewrites), ⏎ opens the file.',
      'Code provenance shows the same figures for the file it is blaming.',
    ],
    web: ['Palette → "Cost of code". Files, Directories and Models tabs and an order menu; Code provenance shows the blamed file\'s cost in its header.'],
    notes: [
      'A turn\'s cost is shared by the edits it made, by lines added. Turns that edited nothing are counted on their own ("on turns with no edit").',
      'A provider that records no token usage (Codex today) is listed as unpriced, never as free.',
      'Prices are list prices from the Analytics table; Sonnet 5 is assumed to cost what Sonnet 4 does.',
    ],
    command: 'open-line-cost',
  },
  {
    id: 'chestertons-fence',
    title: "Chesterton's Fence: agents are told why code exists before removing it",
    added: '2026-11-29',
    area: 'Agents',
    summary:
      'When an agent is about to remove lines another session wrote in the last two weeks, its edit is held once and it is shown who wrote them and the prompt behind them, across every provider. A revert that lands anyway raises an attention note.',
    tui: ['Nothing to open: it runs on every edit an agent asks approval for. Reverts appear in the attention inbox (!).'],
    web: ['The same: reverts appear as attention notes on the session.'],
    notes: [
      'It reads the provenance index, so only sessions Brumby has indexed are defended.',
      'In accept-edits or bypass modes no approval is asked, so the agent is not warned first; the revert is still reported.',
      "Turn it off in the plugin manager (Chesterton's Fence).",
    ],
  },
  {
    id: 'mouse-everywhere',
    title: 'Every key hint and numbered tab is clickable',
    added: '2026-11-29',
    area: 'Workspace',
    summary:
      "The terminal app can be driven with the mouse alone. A key named in a hint line, status bar or popover footer is a button that presses that key; numbered tabs, list rows, menus and the composer's / and @ lists take clicks and the wheel.",
    tui: [
      'Click a key in any footer ("r refresh", "esc close"), the status bar (⌃K commands, ? help) or a pending ⌃K/⌃B hint.',
      'Click a row to select it and click it again to open it; the wheel moves through lists.',
      'Click a / command, @ file, history or stash entry to insert it; click an option on an approval or question card to choose it.',
    ],
    web: ['The Web app was already mouse-driven.'],
    notes: ['A click presses the same key a typed one would, so it does exactly what the hint says.'],
  },
  {
    id: 'activity-log-view',
    title: 'Activity Log: a transcript that reads like a work log',
    added: '2026-11-29',
    area: 'Customize',
    plugin: 'view-studio',
    summary:
      'A dense transcript view that turns runs of tool calls into single summary lines, such as "Ran 3 commands" or "Explored 5 files", with > before your prompts and failures summarized inline.',
    tui: [
      'Press v and choose Activity Log.',
      'Click a summary line to expand the calls under it. A failed call is summarized in its row; expand it to see the full output.',
      'To adjust it, press v then c to clone it into your own view.',
    ],
    web: [],
    notes: ['Any view can use the same rows: View Studio → Tool rows → activity log.'],
  },
  {
    id: 'rail-sections',
    title: 'Session rail sections with an activity bar',
    added: '2026-11-29',
    area: 'Customize',
    summary:
      'Split the session rail into sections picked from an editor-style bar: Sessions, Search, Open, Needs you and running, Spaces and Coordinator, with counts.',
    tui: [
      'Open View Studio (v, then e) → Panels → "Rail sections" → bar at bottom or top.',
      'Click an icon, or press a on the focused rail to step through the sections; / opens Search.',
    ],
    web: ['Not in the Web app yet.'],
    notes: ['The terminal only. It works with both rail styles.'],
  },
  {
    id: 'spaces-lists',
    title: 'Workspaces as cards, and an easier way to make one',
    added: '2026-12-30',
    area: 'Workspace',
    command: 'spaces-switcher',
    summary:
      'The spaces manager shows each workspace as a card with the sessions open in it, sized to what you have and scrolling when there are many. The terminal overview adds a small map of where the windows are. A new space is picked from your projects, and a new workspace can be named as you make it.',
    tui: [
      '⌃B S opens the manager: arrows move between cards, + New or Ctrl+N makes a workspace, Ctrl+A a space.',
      "New space: type part of a project's name, or a path; ↑↓ choose, Ctrl+→ looks inside a folder.",
      'In the workspace overview, N makes a workspace in the space selected and Shift+N a space.',
    ],
    web: [
      'Ctrl+Shift+S opens the manager. Click a session in it to open that session in its workspace.',
      "New space: type part of a project's name, or a path; Tab goes into a folder.",
      'Double-click a workspace in the bar to rename it.',
    ],
    notes: ["Leave a workspace's name empty to get the next number."],
  },
  {
    id: 'web-spaces',
    title: 'Spaces and workspaces on the Web',
    added: '2026-11-29',
    area: 'Workspace',
    command: 'spaces-switcher',
    summary:
      "The Web now has the terminal app's Spaces and workspaces: one Space per project, each with numbered workspaces that keep their own tabs. The list is shared, so a space made in either app appears in both.",
    tui: ['Palette → "Spaces and workspaces" (or ⌃B S); Shift+←/→ steps through workspaces.', 'A space or workspace made on the Web shows up within a second.'],
    web: [
      'The SPACES section at the top of the sidebar: click a space to show it, + to add one, ⋯ for the manager.',
      'The workspace bar above the session tabs: click to switch, + for a new one, × to close.',
      'Ctrl+Shift+S opens the manager (search, ↑↓, Enter, Ctrl+N workspace, Ctrl+A space, Ctrl+R rename, Ctrl+X close, Ctrl+←/→ reorder); Alt+Shift+←/→ steps through workspaces.',
    ],
    notes: [
      'Which space is showing is kept per app: switching on the Web never moves the terminal, and the reverse.',
      "Each app keeps its own tabs in a workspace; reloading the page restores the Web's.",
      'With nothing selected, the active space\'s folder is the project for "This project" and Git.',
    ],
  },
  {
    id: 'explorer-rail',
    title: "A sessions rail like an editor's explorer",
    added: '2026-11-29',
    area: 'Customize',
    summary:
      'Draw the session rail as a file explorer: your open tabs on top, projects as folders, and one row per session, badged CC, CX and so on when providers are mixed.',
    tui: [
      'Open View Studio (v, then e) → Panels → "Rail style" → explorer.',
      'Click a folder to fold it; under "Open Sessions" click a row to show it or × to close its tab.',
    ],
    web: ['Not in the Web app yet.'],
    notes: ['The terminal only. Pair it with the VS Code Dark theme.'],
  },
  {
    id: 'open-transcripts-filter',
    title: 'Show only open transcripts',
    added: '2026-11-29',
    area: 'Workspace',
    notes: [
      'An eye marks a row that is open here; an outward arrow (terminal) one that is open only in another workspace. Without an icon set the terminal shows ▣ and ▢.',
    ],
    summary: 'The session rail can narrow to the transcripts you have open, whatever project they belong to.',
    tui: [
      'Click the activity chip ("All ▾") under the rail\'s search box and choose "Open transcripts".',
      "It lists this workspace's tabs and the transcript on screen; search narrows within them.",
      'In the scope menu, "Pinned · running · open · needs you from all Spaces" adds every Space\'s open transcripts.',
      'Clicking one that is open only in another workspace takes you there instead of opening it twice.',
    ],
    web: ['In the sidebar\'s session filter choose "Open transcripts".'],
  },
  {
    id: 'project-memory',
    title: 'Agents remember the project',
    added: '2026-11-28',
    area: 'Agents',
    plugin: 'project-memory',
    command: 'project-memory',
    summary: 'Agents keep their own notes per repository — decisions, conventions, gotchas — and recall them in later sessions, whichever provider you use.',
    tui: [
      'Open the palette (?) and choose "Shared Project Memory" to read, edit or delete notes.',
      'Press m in the panel to turn agent memory off for this project.',
    ],
    web: ['Command palette (⌘K) → "Shared Project Memory".', 'Untick "Agent memory" in the panel to turn it off for this project.'],
    notes: [
      'Editing an agent note makes it yours and puts it back into review.',
      'Worktrees and subfolders share one memory: it is keyed on the repository root.',
      'Agents in other CLIs get project_memory_recall / remember / forget tools through the MCP bridge.',
    ],
  },
  {
    id: 'second-opinion',
    title: 'Second Opinion: another model reviews a turn',
    added: '2026-11-28',
    area: 'Review',
    plugin: 'second-opinion',
    command: 'second-opinion',
    summary:
      "A model from a different provider reviews one turn's diff. Claude turns go to Codex, everything else to Claude, and each finding is pinned to the diff line it is about.",
    tui: [
      '⌃K i (or the palette → "Second opinion") on the turn you want reviewed; confirm with a second press.',
      'Open ⇧U to see the verdict and each finding under its diff line.',
    ],
    web: ['Command palette → "Second opinion", or the session menu.', 'Findings also show in the checkpoint review.'],
    notes: [
      'Auto-review after every turn is per repository and off by default — it spends model usage.',
      'Findings that point at lines the diff does not contain are dropped.',
    ],
  },
  {
    id: 'focus-mode',
    title: 'Focus Mode',
    added: '2026-11-28',
    area: 'Workspace',
    plugin: 'focus-mode',
    command: 'focus-mode',
    summary: 'Hold interruptions that can wait — toasts, finished-turn alerts, teammate news — for a timed block, then see them as one digest.',
    tui: ['Type /focus 45m in the composer, or ⌃K z and pick 1/2/3 for a preset length.', '/focus off ends the block early.'],
    web: ['Type /focus 45m in the composer, or palette → "Focus Mode".'],
    notes: ['Urgent things always get through: approvals, questions, errors and teammates who need you.', 'One block covers the TUI and the Web together.'],
  },
  {
    id: 'open-in-ide',
    title: 'Open files in your own editor',
    added: '2026-11-28',
    area: 'Workspace',
    plugin: 'open-in-ide',
    command: 'open-in-ide',
    summary: 'File links in the transcript, changed-files lists and reviews open in VS Code, Cursor, Windsurf, Zed, JetBrains or Sublime at the right line.',
    tui: ['Palette → "Open files in…" and pick your editor.', 'Then click any file path in a transcript, or press o on a file in Engineering / Files.'],
    web: ['Palette → "Open files in…".', 'Use the ↗ button on Read/Edit/Write cards, or click a file link in a reply.'],
    notes: [
      'Until you pick one, the TUI keeps using its built-in editor.',
      'Terminal editors ($EDITOR=vim) cannot be launched this way; ⌃G still edits the prompt in $EDITOR.',
    ],
  },
  {
    id: 'turn-overview',
    title: 'Turn overview and outline',
    added: '2026-11-28',
    area: 'Review',
    command: 'turn-outline',
    summary: 'See where each turn starts, how long it took and what failed, and jump straight to any prompt or the first failure.',
    tui: [
      'Click "Turn n/m" in the window header, or palette → "Turn outline: jump to any prompt".',
      'Click "N failed" to jump to the first failing tool call.',
    ],
    web: [],
    notes: ['"New since you left" marks what arrived after you last read a window.'],
  },
  {
    id: 'composer-strip',
    title: 'Composer strip readings',
    added: '2026-11-28',
    area: 'Customize',
    plugin: 'view-studio',
    command: 'view-studio-edit',
    summary: 'Show tokens, cache hits, lines changed, active time, plan limits or the linked PR under the composer — on one row or two.',
    tui: ['v then e on your view to open the View Studio, and turn readings on under Composer.'],
    web: ['View menu → View Studio → Composer.'],
    notes: ['Readings are only computed while a view shows them; the closest plan limit is on by default.'],
  },
  {
    id: 'github-transcript',
    title: 'GitHub in the transcript',
    added: '2026-11-27',
    area: 'GitHub',
    plugin: 'github',
    summary:
      'gh and git commands an agent runs read as what they did ("Opened pull request #12"), PR links preview on hover, and #123 / commit hashes link to GitHub.',
    tui: ["Nothing to set up: GitHub cards appear in the transcript; the window border shows the session's PR and its next step."],
    web: ['Hover a PR chip for a preview. The session PR bar shows checks, review and the next step.'],
    notes: ['A session that opens a PR is linked to it automatically, and settles itself when the PR merges.'],
  },
  {
    id: 'github-watch',
    title: 'Watch PRs, stacks and review guides',
    added: '2026-11-27',
    area: 'GitHub',
    plugin: 'github',
    command: 'github',
    summary: "Have the agent woken when its PR gets review comments or failing checks, see stacked PRs as layers, and get a guided tour of a PR's diff.",
    tui: [
      'Palette → "Pull request: watch it and wake the agent (toggle)" on a session with a linked PR.',
      'Palette → "GitHub", open a PR, then t for its review guide.',
    ],
    web: ['Click Watch in the session PR bar.', 'Open a PR in the GitHub view and use its Guide tab for the tour.'],
    notes: [
      'Watching never merges or replies for you, and stops on merge, close or after 10 comment-only wakes.',
      'Only the bottom layer of a stack offers Merge.',
    ],
  },
  {
    id: 'github-surface',
    title: 'GitHub: inbox, PRs, issues, CI',
    added: '2026-11-27',
    area: 'GitHub',
    plugin: 'github',
    command: 'github',
    summary:
      "Review requests, your PRs, issues, Actions runs with the failing step's log, releases and security alerts — with actions — without leaving the app.",
    tui: ['Palette → "GitHub". Tab between Overview, Inbox, PRs, Issues, Actions, Releases and Security.'],
    web: ['Palette → "GitHub".'],
    notes: ['Uses your gh login. Merge is refused unless the PR is mergeable and its checks pass.'],
  },
  {
    id: 'view-studio-themes',
    title: 'Icon themes, border themes and tab styles',
    added: '2026-11-27',
    area: 'Customize',
    plugin: 'view-studio',
    command: 'view-studio-new',
    summary: 'Oh My Posh and Nerd Font icon sets, Powerline presets, window border themes and more tab-strip styles (chrome, pills, boxed, Windows Terminal).',
    tui: ['v then n for a new view (or e to edit one) → Tabs / Panels sections.'],
    web: ['View menu → View Studio.'],
    notes: ['Custom views are shared between the TUI and the Web.'],
  },
  {
    id: 'activity-island',
    title: 'Actionable activity island',
    added: '2026-11-17',
    area: 'Workspace',
    plugin: 'dynamic-island',
    command: 'activity-island',
    summary: 'A compact island for running agents and things that need you, where you can approve, answer or open them in place.',
    tui: ['Palette → "Toggle activity island". Click a row to act on it.'],
    web: ['Palette → "Toggle activity island".'],
    notes: ['Dismissed insights stay dismissed across restarts.'],
  },
  {
    id: 'scratch-chats',
    title: 'Scratch chats',
    added: '2026-11-17',
    area: 'Workspace',
    command: 'new-scratch',
    summary: 'Start a chat that is not tied to a repository, for questions and quick experiments.',
    tui: ['Palette → "New scratch chat (no repository)".', '⇧Y hides or shows scratch sessions in the rail.'],
    web: ['The scratch-chat button beside New session in the sidebar.'],
  },
  {
    id: 'spaces-lift',
    title: 'Pinned, running and needs-you from every Space',
    added: '2026-11-17',
    area: 'Workspace',
    command: 'lift-spaces',
    summary: "Sessions that are pinned, running or waiting on you show at the top of every Space's rail, so nothing is hidden in another Space.",
    tui: ['Palette → "Show pinned/running/needs-you from all Spaces" to toggle it.'],
    web: [],
  },
  {
    id: 'schedules',
    title: 'Schedules: recurring prompts',
    added: '2026-11-16',
    area: 'Automation',
    plugin: 'schedules',
    command: 'schedules-open',
    summary: 'Run a prompt every hour, every weekday at 9, or on any cron schedule — in a session, a fresh one, or as a playbook run.',
    tui: ['In the composer: /schedule every 1h <prompt>  or  /schedule "0 9 * * 1-5" <prompt>.', 'Palette → "Schedules" to list, pause, run now or delete.'],
    web: ['Same /schedule command in the composer, or palette → "Schedules".'],
    notes: ['Only one process fires schedules, so a daemon and a TUI never double-run them.', 'From a script: brumby schedule list|add|rm|run|pause|resume.'],
  },
  {
    id: 'skill-picker',
    title: 'Skill picker',
    added: '2026-11-16',
    area: 'Composer',
    plugin: 'skill-picker',
    command: 'skill-picker',
    summary: 'Browse and search every skill (project, user, commands) with its SKILL.md beside it, and insert it in the syntax your provider understands.',
    tui: ['Type /skill (or /skill <search>), or ⌃K k.', 'Type to search; ↑/↓ to move; Enter inserts. Inserted skills show as chips you can remove.'],
    web: ['Skills button on the composer, or /skill.'],
    notes: ['Suggested skills come from words in your draft — no model is called.'],
  },
  {
    id: 'chief-of-staff',
    title: 'Chief of Staff',
    added: '2026-11-16',
    area: 'Agents',
    plugin: 'chief-of-staff',
    command: 'chief-of-staff-open',
    summary: 'One standing chat per repository that splits your requests into workstreams and delegates each to a teammate, following routing rules you set.',
    tui: ['/cos <request> in the composer.', 'Palette → "Chief of Staff" for the board, the latest report and the rules (Tab to edit them).'],
    web: ['/cos <request>, or palette → "Chief of Staff".'],
    notes: [
      'Routing rules live in .brumby/chief-of-staff.json; a rule naming a model the provider does not offer is shown as "NOT applied".',
      'Morning digest and stale-check schedules are declared but off until you enable them.',
    ],
  },
  {
    id: 'tips',
    title: 'Feature tips while an agent works',
    added: '2026-11-16',
    area: 'Composer',
    plugin: 'tips',
    summary: 'An occasional one-line hint under the composer about a feature you may not have tried.',
    tui: ['Shown automatically while a turn runs. Turn the Tips plugin off in Plugins if you do not want them.'],
    web: ['Same, under the Web composer.'],
  },
  {
    id: 'adaptive-ui',
    title: 'Adaptive UI cards',
    added: '2026-11-16',
    area: 'Customize',
    plugin: 'adaptive-ui',
    command: 'adaptive-ui',
    summary: 'Design a transcript card for a tool that only has a generic one — as data, in place — and let past sessions suggest which tools need one most.',
    tui: ['Palette → "Adaptive UI cards" to see the busiest tools without a card and design one.'],
    web: ['Palette → "Adaptive UI cards".'],
    notes: ["Cards can also ship in a mod's ui-recipes folder."],
  },
  {
    id: 'whats-new-history',
    title: "What's new in your repository",
    added: '2026-11-15',
    area: 'Review',
    plugin: 'whats-new',
    command: 'whats-new',
    summary: "The highlights of the current repository's git history, release by release (or day by day), with the files each change touched.",
    tui: ['Palette → "What\'s new: highlights of the git history". c copies an item as markdown, C everything.'],
    web: ['Palette → "What\'s new".'],
  },
  {
    id: 'plan-review',
    title: 'Plan Review',
    added: '2026-11-15',
    area: 'Review',
    plugin: 'plan-review',
    command: 'plan-review',
    summary: "Annotate an agent's plan line by line, ask for a revision, and approve it before anything is implemented.",
    tui: ['Palette → "Plan Review" on a session with a plan.'],
    web: ['"Review plan" in the session toolbar.'],
  },
  {
    id: 'proof',
    title: 'Proof: verification receipts',
    added: '2026-11-14',
    area: 'Review',
    plugin: 'proof',
    command: 'proof',
    summary: 'Run your checks (tests, typecheck, lint) and keep receipts tied to the exact code they checked, so "it passed" stays provable.',
    tui: ['Palette → "Proof — verify changes".'],
    web: ['Palette → "Proof".'],
  },
  {
    id: 'better-prompts',
    title: 'Better prompts',
    added: '2026-11-14',
    area: 'Composer',
    plugin: 'better',
    command: 'better',
    summary: 'Turn a rough draft into a deeper prompt — researched against the repository, with concrete methods and checks — and review it before sending.',
    tui: ['Write a draft, then ⌃K e (or palette → "Better prompt").'],
    web: ['The Better button on the composer.'],
  },
  {
    id: 'omni-bar',
    title: 'Omni bar',
    added: '2026-11-14',
    area: 'Workspace',
    plugin: 'omni-bar',
    command: 'omni-bar-actions',
    summary: 'A bar above the workspace with the project, session, what needs you, a turn clock, and shortcuts to files, terminal, search and new sessions.',
    tui: [
      'Click an item to use it; right-click the bar (or palette → "Customize omni bar") to choose what it shows.',
      'Customize also offers session Back/Forward arrows and an inline session search box (both off by default).',
    ],
    web: ['Same bar at the top of the Web app.'],
  },
  {
    id: 'plugin-manager',
    title: 'Turn features on or off',
    added: '2026-11-16',
    area: 'Customize',
    command: 'plugins',
    summary: 'Most of Brumby is now plugins, grouped by category. Search them, sort them and switch off anything you do not use.',
    tui: [
      'Palette (?) → "Plugins: turn features on or off".',
      'Type to search; the list is grouped into Agents, Code, Composer, Sessions, Interface and Themes.',
    ],
    web: ['Command palette (⌘K) → "Plugins".'],
    notes: ['A switched-off plugin costs nothing at startup: its code is not loaded.'],
  },
  {
    id: 'palette-keys',
    title: 'Command palette: mouse, and type any letter',
    added: '2026-11-16',
    area: 'Workspace',
    summary: 'The palette and the ⌃B / ⌃K key guides take the mouse (wheel, hover, click), and j and k are now ordinary letters in the search.',
    tui: ['? opens the palette. ⌃J / ⌃K or ↑ / ↓ move the selection; click an entry to run it.', '⌃B ? and ⌃K ? list every window and command chord.'],
    web: [],
  },
  {
    id: 'mods',
    title: 'Mods: your own plugins',
    added: '2026-11-13',
    area: 'Customize',
    plugin: 'mod-views',
    command: 'mod-views',
    summary:
      'Drop a plugin into your config folder to add themes, slash commands, views, widgets, tool cards — even a whole agent backend — without forking the app.',
    tui: [
      'Put a mod in ~/.config/brumby/plugins (or $BRUMBY_PLUGINS_DIR). It reloads without a restart.',
      'Palette → "Mod views" (⌃K x) opens views your mods provide.',
    ],
    web: ['Mods load on the Web too; their views open from the palette like built-ins.'],
    notes: [
      'Ask an agent to write one: the brumby-plugins skill covers the format.',
      "A mod's hooks can approve or deny tool calls under a permission policy you set.",
    ],
  },
  {
    id: 'web-parity',
    title: 'Desk, editor, checkpoints and more on the Web',
    added: '2026-11-14',
    area: 'Workspace',
    summary:
      'The desk, project editor (with search, rename and a language server), tab manager, subagents, checkpoints & review, file history and session insights now run on the Web as the same plugins as the terminal.',
    tui: [],
    web: ['Open them from the command palette (⌘K) by name, e.g. "Desk", "Checkpoints & review", "File history".'],
  },
  {
    id: 'sidebar-rail',
    title: 'A tidier session rail',
    added: '2026-11-13',
    area: 'Workspace',
    summary:
      'One rail with Sessions and Coordinator tabs, a NEEDS YOU group at the top, foldable project headers, and the sort and count moved into its border.',
    tui: [
      'a switches between the Sessions and Coordinator tabs.',
      'j/k land on group headers too: ← / → or Enter fold and open them, e folds the current folder.',
      'Click "↕ by project" in the rail\'s bottom border to change the sort.',
    ],
    web: ['Same Sessions / Coordinator tabs and NEEDS YOU / RUNNING / PINNED groups; right-click a session for its menu.'],
  },
  {
    id: 'custom-views',
    title: 'Compose your own transcript views',
    added: '2026-11-08',
    area: 'Customize',
    plugin: 'view-studio',
    command: 'view-studio-new',
    summary:
      'Build a view from any built-in one — layout, cards, tool grouping, markers, composer and tabs — and edit the built-ins themselves, with the transcript redrawing as you change it.',
    tui: ['v opens the view menu; n makes a new view, e edits the current one, c clones it.', 'In the studio, x resets an edited built-in to its defaults.'],
    web: ['View menu → View Studio.'],
    notes: ['Views are stored in tui.json and shared by the TUI and the Web.'],
  },
  {
    id: 'chrome-tabs',
    title: 'Browser-style session tabs',
    added: '2026-11-08',
    area: 'Workspace',
    plugin: 'tab-manager',
    command: 'tab-manager',
    summary: "The tab strip draws like a browser's, takes the mouse, and tabs can be pinned and reordered.",
    tui: ['Click a tab to switch, its × to close, drag to move.', '⌃K m opens the tab manager to pin and reorder.'],
    web: [],
  },
  {
    id: 'engineering-view',
    title: 'Engineering workspace',
    added: '2026-11-07',
    area: 'Review',
    command: 'engineering-view',
    summary:
      'A workspace for reviewing what agents did: sessions filtered by state, work briefs, evidence and catch-up, and an inspector with the Git diff beside the transcript.',
    tui: ['Palette → "Engineering view".', 'In the inspector, o opens a file and the prompt bar jumps between prompts.'],
    web: [],
  },
  {
    id: 'git-hunks',
    title: 'Accept, reject and resolve in the Git workspace',
    added: '2026-11-05',
    area: 'Review',
    plugin: 'git',
    command: 'git',
    summary:
      'Stage or discard each hunk straight from the diff, leave threaded line comments, and resolve merge conflicts one at a time with a continue/abort banner.',
    tui: ['⌃G opens Git. Select a hunk and accept (stage) or reject (discard) it; press ? in the panel for every key.'],
    web: ['Git view: accept or reject hunks from the diff, and resolve conflicts in the visual resolver.'],
  },
  {
    id: 'tool-output-colour',
    title: 'Syntax and terminal colours in tool output',
    added: '2026-11-05',
    area: 'Review',
    summary: 'File reads and search hits are syntax highlighted, and commands that print colour keep it, in both the terminal and the Web.',
    tui: ['Nothing to set up. o on a tool card shows its full output.'],
    web: ['Nothing to set up.'],
  },
  {
    id: 'oled-themes',
    title: 'OLED themes and rounded borders',
    added: '2026-11-07',
    area: 'Customize',
    plugin: 'theme-picker',
    command: 'theme',
    summary: 'Vivid OLED dark and light themes, and a toggle for rounded window borders.',
    tui: ["t opens the theme menu; Tab in it follows your terminal's light/dark setting."],
    web: ['Theme menu in the sidebar.'],
  },
  {
    id: 'windows-terminal',
    title: 'Shells on Windows',
    added: '2026-11-03',
    area: 'Workspace',
    summary: 'Terminal tabs and windows run on Windows through ConPTY, using PowerShell (or cmd) with the right quoting for each.',
    tui: ['Palette → "Shell and processes in a window", or ⌃K l for the Terminal panel.'],
    web: [],
    notes: ['Not yet checked on a real Windows machine.'],
  },
  {
    id: 'scripting',
    title: 'Script sessions and terminals from the CLI',
    added: '2026-11-03',
    area: 'Automation',
    summary:
      "Drive chats and the TUI's terminals from a shell script: list, read, prompt and wait for a session; send keys to a terminal and wait for the agent in it.",
    tui: [
      'brumby session list | read | prompt --wait | wait --until idle | interrupt',
      'brumby terminal list | read | send | run | wait (talks to the running TUI)',
    ],
    web: ['brumby session … works against a running brumby web daemon too.'],
    notes: ['Output is JSON, so it pipes into jq.'],
  },
  {
    id: 'user-keys',
    title: 'Your own ⌃K keys',
    added: '2026-11-03',
    area: 'Customize',
    summary: 'Rebind any ⌃K letter to a palette command, or bind one to run a command of your own in the Terminal view.',
    tui: [
      'Edit ~/.config/brumby/keys.json: "chords" maps a letter to a command id (null unbinds), "commands" runs argv as a process.',
      'Restart the TUI; problems are reported once at startup.',
    ],
    web: [],
  },
  {
    id: 'session-insights',
    title: 'Session insights',
    added: '2026-11-02',
    area: 'Review',
    plugin: 'session-insights',
    command: 'changed-files',
    summary: 'The files a session touched, a waterfall of tool timing per turn, and a faceted search across every indexed session.',
    tui: ['⌃K f files touched · ⌃K p tool timing · ⌃K h search the index (provider, date, errors, file).'],
    web: ['Command palette → "Files touched by this session", "Tool timing by turn" or "Search the session index".'],
  },
  {
    id: 'session-alerts',
    title: 'Desktop alerts when a session needs you',
    added: '2026-11-02',
    area: 'Workspace',
    plugin: 'session-alerts',
    command: 'session-alerts',
    summary: 'Get a desktop or in-app alert when a turn finishes or an agent asks for approval.',
    tui: ['Palette → "Session alerts" to choose desktop, in-app or off.'],
    web: ['Palette → "Session alerts".'],
    notes: ['Focus Mode holds alerts that can wait.'],
  },
  {
    id: 'daily-summary',
    title: 'Daily summary',
    added: '2026-10-19',
    area: 'Review',
    plugin: 'daily-summary',
    command: 'daily-summary',
    summary: 'What every agent did today, yesterday or this week, by repository — with commits, dirty trees, open PRs and what is waiting on you.',
    tui: ['⌃K s. t / y / w switch the range, c copies it as markdown, a drafts a status update in the composer.'],
    web: ['Palette → "Daily summary".'],
  },
  {
    id: 'ask-selection',
    title: 'Ask an agent about these lines',
    added: '2026-10-19',
    area: 'Composer',
    summary:
      'Select code in the editor or Git panel and send it to the composer with the file, line range and its history, asking why, how to fix it, or to explain.',
    tui: ['In the editor: select, then ⌃A and a menu key. In the Git panel: ? then one key.'],
    web: [],
  },
  {
    id: 'file-history',
    title: 'A file through every turn',
    added: '2026-10-19',
    area: 'Review',
    plugin: 'file-history',
    summary: "Scrub one file through the turns that changed it, see each step's diff, and undo a single hunk or restore the file to before a step.",
    tui: ['⌃A h in the editor, or h on a file in ⇧U. u undoes a hunk, R restores to before the step.'],
    web: ['File history in the command palette.'],
  },
  {
    id: 'window-layouts',
    title: 'Window layouts, tabs and floating windows',
    added: '2026-10-19',
    area: 'Workspace',
    command: 'window-layout',
    summary:
      'Arrange sessions and tools as a split, a main stack or a grid; drag sessions onto the window area, stack windows as tabs, float one, and save layouts by name.',
    tui: [
      '⌃B w (or ⊞ layout in a title) picks an arrangement; ⌃B space walks them.',
      'Drag a session from the rail onto an edge to put it beside, or onto a title row to make it a tab. ⌃B f floats the focused window.',
    ],
    web: [],
    notes: ['Any popover can become a window: ⌃⇧W or its ⧉ window button.'],
  },
  {
    id: 'processes',
    title: 'Dev servers and a real shell in the Terminal tab',
    added: '2026-10-19',
    area: 'Workspace',
    plugin: 'terminal',
    command: 'window-terminal',
    summary: 'Run long-lived processes from .brumby/processes.json (or your package.json scripts) and open a full interactive shell — vim and less included.',
    tui: ['⌃K l opens the Terminal tab; o opens a shell. ⌃] hands the keyboard back.', 'e on a process sends its latest stack trace to the composer.'],
    web: [],
  },
  {
    id: 'scrollback-view',
    title: 'SCROLLBACK view',
    added: '2026-10-10',
    area: 'Customize',
    summary: 'Read a transcript like terminal scrollback: no card cursor, j/k scroll by rows, and e expands or folds everything at once.',
    tui: ['v → SCROLLBACK. Click a folded tool row to open it.'],
    web: [],
  },
  {
    id: 'daemon',
    title: 'Teams that outlive the window',
    added: '2026-10-11',
    area: 'Agents',
    summary: 'Host your sessions and Coordinator teams in a background daemon, so closing the TUI detaches instead of stopping work.',
    tui: ['Start with brumby --daemon. brumby daemon status | start | stop manages it.'],
    web: ['The web app is the daemon: brumby web, then attach the TUI with --attach.'],
  },
]

export const FEATURE_AREAS: readonly FeatureArea[] = ['Agents', 'Review', 'Composer', 'Workspace', 'GitHub', 'Customize', 'Automation']

/** Newest first; a stable order within a day (the order written above). */
export function sortedFeatures(entries: readonly FeatureGuideEntry[] = FEATURE_GUIDE): FeatureGuideEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.added === b.entry.added ? a.index - b.index : a.entry.added < b.entry.added ? 1 : -1))
    .map(({ entry }) => entry)
}

/** Every word of the query must appear somewhere in the entry (title, summary, steps, notes, area). */
export function filterFeatures(entries: readonly FeatureGuideEntry[], query: string, area: FeatureArea | null = null): FeatureGuideEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((entry) => {
    if (area && entry.area !== area) return false
    if (words.length === 0) return true
    const haystack = [entry.title, entry.summary, entry.area, entry.plugin ?? '', ...entry.tui, ...entry.web, ...(entry.notes ?? [])].join(' ').toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

export function formatFeatureDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year!, (month ?? 1) - 1, day ?? 1).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

export type FeatureGuideRow =
  | { readonly type: 'date'; readonly key: string; readonly label: string }
  | { readonly type: 'feature'; readonly key: string; readonly entry: FeatureGuideEntry; readonly isNew: boolean }

/** A date heading, then its features. Features added after `newAfter` (ISO date) are marked new; null marks none. */
export function featureGuideRows(entries: readonly FeatureGuideEntry[], newAfter: string | null): FeatureGuideRow[] {
  const rows: FeatureGuideRow[] = []
  let day = ''
  for (const entry of entries) {
    if (entry.added !== day) {
      day = entry.added
      rows.push({ type: 'date', key: `d:${day}`, label: formatFeatureDate(day) })
    }
    rows.push({ type: 'feature', key: `f:${entry.id}`, entry, isNew: newAfter !== null && entry.added > newAfter })
  }
  return rows
}

/** The newest date in the guide. */
export function latestFeatureDate(entries: readonly FeatureGuideEntry[] = FEATURE_GUIDE): string {
  return entries.reduce((latest, entry) => (entry.added > latest ? entry.added : latest), '')
}

/** Features added after this date are "new": the week ending at the newest entry. Null for an empty guide. */
export function featureNewAfter(entries: readonly FeatureGuideEntry[] = FEATURE_GUIDE): string | null {
  const latest = latestFeatureDate(entries)
  if (!latest) return null
  const [y, m, d] = latest.split('-').map(Number)
  return new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) - 7)).toISOString().slice(0, 10)
}

export function featureMarkdown(entry: FeatureGuideEntry): string {
  const lines = [`## ${entry.title}`, `_${entry.area} · ${formatFeatureDate(entry.added)}_`, '', entry.summary, '']
  if (entry.tui.length) lines.push('**Terminal**', ...entry.tui.map((step) => `- ${step}`), '')
  if (entry.web.length) lines.push('**Web**', ...entry.web.map((step) => `- ${step}`), '')
  if (entry.notes?.length) lines.push('**Good to know**', ...entry.notes.map((note) => `- ${note}`), '')
  return lines.join('\n')
}

export function featureGuideMarkdown(entries: readonly FeatureGuideEntry[] = sortedFeatures()): string {
  return [`# What's new in Brumby`, '', ...entries.map(featureMarkdown)].join('\n')
}

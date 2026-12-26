# Omni bar

A bundled Web and OpenTUI plugin that adds one row above the reader or workspace.

- Click the repository for Git status, activity to focus the transcript, attention
  counts for the inbox, or **Commands…** for the command palette.
- The attention count jumps to the session that has waited longest, skipping the one on screen
  (a session's place is set when the bar first sees it ask). With none waiting it opens the inbox;
  with several, **▾** (`omni-bar-waiting`) lists them.
- **Linked pull request** shows `stripPrEntry` and the `resolvePrNextAction` step; clicking does it.
  It is watched (which runs `gh`) only while the item is on and the bar is at least 70 wide.
- **Usage** shows context, then cost (140 wide, or when there is no context reading), then the tightest plan limit (140 wide, or from
  75%). A reading with no data is left out. The Web's context and cost come from
  `lib/plugins/shellUsage.ts`, published by the message view.
- **Other plugins and mods add items** through `barItems` in their manifest (see the plugin skill's
  `extension-points.md`). They arrive in the shell overview, so Omni bar imports no other plugin.
  Focus Mode's countdown and Schedules' next run ship this way, both off until switched on,
  since their corner widgets show the same thing.
- **Stop** shows while the selected session's turn is running. The first click arms it for three
  seconds and the second stops the turn; choosing it in the actions menu stops at once. The turn the
  composer on screen owns is cancelled through that composer, so queued text comes back.
- **▾** beside the repository (**Git actions**) opens Git status, copies the branch name, opens turn
  checkpoints, pull requests or GitHub, and can put a commit request in the composer (never sent).
- **Pin a command** puts any plugin or mod command that opens a view on the bar. A pin takes room
  ahead of the shortcuts, is hidden while its command is unavailable, and is removed in the picker or
  with `x` (Web: ×) in Customize.
- The search box takes `>` for commands, `@` for project files and `#` for indexed session history
  (two characters or more). Files open where the app opens files; on the Web that is your IDE if
  Open in IDE is on, else the Files preview.
- **This Space has its own layout** (Customize, `s` in the terminal) copies the shared layout for the
  active Space; unticking it returns to the shared one.
- Open **Omni bar actions** in the command palette for keyboard access to all
  available actions. Use arrows or j/k, Enter to open, and Escape to close.
- Disable **Omni bar** in Plugins to return the row to the workspace. Fullscreen
  presentation hides it automatically.
- Narrow terminals omit activity and then repository context. Attention and
  commands remain available.

Git summaries refresh every five seconds through the shell's shared cache. Late
results from a previous directory are ignored. Elapsed time is shown only when
the host knows the selected running turn's start time; its clock updates inside
the widget rather than the transcript root.

Verification:

```sh
bun run tui/opentui/omniBarSmoke.tsx
STICKY_HEADER_SMOKE_ONLY=1 bun run tui/opentui/scrollbackTranscriptSmoke.tsx
```

Wide terminals also offer **+ New**, **Files**, **Terminal**, and **Search**.
These open the ordinary new-session dialog, project browser, processes panel,
and session history search. Plugin shortcuts disappear when their owning plugin
is disabled; the actions menu provides keyboard access at smaller widths.
The activity segment includes the selected provider and session title. Git
context distinguishes a clean worktree and reports stashes when present.

Further shortcuts — **Editor**, **PRs**, **GitHub**, **Checkpoints** and **Analytics** — are
declared once in `OMNI_COMMAND_SHORTCUTS` (`model.ts`), which also feeds the actions menu. So are
**Schedules**, **2nd opinion**, **Summary**, **Chief**, **Teammates** (terminal only), **Skills** and **Focus**.
Each appears only while its plugin is enabled and the width leaves room, in that order.

Two opt-in items copy an editor's command centre, and lead the bar when enabled:
**Back and forward** (← →) steps through recently opened sessions — one history for the whole
app, across workspaces, projects and providers. In the TUI a step returns to the workspace the
session was seen in (or opens it here if that workspace is gone). A selection counts once it has
held for 700ms. The **inline session search box** filters sessions by title, project or provider.
The Web's box is the input itself; the TUI drops its field and results over the top row. Both are
also in the actions menu, and *Search sessions by title* is a command. History lasts until the
app closes and is recorded while the bar is shown.

**View Studio → Plugins → Omni Bar**, the command palette, and the actions menu open
**Customize omni bar**. The editor saves layout changes as you make them, independently
of the transcript view draft. It lists every item with a
checkbox and an order: Space toggles, ⇧↑/⇧↓ move (the Web has checkboxes and ↑/↓
buttons), `r` resets. Opt-in items (Editor, PRs, GitHub, Checkpoints, Analytics) start off.
**Background fill** uses the same theme options as the Studio's other fill controls.
In OpenTUI, **Icon set separators** switches between shaped segments and one
continuous fill while keeping the chosen icons. **Bottom border** adds a rule
under the bar. Appearance settings follow the shared or current Space layout.
Enable **Spaces and workspaces** to show the active Space and workspace in the
bar. Select it to search and switch Spaces. **Manage Spaces** in the switcher
opens the full manager. In View Studio, **Tabs → Show workspace switcher**
controls the standalone workspace tab row independently of the Omni bar.
The layout is per renderer — the TUI in `.agent-viewer-data/omni-bar.json`, the Web in
localStorage — and unknown or newly added items are reconciled on read (`normalizeLayout`).
**Commands…** cannot be disabled or moved: it is the way back to everything else.

The Omni Bar declares its View Studio entry using `viewStudio: { label, description }`
on the settings command in its manifest. Other bundled plugins can use the same
contribution on an application command that opens an overlay without session or
repository requirements. Each Studio lists the enabled contributions for its renderer.

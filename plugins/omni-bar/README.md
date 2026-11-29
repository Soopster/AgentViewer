# Omni bar

A bundled Web and OpenTUI plugin that adds one row above the reader or workspace.

- Click the repository for Git status, activity to focus the transcript, attention
  counts for the inbox, or **Commands…** for the command palette.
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
declared once in `OMNI_COMMAND_SHORTCUTS` (`model.ts`), which also feeds the actions menu.
Each appears only while its plugin is enabled and the width leaves room, in that order.

Two opt-in items copy an editor's command centre, and lead the bar when enabled:
**Back and forward** (← →) steps through recently opened sessions — one history for the whole
app, across workspaces, projects and providers. In the TUI a step returns to the workspace the
session was seen in (or opens it here if that workspace is gone). A selection counts once it has
held for 700ms. The **inline session search box** filters sessions by title, project or provider.
The Web's box is the input itself; the TUI drops its field and results over the top row. Both are
also in the actions menu, and *Search sessions by title* is a command. History lasts until the
app closes and is recorded while the bar is shown.

**Customize omni bar** (command palette, or the actions menu) lists every item with a
checkbox and an order: Space toggles, ⇧↑/⇧↓ move (the Web has checkboxes and ↑/↓
buttons), `r` resets. Opt-in items (Editor, PRs, GitHub, Checkpoints, Analytics) start off.
Enable **Spaces and workspaces** to show the active Space and workspace in the
bar. Select it to search and switch Spaces. **Manage Spaces** in the switcher
opens the full manager. In View Studio, **Tabs → Show workspace switcher**
controls the standalone workspace tab row independently of the Omni bar.
The layout is per renderer — the TUI in `.agent-viewer-data/omni-bar.json`, the Web in
localStorage — and unknown or newly added items are reconciled on read (`normalizeLayout`).
**Commands…** cannot be disabled or moved: it is the way back to everything else.

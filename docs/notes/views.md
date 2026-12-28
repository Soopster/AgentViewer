# Transcript views and the composer strip

## Views are specs, and users compose their own

A transcript view is a `ViewSpec` (`tui/viewSpec.ts`): about 30 fields (flow, cursor, reader header,
composer placement, card filter, tool grouping, agent cards, folding, turn boundaries, markers, prompt
band, prompt rule, thinking style, tool rows, prompt timestamps, prose width) plus optional pins of global
settings (density, width, tool calls, diff layout, lightweight, sticky prompt). The built-ins are one ordered table (`BUILTIN_VIEWS` in `tui/viewSpec.ts`: id, label, menu description, spec) from which the menu order, labels, validation and base list are derived (`scripts/surfaceMetadataSmoke.ts`); surface titles, launcher letters, summaries and multi-window/full-screen kinds likewise come from each plugin's surface metadata (`windowTitle`, `shortcut`, `summary`, `multiWindow`, `fullScreen`), and the Coordinator-teammate provider set from `coordinatorTeammate` in provider manifests. The presets are
of it (`BUILTIN_VIEW_SPECS`). The reader, the card and the composer read fields; they never compare view ids.
Before this, five hand-kept lists of view ids already disagreed (TRANSCRIPT was missing from agent-card
presentation, and that difference is preserved as `agentCards: 'none'`).

- **A custom view is a base plus a diff** (`{ id, name, base, overrides }`, `customViews`/`customViewId` in
  tui.json). Only the changed fields are stored, so improving a preset carries its custom views along.
  Stored views are validated field by field against `VIEW_SPEC_FIELDS` (`normalizeCustomViews`), so an
  unknown field or value is dropped.
- **While a custom view or the studio's draft shows, `transcriptView` holds its base.** Code that keys on
  the built-in id (ENGINEERING's frame and state scope, labels) keeps working, and the spec drives
  everything drawn. ENGINEERING cannot be a base.
- **The card gets one `viewStyle` object per spec** (`viewCardStyle`, WeakMap-cached). Cards are memoized
  on `Object.is` per prop, so a fresh object per render would re-render every card.
- **The View Studio** (`app/overlays/ViewStudioOverlay.tsx`; `v` then `n` or `e`, or the palette) is a
  panel, not a modal. The transcript behind it draws with the draft. A specimen built from real
  `TranscriptCard`s shows the style fields on a fixed sample. It owns every key while open (the branch
  sits at the top of the root key handler). Esc with changes asks first, and delete takes two presses.
- **Built-ins can be edited in place and reset** (`e` on a built-in in the `v` menu). Edits are stored as the
  same kind of diff, under `builtinViewEdits` in tui.json, and an edited built-in is marked `•` in the menu.
  In the studio, `x` resets it to its defaults instead of deleting it. A custom view starts from the built-in
  as it ships (`resolveViewSpec`), so editing STREAM does not change views built on STREAM. `c` clones any
  view into a new one.
- **Panels fields reach past the transcript.** Pins (session rail, session tabs, tab layout, focus mode,
  borders, fleet strip, side-panel placement) hold while the view is shown. The "on entering" fields
  (which rail tab opens, task panel, side-panel surface) are applied by an effect keyed on the active view,
  and the draft triggers it too. The side-panel choices come from the plugin catalog, which `tui/viewSpec.ts`
  must not import (lib/tuiState.ts reads it), so App registers them (`registerViewSidePanelSurfaces`).
  A stored surface is validated only as a slug and is checked when it is applied.
- **Tabs fields restyle the session tab strip** (`tabStyle` chrome/underline/pills/boxed/minimal, width
  fill/fit/compact/wide, close buttons, numbers, icons, separators, title source). Labels are built in
  `runTabOptions`. The styles are drawn by `SessionTabConnection`'s post-process pass, and `tabStripSmoke`
  pins each one. Tabs stay uniform width (tab-select requires it), so "fit" means the width of the longest
  title, not a width per tab. View Studio groups per-view overrides with the settings they affect,
  including density in Layout, sticky prompts in Scroll and diff layout in Diffs.
- **No built-in behaviour is keyed on a view id any more, except ENGINEERING's workspace frame and state
  scope.** ENGINEERING's prompt navigation bar (`promptNavigation`, which replaces the floating sticky
  prompt) and its clickable scroll markers (`scrollMarkerJump`) are fields. AGENTS' rail `e` follows
  `toolGrouping: 'agents'`. Markers are separate `promptMarker`/`replyMarker` glyphs. A view saved with the
  old combined `markers` field is migrated when it is read. `viewSpecParitySmoke`'s CONTINUE capture can
  catch a half-expanded frame when run four at a time; re-run that view alone before trusting a difference.
- **The composer and the scrollbar are view fields too.** Composer: placement, live reasoning, live reply
  text, dock title, turn-status style (▌ rail or ● dot), dock border, dock height (grow, compact, tall) and
  dock width (full, or the reader column). Scrollbar: with markers, plain, or hidden. Pass the scrollbar
  `visible: false` only to hide it. Passing `true` forces the bar on where it would otherwise auto-hide, and
  shifts every view by a column, which the parity smoke caught.
- A pinned global setting is not changed by its own toggle (`d`, `X`, …) while that view is active; the
  toggle changes the global value underneath.
- `viewSpecParitySmoke.tsx` paints all 13 built-ins cell for cell against goldens recorded on the commit
  before a change. It is a refactor tool, not a chain smoke. `viewStudioSmoke.tsx` covers the round trip
  (boot restore, live edit, save, discard confirm, two-press delete, the mouse).

## Phone: the iOS app's look, made only of settings

`PHONE` in `tui/viewSpec.ts` starts from `QUIET` and follows the user's own theme. What it needed beyond existing fields became
settings any view can use, so a custom view can rebuild it. `mobile/src/api/look.ts` leaves the id out of its list, because the app has its own.

- **`foldSteps`** counts edits and other finished tools in the one-line summary. A sub-agent, question, plan or to-do list keeps its row
  (`isFoldableStep` on the web, `compactActivityKind(…, everyStep)` in the terminal). Files are counted once however often they were edited.
- **`codeBlocks: 'card'`** and **`tableLayout`** go through `renderBlock` in the terminal (`tui/opentui/markdownPanels.ts`) and separate
  components for replies over 16KB (`StructuredMarkdown.tsx`). With both at their defaults there is no hook at all. The hook runs on every
  streamed change: it must return the panel already shown. Rebuilding a stacked table each time cost five times a grid's CPU; keeping
  finished rows costs the same as a grid.
- On the web a stacked table is the same `<table>` restyled (`TranscriptTable.tsx`), so copying and searching are unchanged. `auto` decides by
  `tableFits` (`lib/tableLayout.ts`) in both apps, measured before paint.
- A web code card takes the **code theme's** background, not the page's: dark code colours on a light page's panel were unreadable.
- It pins a centred 100-column measure: at the user's own full width a 290-column terminal ran prose edge to edge. In a centred stream view
  tool rows and images take the prose's column (`centredColumn` in `TranscriptCard.tsx`); before, they used the wider transcript measure and
  started far to the left. An opened diff keeps the full width.
- **Expand-all (`e`) and clicked folds belong to the view they were made in** (`expansionView` in the saved window position). They used to carry
  over, so a view that folds every step opened with every run already expanded.
- **`singleRowComposer`** (web) applies while the draft is one line of at most 60 characters; the terminal's compact dock already rests small.
- `noticeMarkers` now works in card views too, so a background notice is not drawn as a prompt bubble.
- Clearing the web message box leaves a bare `<br>`, which read as a line and hid the placeholder; `ContextComposer` removes it.

- With `foldSteps` on the web a lone step folds too, and one still running is a single line (`isPlainStep`), not its whole script.
- A centred compact composer gives up the width of an open side rail (`--brumby-rail-width`), so it stays under the transcript's column.
  The Tasks rail opens by itself only in windows wider than 820px; below that it covered the transcript.

Checks: `markdownPanelsSmoke.tsx` and `phoneViewSmoke.tsx` (in `tui:surfaces:smoke`; `PHONE_VIEW_FRAME=<file>` writes the frame as HTML), and
`WEB_PHONE_SMOKE=1 node scripts/webQuietSmoke.mjs` against a running server. `scrollbackTranscriptSmoke` finds Stream by counting menu rows, so a new
built-in between them changes its count.

## The web and the TUI share views and sidebar rules

- **The phone app reads the same views** (`mobile/src/api/look.ts`; see `mobile.md`). A new `ViewSpec` field needs nothing there unless a phone should draw it.

- **Views:** the web reads and writes the same `customViews`/`builtinViewEdits` in tui.json through
  `GET/PUT /api/views`, so a view composed in either surface is listed in both. Which view is shown stays
  per surface: the TUI's is in tui.json, the web's in localStorage (`brumby:transcriptView`). The web
  View Studio (`components/message-view/WebViewStudio.tsx`, from the View menu) edits the same records
  and sections. `WEB_VIEW_FIELDS` / `webSettingsFromSpec` (tui/viewSpec.ts) say which fields the web
  draws and how they map onto its own settings (view mode, density, width, sticky prompt, diff style,
  filter chips, sidebar, right panel). Other fields are labelled "terminal" and still saved.
- **Web styling** (`components/message-view/webViewStyle.ts`, `app/view-style.css`): only fields a view
  changes **from its base** are published, as `data-view-*` attributes and through `useWebViewStyle`, so a
  built-in view keeps the web's own look. A field the web draws must be in both `WEB_STYLE_FIELDS` and
  `WEB_VIEW_FIELDS`; `scripts/webViewStyleSmoke.ts` pins that and every CSS selector's field and value.
- **The composer strip's rules are shared** (`lib/composerStrip.ts`: TUI dock, Studio preview and web).
  A `strip*` field never hides a permission-mode warning or a meter that needs attention.
- **Strip readings** (`lib/sessionStripStats.ts`: tokens, cache hits, lines, active time, plan limits, pull
  request) are off by default except the closest limit, are computed or fetched only while a view shows them,
  and are left out when there is no data. Plan windows are read only through a warm Claude session. Transcript
  readings cover the messages the client has loaded. `stripRows: 'two'` adds one row to the composer's height.
- **Sidebar:** the filtering rules (scratch, settled, activity) live in `lib/sessionSidebarModel.ts`.
  Sort, scratch hiding and settled visibility are one tui.json store
  (`GET/PATCH /api/sidebar-preferences`). The web polls `/api/sessions/running` for the same
  running/needs-input states the TUI uses. **Pins are the session inbox's** (`inbox.pinnedAt`, the web's ★).
  The TUI's old per-workspace pins still count until unpinned and new ones are never written there.
  Both rails call the scopes "This project / All projects".
- **The TUI rail has the web rail's extras**: a tag filter (`popularSessionTags`), snooze and the
  pull request's open/unlink in the session menu (`z` marks a snoozed row), and "Include worktrees" in the
  scope menu (on by default, as on the web). The worktree paths come from `git worktree list`, read only
  while the rail is scoped to the project (`readTuiWorktreePaths`). Date buckets are Today / Yesterday /
  This week / Last week / This month / Older in both rails (`sidebarDateBucket`). With only three buckets, a project
  whose recent sessions were pinned out had one "Older" bucket and drew no headers. Outside comfortable
  density a date header has no blank row above it.
- **The web rail has the TUI rail's shape.** Sessions / Coordinator tabs (the Coordinator tab lists runs
  and loads a run's agents when it is opened). NEEDS YOU, RUNNING and PINNED lead the list, and `COORD-*`
  projects fold into a COORDINATOR RUNS group that starts collapsed (`liftSidebarActivity`,
  `isCoordinatorRunProject`). Today / Yesterday / Older sub-groups appear inside a project
  (`splitSidebarDates`). With `railStyle: 'explorer'` both draw one tree:
  folders and date folders on indent guides, names coloured by live state, and live sessions left in place when rail sections are on. There are compact one-row entries and a right-click session menu whose resume
  command comes from `getContinueInCliCommand`, as the TUI's does. Inbox changes are optimistic through
  one store (`components/session-list/useSessionInbox.ts`) shared by the ★ ✓ z buttons, the menu and the
  lifted groups. An override is dropped only when the list delivers a newer inbox, so a row that remounts
  into PINNED keeps it.

## Plugin strip items: readings in the composer strip

A plugin adds a reading to the composer's status strip with `stripItems[]` in its manifest and a
`plugins/<id>/stripItems.ts` source (`lib/plugins/stripItems.ts`, `stripItemLoaders.ts`,
`useStripItems.ts`). It reuses the bar item machinery: `createBarItemRegistry(loaders, manifests,
'stripItems')`, `watchBundled`, and `decodeBarItemReading`, so a source is the same
`(context, emit) => stop` and one module serves both renderers.

- **The strip shapes it; the plugin does not.** A reading becomes a segment with part
  `plugin:<plugin>.<id>`, so `shapeStripSegments` applies separators, colour and the `stripPlugins`
  switch like any built-in, and `group: 'stats'` moves it to the second row (`statRow`, read by
  `isStripStat`). `ComposerStripPart` is widened with that template type; do not enumerate plugin ids in it.
- **Clickable is opt in, and a popover wins over a command.** A reading carrying a `popover`
  (`decodePopover`: at most 40 rows, single-line text, known tones, control and bidi characters
  stripped) is a button that opens it; otherwise the item's `command` runs; otherwise it is text.
  The TUI draws the popover with `ContextMenu` (`value`/`tone`/`heading`/`inert` rows, so Esc, the
  backdrop and clamping above the strip come with it) and the web with `StripText` in `ComposerStrip.tsx`.
  Popover text is untrusted: it is decoded, never rendered as markup.
- **The root subscribes, and only to changed readings.** `useStripItems` compares text, tone and popover
  (`sameReading`) before storing, so a source that re-emits every tick does not re-render the TUI root. Do not
  put a per-second value in a strip reading; a minute or a state change is the finest cadence that is cheap.
- **A source emits `null` to hide, and a failing source shows nothing.** Disabling the plugin evicts the module
  and the strip drops its entries. Location items are last in the row, so the border cuts them off first.
- Not done: mods cannot declare strip items (no `localManifest` field, no poller), and the web draws plugin
  items in the settings group whatever `group` says.

`plugins/composer-strip` is the first plugin made only of readings: sessions running or waiting (from `modAppStore`, so both renderers get it without a service) and the next schedule run (from the `schedules` service), each with a popover; `model.ts` holds what they say and `scripts/composerStripPluginSmoke.ts` pins it. There is no settings panel yet: per-item visibility is not stored anywhere, so a user turns readings off by view (`stripPlugins`) or by disabling the plugin.

`scripts/stripItemsSmoke.ts` (registry, shaping, hidden by `stripPlugins`, popover bounds) and
`tui/opentui/composerStripItemsSmoke.tsx` (real App: Focus Mode's countdown in the strip row, click opens the
popover, Esc closes it, disabling the plugin removes it).

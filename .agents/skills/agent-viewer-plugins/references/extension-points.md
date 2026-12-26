# Registries and data contributions

These are the contribution points that replaced hand-kept tables in the host.
Each one is data in a manifest, or a registration that returns an unregister
function; a later registration for a key wins and unregistering restores the
previous one. Keep a registration's lifetime tied to the plugin being enabled.

## Data in the manifest (mods may use all of these; no server module needed)

A mod that declares only `themes`, `transcriptViews` and/or `blocks` has nothing
to run, so `plugin.json` needs no `server.mjs` (`localManifestNeedsServer`).

| Field | What it is | Where it is applied |
|---|---|---|
| `themes[]` | `{ id, label, category, icon?, css?, rules?, tui? }` | `lib/plugins/themeContributions.ts` (Web), `tui/opentui/shell/pluginThemes.ts` (TUI) |
| `transcriptViews[]` | `{ id, name, base, overrides }` | `tui/opentui/shell/pluginTranscriptViews.ts` → `tui/viewSpec.ts` |
| `blocks[]` | `{ kind, pattern, flags?, title, lines?, tone? }` | `lib/plugins/blockContributions*.ts` → `lib/blockRegistry.ts` |
| `group` | plugin-manager heading | `lib/plugins/managerCategories.ts` |
| `mentions[]` | `{ id, items: [{ name, detail?, insert? }] }` — things offered in the composer's `@` menu (≤ 200 items; inserts `@<insert> ` as plain text, no attachment) | `lib/plugins/mentionProviders.ts` ← `mentionContributions.ts` (TUI) |
| `hints[]` | `{ context: rail \| transcript \| composer, key, label, order? }` — a key hint in the terminal status bar | `lib/plugins/footerHints.ts` → `tui/opentui/app/derived/footer.ts` |

- **Themes**: see the `agent-viewer-themes` skill. `css` is bare declarations
  (a mod's is refused if it has `{ } < > @`, backslashes or `url(`); `rules` is
  bundled-only; ids from a mod are prefixed `<mod>-`. Menus sort by label.
- **Transcript views**: `base` must be a built-in view other than `engineering`;
  ids appear as `<plugin>.<id>`; unknown fields and values are dropped.
- **Blocks**: `pattern` is at most 200 characters, flags only `i m s u`, no
  nested quantifiers, text over 200,000 characters is skipped, at most 50
  matches per text. The card (`title`, `lines`, `tone`) is the same data a tool
  card uses, so every renderer draws it. Parsers are registered where threading
  runs: the Web page and TUI process through `installPluginBlocks()`
  (`blockContributionsHost.ts`, uses the catalog) and the TUI transcript worker
  through `installLocalPluginBlocks()` (mods only; the worker holds no catalog,
  so a bundled plugin's blocks need a bundled-code registration there).
  Threaded-transcript caches are not invalidated when a parser changes; a
  parser change takes effect for transcripts read afterwards.

- **Hints** advertise a key the plugin already handles (a `tuiKey`, a ⌃K chord, a
  surface's own keys); they bind nothing. They sit after the host's groups, so a
  narrow bar drops them first. Key at most 8 characters, label at most 24.
  Terminal only: the Web has no status bar.
- **Session menu**: every session-scoped command is offered in the terminal's
  session context menu; a repository-scoped command joins it with
  `sessionMenu: true` (shown when the session has a folder).

- **Mentions** are matched by substring on name or detail, eight results per
  provider at most; an `insert` has spaces turned into dashes. Bundled code can
  call `registerMentionProvider({ id, search(query) })` (sync or async; a throw
  or rejection contributes nothing). Terminal composer only; the Web composer's
  `@` menu is not extensible yet.
- **Keys**: `tuiKey` + `tuiKeyContext` (`navigation`, `rail`, `transcript`,
  `composer`; unset = everywhere). A `composer` key must be a ⌃ chord. Mods bind
  keys through `tuiChord` only: a mod's bare key would shadow the host's own
  letters, which are not table-driven yet.
- **Web session menu**: the rail's right-click menu lists session-scoped commands
  that have a `webToolbarLabel`; it opens the session, then dispatches through
  `dispatchPluginCommandWhenShown`. Repository commands are not listed there.

## Bar items (a segment in the Omni bar)

`barItems[]` is `{ id, label, glyph?, enabled?, command?, refreshMs? }`. The bar's
id is `<plugin>:<id>`; users switch it on and order it in **Customize omni bar**.
Items need room (70 columns). They take room before shortcuts, after the pull
request and usage readings; one that does not fit is left out. A
reading is one line of at most 40 characters with a tone (`dim | good | warn | bad`).

- **Mod**: add the entry to `plugin.json` (shown unless `enabled: false`; `command`
  is one of the mod's own command ids) and export `widgets.<id>` from the server
  module, returning `{ text, tone? }` (`tone`: `info | success | warning | error`)
  or `null` to hide it. It needs the server module and shares the widget poller.
  Ids must not repeat a widget's.
- **Bundled plugin**: add the entry to the manifest (hidden unless `enabled: true`;
  `command` is the full command id), export a `PluginBarItemModule` from
  `plugins/<id>/barItems.ts`, and add one line to `lib/plugins/barItemLoaders.ts`.
  A source is `(context, emit) => stop`; it runs only while shown, serves both
  renderers, and gets `cwd`, `sessionKey` and the `schedules` / `focus-mode`
  services. A new service goes in `BarItemContext` and both hosts.

## Strip items (a reading in the composer's status strip)

`stripItems[]` is `{ id, label, glyph?, group?, order?, command? }` (bundled
plugins only; mods cannot declare them yet). `group` is `settings` (beside the
model, the default), `location` (beside the folder and branch) or `stats` (the
second row of a two-row strip); `order` sorts within a group (lower first, 100).
The strip's part id is `plugin:<plugin>.<id>`, so the view's **Strip plugin items**
switch (`stripPlugins`, on by default) hides them all, and disabling the plugin
removes them. Where the row is short the border cuts off what does not fit, so
location items go first.

- **Source**: export a `PluginBarItemModule` from `plugins/<id>/stripItems.ts`
  (same shape and lifecycle as a bar item: `(context, emit) => stop`, one source
  for both renderers, runs only while the plugin is on) and add one line to
  `lib/plugins/stripItemLoaders.ts`. Emit `{ text, tone? }` or `null` to hide it.
  Equal readings are dropped before they reach the strip, so re-emitting on a
  timer is free.
- **Clickable, opt in**: set `command` (the full command id; it may open a surface
  with `opens`) and a click runs it. Or emit a `popover`:
  `{ title?, rows: [{ label?, value?, tone?, heading? }], footer? }` (at most 40
  rows, 120 characters a line, single-line text, tones `dim | good | warn | bad`;
  `decodePopover` cleans it). A reading with a popover is a button that opens it
  above the strip (Esc or an outside click closes it); it wins over `command`.
  A reading with neither is plain text. Rows are read-only.
- **Not shaped by the plugin**: separators, colour overrides and ordering come
  from the view, like built-in segments. Do not draw your own chrome.

## Registrations (bundled code)

| Registry | Register | Notes |
|---|---|---|
| Web tool cards | `registerToolCard(names \| predicate, Component)` from `components/shell/sdk` (`components/message-view/toolCardRegistry.ts`) | exact names outrank predicates; the host's native cards register the same way; cards already on screen update on their next render |
| Terminal tool formatters | `registerTuiToolFormatter(names, { preview?, expanded? })` (`tui/format/registry.ts`) | return `{ text, tone }` lines; `null` (or a throw) defers to the next, then to the built-in formatting; the OpenTUI worker is a separate isolate, so register where `tui/format.ts` runs |
| HTML export | `registerExportToolCard(names, render)`, `registerExportBlock(types, render)` (`lib/exportRegistry.ts`) | `render` returns HTML; escape everything |
| Block parsers | `registerBlockParser({ id, find(text) })` (`lib/blockRegistry.ts`) | `find` must be pure and cheap: it runs on every text block of every transcript read; bad regions are discarded |

## Metadata the host reads instead of listing

- **Surfaces** (`PluginSurfaceSpec`): `windowTitle` (glyph + short name for tabs,
  windows and the launcher; defaults to `title`), `shortcut` (launcher letter),
  `summary` (launcher card line), `multiWindow` (several windows at once),
  `fullScreen` (also a full-screen popover). Pinned by
  `scripts/surfaceMetadataSmoke.ts`.
- **Providers** (`ProviderManifest`): `coordinatorTeammate: true` lets a provider
  be staffed as a Coordinator teammate and named in rules and playbooks
  (`COORDINATOR_PROVIDER_IDS`, `isCoordinatorProvider`). `LEGACY_SESSION_PROVIDER`
  is the one place the "session with no provider is Claude's" assumption lives.

## Verify

`bun run scripts/themeRegistrySmoke.ts`, `scripts/stripItemsSmoke.ts` (strip items),
`tui/opentui/composerStripItemsSmoke.tsx`, `surfaceMetadataSmoke.ts`,
`toolCardRegistrySmoke.ts`, `blockRegistrySmoke.ts`; for a mod,
`agent-viewer mods check <path> --json`. Smokes prove the registries and the
data paths; look at the real Web and terminal transcripts before claiming a card
or block looks right.

## Host overlays that are plugins (terminal)

The theme menu (`theme-picker`), the View Studio (`view-studio`) and the worktree
task prompts (`worktree-tasks`) are capture-key overlay surfaces, not root
components. The pattern for moving a host modal out, which these three followed:

- The host keeps what must stay shared: whether the overlay is open, the state the
  rest of the app draws with (the View Studio's draft, the theme being previewed),
  and the work that touches the app (git, persistence). It exposes them as a
  service (`themes`, `view-studio`, `worktree-tasks` in `tui/opentui/shell/pluginTypes.ts`)
  and renders `<PluginSurfaceHost surfaceId=… onKeyHandlerReady=…>` while it is open.
- The plugin owns the UI state (search text, group, selected section) and its keys.
  Its key handler returns `true` only for keys it uses, so typing reaches a focused
  `<input>`; the host consumes the event only then (`handled(...)`).
- A service that varies with state is rebuilt in the `pluginServices` memo in
  `tui/opentui/app/workspace/services.tsx`: add what it reads to that memo's dependency list.
- Shared building blocks reach the plugin through `tui/opentui/shell/sdk*.ts`
  (`sdkThemes.ts`, `sdkViews.ts`), never by importing the root.
- Smokes: `themePickerSmoke.tsx`, `viewStudioSmoke.tsx`, `worktreeDialogsSmoke.tsx`.

The palette's own commands are registrations too (`tui/opentui/app/actions/hostCommands.ts`,
groups in `actions/palette/*`): a later `registerHostCommand([id], handler)` takes over or
wraps a built-in action.

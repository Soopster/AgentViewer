# Terminal windows and layouts

## Every window is a transcript window

There is no reader frame. Every session window is `SplitTranscriptPane` running the reader's card
pipeline (`TranscriptWindowBody`, `useReaderWindowSliding`, `transcriptWindowState.ts`), so a split
is never two different apps. "The reader" in older notes below means **the selected window**:
focusing a window selects its session, and that window carries the `transcript-reader` /
`transcript-scroll` ids, the view header and CHAT bar (`windowChrome.ts`, `chromeHost`), and
receives the root's search, jumps and diff keys through its handle (`selectedWindowHandleRef`).
Window numbers are indices + 1 (`windowNumberOffset`). Full screen draws the selected window
frameless under the restore row.

- **A letter with Ctrl or Meta is a chord in the window branch** (`letter`): under the kitty
  protocol ⌃E arrives with `e` as its sequence, and the window's `e` folded a card instead of
  opening the editor. `isTranscriptLocalKey` must not claim `n`/`N` without search matches
  (Shift+N is new session).
- **In an expanded tool group `e` folds the tool picked with j/k and Enter the group** (`toggleExpandedAtCursor(scope)`).
  `engineeringOperationsSmoke.tsx`.
- **Watching a team keeps the lead's window first** (`planTeammateWatch`, `watchCoordinatorRun`).
- **Lightweight windows are a toggle on the current view, not a view** (Tab in the `v` menu, the
  palette; `lightweightWindows` in `tui.json`, which also reads an old `transcriptView: 'pane'`).
  They draw the chosen view the old pane's way: system rows dropped, tool calls grouped and empty
  placeholders dropped *whatever the view*, every card starting folded (`foldAll`), no header or
  sticky prompt, and only the last `SPLIT_PANE_CARD_WINDOW` cards mounted, with `↑ N earlier
  messages — k/g to load`; `jumpCursor` pages in an older target. The loaded count is kept with the
  window's position (`loadedCount`), so a remount keeps its pages. `lightweightWindowSmoke.tsx`
  (three mutations verified: fold-all, shaping, the kept count).
- Smokes from before the change read row 0 (now the spaces bar), `READING` (a window title says
  `paused`) and the view label in the title; find the window by id instead.

## Window layouts and mouse-driven windows

The reader and its split panes are arranged by `tui/opentui/windowLayout.ts`: `split` (the tmux
axis, now with `readerLast` for a reader on the right or below), `main-stack` (the reader beside a
column of panes) and `grid` (reader and three panes, two by two; `SPLIT_PANE_ARRANGED_MAX`). The
layout menu (`WindowLayoutPicker.tsx`, macOS's Move & Resize / Fill & Arrange) opens from the reader's
`⊞ layout` title button, `⌃B w` or the palette; the arrangement is kept in `tui.json`. App renders
from `computeWindowLayout`'s sizes, so the widths cards are laid out at and the frames they are
drawn in have one source; `windowLayoutSmoke.ts` checks every arrangement tiles the area exactly.

- **Overlays in the workspace body convert screen cells to body cells** (`bodyOrigin`, `bodyRectOf`,
  `bodyWindowAreaRect` in `app/workspace/arrangement.tsx`). The body sits under the Omni bar row, an absolute child is placed
  relative to its parent, and renderable geometry and pointer events are in screen cells: the layout
  preview, drop zones, dividers, the float-dock hint, floating windows and context menus all drew a
  row low while the bar was on. Anything new positioned from `rectOf`, a ref's `.y` or `event.y`
  needs the same conversion.
- **The layout picker is labelled, numbered and clamped to the screen** (`WindowLayoutPicker.tsx`). Every icon carries its name and its `1`-`9` shortcut; nothing is previewed on open unless the current layout is known (an auto-selected first icon read as a choice already made); ←/→ stay in their row, ↑/↓ remember the column, Tab steps groups, `s` names a save rather than saving silently. The menu narrows to the terminal (icons wrap, the saved list scrolls past four rows, the preview drops first) and its one `KeyHints` footer drops middle entries so `esc` always shows. The preview's detail line says when a layout opens more windows or has too few for its shape, and applying posts `Layout · <name>`. `windowLayoutPickerSmoke.tsx` pins it.
- **Sessions are dragged onto the window area.** A rail row or a pane's title row starts a drag; an
  edge of the area makes the session a pane on that side, the middle opens it in the reader
  (`windowDropZone`). **Rail rows select on release now**: selecting on press put the session in the
  reader before it could be dropped beside it. Their text is `selectable={false}`, because a press on
  selectable text starts a text selection and the drag never reaches the row.
- **The divider drags** (`split-divider-handle`, the reader's border on the panes' side, held by a
  root layer like the surface panel's), and each pane's title carries `⤢` (open in the reader) and `×`.
- Switching arrangement remounts the reader frame under a different parent; its scroll position is
  restored like any other remount.
- **Drops are judged against what is under the pointer**: a pane is replaced (a session already in
  another pane swaps with it); otherwise the zone is relative to the *reader*, so its edges stay
  reachable when panes fill the rest of the area. A label follows the pointer saying what the drop
  will do, and the divider shows the share and size it is setting.
- **A layout short of tabs fills from the rail's most recent sessions** rather than leaving holes.
- **A press starts a gesture layer** (`sessionPressing`): a transparent full-screen box that takes the
  drag and the release. A tab strip or rail row is one row tall, and OpenTUI captures a drag for
  whatever is under the pointer at the first motion, so a downward drag was captured by the reader
  and the tab never saw it. Because the layer may also receive the release of a plain click, the
  click's action (select the row, open the tab) is registered at press and run by whichever of the
  row or the layer gets the release — `release` clears the press, so it runs once.
- **Edge drops join a stack or grid** instead of re-laying everything as a split; a side drop moves
  the reader to the other side.
- **A second divider** (`split-secondary-divider`, drawn at the root over the border): the grid's
  row split, or a stack's first pane (`secondaryShare`, kept in `tui.json`).
- **Every callback handed to a split pane or a `WindowButton` must be stable** (`splitPaneActions`,
  `sessionDragHandlers`, refs behind `useMemo`). Panes are `React.memo`'d; the first version passed
  inline arrows for close/promote, which re-rendered every pane with the root — measured A/B
  against ff6bbea with `tui:inputperf`: split-reader-rows went from 14 to 48 frames over budget, back
  to level once stable. `WindowButton` is memoized for the same reason.
- **`⌃B` arrows focus the window that way** (`windowInDirection`, from the laid-out frames,
  preferring the frame directly beside); `⌃B o`/Tab still cycle.
- **Title-bar controls are `WindowButton`s** (dim at rest, lit under the pointer); a double-click on a
  title bar zooms the reader or opens a pane in the reader (`isDoubleClick` — OpenTUI reports
  presses only). A click outside the layout menu closes it; its backdrop sits at the menu's own layer,
  because one layer down is the scrim's, which is later in the tree and swallowed the click.

- **Up to five panes** (`SPLIT_PANE_ARRANGED_MAX`): a grid takes the larger half of the windows in
  its top row (`topPanes`), and drops panes before any falls below its minimum width.
- **Surfaces are windows too**: every side-panel kind (shell, diff, files, browser, pull request,
  agents), through the same `renderSurfaceBody` the side panel uses. A window's id is its kind, or
  `kind#n` for a further shell, browser or file view (window menu: "Open another…"). **Each window
  has its own key handler and capture** (`windowSurfaceKeysRef`/`windowSurfaceCaptureRef`, keyed by
  window id, via `renderSurfaceBody`'s `slot`); the panel keeps its own refs. A shared ref was why a
  kind could live in only one place: two shells would have typed into whichever mounted last.
  **A layout short of room drops session panes first**, by pin order: a surface window was asked
  for by name. A terminal window in shell mode and a browser window's address field are routed
  ahead of the `⌃B` prefix (a browser lets `⌃B` itself through); other surface windows after it.
  A just-opened surface is focused after the next render (`pendingSurfaceFocusRef`), since opening it
  may drop a session pane and move its index.
- **Where surfaces sit among the panes is a slot order** (`windowOrder.ts`): the session pins still
  say which sessions show and in what order — every drop plan and undo works on them — and
  `windowOrder` only says which slots are surfaces. Sessions fill session slots in pin order, so a
  move rewrites both (`applyWindowOrder`). **Window indices count surfaces; pin indices do not** —
  `split-pane:i`, focus, zoom and `fromPane` are window indices, and `pinIndexOfWindow` converts
  before anything touches the pins. **Moves are made on the shown windows first, hidden after**
  (`shownFirstWindowKeys`): with windows overflowing, a hidden session's slot between two visible
  ones pulled a visible session into the place a swapped window went, and hid another.
- **Surface windows never remount when they move** (`renderSurfaceLayer`). In the flow a surface
  window is only a slot (`split-pane:i`, empty); its frame (`surface-frame:<id>`) is drawn by one
  layer inside the window area, keyed by id, at the slot's rect from `windowLayoutRects` (the full
  area when zoomed or peeked, the floating rect when floating). A move between grid rows, a tab
  switch, a float or a dock is then a position or visibility change, so the files view, the diff's
  cursor and the PR keep their state — under the old parent-per-row rendering each was a remount.
  Background tabs and windows past what fits stay mounted, hidden, once somebody has typed or clicked in them. One nobody
  has (`restingWindows.tsx`) is built when first shown, and taken down when memory is short: three such windows were 7MB.
  The terminal, editor and browser are always kept. A new surface whose state exists without being touched joins that list. A hidden Git surface keeps
  polling like any open one. The flow and the layer must agree cell for cell, which
  `checkSurfaceAlignment` in `windowingMoreSmoke.tsx` asserts after moves. Moving between the side
  panel and a window still remounts (a different parent).
- **A surface window's place comes from this render's geometry, never from its laid-out slot.** During a render the
  slot still has the last frame's position, so a resize left the window a frame behind, and with no later render it
  stayed there: painted, but a press on its title hit the empty slot under it.
- **Dragging, beyond panes and tabs**: the reader drags by its title (onto a session pane it swaps,
  onto its own far edge it changes side — `readerDropAction` labels it), a surface let go over the
  reader floats there (`floatSurfaceAt`), and a floating window let go on a title row becomes a tab,
  at the area's outer edge docks (`floatDockTarget`, hinted while it moves). **Esc cancels any drag**
  (`cancelPointerGesture`, checked first in the key handler): a window or tab drag ends with no drop,
  a float move or resize returns to its start, and a border drag is undone to its checkpoint.
- **Popovers break out into windows** (`popoverWindows.ts`: every view popover — analytics, daily
  summary, editor, control center, attention, prompts, playbooks, messaging, handoff, tasks,
  checkpoints, file history, CLI/IDE bridges, teammates, desk, diagnostics; Git/Files/PR map onto
  their existing surface kinds). `⌃⇧W`, the palette (`popwin:<kind>`, one entry per registry kind)
  or the popover's `⧉ window` button — beside the reader, **as a tab in this workspace**, or in a new
  workspace — moves an open popover; `⌃⇧W` on a focused popover window or tab, its `⤢` or "Open
  full screen" puts it back. Each kind declares:
  - `pin` — a session-pinned window (analytics) reads **its own copy** of that session's detail
    (`usePinnedSessionDetail`, the split pane's poll-and-yield loop), so moving the reader never
    changes what it shows; the pin lives in `windowSurfaceMeta` (workspace state, undo, saved
    layouts) and the title names it. Returning to full screen opens the pinned session first.
  - `single` — kinds whose state is a singleton exist once: opening the popover while its window
    exists focuses the window (an effect on the open flags), and the window body keeps the
    **root** view namespace so the editor's buffers are the same in both forms.
  - `keys` — `'capture'` (the editor) is routed ahead of the global shortcuts, like a shell in
    terminal mode, and only the `⌃B` prefix escapes; a key the editor declines reaches its
    textarea, which takes the focus slot only while the window is focused (`active`).
  **Popover tabs** (`popoverTabs`, `activePopoverTab`, workspace state) are entries of the session
  tab strip after the session tabs: selecting one shows the popover **in the window that was focused**
  (`popoverTabHost`; laid out in that window's rect, the transcript mounted but hidden), and ←/→,
  `w`, `×`, right-click and clicks treat it like any tab (`selectStripIndex`). It takes that window's
  number, and the window behind it is not a focus stop: `⌃B <n>` on it focuses the tab. Only with no
  session window to take does it get a slot of its own (`primaryLeaf`). **The host is recorded**,
  or a tab would follow the selection — focus is selection — from window to window. While focused
  (`splitFocusIndex === null`) a shown popover tab takes the keys, Esc included; its own close
  closes the tab.
  `readerFrameNode` is a function so the tab frame renders after `renderSurfaceBody` exists. The
  tab frame carries the reader's title controls (`≡` is the tab's own menu, `⊞ layout`, `⤢`, `×`).
  Git, Files and PR (surface kinds with popovers, `SURFACE_POPOVER_KINDS`) take the same `⧉`
  placements. Their docked layout counts its own border, so docked they keep it but draw it in the
  background colour and untitled, instead of a second visible frame.
  Strip tool tabs use their own surface identity in identification and the workspace overview;
  keyboard close/float/tab and menu actions target that surface, not the session hidden behind it.
  Saved layouts and undo retain strip tabs, and workspace moves use the shared atomic transfer.
  Teammates and diagnostics are store-backed: they stay *open* while windowed or tabbed and only
  their modal is suppressed (`windowedPopoverKinds`), so opening one as a window from the palette
  opens the panel first, and closing the window (not returning it) closes the panel.
  A docked popover (`dockedPopover.tsx`) fills its box and **passes no border props at all** —
  `borderStyle` alone turns a border on, so `border={false}` with a style still drew a second
  frame inside the window's. "In a new workspace" seeds a new workspace runtime (`windowSurfaces`, meta, zoom, the pinned
  session) before it mounts. `popoverWindowSmoke.tsx` covers each, opens every other kind from the
  palette and checks it is docked (no second frame); eleven mutations verified. The palette eats
  `j`/`k` typed into its query (they move the selection) — a query must avoid them.
- **A surface frame must not clip** (`overflow` is on its body box): its tab strip and title
  buttons sit on the border at `top: -1`, and a clipping frame does not paint them — the `⇥ panel`
  and `×` buttons were invisible (though still clickable) before this.
- **A surface window drags by its title**: onto another window's middle it swaps, onto an edge it
  goes beside; the reader refuses it. A session dropped on a surface window trades places with it,
  or (from the rail) becomes a pane beside it. A grid move between rows remounts the window, so a
  terminal window remembers its shell (`windowShellSelectionRef`); diff/files views start over.
- **The window area's height is measured** (`measuredWindowAreaHeight`), like the reader's; the
  budget estimate ran two rows short, leaving empty rows under a grid.
- **A pane's edges insert beside it** (`insertSessionBesidePane`); its middle replaces it.
- **Windows can share a frame as tabs** (`windowTabs.ts`, `windowStacks`): drop a window or a rail
  session on a window's **title row**, or `⌃B t` (onto the window before). A tab strip replaces the
  title; click shows a tab, `×` closes it (the frame shows the next), dragging one out makes it a
  window (onto another window: a tab there), `⌃B ,`/`.` step, `⌃B !` breaks it out. A stack is only
  window keys; **exactly one member is laid out** (the frame) and the rest are *parked* off the pins
  and surface list, which is why the pin reconciler skips `parkedWindowKeysRef` — it refilled a
  short pin list from the open tabs, pulling a background tab into a pane. `liveStacks` drops a
  stack with no laid-out member and splits off a second one, so a stack can never be wrong for
  longer than a render. Every move goes through `commitWindowKeys`, which rewrites pins, surfaces,
  order and count from one key list.
- **One window can float** (`⌃B f`, palette "Shell in a floating window"): it leaves the layout,
  draws over the window area (opaque — an unpainted cell shows the frames under it; a floating
  surface is drawn by the surface layer, and the floating box over it holds only the controls), moves by its
  title, resizes by `◢`, and docks back into the slot it left (`slot`; appended past the shown
  windows it docked out of sight). It focuses as pane index `FLOATING_PANE_INDEX`, so focus, the
  pane handle and key routing need no other path; `windowItems[i]` never contains it, which is why
  `focusedWindowItem` is the accessor. Not saved in layouts; undo covers both.
- **Every shared border drags** (`window-border:<group>:<i>`): between the split's panes, a stack's
  panes, and each grid row's. `computeResponsiveWindowLayout` returns `groups` (members and axis) and
  divides each by `weights` (relative extents, `distributeExtent`: proportional, then frames held at
  their minimum and the rest redistributed). Weights win over the older `secondaryShare` (stack) and
  `bottomShare`, which still convert for layouts saved before. `⌃B [`/`]` move the focused pane's
  border within its group; the reader's own border stays `split-divider-handle`, and the grid's row
  split `split-secondary-divider`.
- **Every window kind carries the same title controls** — `≡` menu, `⊞ layout`, a promote/panel button and `×` — session panes, surface windows and popover tabs alike. **A window with no room is shown over the layout on request (a "peek") and is in no slot**, so `controlWindowIndex` cannot find it: `runOpenWindowControlMenu` answers it with its own short menu (Back to the layout, Move to side panel, Close) rather than silently opening nothing, which `windowControlsSmoke` pins. Splitting while zoomed is refused with the key that restores the layout, and the menu does not offer it. Seven windows at the 46-column minimum need more than 220 columns, so the smokes that open that many resize first.
- **The composer dock sits beside a right-hand panel, never under it.** The surface and task panels span the full-height right column, composer rows included, so a full-width dock was drawn over their bottom rows (the surface panel's hint row was unreachable). With either open, `composerAreaWidth` is the reader column's width again; `surfacePanelSmoke` and `surfacePanelMouseSmoke` pin it.
- **The window menu teaches the keyboard.** Each entry shows its `⌃B` key beside it (`WINDOW_MENU_CHORDS` in `windowControls.ts`), and `windowingAuditSmoke` checks every hinted key exists in the chord table, so a rebound chord cannot leave a stale hint. `windowControlsSmoke` opens the menu on a session and on a placed surface window and requires the same common entries on both.
- **`⌃B space` walks the layout menu's arrangements and "Close other windows" (window menu) is one undoable step**: it checkpoints, then `commitWindowKeys([key])` rewrites pins, surfaces and order together, so no window is closed through a stale closure one at a time. Both are pinned in `windowingSmoke`.
- **Saved layouts delete on the second press** (`x` or `×` arms the row, which then reads `Delete "name"? x again deletes · esc keeps`; Esc or any other key disarms) — a named layout is work, and one stray key must not lose it; `windowingMoreSmoke` pins it. The window menu also carries the lightweight-view toggle (`v` Tab), so it is reachable from the window itself.
- **A floating surface window's `floating-window` box sits UNDER the window area (`zIndex={-1}`), never over it.** The surface itself is drawn by the surface layer at 41, but that is a child of the window area, so a sibling box at 50 (or even 0) was painted later and took every press meant for the surface's own title controls, body and right-click menu; the dock button, resize handle and a title-drag strip are separate small boxes over it. `popoverWindowSmoke` floats a popover window, opens its menu from its own `≡`, docks, zooms and restores it. `brumby terminal windows|window` scripts the window menu's actions over the control socket (`windowControlBridge.ts`).
- **Zoom hides, it does not remount** (`visible={false}` on every other window and row): a zoomed
  pane re-mounted every other transcript on restore, reloading each.
- **Keyboard**: `⌃B ⇧`arrows swap the focused window with its neighbour (surface or session),
  `⌃B +`/`-` move the grid's row split, `⌃B m` zooms the focused window and restores.
  `windowInDirection` only counts windows *beyond* the current one's edge, or "right" from a grid's
  bottom-right pane reached the top row's slightly wider end.
- **A click anywhere in a window focuses it**: a pane or surface window through its frame's
  `onMouseDown` (mouse events bubble from the cell hit, selectable text included), the reader
  through its own — which hands focus back from a pane, a floating window, the surface panel or
  the rail. Before, the reader took it back only from the surface panel.
- **Right-click menus** (`ContextMenu.tsx`) on rail rows, tabs, panes, surface windows and the
  reader's title; backdrop at the menu's own layer, as the layout menu's.
- **Saved layouts** (`windowLayoutStore.ts`, `.brumby-data/window-layouts.json`, per project):
  arrangement, shares and weights, reader, panes in order, surface windows, the slot order and tabs.
  Restoring skips sessions that are gone and says how many.
- **A pane searches its whole history**: `/` types into its title, Enter and `n`/`N` step older and
  newer, and a match older than the loaded window pages it in (`search` on the pane handle).
  Typed keys update the query functionally — keys arriving faster than a render all saw the same
  closure, and only the last character survived.

`windowingSmoke.tsx` drives all of it with the mouse against fixture sessions and reads laid-out
frames; five mutations were verified to fail it. `windowingMoreSmoke.tsx` covers the grid of six,
edge inserts, swap, zoom, the menus, saved layouts, pane search and a shell window (seven mutations
verified, plus the direction rule in `windowLayoutSmoke.ts`).

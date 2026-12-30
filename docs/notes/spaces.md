# Spaces

## Spaces are shared by the TUI and the Web, and both write the file

`.brumby-data/spaces.json` is one list for both apps: the TUI's `SpacesController`
(`tui/opentui/spacesStore.ts`) and the Web's `/api/spaces` (`app/api/spaces/route.ts`, UI in
`components/spaces/`). The pure half — types, validation, operations, the merge — is
`lib/spaces/state.ts`; labels and close warnings both apps draw are `lib/spaces/labels.ts`.

- **Every write is a read-merge-write under `withFileLock` (`lib/fileLock.ts`).** A running TUI
  holds the whole state in memory; writing it over the file dropped every Web change. Its saves
  now read the file first and `mergeSpacesState` it three-way against `lastDisk` (what it last
  read or wrote): a field one side left alone takes the other's value, removals on either side
  win, additions from both are kept. `checkDisk` (1s stat poll in `spacesBackground.ts`) picks up a
  Web change between saves. A synchronous flush during our own timed save skips the lock — that
  save is awaiting on this thread and is stopped by the generation bump instead.
- **A TUI save serialises the state once, on the render thread, and parses nothing it wrote itself.** It runs up to
  every 350ms while navigating or typing. The file is compared and kept as bytes (`lastDisk`), and only a file
  another process changed is parsed. It used to serialise twice and re-parse its own output: worst stall per save
  ~10 → ~5ms on a 550KB file. **A worker would not help**: cloning the state to one costs what serialising it does
  (0.3-0.5ms against 0.5ms warm), and the file operations are already asynchronous. Keep what goes in `values` small
  instead; reading positions are capped (`rememberTranscriptWindowPosition`). `spacesSaveSmoke.ts`.
- **Which space is active is per app.** The file's `activeSpaceId` is the TUI's; the Web keeps its
  own in `localStorage` (`brumby:activeSpace`) and never writes it, so switching in one app
  never moves the other.
- **Each app keeps its own per-workspace state in `values`**; the Web's keys start with `web:`
  (tabs, pins, location, scope — `lib/spaces/web.ts`) and the route refuses any other key.
- **Going to a session means the workspace that has it open**, this Space's first; only one open nowhere becomes a tab here.
  Terminal: `goToSession` (`copySelectedMessage.ts`), behind `session-navigation`, the activity island and the attention inbox,
  asks `revealInOtherWorkspace` (`rail.tsx`). Each workspace is its own root, so what was asked for on arrival (a message, a draft,
  a command) travels in `pendingOverviewOpen` and the destination finishes it; done by the root being left, it lands in the wrong
  composer. Web: `useWorkspaceNavigation` returns `reveal`, which waits for the other workspace's tabs before selecting. Pinned by
  `equalPanesSmoke.tsx` and `webSpacesBrowserSmoke.ts`. The Web's sidebar and palette still open a session where you are.
- A workspace the Web closes while it is active in a TUI moves that TUI to its neighbour and stops
  the workspace's terminals.

`bun run spaces:smoke`: `scripts/spacesSharedSmoke.ts` (a real controller and the route on one
directory; dropping either merge, the value merge, or `checkDisk` was verified to fail it) and
`scripts/webSpacesBrowserSmoke.ts` (Chrome over the real route; dropping the restore fails it).

## Lists of spaces, and making one

`lib/spaces/list.ts` decides what the manager lists in both apps (search, the space heading kept above a matching workspace, the row a search lands on, the next workspace number, the order of folder suggestions). Change it there, not in one app.

- **Workspaces are cards in both managers.** `lib/spaces/cards.ts` says which share a line and where an arrow key goes. A first version was a text list: with three workspaces it was a big empty box, titles were cut to slivers, and two spaces on one folder looked the same. Judge a layout with two or three spaces as well as thirty, and size the window to what it holds. The terminal falls back to one line each below 48x18.
- **The overview is a tile for every workspace, in both apps** (`tui/opentui/WorkspaceTiles.tsx`, `components/spaces/WorkspaceOverview.tsx`); `lib/spaces/cards.ts` holds the arrow keys and the column count. A first version was a tree beside one map: with three workspaces and a window in each it was a thin list next to a big empty box. The spaces flow into one grid, since a line for each leaves most of the width empty.
  - Terminal: `windowPlaces` says where windows go: as last seen (noted when the overview opens and when a workspace is left), else from the saved split tree, else side by side. A window in none of them is listed under the map. Recent windows, and terminals under 46x18, get a plain list.
  - A pane shows what its session was first asked, not its age: the sessions a workspace keeps are not refreshed while you are elsewhere, so an age would be wrong.
  - Web: the selected tab is matched with `brumbySessionKey`, as `web:location` is; `sessionIdentityKey` differs for a second account. The button is in the sidebar as well as the workspace bar, because the bar is hidden when workspaces are switched off.
  - Each app says what the other has open: the route sends `terminal` (`terminalSessions`) and the web tile lists those sessions, which open on the web; a terminal tile counts `web:tabs`. Before, a workspace used in one app said "Nothing open" in the other.
  - `tileHeading` leaves the space out where there is only one, and calls an unnamed workspace "Workspace 2". The tab in front of a window is that window, so only the others are listed.
  - A tile that needs you has an amber edge, and the header says how many do. E (terminal) and … (web) open the manager on that workspace.
  - A tile whose windows would be under 20 columns stacks them (`stackedPlaces`) with the provider on the title's line: three columns of 11 characters said nothing. On the web, a workspace used only in the terminal shows that app's session in front.
  - `fitText` counts columns, not characters, so a Chinese title or an emoji does not push the rest of its row along. Use `textWidth` beside it, not `.length`.
  - A listed session has a dim line under its title with what it was first asked (`firstAsked`), left out where a terminal tile has no room. A list that is too long scrolls inside its tile with its own bar.
  - The web overview and `overview.css` load when it is first opened: in the start page they put it over its CSS limit (`bun run startup:budget`, which CI runs after a build).
- **Terminal lists use `ScrollRows.tsx`**: one-line rows, only the visible ones mounted. The wheel moves the view and leaves the choice; a key brings the choice back into view. One step off the edge scrolls one row, a jump lands with rows on both sides.
- **Suggested projects come from the search index** (`lib/spaces/projects.ts`), not from the loaded session list, which can be scoped to one project. It is read only when "New space" opens, because it opens the index. Temporary folders and folders that are gone are left out.
- **`GET /api/spaces/folders`** completes a path. It has the `write` scope: a read-only device must not list the disk, and `/api/web/batch` refuses it for the same reason.
- `useWorkspaceNavigation`'s `reveal(session, arrive, within)`: `within` is the workspace whose chip was clicked. Without it, a session open in two workspaces would show in the wrong one.
- The Web's workspace bar has `contain: inline-size`. Without it many tabs widen the column, and `+` goes off the screen.

Pinned by `tui/opentui/spacesListSmoke.tsx` (`SHOW=1` prints the screens) and `scripts/webSpacesBrowserSmoke.ts` (`SHOTS=<folder>` saves pictures).

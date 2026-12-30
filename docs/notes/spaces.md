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

`npm run spaces:smoke`: `scripts/spacesSharedSmoke.ts` (a real controller and the route on one
directory; dropping either merge, the value merge, or `checkDisk` was verified to fail it) and
`scripts/webSpacesBrowserSmoke.ts` (Chrome over the real route; dropping the restore fails it).

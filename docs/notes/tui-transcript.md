# Transcript display

## SCROLLBACK view: scrolled text, no card cursor

`v` → SCROLLBACK is STREAM's rows read the way a terminal scrollback is (Claude
Code's transcript): nothing is highlighted, `j/k`, `⌃d/⌃u` and PgUp/PgDn move the
text by rows, the wheel detaches from the tail, and reaching the bottom follows
it again. It is a mode of the existing stream path (`isScrollbackView`), not a
second renderer; TRANSCRIPT is the opencode-styled sibling and keeps its cursor.

- **The cursor is hidden, not removed.** Every jump (search `n`, next prompt,
  bookmarks, `g`/`G`) starts from `transcriptCursorKey`, so scrolling parks it on
  a message the viewport still shows (`settleScrollbackPosition`). A cursor that
  is still on screen stays put — re-parking it on the top row every poll walked
  it backwards off the card a jump had just landed on.
- **A scroll-parked cursor must never be revealed.** The reveal and recenter
  effects skip a cursor matching `scrollbackSyncedCursorKeyRef`; revealing it
  pulls the reply the top edge cuts through fully into view, i.e. undoes the
  scroll. An explicit jump clears the ref so it *is* revealed.
- **While following, only `scrollTop` decreasing under content that did not
  shrink is the user.** A growing reply sits above the bottom for a frame before
  sticky scroll catches up; reading that as a detach stops following mid-stream.
- **`e`/Enter expand or fold everything** (Claude Code's ⌃O) — there is no card
  for them to act on. A tool group expands to its tools, each folded by its own
  key, so expand-all also names every nested tool (`scrollbackExpandedToolKeys`).
- **A click expands a folded tool row or group; folding again takes a click on
  its first row** (`releaseTranscriptPress`). It acts on mouse UP with the
  pointer unmoved, like a link, so a drag is still a selection, and an expanded
  item's body stays plain text (an expanded diff has its own click targets). A
  click is a flip away from the expand-all state (`scrollbackToggledKeys`), which
  `e` clears. Expanding at the tail lets go of it first — sticking to the bottom
  would push the clicked row up by what it grew.
- **A tool row's `card:` id is one level down**, inside a centering wrapper, so
  anything walking the scrollbox's children for cards goes through
  `readerRowCard`; reading `child.id` alone silently skips every tool row.
- **The "new messages" banner is not reserved here.** Elsewhere two rows appear
  above the transcript whenever the tail is left; SCROLLBACK leaves it on every
  scroll, and the text jumped by two rows more than was asked for.
- **The stream views budget only the chrome they draw** (`readerChromeRows`).
  The viewport subtracted seven rows for a reader header, a context row and the
  idle ticker in every view; STREAM and SCROLLBACK draw none of those, so those
  rows sat blank under the transcript. The idle ticker is gone from both, the
  action-hint row from SCROLLBACK (no card for the actions; its keys are in the
  status bar), and a turn boundary with no duration to report is a blank row
  rather than a full-width rule (landmark kind `break`). At 120x40 the
  transcript went from 21 rows to 30.
- `scrollbackTranscriptSmoke.tsx` reads the scroll position back row for row.
  Nine mutations were verified to fail it: showing the cursor, selecting on
  click, dropping the reveal guard, not re-following, the drag guard, the
  first-row rule, the tail detach on expand, `e` not clearing clicks, and the
  reserved banner. The recenter guard needs more than `READER_CARD_WINDOW` cards
  and is not pinned.

## Sub-agents at work

The Claude view lists running sub-agents under the composer and counts the ones a finished turn still waits for, as Claude Code does. Both are view
fields (`agentList`, `agentWaiting`, with `subagentGlyphs` for the marks), drawn by the TUI and the Web; nothing reads the view's id.

- **A chat run here is heard live** (`lib/liveSubagents.ts`): both Claude read loops (the pool's pump and the cold first turn) feed it the SDK's
  task events, and it travels in `readViewRuntimeActivity`. `background_tasks_changed` is the whole background set, so it repairs a missed start or end.
- **A chat another program runs is read off its agents' saved transcripts** (`lib/claudeWorkingSubagents.ts`, through the SDK): the last message's
  `stop_reason` says whether an agent is done, its last tool call what it is doing. Silent for 12 minutes counts as gone. The transcript worker does
  the reading, only for the chat on screen, and a read waits 25 times what the last one cost.
- **The saved reading is never used for a session this process runs** (`subagentsOfExternalSession`), nor for agents older than the end of that process.
- The root reads only the count of agents (its rows); a new summary redraws the roster alone. `subagentRosterSmoke.tsx`.

## Tool noise and turn overview

- **Codex commands are unwrapped in the mapper** (`unwrapCodexShellCommand`, a one-shell-word unquoter: Codex joins quoted
  pieces into one word). A renderer only sees a truncated command with no closing quote to match.
- **The plain `✓ OK` row is hidden at render time, never removed from the card** (`renderedBodyLines`, `hidesOkRow`):
  failure detection, markers and pending state still read the lines. A slow command's duration sits beside its time.
- **A sub-agent record is a text block with `subagentActivity`**; threading and the code-block extractor pass it through.
  Its card is category `conversation` on purpose: as `technical` it was drawn as a tool card and swallowed by activity
  grouping, so it never merged. Merging is in `visibleCardsForTranscriptView`. Codex child transcripts are read with
  `thread/read`, never resumed. A click opens one through module slots (`windowCardActions.ts`), not card props.
- **`turnDigest` is the one source** for turn rules, the outline (click `Turn n/m`, or palette `turn-outline`) and
  "N failed", which jumps to the first failure. The outline's state is a store, so the root never re-renders for it.
- **"New since you left" uses its own file** (`lib/tuiLastSeen.ts`): reader state is dropped when following the tail,
  which is exactly when this matters. Written only on leaving a window, and only when more was read.

`turnOverviewSmoke.tsx` (logic) and `turnOverviewAppSmoke.tsx` (the strip, clicks, outline keys, divider).

## Opening a transcript card's file

`⌃E` on a TUI transcript card that names a file opens the editor at that file. A card names files through its
`fileEdits`, its read results' `codeBlocks[].filePath`, and a diff card's own file (`tui/opentui/app/cardFiles.ts`).
A repeated `⌃E` on the same card moves to the card's next file. Elsewhere `⌃E` is still the editor's own key. The
check sits ahead of the plugin key dispatch in `globalChordKeys.ts`, and the split-pane branch passes `⌃E` through,
so the selected window and a focused pane both get it. On the Web, ✎ (`OpenFileButton`, shown while the Editor
plugin is on) puts the request in `lib/editorOpenRequests.ts` and runs the `editor` command. The web editor takes
the request when it mounts or on notify, and refuses a path outside its project rather than guessing. ↗ still means
your own IDE. `scripts/cardFilesSmoke.ts`; the web path was checked in headless Chrome. The TUI key was not driven
in the real App.

## Transcript inspector

Shift+I in the reader opens the selected card. The inspect row and image thumbnails also open it. Use [ and ] to move between blocks or images, Tab to switch media on mixed cards, and Esc to return. The inspector owns keypresses and paste only while visible. Checklist changes are local to the viewer. Shell snippets can be copied and are never run.

Keep the card path cheap. Skip live text and deferred tool bodies, parse blocks only on open, and keep the original image array so the thumbnail loader can read one indexed attachment at a time. The inspector labels decoded preview dimensions, capped at 2048 × 1536. Compare shares zoom and pan between adjacent images. See `inspectionSmoke.tsx` for the controls and `windowTreeSmoke.tsx` for reader dispatch.

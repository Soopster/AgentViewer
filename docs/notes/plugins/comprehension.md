# Comprehension debt

## Comprehension debt (`lib/comprehension/`, `plugins/comprehension`)

Which agent-written lines a person has actually had on screen. Line ownership comes from Cost of code's
attribution (`readRepoEditedFiles`). "Seen" is keyed by a line's trimmed text (`lineHash`): moving or
re-indenting a line keeps it seen, and rewriting it makes it unseen again.

- **Viewers report, the plugin records.** A viewer calls `noteCodeSeen` (`lib/comprehension/sink.ts`, or the
  `useCodeSeen` dwell hook), which does nothing until the plugin's application module installs a sink. The TUI's
  sink records in process (`application.tui.ts`) and the Web's posts to `/api/comprehension` (`application.web.ts`).
  **They are separate files on purpose**: one module holding both put the Node service in the browser bundle,
  which broke the running dev server. The same thing happened when a view imported `lib/lineCost/model.ts`, which
  reaches `lib/provenance` (Node). Browser code imports `lib/lineCost/groups.ts` and only types from the model.
- **What counts as seen:**
  - the TUI editor's viewport, once it has held still for `CODE_SEEN_DWELL_MS` (each view is recorded once);
  - an expanded diff card in the TUI transcript;
  - an open Edit or Write card on the Web (the timeline mounts only visible rows, so mounted means on screen);
  - a file explicitly marked read (two presses).

  - a diff's added lines wholly on screen once it holds still: the TUI Git review and Engineering inspector
    (`useDiffSeen` in `tui/opentui/diff/`, from the row geometry), ⇧U's diff and selected hunk, the TUI pull
    request view, and on the Web the Git, Checkpoints and pull request views (`useDomDiffSeen`,
    `lib/comprehension/domSeen.ts`).

  A path is absolute, or a diff's path relative to the top of the checkout holding the viewer's `repoCwd`
  (git names files that way whatever directory it ran in). A bare relative path is refused: a guess would
  credit the wrong file. **The Web reads Pierre's DOM**: an added line is a
  `[data-line-type="change-addition"][data-line]` content cell (the gutter cell carries the same type, told
  apart by `data-column-number`), inside open shadow roots; a diff the host draws itself marks its added lines
  `data-seen-added="<text>"`. The visible text is credited to the files whose additions hold it, read from the
  patch. A Pierre upgrade that renames those attributes silently records nothing; `diffSeenSmoke.ts` cannot see
  that, only a browser can (checked in headless Chrome against the real `PierrePatchDiffView`).
- **The store is one append-only JSONL file shared by processes** (`.agent-viewer-data/comprehension/seen.jsonl`).
  A reader catches up from its last offset before every note and every report, so a line another process
  recorded is not appended again. Re-reading its own append is harmless, because remembering is idempotent.
  Headless browser checks count as reading, so clear the store after one.

`npm run comprehension:smoke` (a real index, a second process writing the store; seven mutations verified, plus
the TUI view, the diff row rules and `diffSeenViewSmoke.tsx`, which scrolls a real `StackDiffView`: five more). Not verified: a person's real reading over a day, and the web view in a browser.

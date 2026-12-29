# Git review and file history

## Git popover: workspace status, conflicts and scroll margin

Taken from hunk 0.24 (`hunk status`, `scroll_off`, compact rename labels). `lib/gitWorkspaceStatus.ts`
is the one module both popovers read; it has no Node imports, so client components import its helpers.

- **The Status pane is a workspace compass, and it is one text for both UIs.** `fetchGitPaneContent`
  pane 1 returns `formatGitWorkspaceStatus`: branch and upstream (zero counters omitted), a paused
  operation, tracked and untracked groups in words (`modified (staged) · modified (unstaged)`), and
  sibling worktrees. **No line may start with `+`, `-` or `@@`** — both popovers colour that pane's
  text by diff prefix.
- **A sibling that cannot be read is never a clean one.** A `prunable` or `bare` worktree is not
  read at all, and a status with no `## ` header is `unreadable`. Reads use `--no-optional-locks`
  (a plain `status` refreshes the index and takes the lock an agent in that worktree may be waiting
  on), four at a time, capped at `WORKTREE_SIBLING_LIMIT` with the remainder counted.
- **The paused operation is one spawn**: `git log --no-walk --ignore-missing --format=%S` over the
  operation heads prints exactly the ones that exist. It rides `GitData.operation`.
- **An unmerged path is checked before "staged"** (`isConflictEntry`). `UU` has a letter in the
  staged column, so the tree painted a conflict green and showed one letter; `DD`/`AA` read as a
  deletion and an addition.
- **Only a rename or copy has an origin.** ` -> ` is a legal part of any other file name, so
  `previousPath` is split out only when the status letter says so.
- **Stepping keeps `DIFF_SCROLL_OFF` rows around the cursor** (`revealDiffScrollTop`), moving the
  minimum distance. The margin is clamped to half the viewport or the row becomes unreachable, and
  a wrapped row taller than the viewport shows its top.

**Stacked diffs are one toolkit, `tui/opentui/diff/`** (exported through `shell/sdkDiff`). Pure row
styling (`rowStyle.ts`), geometry and windowing (`geometry.ts`, `useDiffViewport`), off-thread syntax
spans (`useDiffHighlights`), omitted-context loading (`useDiffContext`), one row (`DiffStackRow`,
`DiffContextGapRow`), and a composed pair: `useStackDiffModel` (parse, context, heights — no
rendering) and `StackDiffView` (the windowed scrollbox). The Git review draws its stacked rows with
`DiffStackRow` and keeps its own selection, notes and split layout around them; the Engineering
inspector uses the model and view whole, and drives them through `EngineeringChangesHandle`. A
change to how a diff row looks belongs in the toolkit, or the two views drift apart.

**The review store is not read in the app.** `lib/review/service.ts` runs outside it (`plugin-architecture.md`), reached through `localReviewTransport`
in the terminal and `/api/review` on the web. What comes back has one locating line for each hunk and no receipts: the store keeps the whole patch.
Files are listed with `WindowedRows`, and a split row drops the box of a side that has no colour of its own.

`gitWorkspaceStatusSmoke.tsx` builds a real repository with a paused merge, a staged rename and two
sibling worktrees (one deleted from disk); eight mutations were verified to fail it. Not done: a
sibling cannot be opened from the pane, and the web file tree does not show rename origins.

## Asking about code, and a file's history across turns

`lib/selectionAsk.ts` builds every "ask an agent about these lines" prompt — editor `⌃A` then the menu key
(`⌃A ⏎` for the palette's `Agent:` commands), the Git panel's `?` then one key, and a File History step's `a`. The
prompt is the instruction, file, 1-based range, history, then the code in a fence longer than any
backtick run inside it. `why` asks `readTuiLineHistory` (provenance index, then git blame for lines
no turn accounts for), loaded on demand because provenance opens the search index.

- **A selection that ends at the start of a line does not claim that line.** Claiming it names a
  range one longer than what was selected. With nothing selected, the caret's line goes.
- **The editor closes for the composer only when nothing is unsaved**; closing otherwise asks, and
  confirming discards the buffers. The prompt is already in the composer either way.

`⌃A h` in the editor, or `h` on a file row in ⇧U, opens `FileHistoryPopover` over
`readFileCheckpointHistory`: one step per interval between consecutive snapshots in which the file
changed (one `cat-file --batch-check` decides which; only those are diffed). The interval starting at
a checkpoint is that turn's work plus any hand edits before the next turn, which nothing can separate.

- **Checkpoints now record their worktree, and history skips other worktrees'.** Checkpoint refs
  are shared by every worktree of a repository, so without this a history interleaves two checkouts.
  Checkpoints from before this have no worktree and are kept.
- **`u` reverses one hunk against the file as it is now and refuses when later edits rewrote its
  lines** — never a fuzzy apply. A created or deleted file is undone with `R` (restore to before the
  step), because reversing its hunk alone empties the file instead of removing it.

`selectionAskSmoke.tsx` and `fileHistorySmoke.tsx` (a real repository, plus a foreign-worktree
checkpoint) pin these; six mutations were verified to fail them. `gitDiffContextSmoke.tsx` covers `?`.

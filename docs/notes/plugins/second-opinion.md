# Second Opinion

## Second Opinion (`lib/secondOpinion/`, `plugins/second-opinion`)

Another model reviews one agent turn's diff: the turn's checkpoint to the next one in the same worktree, or to the working
tree for the newest turn (whose review goes `stale` once the tree moves). A Claude turn goes to Codex and anything else to
Claude (`defaultReviewerFor`), unless the repository picks one. Palette, session menu and ⌃K i (`hint: false`: the pending-⌃K
hint is at its width budget, so it is listed in ⌃K ? only — `chordHelpSmoke` now checks hint keys as tokens and honours the opt-out).
**⇧U shows the findings** through the optional `second-opinion` service: a verdict on each reviewed turn, each finding under the
diff line it starts at (`placeFindingsInDiff`), and the newest turn's findings on working hunks and untracked files. Placement
requires the open diff to cover exactly the reviewed range (`findingsForRange`): another range numbers lines differently.
A session-pinned panel lists that session's turns; `s` (web: All turns) widens it to the repository.

- **Every location is cut from the real diff** (`normalizeSecondOpinion`, ported from the PR guide): a finding naming a file or
  range the diff does not contain is dropped, and so is a finding left pointing at nothing. A plausible invented finding is the failure.
- **Codex runs `codex exec --ephemeral --sandbox read-only` in an empty temp directory**, prompt on stdin, argv only
  (`codexReviewArgs`): the diff in its prompt is all it can read. Never pass the flag that persists project trust.
  A missing CLI (`ReviewerUnavailableError`) falls back to the other reviewer and the record says so (`fellBackFrom`).
- **Checkpoints exclude `.agent-viewer-data/`** (`SNAPSHOT_PATHSPEC` in `lib/checkpoints.ts`: snapshots, diffs, changes, the
  working review and commit). In a repository that did not ignore it, every checkpoint held the app's databases, a restore
  rewrote them and the review offered them for deletion — found live. The diff the reviewer reads filters it too, and a
  newest-turn review is stale by a signature of that filtered diff, not the tree (writing the review must not stale it).
- **The store is shared by processes, so writes take a lock file** (`withFileLock`). A TUI and a daemon doing read-modify-write
  without it lost a whole review, measured live. An unusable reply is asked for once more before it fails.
- **Auto-review is per repository and off by default** (it spends model usage); the `afterTurn` hook reviews the session's newest
  checkpoint in the background and posts a viewer-attention note for bug/risk findings. Reviewing by hand takes two presses.

`npm run secondopinion:smoke` (real repository and checkpoints, fake `codex` on PATH; excerpt filter, empty cwd, fallback and
the two-press confirm, ⇧U placement and the checkpoint exclusions verified by mutation). Checked live: Claude and Codex
reviews; the panel and ⇧U in the real TUI (PTY); the web panel and a review run from it (headless Chrome over CDP — load the
dev server as `localhost`: it refuses its own scripts to `127.0.0.1`); auto-review firing on a real Claude turn.

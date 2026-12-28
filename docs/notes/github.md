# GitHub

## Session lifecycle and linked pull requests

`lib/sessionInbox.ts` owns `pin | unpin | settle | reopen | snooze | unsnooze` plus
`link-pr | unlink-pr`, stored in `.agent-viewer-data/session-inbox.json`. A session linked to a pull
request settles itself when that PR merges, so finished work leaves the active list on its own.

`lib/linkedPullRequests.ts` runs that sweep: throttled process-wide, batched per repo, and
**fire-and-forget off the sessions-list route, never inside it** — resolving PR state shells out to
`gh`, which must not sit in the path of a 5s sidebar refresh. Settling is one-shot (it fires on the
transition into `MERGED`), so deliberately reopening a settled session is not undone on the next
sweep. A missing or logged-out `gh` yields no state at all and is never an error.

## GitHub plugin (`plugins/github`, `lib/github/`)

The in-app GitHub surface: Overview (repo facts, branches, commits), Inbox (review requests, my PRs, assigned,
mentions, notifications with mark-read), PRs (list/filter, checks, reviews, review threads with resolve, merge,
update-branch, draft, checkout, review/comment), Issues (create, comment, close, labels, assignees), Actions (runs,
jobs, failed-step log, rerun, cancel, `workflow_dispatch`), Releases (list, notes, create) and Security (Dependabot,
code-scanning, secret-scanning). PR *diff* review stays in `plugins/pull-requests`/`lib/githubPr.ts`. Both renderers
share `lib/github/*`; the TUI reaches it through `lib/tui/github.ts` (attached → the same `/api/github/*` routes).

- **`ghRunner.ts` is the only place `gh` is spawned** (argv, never a shell; 20s timeout; `classifyGhFailure` →
  `missing | unauthenticated | rate-limited | no-remote`). Bodies go over stdin (`--body-file -`); any value that becomes
  a flag argument goes through `flagValue` (a leading `-` is refused); GraphQL thread ids and workflow input names are
  pattern-checked.
- **Everything from GitHub is scrubbed** (`text.ts`: ANSI/OSC, control chars, bidi overrides) before leaving `lib/github`.
- **Reads are single-flight and TTL-cached** (`cache.ts`); a failure is never cached and a mutation invalidates by prefix.
- **A feature that is off is "unavailable", never "no alerts"** (`security.ts`, `isFeatureOff`), and a secret-scanning
  alert never carries the secret value. The security route is `write`-scoped so a read-only paired device cannot see
  open vulnerabilities; the other reads are `read`.
- **A pull request's read is shared while it runs** (`fetchPullRequestWorkspace`): closing and reopening the panel started the `gh` downloads again each
  time, 22 at once holding ~100MB. The answer is not kept, and a mutation drops what is under way.
- **Merge is refused server-side** unless mergeable, not draft, no failing checks, no changes requested (`assessMerge`);
  pending checks need auto-merge. Checkout is refused over a dirty tree. The UIs confirm, but the guard does not
  depend on them.
- **The TUI surface is `keys: 'capture'` and takes text itself** (`githubCompose.ts`: Enter submits, ⌃J newline) — no
  host input element. In the split layout the detail follows the cursor (200ms debounce); a reload of the *same* row
  must not wipe what was loaded onto it (`detailKeyRef`) — a debounced reload once erased the failed-step log.
- Not done: no `panel` placement and no key chord (⌃⇧H arrives as ⌃H/backspace without Shift reporting); web cannot
  yet edit PR reviewers/labels (API supports it); no opt-in notification toasts; `dailySummaryReader` keeps its own
  injectable `gh` runner.

`npm run github:smoke` (fake `gh` on PATH; guards verified by mutation) and `tui/opentui/githubPopoverSmoke.tsx`.

## GitHub in the transcript and on the session

Modelled on T3 Code. `lib/github/activity.ts` turns `gh`, `git commit`/`push` and GitHub MCP calls into `GithubActivity`
("Opened pull request #12"); the Web card (`components/github/GithubActivityCard.tsx`, wrapping the native card, which stays
behind "command & output"), the TUI card (`tui/format/github.ts`) and PR auto-linking all read it.

- **Commands are tokenized, never regex-matched on the raw string**: quoted text, heredoc bodies and `grep "git commit"` are not calls.
- **Output is read only where its shape is fixed** (gh's non-TTY TSV and `key:\t` forms, `--json`, git's summaries). TSV is
  tab-separated, so the TUI passes unsanitized output; the parser scrubs what it keeps. `gh pr checks` exiting non-zero with rows is an answer, not a failure.
- **A chain has one exit status**: a failure is pinned on the last GitHub step; a commit that left its `[branch sha]` line did not fail.
- **Link chips fetch only on hover/focus** (`/api/github/link`, `gh pr view <url>`); the hover card is portalled because virtual rows are transformed.
  `#12`/sha autolinks (`lib/github/autolink.ts`) need the checkout's `origin` and never touch code or authored links.
- **The session PR is the newest successful `pr-create`** in its transcript (`findSessionPullRequest`), linked with
  `auto-link-pr`: only onto a session with none, never one in `declinedPrUrls` (filled by unlink).
- **Reads, ready and merge always name the linked repository** (`githubRepoArgument` → `--repo`): a bare number answers for the checkout's repository.
- **One next-step rule for both UIs** (`resolvePrNextAction`): conflicts → failing checks → review → draft → merge; no merge while checks run.
  Handoffs only fill the composer, with GitHub text quoted and labelled as data. TUI: window bottom border (`SessionPrStrip`), session menu, palette.

- **Watching a PR wakes the agent** (`lib/github/watch.ts` rules, `watchStore.ts`, `watchEngine.ts`). It runs from the schedules
  engine's tick, so only the lease holder wakes anyone and `AGENT_VIEWER_SCHEDULES=0` turns it off. The first read is a baseline.
  The viewer's own comments never wake (the agent writes as that account), and **with no readable viewer nobody's do**. News waits while
  the session is busy; it is cleared and counted before the turn starts, so a crash cannot replay it. Ends on merge/close, settle,
  10 comment-only wakes in a row or 8 failed reads (a rate limit does not count). The wake prompt forbids merging and replying.
- **Stacks come from branches** (`lib/github/stack.ts`): a PR based on another open PR's head sits on it. Trunks and fork branches
  are never layers, and a fork in the chain ends it. **Only the bottom layer is offered Merge** — merging higher merges into the layer below.

- **Review guides** (`lib/github/guide.ts`, `guideService.ts`; the PR view's Guide tab, `t` in the TUI's). One tool-less model call over the
  diff (`AGENT_VIEWER_GUIDE_MODEL`). **Excerpts are cut from the real patch**: invented files and ranges are dropped, a stop with none left is
  dropped, and every changed file the tour misses is listed. Kept per checkout and number, stale once the head moves, single-flight, and a
  useless reply never replaces a guide. It spends model usage, so it only runs on request (two presses in the TUI).
- **An unattended turn fails inside a 200 stream** (`lib/schedules/turnOutcome.ts`); schedules used to report every such turn as `ok`.
  A scheduled new session must send `isPendingSession` and `cwd`, or the provider tries to resume a session that does not exist.

`scripts/githubTranscriptSmoke.ts` (in `github:smoke`), `tui/opentui/sessionPrSmoke.tsx` and `prGuideSmoke.tsx`. Checked live: both UIs against
open `cli/cli` PRs (including an 8-layer stack), a real guide, and a watch waking a real Claude turn (GitHub side faked).
Not checked: merge/mark-ready on a real PR. Not built: hosts other than GitHub.

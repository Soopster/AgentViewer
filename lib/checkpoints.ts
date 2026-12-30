// Turn checkpoints: before every agent turn, snapshot the session's working
// tree as a hidden git commit (temp index → write-tree → commit-tree → a ref
// under refs/brumby-checkpoints/). Nothing touches the user's index,
// worktree, or HEAD, and the snapshot happens BEFORE the agent runs — the only
// race-free point to capture "what the files looked like before this turn".
// Restore and per-hunk review helpers complete the trust loop: see exactly
// what changed since any turn, put any file back, trim hunks, commit, PR.
//
// Node APIs only; consumed by sessionBackend (turn-start hook) and the TUI
// service layer. Never import from client components.

import { execFile } from 'child_process'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { unquoteGitPath } from './gitWorkspaceStatus'
// Checkpoint paths belong to the actual checkout, including linked worktrees.
async function findRepoRoot(cwd: string) {
  return git(cwd, ['rev-parse', '--show-toplevel'])
    .then((root) => fs.realpath(root))
    .catch(() => null)
}

export const CHECKPOINT_REF_PREFIX = 'refs/brumby-checkpoints/'

/**
 * What a snapshot takes: the whole working tree from the repository root, minus
 * the app's own state. `.brumby-data/` lives in the directory the app was
 * started in, so in a repository that does not ignore it every checkpoint held
 * its databases — every diff listed them and a restore rewrote or deleted the
 * app's own state. Found live. `top` makes both pathspecs root-relative, so a
 * checkpoint taken from a subdirectory still covers the whole tree.
 */
export const SNAPSHOT_PATHSPEC = ['--', ':(top)', ':(top,exclude,glob)**/.brumby-data/**'] as const
const CHECKPOINT_CAP_PER_REPO = 60
// Turn starts must not stall on a slow snapshot (giant repos): skip instead.
const CHECKPOINT_TIMEOUT_MS = 4000

export type TurnCheckpoint = {
  ref: string
  sha: string
  createdAt: number
  /** First line of the user message that started the turn. */
  label: string
  sessionId?: string
  provider?: string
  providerInstanceId?: string
  turnRequestId?: string
  branch?: string
  parent?: string
  checkoutVerified?: boolean
  /**
   * The worktree the snapshot was taken in. Checkpoint refs live in the shared
   * ref namespace, so every worktree of a repository lists every other's; a
   * per-file history must not interleave two checkouts' contents. Absent on
   * checkpoints taken before it was recorded.
   */
  worktree?: string
}

export type CheckpointFileChange = {
  /** A = added since the checkpoint, M = modified, D = deleted since. */
  status: 'A' | 'M' | 'D'
  path: string
}

export type WorkingDiffHunk = {
  file: string
  /** The @@ header line, for display. */
  header: string
  /** Hunk body lines (including the @@ line). */
  lines: string[]
  /** Standalone patch (file headers + this hunk) that `git apply -R` accepts. */
  patchText: string
}

function gitEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    // Snapshots must work even without user git config (author never shows in
    // the user's history — these commits live only behind our refs).
    GIT_AUTHOR_NAME: 'brumby',
    GIT_AUTHOR_EMAIL: 'brumby@localhost',
    GIT_COMMITTER_NAME: 'brumby',
    GIT_COMMITTER_EMAIL: 'brumby@localhost',
    ...extra,
  }
}

function git(cwd: string, args: string[], opts?: { env?: Record<string, string>; input?: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd, encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024, env: gitEnv(opts?.env) }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`git ${args.join(' ')} failed${stderr ? `: ${String(stderr).trim()}` : ''}`))
        return
      }
      resolve(String(stdout ?? '').trimEnd())
    })
    if (opts?.input !== undefined && child.stdin) {
      child.stdin.write(opts.input)
      child.stdin.end()
    }
  })
}

/** The label a turn's checkpoint is stored under: the prompt's first non-blank line. */
export function sanitizeLabel(message: string): string {
  const firstLine = message.split('\n').find((line) => line.trim().length > 0) ?? ''
  return firstLine.trim().slice(0, 120) || 'agent turn'
}

/**
 * Snapshot the working tree (tracked + untracked, .gitignore respected) as a
 * hidden commit and record it under a repo-scoped checkpoint ref. Best-effort
 * with a hard time cap — returns null instead of delaying the turn.
 */
export async function createTurnCheckpoint(
  cwd: string,
  meta: Pick<TurnCheckpoint, 'sessionId' | 'provider' | 'providerInstanceId' | 'turnRequestId'> & { message?: string },
): Promise<TurnCheckpoint | null> {
  const work = (async (): Promise<TurnCheckpoint | null> => {
    // None of these four depend on each other, and every one sits on the
    // send's critical path (providers await the checkpoint before submitting).
    const [repoRoot, indexDir, head, branch] = await Promise.all([
      findRepoRoot(cwd),
      fs.mkdtemp(path.join(tmpdir(), 'brumby-ckpt-')),
      git(cwd, ['rev-parse', '--verify', 'HEAD']).catch(() => null),
      git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => undefined),
    ])
    const indexFile = path.join(indexDir, 'index')
    try {
      if (!repoRoot) return null
      const env = { GIT_INDEX_FILE: indexFile }
      await git(cwd, ['add', '-A', ...SNAPSHOT_PATHSPEC], { env })
      const tree = await git(cwd, ['write-tree'], { env })
      const label = sanitizeLabel(meta.message ?? '')
      const details = {
        sessionId: meta.sessionId,
        provider: meta.provider,
        providerInstanceId: meta.providerInstanceId,
        turnRequestId: meta.turnRequestId,
        branch,
        worktree: repoRoot,
        checkoutVerified: true,
      }
      const body = JSON.stringify(details)
      const commitArgs = ['commit-tree', tree, '-m', `${label}\n\n${body}`]
      if (head) commitArgs.push('-p', head)
      const sha = await git(cwd, commitArgs)
      const createdAt = Date.now()
      const ref = `${CHECKPOINT_REF_PREFIX}${createdAt}-${sha.slice(0, 8)}`
      await git(cwd, ['update-ref', ref, sha])
      void pruneCheckpoints(cwd).catch(() => {})
      return { ref, sha, createdAt, label, parent: head ?? undefined, ...details }
    } finally {
      await fs.rm(path.dirname(indexFile), { recursive: true, force: true }).catch(() => {})
    }
  })()

  const timeout = new Promise<null>((resolve) => {
    const timer = setTimeout(() => resolve(null), CHECKPOINT_TIMEOUT_MS)
    if (typeof timer === 'object' && timer && 'unref' in timer) (timer as { unref: () => void }).unref()
  })
  return Promise.race([work.catch(() => null), timeout])
}

/**
 * Re-stamp a checkpoint with the session id the turn actually ran under.
 *
 * A turn is addressed to the session the user clicked, but Claude's cold
 * resume realizes its own id and Brumby follows *that* one — so a
 * checkpoint stamped at submission time can name a session that no longer
 * matches anything on screen, and a per-session turn list comes back empty.
 * The snapshot itself is already correct; only its metadata is stale, so this
 * rebuilds the commit around the same tree and parent and moves the ref. The
 * ref name is left alone: it carries the creation time the list sorts on.
 */
export async function retagCheckpointSession(cwd: string, checkpoint: TurnCheckpoint, sessionId: string): Promise<TurnCheckpoint> {
  if (!sessionId || sessionId === checkpoint.sessionId) return checkpoint
  const tree = await git(cwd, ['rev-parse', `${checkpoint.sha}^{tree}`])
  const parent = await git(cwd, ['rev-parse', '--verify', `${checkpoint.sha}^`]).catch(() => null)
  const body = JSON.stringify({
    sessionId,
    provider: checkpoint.provider,
    providerInstanceId: checkpoint.providerInstanceId,
    turnRequestId: checkpoint.turnRequestId,
    branch: checkpoint.branch,
    checkoutVerified: checkpoint.checkoutVerified,
    worktree: checkpoint.worktree,
  })
  const args = ['commit-tree', tree, '-m', `${checkpoint.label}\n\n${body}`]
  if (parent) args.push('-p', parent)
  const sha = await git(cwd, args)
  await git(cwd, ['update-ref', checkpoint.ref, sha, checkpoint.sha])
  return { ...checkpoint, sha, sessionId }
}

/** Repo-scoped checkpoint list, newest first. */
export async function listTurnCheckpoints(cwd: string): Promise<TurnCheckpoint[]> {
  const out = await git(cwd, [
    'for-each-ref',
    '--sort=-refname',
    '--format=%(refname)%00%(objectname)%00%(parent)%00%(contents:subject)%00%(contents:body)',
    CHECKPOINT_REF_PREFIX,
  ]).catch(() => '')
  if (!out) return []
  // One record per line: ref/sha/parents/subject/body separated by NUL (%00), so
  // subjects with spaces stay intact; body is single-line JSON metadata.
  return out.split('\n').flatMap((line): TurnCheckpoint[] => {
    const [ref, sha, parents, subject, rawBody] = line.split('\u0000')
    if (!ref || !sha) return []
    const createdAt = Number(ref.slice(CHECKPOINT_REF_PREFIX.length).split('-')[0]) || 0
    let sessionId: string | undefined
    let provider: string | undefined
    let worktree: string | undefined
    const details: Partial<TurnCheckpoint> = { parent: parents?.split(' ')[0] || undefined }
    try {
      const parsed = JSON.parse((rawBody ?? '').trim() || '{}') as Partial<TurnCheckpoint>
      for (const key of ['providerInstanceId', 'turnRequestId', 'branch'] as const) {
        if (typeof parsed[key] === 'string') details[key] = parsed[key]
      }
      if (parsed.checkoutVerified === true) details.checkoutVerified = true
      sessionId = parsed.sessionId
      provider = parsed.provider
      worktree = typeof parsed.worktree === 'string' ? parsed.worktree : undefined
    } catch {
      // pre-metadata checkpoints — label still renders
    }
    return [{ ref, sha, createdAt, label: subject ?? '', sessionId, provider, worktree, ...details }]
  })
}

async function pruneCheckpoints(cwd: string): Promise<void> {
  const checkpoints = await listTurnCheckpoints(cwd)
  for (const stale of checkpoints.slice(CHECKPOINT_CAP_PER_REPO)) {
    await git(cwd, ['update-ref', '-d', stale.ref]).catch(() => {})
  }
}

export async function deleteTurnCheckpoint(cwd: string, ref: string): Promise<void> {
  if (!ref.startsWith(CHECKPOINT_REF_PREFIX)) throw new Error(`Not a checkpoint ref: ${ref}`)
  await git(cwd, ['update-ref', '-d', ref])
}

/**
 * Snapshot the CURRENT worktree (tracked + untracked) as a tree object, the
 * same way checkpoints are captured. Plain `git diff <sha>` can't be used for
 * "since the checkpoint" queries: it ignores untracked files entirely (new
 * files vanish, pre-existing untracked ones read as phantom deletions), so we
 * always compare tree-to-tree.
 */
export async function snapshotWorktreeTree(cwd: string): Promise<string> {
  const indexFile = path.join(await fs.mkdtemp(path.join(tmpdir(), 'brumby-ckpt-')), 'index')
  try {
    const env = { GIT_INDEX_FILE: indexFile }
    await git(cwd, ['add', '-A', ...SNAPSHOT_PATHSPEC], { env })
    return await git(cwd, ['write-tree'], { env })
  } finally {
    await fs.rm(path.dirname(indexFile), { recursive: true, force: true }).catch(() => {})
  }
}

/** What changed between a checkpoint and the working tree right now. */
export async function changesSinceCheckpoint(cwd: string, sha: string): Promise<CheckpointFileChange[]> {
  const nowTree = await snapshotWorktreeTree(cwd)
  // The pathspec also hides app data inside checkpoints taken before it was excluded from them.
  const out = await git(cwd, ['diff-tree', '-r', '--no-renames', '--name-status', sha, nowTree, ...SNAPSHOT_PATHSPEC])
  if (!out) return []
  return out.split('\n').flatMap((line): CheckpointFileChange[] => {
    const [status, ...rest] = line.split('\t')
    const filePath = rest.join('\t')
    if (!filePath || !status) return []
    const normalized = status[0]
    if (normalized !== 'A' && normalized !== 'M' && normalized !== 'D') return []
    return [{ status: normalized, path: unquoteGitPath(filePath) }]
  })
}

/**
 * Full diff text checkpoint → working tree (optionally one file), or to a later
 * checkpoint when `untilSha` is given — the next turn's snapshot bounds one turn.
 */
export async function diffSinceCheckpoint(cwd: string, sha: string, filePath?: string, untilSha?: string): Promise<string> {
  const endTree = untilSha ?? (await snapshotWorktreeTree(cwd))
  const args = ['diff', '--no-renames', sha, endTree]
  if (filePath) args.push('--', filePath)
  else args.push(...SNAPSHOT_PATHSPEC)
  return git(cwd, args)
}

/**
 * Put files back the way they were at the checkpoint. Only the worktree is
 * touched (the index is left alone). Files created after the checkpoint are
 * deleted; modified/deleted files are restored from the snapshot. With no
 * `paths`, the whole change set since the checkpoint is reverted.
 */
export async function restoreCheckpoint(cwd: string, sha: string, paths?: string[]): Promise<{ restored: number; deleted: number }> {
  const changes = await changesSinceCheckpoint(cwd, sha)
  const wanted = paths && paths.length > 0 ? new Set(paths) : null
  const selected = wanted ? changes.filter((change) => wanted.has(change.path)) : changes
  const toRestore = selected.filter((change) => change.status !== 'A').map((change) => change.path)
  const toDelete = selected.filter((change) => change.status === 'A').map((change) => change.path)
  if (toRestore.length > 0) {
    await git(cwd, ['restore', '--source', sha, '--worktree', '--', ...toRestore])
  }
  const repoRoot = (await findRepoRoot(cwd)) ?? cwd
  for (const relPath of toDelete) {
    await fs.rm(path.join(repoRoot, relPath), { force: true }).catch(() => {})
  }
  return { restored: toRestore.length, deleted: toDelete.length }
}

// ---------------------------------------------------------------------------
// Review flow: working-diff hunks, per-hunk reject, commit, PR.

/**
 * Parse `git diff HEAD` into standalone hunks (each rejectable on its own),
 * plus the untracked files (whole-file additions, rejected by deletion).
 */
export async function listWorkingDiffHunks(cwd: string): Promise<{ hunks: WorkingDiffHunk[]; untracked: string[] }> {
  const [diffText, untrackedOut] = await Promise.all([
    git(cwd, ['diff', '--no-renames', '--no-color', 'HEAD', ...SNAPSHOT_PATHSPEC]).catch(() => ''),
    // Rejecting an untracked file deletes it: the app's own databases must never be offered.
    git(cwd, ['ls-files', '--others', '--exclude-standard', ...SNAPSHOT_PATHSPEC]).catch(() => ''),
  ])
  // Without -z git quotes a non-ASCII path; these names are opened and deleted, so they must be real.
  const untracked = untrackedOut ? untrackedOut.split('\n').filter(Boolean).map(unquoteGitPath) : []
  return { hunks: parseDiffHunks(diffText), untracked }
}

/** Split unified diff text into standalone hunks, each a patch of its own. */
export function parseDiffHunks(diffText: string): WorkingDiffHunk[] {
  const hunks: WorkingDiffHunk[] = []
  let fileHeader: string[] = []
  let file = ''
  let current: { header: string; lines: string[] } | null = null
  const flush = () => {
    if (!current || !file) return
    hunks.push({
      file,
      header: current.header,
      lines: current.lines,
      patchText: `${fileHeader.join('\n')}\n${current.lines.join('\n')}\n`,
    })
    current = null
  }
  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush()
      fileHeader = [line]
      file = ''
      continue
    }
    if (line.startsWith('@@')) {
      flush()
      current = { header: line, lines: [line] }
      continue
    }
    if (current) {
      current.lines.push(line)
      continue
    }
    fileHeader.push(line)
    if (line.startsWith('+++ b/')) file = line.slice('+++ b/'.length)
    else if (line.startsWith('--- a/') && !file) file = line.slice('--- a/'.length)
  }
  flush()
  return hunks
}

/** Reverse-apply one hunk's patch to the worktree (drop that change). */
export async function rejectWorkingHunk(cwd: string, patchText: string): Promise<void> {
  await git(cwd, ['apply', '-R', '--whitespace=nowarn', '-'], { input: patchText })
}

export async function deleteUntrackedFile(cwd: string, relPath: string): Promise<void> {
  const repoRoot = (await findRepoRoot(cwd)) ?? cwd
  const target = path.join(repoRoot, relPath)
  // Only ever delete inside the repo, and only files git reports as untracked.
  const untracked = await git(cwd, ['ls-files', '--others', '--exclude-standard', '--', relPath])
  if (!untracked.trim()) throw new Error(`${relPath} is not an untracked file`)
  await fs.rm(target, { force: true })
}

/** Stage everything and commit. Returns the new commit sha. */
export async function commitAllChanges(cwd: string, message: string): Promise<string> {
  const trimmed = message.trim()
  if (!trimmed) throw new Error('Commit message is required')
  await git(cwd, ['add', '-A', ...SNAPSHOT_PATHSPEC])
  await git(cwd, ['commit', '-m', trimmed])
  return git(cwd, ['rev-parse', 'HEAD'])
}

/**
 * Push the current branch and open a PR via `gh`. On main/master, a review
 * branch is created first so the PR has a head to point at.
 */
export async function createReviewPullRequest(cwd: string, title: string): Promise<string> {
  const branch = await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch === 'main' || branch === 'master') {
    await git(cwd, ['checkout', '-b', `agent/review-${Date.now()}`])
  }
  const { runGithubPrAction } = await import('./github/prActions')
  return (await runGithubPrAction(cwd, { action: 'create', title: title.trim() || 'Agent review' })).url
}

// ---------------------------------------------------------------------------
// File history: one file's path through the turn checkpoints.

export type FileHistoryStep = {
  /** The snapshot taken before the turn this change followed. */
  checkpoint: TurnCheckpoint
  /** The next snapshot, which bounds the change; null means the working tree now. */
  until: TurnCheckpoint | null
  status: 'A' | 'M' | 'D'
  diff: string
  hunks: WorkingDiffHunk[]
  additions: number
  deletions: number
}

export type FileHistory = {
  /** Repository-relative, `/`-separated — the path every patch names. */
  relPath: string
  repoRoot: string
  /** Oldest first. Only the intervals in which the file actually changed. */
  steps: FileHistoryStep[]
  checkpointsScanned: number
}

const FILE_HISTORY_DIFF_CONCURRENCY = 4

/**
 * Every interval between two snapshots (or the last snapshot and now) in which
 * this file changed. A checkpoint is taken BEFORE a turn, so the interval that
 * starts at it is that turn's work — plus anything typed by hand before the
 * next turn began, which no snapshot can tell apart. One `cat-file` decides
 * which intervals changed; only those are diffed.
 */
export async function readFileCheckpointHistory(cwd: string, filePath: string): Promise<FileHistory> {
  const repoRoot = await findRepoRoot(cwd)
  if (!repoRoot) throw new Error('Not a git repository')
  // findRepoRoot answers with the real path, so resolve against the real path
  // too: through a symlink (macOS's /var → /private/var) the file would
  // otherwise read as outside its own repository.
  const real = (target: string) => fs.realpath(target).catch(() => target)
  const absolute = path.isAbsolute(filePath) ? await real(filePath) : path.resolve(await real(cwd), filePath)
  const relPath = path.relative(repoRoot, absolute).split(path.sep).join('/')
  if (!relPath || relPath.startsWith('..')) throw new Error(`${filePath} is outside the repository`)

  const checkpoints = (await listTurnCheckpoints(repoRoot))
    .filter((checkpoint) => !checkpoint.worktree || checkpoint.worktree === repoRoot)
    .sort((a, b) => a.createdAt - b.createdAt)
  if (checkpoints.length === 0) return { relPath, repoRoot, steps: [], checkpointsScanned: 0 }

  const nowTree = await snapshotWorktreeTree(repoRoot)
  const points = [...checkpoints.map((checkpoint) => checkpoint.sha), nowTree]
  const blobs = await readBlobIds(
    repoRoot,
    points.map((point) => `${point}:${relPath}`),
  )

  const intervals: Array<{ index: number; status: FileHistoryStep['status'] }> = []
  for (let index = 0; index < checkpoints.length; index += 1) {
    const before = blobs[index]
    const after = blobs[index + 1]
    if (before === after) continue
    intervals.push({ index, status: before === null ? 'A' : after === null ? 'D' : 'M' })
  }

  const steps: FileHistoryStep[] = new Array(intervals.length)
  let next = 0
  const worker = async () => {
    while (next < intervals.length) {
      const slot = next++
      const { index, status } = intervals[slot]!
      const diff = await git(repoRoot, ['diff', '--no-color', '--no-renames', points[index]!, points[index + 1]!, '--', relPath])
      let additions = 0
      let deletions = 0
      for (const line of diff.split('\n')) {
        if (line.startsWith('+') && !line.startsWith('+++')) additions += 1
        else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1
      }
      steps[slot] = {
        checkpoint: checkpoints[index]!,
        until: checkpoints[index + 1] ?? null,
        status,
        diff,
        hunks: parseDiffHunks(diff),
        additions,
        deletions,
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(FILE_HISTORY_DIFF_CONCURRENCY, intervals.length) }, worker))
  return { relPath, repoRoot, steps, checkpointsScanned: checkpoints.length }
}

/** Blob id for each `<tree-ish>:<path>`, or null where the path does not exist. */
async function readBlobIds(repoRoot: string, specs: string[]): Promise<Array<string | null>> {
  const out = await git(repoRoot, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], { input: `${specs.join('\n')}\n` })
  const lines = out.split('\n')
  return specs.map((_, index) => {
    const [oid, type] = (lines[index] ?? '').split(' ')
    return type === 'blob' && oid ? oid : null
  })
}

/**
 * Undo one hunk of an earlier step against the file as it is now. Applied at
 * the repository root, because the patch names repository-relative paths. It
 * fails, rather than guessing, when later edits rewrote the hunk's lines.
 */
export async function revertFileHistoryHunk(repoRoot: string, patchText: string): Promise<void> {
  try {
    await git(repoRoot, ['apply', '-R', '--whitespace=nowarn', '-'], { input: patchText })
  } catch {
    throw new Error('That change no longer applies: the lines were edited after it')
  }
}

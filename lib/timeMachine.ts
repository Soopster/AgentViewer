import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { listTurnCheckpoints, snapshotWorktreeTree, SNAPSHOT_PATHSPEC } from './checkpoints'
import { createWorktreeTask, findRepoRoot, WORKTREE_TASKS_DIR } from './worktreeTasks'
import { isAgentProvider } from './provider'
import type { HistoryRequest, HistoryResults, TimeMachineService, Moment, Change, Range } from './plugins/timeMachine'

const exec = promisify(execFile)
const hash = (v: unknown): v is string => typeof v === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v)
const limit = 192 * 1024
function preview(text: string) {
  if (text.includes('\0')) return 'Binary file · preview unavailable'
  return text.length > limit ? text.slice(0, limit) + '\n… preview truncated' : text
}
async function run(
  cwd: string,
  action: keyof HistoryRequest,
  input: HistoryRequest[keyof HistoryRequest],
  signal?: AbortSignal,
) {
  if (!isAbsolute(cwd)) throw new Error('An absolute repository path is required')
  const git = async (args: string[], dir = cwd, abort = signal) =>
    (await exec('git', args, { cwd: dir, signal: abort, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 30000 }))
      .stdout
  const root = await realpath((await git(['rev-parse', '--show-toplevel'])).trimEnd())
  async function page(dir: string, head: string | undefined, skip: number, count: number) {
    const log = head
      ? await git(
          ['log', '--first-parent', '--format=%H%x00%P%x00%ct%x00%s', '--skip=' + skip, '-n', String(count + 1), head],
          dir,
        )
      : ''
    const commits = log.trimEnd().split('\n').filter(Boolean)
    const moments: Moment[] = commits.slice(0, count).map((line) => {
      const [sha, parents, time, label] = line.split('\0')
      return {
        kind: 'commit',
        sha,
        id: 'commit:' + sha,
        parent: parents.split(' ')[0] || undefined,
        at: Number(time) * 1000,
        label: label || sha.slice(0, 8),
      }
    })
    return { commits: moments, more: commits.length > count }
  }
  if (action === 'older') {
    const { head, skip } = input as HistoryRequest['older']
    if (!hash(head) || !Number.isSafeInteger(skip) || skip < 0) throw new Error('Invalid history cursor')
    return page(root, head, skip, 100)
  }
  if (action === 'timeline') {
    const { limit: count, worktree } = input as HistoryRequest['timeline']
    if (!Number.isSafeInteger(count) || count < 1 || count > 100) throw new Error('Invalid page size')
    const worktrees = (await git(['worktree', 'list', '--porcelain', '-z']))
      .split('\0')
      .filter((x) => x.startsWith('worktree '))
      .map((x) => x.slice(9))
    const dir = worktree || root
    if (dir !== root && !worktrees.includes(dir)) throw new Error('Checkout no longer available')
    const [turns, head, branch, tree] = await Promise.all([
      listTurnCheckpoints(dir),
      git(['rev-parse', '--verify', 'HEAD'], dir)
        .then((x) => x.trim())
        .catch(() => undefined),
      git(['symbolic-ref', '--short', '-q', 'HEAD'], dir)
        .then((x) => x.trim())
        .catch(() => 'detached'),
      snapshotWorktreeTree(dir),
    ])
    const { commits: moments, more } = await page(dir, head, 0, count)
    for (const turn of turns) {
      if (turn.checkoutVerified && turn.worktree !== dir) continue
      moments.push({
        kind: 'turn',
        id: turn.ref,
        turn,
        sha: turn.sha,
        parent: turn.parent,
        at: turn.createdAt,
        label: turn.label,
        branch: turn.branch,
      })
    }
    moments.sort((a, b) => b.at - a.at)
    moments.unshift({ kind: 'now', id: 'now', label: 'Working tree', at: Date.now(), sha: tree, parent: head, branch })
    return { root: dir, branch, worktrees, moments, more, retained: turns.length }
  }
  if (action === 'context' || action === 'branch' || action === 'previewBranch') {
    const turns = await listTurnCheckpoints(root)
    if (action === 'context') {
      const t = turns.find((t) => t.ref === (input as HistoryRequest['context']).ref)
      if (!t?.sessionId || !t.providerInstanceId || !isAgentProvider(t.provider)) return null
      const { readCheckpointExchange, persistedSessionKey } = await import('./sessionPersistence')
      return readCheckpointExchange(
        persistedSessionKey(t.provider, t.sessionId, t.providerInstanceId),
        t.turnRequestId,
        t.label,
        t.createdAt,
      )
    }
    const { id } = input as HistoryRequest['branch']
    const turn = turns.find((t) => t.ref === id)
    const sha = turn?.sha ?? (id.startsWith('commit:') ? id.slice(7) : '')
    if (!hash(sha)) throw new Error('Snapshot expired')
    if (!turn) await git(['merge-base', '--is-ancestor', sha, 'HEAD'])
    const base = turn
      ? (
          await git(['rev-parse', '--verify', sha + '^']).catch(() => {
            throw new Error('Cannot branch from a snapshot without a base commit')
          })
        ).trim()
      : sha
    if (action === 'previewBranch') {
      const files = turn
        ? (await git(['diff', '--name-only', '-z', base, sha, ...SNAPSHOT_PATHSPEC], root)).split('\0').filter(Boolean)
        : []
      return {
        base,
        files,
        destination: join((await findRepoRoot(root)) ?? root, WORKTREE_TASKS_DIR, 'history-' + sha.slice(0, 10)),
      }
    }
    signal?.throwIfAborted()
    const task = await createWorktreeTask(root, 'history-' + sha.slice(0, 10), base)
    if (turn) {
      // Leave every captured change unstaged, even newly added files. No snapshot
      // commit or prompt metadata becomes part of the new branch's ancestry.
      const write = (args: string[]) => exec('git', args, { cwd: task.path })
      try {
        await write(['restore', '--source=' + sha, '--staged', '--worktree', ...SNAPSHOT_PATHSPEC])
        await write(['restore', '--source=HEAD', '--staged', ...SNAPSHOT_PATHSPEC])
      } catch (e) {
        throw new Error('Worktree created at ' + task.path + ' but snapshot restore was incomplete. ' + String(e))
      }
    }
    return { branch: task.branch, path: task.path }
  }
  if (action !== 'changes' && action !== 'file') throw new Error('Unknown history operation')
  const { a, b } = input as Range
  if ((a !== 'empty' && !hash(a)) || (b !== 'empty' && !hash(b))) throw new Error('Invalid snapshot')
  const empty = a === 'empty' || b === 'empty' ? (await git(['hash-object', '-t', 'tree', '/dev/null'])).trim() : ''
  const from = a === 'empty' ? empty : a,
    to = b === 'empty' ? empty : b
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color']
  if (action === 'changes') {
    const args = ['-z', from, to, ...SNAPSHOT_PATHSPEC]
    const [names, stats] = await Promise.all([
      git([...diff, '--name-status', ...args], root),
      git([...diff, '--numstat', ...args], root),
    ])
    const statuses = names.split('\0')
    return stats
      .split('\0')
      .filter(Boolean)
      .map((line, i): Change => {
        const [add, del, ...parts] = line.split('\t')
        return {
          status: statuses[i * 2],
          path: parts.join('\t'),
          binary: add === '-',
          added: Number(add) || 0,
          removed: Number(del) || 0,
        }
      })
  }
  const { path, view } = input as HistoryRequest['file']
  if (!path || path.split('/').some((s) => !s || s === '..' || s === '.' || s === '.agent-viewer-data'))
    throw new Error('Invalid snapshot path')
  try {
    if (view === 'diff') return preview(await git([...diff, from, to, '--', ':(literal)' + path], root))
    const rev = view === 'before' ? from : to
    const blob = rev + ':' + path
    const type = await git(['cat-file', '-t', blob], root).catch(() => null)
    if (!type) return 'File absent at this moment'
    if (type.trim() !== 'blob') return 'Submodule or directory'
    return preview(await git(['cat-file', 'blob', blob], root))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
      return 'Preview truncated · exceeds 32 MiB'
    throw e
  }
}

export const timeMachine: TimeMachineService = <K extends keyof HistoryRequest>(
  cwd: string,
  action: K,
  input: HistoryRequest[K],
  signal?: AbortSignal,
) => run(cwd, action, input, signal) as Promise<HistoryResults[K]>

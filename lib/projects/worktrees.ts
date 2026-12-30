// Where a thread works: its own git worktree, made ready by the project's setup command.
import { killProcessTree } from '../processTree.mjs'
import { execFile, spawn } from 'node:child_process'
import type { ProjectWorktree } from './model'

export const SETUP_TIMEOUT_MS = 15 * 60_000
const SETUP_OUTPUT_CHARS = 320

const git = (cwd: string, ...args: string[]) =>
  new Promise<string | null>((resolve) =>
    execFile(
      'git',
      args,
      { cwd, timeout: 15_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -oBatchMode=yes' } },
      (error, stdout) => resolve(error ? null : stdout.trim()),
    ),
  )

/** Where a thread's branch starts: the repository's default branch, not whatever happens to be checked out. */
export async function defaultBranch(repoRoot: string): Promise<string | undefined> {
  const remote = await git(repoRoot, 'rev-parse', '--abbrev-ref', 'origin/HEAD')
  const name = remote?.startsWith('origin/') ? remote.slice(7) : null
  if (!name) {
    for (const branch of ['main', 'master']) if (await git(repoRoot, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)) return branch
    return undefined
  }
  // Offline, or with no credentials at hand, the last fetched state stands.
  await git(repoRoot, 'fetch', '--quiet', 'origin', name)
  // Commits not pushed yet are part of what the person has.
  return (await git(repoRoot, 'merge-base', '--is-ancestor', `origin/${name}`, `refs/heads/${name}`)) === null ? `origin/${name}` : name
}

/** Null when the folder has no commit to branch from: work there happens in the folder itself. */
export async function createThreadWorktree(repoRoot: string, title: string, base?: string): Promise<ProjectWorktree | null> {
  if ((await git(repoRoot, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}')) === null) return null
  const task = await (await import('../worktreeTasks')).createWorktreeTask(repoRoot, title, base ?? (await defaultBranch(repoRoot)))
  return { path: task.path, branch: task.branch, repoRoot: task.repoRoot }
}

/** Runs the person's own command in a new worktree. Null when it worked, else why it did not. */
export function runSetupCommand(command: string, worktree: ProjectWorktree, signal: AbortSignal, timeoutMs = SETUP_TIMEOUT_MS): Promise<string | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve('The setup command was stopped')
      return
    }
    let output = '',
      stopped = ''
    // Its own process group, so stopping it also stops what it started.
    const child = spawn(command, {
      shell: true,
      cwd: worktree.path,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, BRUMBY_REPOSITORY: worktree.repoRoot },
    })
    const kill = (name: NodeJS.Signals) => killProcessTree(child, name)
    const stop = (why: string) => {
      if (stopped) return
      stopped = why
      kill('SIGTERM')
      setTimeout(() => kill('SIGKILL'), 3_000).unref?.()
    }
    const abort = () => stop('The setup command was stopped')
    const timer = setTimeout(() => stop(`The setup command took longer than ${Math.round(timeoutMs / 60_000)} minutes`), timeoutMs)
    const add = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-4_000)
    }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    signal.addEventListener('abort', abort, { once: true })
    const end = (failure: string | null) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      resolve(failure)
    }
    child.once('error', (error) => end(`The setup command could not start: ${error.message}`))
    // `exit`, not `close`: a server it left behind would hold its output open for ever.
    child.once('exit', (code, by) =>
      setTimeout(() => {
        // eslint-disable-next-line no-control-regex
        const tail = output
          .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
          .trim()
          .slice(-SETUP_OUTPUT_CHARS)
        end(stopped || (code === 0 ? null : `The setup command failed (${code === null ? by : `exit ${code}`})${tail ? `: ${tail}` : ''}`))
      }, 50),
    )
  })
}

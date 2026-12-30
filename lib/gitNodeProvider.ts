import { execFile } from 'child_process'
import path from 'node:path'

export class GitCommandError extends Error {
  constructor(args: string[], detail: string) {
    super(`git ${args.join(' ')} failed${detail ? `: ${detail.trim()}` : ''}`)
    this.name = 'GitCommandError'
  }
}

export function runGitCommand(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    const normalizedArgs = process.platform === 'win32' ? args.map((arg) => (arg === '/dev/null' ? 'NUL' : arg)) : args

    execFile(
      'git',
      normalizedArgs,
      {
        cwd,
        encoding: 'utf-8',
        maxBuffer: 10 * 1024 * 1024,
      },
      (err, stdout) => {
        const output = Buffer.isBuffer(stdout) ? stdout.toString('utf-8') : String(stdout ?? '')
        if (!err || output) {
          resolve(output.trimEnd())
          return
        }

        // Some git commands, notably diff --no-index, exit non-zero for a useful
        // result. Keep the fallback for runtimes that attach stdout to the error.
        if (typeof err === 'object' && err && 'stdout' in err) {
          const out = (err as { stdout?: unknown }).stdout
          if (!out) {
            resolve('')
            return
          }
          resolve(Buffer.isBuffer(out) ? out.toString('utf-8').trimEnd() : String(out).trimEnd())
          return
        }

        resolve('')
      },
    )
  })
}

/** Mutation runner: unlike read-only probes, a failed command must surface. */
export function runGitCommandStrict(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf-8',
        maxBuffer: 10 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new GitCommandError(args, String(stderr ?? '') || (err instanceof Error ? err.message : String(err))))
          return
        }
        resolve(String(stdout ?? '').trimEnd())
      },
    )
  })
}

/** Past this many changed paths, stat-ing them all costs more than the reload it would skip. */
const WATCH_FINGERPRINT_MAX_PATHS = 2_000

/**
 * One `git status` plus a stat of every changed path: cheap evidence that a
 * working-tree review has nothing new to show. The head's commit, upstream and
 * ahead/behind ride the status header, and the stats catch an edit to a file
 * that was already changed (its status line would not move). Null when the
 * answer is too large to be cheap; a caller then reloads as before.
 *
 * Every git launch costs ~10x more on Windows than on macOS, and a full review
 * read is ten or more of them, so a watcher polling every two seconds asks this first.
 */
export async function readGitWatchFingerprint(cwd: string): Promise<string | null> {
  const raw = await runGitCommand(cwd, ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '-z', '-u'])
  if (!raw) return null
  const fields = raw.split('\0')
  const paths: string[] = []
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index]!
    // Path offsets per porcelain v2 entry kind: the path follows a fixed number of space-separated fields.
    const skip = field.startsWith('1 ') ? 8 : field.startsWith('2 ') ? 9 : field.startsWith('u ') ? 10 : field.startsWith('? ') ? 1 : -1
    if (skip < 0) continue
    let at = 0
    for (let spaces = 0; spaces < skip && at >= 0; spaces++) at = field.indexOf(' ', at) + 1 || -1
    if (at > 0) paths.push(field.slice(at))
    if (field.startsWith('2 ')) index++ // a rename's origin is the next field
  }
  if (paths.length > WATCH_FINGERPRINT_MAX_PATHS) return null
  const { stat } = await import('node:fs/promises')
  const stamps = await Promise.all(
    paths.map(async (file) => {
      try {
        const s = await stat(path.join(cwd, file))
        return `${s.size}:${s.mtimeMs}`
      } catch {
        return '-'
      }
    }),
  )
  return `${raw}\n${stamps.join(',')}`
}

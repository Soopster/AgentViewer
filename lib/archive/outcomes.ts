// What reached git in the repositories the sessions worked in: your commits and
// lines, and optionally your pull requests. Opt-in, since it spawns per repository.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { runGh } from '../github/ghRunner'
import type { ArchiveRecord } from './types'

export type ArchiveRepositoryOutcome = { root: string; commits: number; added: number; removed: number; files: number; opened?: number; merged?: number }
export type ArchiveOutcomes = { repositories: ArchiveRepositoryOutcome[]; skipped: string[] }

const MAX_REPOSITORIES = 30
const CACHE_MS = 5 * 60_000
const cache = new Map<string, { at: number; value: ArchiveOutcomes }>()

const git = (cwd: string, args: string[]) =>
  new Promise<string | null>((resolve) => {
    execFile('git', ['-C', cwd, '--no-optional-locks', ...args], { timeout: 20_000, maxBuffer: 32 * 1024 * 1024 }, (error, stdout) =>
      resolve(error ? null : stdout),
    )
  })

export async function readOutcomes(records: readonly ArchiveRecord[], from: number, to: number, pullRequests: boolean): Promise<ArchiveOutcomes> {
  const directories = [...new Set(records.flatMap((record) => (record.cwd ? [record.cwd] : [])))]
  const key = JSON.stringify([directories.sort(), new Date(from).toDateString(), new Date(to).toDateString(), pullRequests])
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value
  // Clones and worktrees of one repository share a git directory and count once.
  const roots = new Map<string, string>()
  for (const directory of directories) {
    const common = (await git(directory, ['rev-parse', '--path-format=absolute', '--git-common-dir']))?.trim()
    if (common && !roots.has(common)) roots.set(common, path.basename(common) === '.git' ? path.dirname(common) : common)
    if (roots.size >= MAX_REPOSITORIES) break
  }
  const out: ArchiveOutcomes = { repositories: [], skipped: [] }
  const since = new Date(from).toISOString()
  const until = new Date(to).toISOString()
  for (const root of roots.values()) {
    const author = (await git(root, ['config', 'user.email']))?.trim()
    if (!author) {
      out.skipped.push(`${path.basename(root)}: no author email`)
      continue
    }
    const log = await git(root, [
      'log',
      '--all',
      '--no-merges',
      `--author=${author}`,
      `--since=${since}`,
      `--until=${until}`,
      '--numstat',
      '--pretty=format:@%H',
    ])
    if (log === null) {
      out.skipped.push(`${path.basename(root)}: git log failed`)
      continue
    }
    const files = new Set<string>()
    const entry: ArchiveRepositoryOutcome = { root, commits: 0, added: 0, removed: 0, files: 0 }
    for (const line of log.split('\n')) {
      if (line.startsWith('@')) {
        entry.commits += 1
        continue
      }
      const [added, removed, file] = line.split('\t')
      if (!file) continue
      entry.added += Number(added) || 0
      entry.removed += Number(removed) || 0
      files.add(file)
    }
    entry.files = files.size
    if (pullRequests) {
      const result = await runGh(root, ['pr', 'list', '--author', '@me', '--state', 'all', '--limit', '200', '--json', 'createdAt,mergedAt'])
      if (result.code !== 0) out.skipped.push(`${path.basename(root)}: pull requests unavailable`)
      else {
        const within = (value: string | null) => Boolean(value && value >= since && value <= until)
        const list = JSON.parse(result.stdout || '[]') as { createdAt: string; mergedAt: string | null }[]
        entry.opened = list.filter((pr) => within(pr.createdAt)).length
        entry.merged = list.filter((pr) => within(pr.mergedAt)).length
      }
    }
    if (entry.commits || entry.opened || entry.merged) out.repositories.push(entry)
  }
  for (const [old, entry] of cache) if (Date.now() - entry.at >= CACHE_MS) cache.delete(old)
  cache.set(key, { at: Date.now(), value: out })
  return out
}

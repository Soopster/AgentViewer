// Server half of Cost of code: finds the sessions that worked in one repository
// (any of its checkouts), reads their usage and edits from the index and the
// edited files from disk, and hands them to the pure model in ./model.ts.
//
// Node only. Reached from app/api/line-cost and the TUI's in-process service.

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { readFileEditsForSessions, readIndexedSessionCwds, readLineCostSignature, readUsageRowsForSessions } from '../sessionPersistence'
import type { UsageRow } from '../session-index/lineCost'
import type { PersistedFileEditRecord } from '../session-index/types'
import type { AgentProvider } from '../types'
import { allocateEditCosts, costByModel, fileCost, turnsForSession, type FileCost, type LineCostReport } from './model'

const execFileAsync = promisify(execFile)
const MAX_FILE_BYTES = 2 * 1024 * 1024
export const LINE_COST_MAX_FILES = 2_000
const DATA_DIR = '.brumby-data/'

type Checkout = { repoRoot: string; toplevel: string } | null

/** An edited file as the report read it: its lines today and every in-scope edit of it. */
export type RepoEditedFile = { path: string; lines: string[] | null; records: PersistedFileEditRecord[] }

declare global {
  // eslint-disable-next-line no-var
  var __brumbyLineCost:
    | {
        checkouts: Map<string, Promise<Checkout>>
        reports: Map<string, { signature: string; stamps: string; report: LineCostReport; files: RepoEditedFile[] }>
      }
    | undefined
}

function state() {
  return (globalThis.__brumbyLineCost ??= { checkouts: new Map(), reports: new Map() })
}

async function realpathOr(value: string): Promise<string> {
  try {
    return await fs.realpath(value)
  } catch {
    return value
  }
}

/** Which repository a directory belongs to (its main checkout), and which checkout it is. Cached per directory. */
export function checkoutOf(cwd: string): Promise<Checkout> {
  const cache = state().checkouts
  let pending = cache.get(cwd)
  if (!pending) {
    pending = (async (): Promise<Checkout> => {
      try {
        const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel', '--git-common-dir'], { cwd, timeout: 5_000 })
        const [toplevel, commonDir] = stdout.trim().split('\n')
        if (!toplevel || !commonDir) return null
        const common = path.resolve(cwd, commonDir)
        const repoRoot = path.basename(common) === '.git' ? path.dirname(common) : toplevel
        return { repoRoot: await realpathOr(repoRoot), toplevel: await realpathOr(toplevel) }
      } catch {
        return null
      }
    })()
    cache.set(cwd, pending)
    if (cache.size > 4_000) cache.delete(cache.keys().next().value!)
  }
  return pending
}

/** A recorded edit's path relative to its checkout, or null when it is outside it (or is the app's own data). */
function repoRelative(record: PersistedFileEditRecord, sessionCwd: string, toplevel: string): string | null {
  const abs = path.isAbsolute(record.filePath) ? record.filePath : path.resolve(sessionCwd, record.filePath)
  const rel = path.relative(toplevel, abs).split(path.sep).join('/')
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.startsWith(DATA_DIR)) return null
  return rel
}

async function readLines(absPath: string): Promise<{ lines: string[] | null; stamp: string }> {
  try {
    const stat = await fs.stat(absPath)
    const stamp = `${stat.size}:${stat.mtimeMs}`
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return { lines: null, stamp }
    const lines = (await fs.readFile(absPath, 'utf-8')).split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return { lines, stamp }
  } catch {
    return { lines: null, stamp: 'missing' }
  }
}

async function stampOf(absPath: string): Promise<string> {
  try {
    const stat = await fs.stat(absPath)
    return `${stat.size}:${stat.mtimeMs}`
  } catch {
    return 'missing'
  }
}

function emptyReport(repoRoot: string): LineCostReport {
  return {
    repoRoot,
    generatedAt: Date.now(),
    sessions: 0,
    files: [],
    truncatedFiles: 0,
    totals: { spent: 0, surviving: 0, discarded: 0, unattributed: 0, rewrites: 0, edits: 0, unpricedEdits: 0, pricedTurns: 0, unpricedTurns: 0 },
    models: [],
    coverage: [],
  }
}

/**
 * What the code in the repository holding `cwd` cost. Cached until an edit or a
 * message is indexed or an edited file changes on disk.
 */
export async function readLineCostReport(cwd: string): Promise<LineCostReport> {
  const here = await checkoutOf(path.resolve(cwd))
  if (!here) throw new Error(`${cwd} is not inside a git repository`)
  const repoRoot = here.repoRoot

  const signature = await readLineCostSignature()
  const cached = state().reports.get(repoRoot)
  if (cached && cached.signature === signature) {
    const stamps = (await Promise.all(cached.report.files.map((file: FileCost) => stampOf(path.join(repoRoot, file.path))))).join('|')
    if (stamps === cached.stamps) return cached.report
  }

  // Sessions in any checkout of this repository.
  const sessions = (
    await Promise.all(
      (await readIndexedSessionCwds()).map(async (session) => {
        const checkout = await checkoutOf(session.cwd)
        return checkout && checkout.repoRoot === repoRoot ? { ...session, toplevel: checkout.toplevel } : null
      }),
    )
  ).filter((session) => session !== null)
  if (sessions.length === 0) {
    const empty = emptyReport(repoRoot)
    state().reports.set(repoRoot, { signature, stamps: '', report: empty, files: [] })
    return empty
  }
  const sessionByKey = new Map(sessions.map((session) => [session.key, session]))
  const keys = sessions.map((session) => session.key)

  const [usageRows, edits] = await Promise.all([readUsageRowsForSessions(keys), readFileEditsForSessions(keys)])
  const rowsBySession = new Map<string, UsageRow[]>()
  for (const row of usageRows) {
    const list = rowsBySession.get(row.sessionKey)
    if (list) list.push(row)
    else rowsBySession.set(row.sessionKey, [row])
  }
  const turns = new Map([...rowsBySession].map(([key, rows]) => [key, turnsForSession(rows)]))

  // Edits by file, relative to the checkout each was made in, so a worktree's edit lands on the same file.
  const byFile = new Map<string, PersistedFileEditRecord[]>()
  const inScope: PersistedFileEditRecord[] = []
  for (const edit of edits) {
    const session = sessionByKey.get(edit.sessionKey)
    if (!session) continue
    const rel = repoRelative(edit, session.cwd, session.toplevel)
    if (!rel) continue
    inScope.push(edit)
    const list = byFile.get(rel)
    if (list) list.push(edit)
    else byFile.set(rel, [edit])
  }
  const allocation = allocateEditCosts(turns, inScope)

  // Read the busiest files first, so a truncated report keeps the ones that matter.
  const ranked = [...byFile].sort((a, b) => b[1].length - a[1].length)
  const kept = ranked.slice(0, LINE_COST_MAX_FILES)
  const read = await Promise.all(
    kept.map(async ([rel, records]) => {
      const { lines, stamp } = await readLines(path.join(repoRoot, rel))
      return { file: fileCost(rel, lines, records, allocation.editCosts), stamp, edited: { path: rel, lines, records } }
    }),
  )
  const files: FileCost[] = read.map((entry) => entry.file).sort((a, b) => b.spent - a.spent || b.edits - a.edits || a.path.localeCompare(b.path))

  const coverage = new Map<AgentProvider, { provider: AgentProvider; turns: number; pricedTurns: number }>()
  for (const [key, session] of turns) {
    const provider = sessionByKey.get(key)!.provider
    const entry = coverage.get(provider) ?? { provider, turns: 0, pricedTurns: 0 }
    for (const turn of session.turns) {
      entry.turns++
      if (turn.cost !== null) entry.pricedTurns++
    }
    coverage.set(provider, entry)
  }

  const sum = (pick: (file: FileCost) => number) => files.reduce((total, file) => total + pick(file), 0)
  const report: LineCostReport = {
    repoRoot,
    generatedAt: Date.now(),
    sessions: sessions.length,
    files,
    truncatedFiles: ranked.length - kept.length,
    totals: {
      spent: sum((file) => file.spent),
      surviving: sum((file) => file.surviving),
      discarded: sum((file) => file.discarded),
      unattributed: allocation.unattributed,
      rewrites: sum((file) => file.rewrites),
      edits: sum((file) => file.edits),
      unpricedEdits: sum((file) => file.unpricedEdits),
      pricedTurns: allocation.pricedTurns,
      unpricedTurns: allocation.unpricedTurns,
    },
    models: costByModel(files),
    coverage: [...coverage.values()].sort((a, b) => b.turns - a.turns),
  }
  // Stamps in the order of report.files, which is what the cache check re-reads.
  const stampByPath = new Map(read.map((entry) => [entry.file.path, entry.stamp]))
  const editedByPath = new Map(read.map((entry) => [entry.file.path, entry.edited]))
  state().reports.set(repoRoot, {
    signature,
    stamps: files.map((file) => stampByPath.get(file.path)).join('|'),
    report,
    files: files.map((file) => editedByPath.get(file.path)!),
  })
  return report
}

/** One file's line of the report: what it cost and how much of that is still in it. */
export async function readFileLineCost(file: string, cwd: string | null): Promise<FileCost | null> {
  const base = cwd && path.isAbsolute(cwd) ? cwd : process.cwd()
  const abs = await realpathOr(path.isAbsolute(file) ? file : path.resolve(base, file))
  const checkout = await checkoutOf(path.dirname(abs))
  if (!checkout) return null
  const report = await readLineCostReport(path.dirname(abs))
  const rel = path.relative(checkout.toplevel, abs).split(path.sep).join('/')
  return report.files.find((entry) => entry.path === rel) ?? null
}

/**
 * The edited files behind the repository's report (in the report's order), for
 * other views of the same attribution — Comprehension reads which lines agents
 * own from these rather than reading the index and the disk a second time.
 */
export async function readRepoEditedFiles(cwd: string): Promise<{ report: LineCostReport; files: RepoEditedFile[] }> {
  const report = await readLineCostReport(cwd)
  return { report, files: state().reports.get(report.repoRoot)?.files ?? [] }
}

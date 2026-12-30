// What every report shares: the window, grouping and the small formatters.
import { fmtNum } from '../../analytics'
import { pathBasename } from '../../projectPaths'
import { localDay } from '../derive'
import type { ArchiveControl, ArchiveRecord, ArchiveRef, ArchiveRequest, ArchiveTone, UsageBucket } from '../types'

export const ROW_LIMIT = 100
export const DAY_MS = 86_400_000
/** A lone message still occupied the agent for a moment. */
export const MIN_SPAN_MS = 30_000
export const SERIES_LIMIT = 8
export const CHART_COLUMNS = 90
export const GRADE_LETTERS = ['A', 'B', 'C', 'D', 'F']
export const GRADE_TONE: Record<string, ArchiveTone | undefined> = { A: 'good', B: 'good', C: 'warn', D: 'bad', F: 'bad' }
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** The project a directory belongs to: a worktree under a repository counts as that repository. */
export function projectRoot(cwd: string | null): string {
  if (!cwd) return ''
  return cwd
    .replace(/^\/private(?=\/(?:var|tmp)\/)/, '')
    .replace(/[\\/](?:\.claude[\\/]|\.brumby[\\/])?\.?worktrees[\\/].*$/, '')
    .replace(/[\\/]+$/, '')
}

export const projectName = (root: string) => pathBasename(root) || '(no project)'
export const refOf = (record: ArchiveRecord, messageUuid?: string): ArchiveRef | undefined =>
  record.imported ? undefined : { provider: record.provider, sessionId: record.sessionId, providerInstanceId: record.providerInstanceId, messageUuid }
export const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—')
export const when = (ms: number) => (ms ? `${localDay(ms).slice(5)} ${new Date(ms).toTimeString().slice(0, 5)}` : '—')
export const plural = (n: number, word: string) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`

export type Window = { records: ArchiveRecord[]; from: number; to: number; now: number; fromDay: string; toDay: string }

export type ReportContext = {
  request: ArchiveRequest
  view: string
  window: Window
  /** A control's chosen value, registering the control for the toolbar or a panel header. */
  option: (id: string, label: string, choices: [string, string][], fallback?: string) => string
}

export const inRange = (window: Window, at: number) => at >= window.from && at <= window.to
export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0)
export function quantile(values: number[], p: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
}

export type Totals = { cost: number; input: number; output: number; cacheRead: number; cacheWrite: number; unpriced: number; sessions: Set<string> }
export const noTotals = (): Totals => ({ cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, unpriced: 0, sessions: new Set() })
export const tokensOf = (t: Totals) => t.input + t.output + t.cacheRead + t.cacheWrite

export function addUsage(into: Totals, bucket: UsageBucket, key: string): void {
  into.input += bucket.input
  into.output += bucket.output
  into.cacheRead += bucket.cacheRead
  into.cacheWrite += bucket.cacheWrite
  into.sessions.add(key)
  if (bucket.cost === null) into.unpriced += bucket.input + bucket.output + bucket.cacheRead + bucket.cacheWrite
  else into.cost += bucket.cost
}

export function usageBy(
  records: ArchiveRecord[],
  fromDay: string,
  toDay: string,
  keyOf: (record: ArchiveRecord, bucket: UsageBucket) => string,
): Map<string, Totals> {
  const groups = new Map<string, Totals>()
  for (const record of records) {
    for (const bucket of record.usage) {
      if (bucket.day < fromDay || bucket.day > toDay) continue
      const key = keyOf(record, bucket)
      const group = groups.get(key) ?? noTotals()
      addUsage(group, bucket, record.key)
      groups.set(key, group)
    }
  }
  return groups
}

export const sumUsage = (records: ArchiveRecord[], fromDay: string, toDay: string) => usageBy(records, fromDay, toDay, () => '').get('') ?? noTotals()

/** Day keys from `from` (or the earliest given) to `to`, so a quiet day keeps its place. */
export function dayAxis(from: number, to: number, days: Iterable<string>): string[] {
  const seen = [...days].sort()
  const first = from || (seen[0] ? new Date(`${seen[0]}T12:00:00`).getTime() : to)
  const out: string[] = []
  const cursor = new Date(first)
  cursor.setHours(12, 0, 0, 0)
  const last = localDay(to)
  for (let guard = 0; guard < 1500; guard += 1) {
    const day = localDay(cursor.getTime())
    out.push(day)
    if (day >= last) break
    cursor.setDate(cursor.getDate() + 1)
  }
  return out
}

/** Folds a long axis into at most `limit` columns, labelled by their first day. */
export function columns(axis: string[], limit = CHART_COLUMNS): { labels: string[]; of: Map<string, number> } {
  const size = Math.max(1, Math.ceil(axis.length / limit))
  const labels: string[] = []
  const of = new Map<string, number>()
  axis.forEach((day, index) => {
    if (index % size === 0) labels.push(day)
    of.set(day, labels.length - 1)
  })
  return { labels, of }
}

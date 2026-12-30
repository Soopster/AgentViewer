// Closed UTC periods as documents for other tools: what ran in each hour, what
// it cost, and a checksum of the contents.
import { createHash } from 'node:crypto'
import { projectName, projectRoot } from './reports/shared'
import type { ArchiveRecord } from './types'

const HOUR = 3_600_000
const SLOT = 5 * 60_000

type Totals = {
  agentMinutes: number
  sessions: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number
  unpricedTokens: number
}
const empty = (): Totals => ({
  agentMinutes: 0,
  sessions: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
  unpricedTokens: 0,
})

function hourDocument(records: readonly ArchiveRecord[], start: number) {
  const end = start + HOUR
  const totals = empty()
  const groups = { byModel: new Map<string, Totals>(), byAgent: new Map<string, Totals>(), byProject: new Map<string, Totals>() }
  const group = (map: Map<string, Totals>, key: string) => map.get(key) ?? map.set(key, empty()).get(key)!
  const buckets = Array.from({ length: HOUR / SLOT }, (_, at) => ({ start: new Date(start + at * SLOT).toISOString(), agentMinutes: 0, agents: 0 }))
  for (const record of records) {
    const usage = record.usage.filter((bucket) => bucket.at !== undefined && bucket.at >= start && bucket.at < end)
    let minutes = 0
    const busy = new Set<number>()
    for (const [from, to] of record.intervals) {
      for (let at = 0; at < buckets.length; at += 1) {
        const overlap = Math.min(to, start + (at + 1) * SLOT) - Math.max(from, start + at * SLOT)
        if (overlap <= 0) continue
        minutes += overlap / 60_000
        buckets[at].agentMinutes += overlap / 60_000
        busy.add(at)
      }
    }
    for (const at of busy) buckets[at].agents += 1
    if (!minutes && !usage.length) continue
    const agent = group(groups.byAgent, record.provider)
    const project = group(groups.byProject, projectName(projectRoot(record.cwd)))
    for (const total of [totals, agent, project]) {
      total.sessions += 1
      total.agentMinutes += minutes
    }
    for (const bucket of usage) {
      const model = group(groups.byModel, bucket.model)
      for (const total of [totals, agent, project, model]) {
        total.inputTokens += bucket.input
        total.outputTokens += bucket.output
        total.cacheReadTokens += bucket.cacheRead
        total.cacheWriteTokens += bucket.cacheWrite
        total.costUsd += bucket.cost ?? 0
        if (bucket.cost === null) total.unpricedTokens += bucket.input + bucket.output
      }
    }
  }
  const named = (map: Map<string, Totals>) => [...map].sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) => ({ name, ...value }))
  const body = {
    schemaVersion: 1,
    period: new Date(start).toISOString().slice(0, 13).replace('T', '-'),
    hasData: totals.sessions > 0,
    totals,
    peakAgents: Math.max(...buckets.map((bucket) => bucket.agents)),
    buckets,
    byModel: named(groups.byModel),
    byAgent: named(groups.byAgent),
    byProject: named(groups.byProject),
  }
  return { ...body, digest: `sha256:${createHash('sha256').update(JSON.stringify(body)).digest('hex')}` }
}

const day = (value: string) => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN
  if (Number.isNaN(at)) throw new Error('Give a day as YYYY-MM-DD.')
  return at
}

export function periodDocuments(records: readonly ArchiveRecord[], kind: 'hour' | 'day' | 'digest', values: string[], now = Date.now()) {
  let from: number
  let to: number
  if (kind === 'hour') {
    const match = /^(\d{4}-\d{2}-\d{2})-([01]\d|2[0-3])$/.exec(values[0])
    if (!match) throw new Error('Give an hour as YYYY-MM-DD-HH.')
    from = day(match[1]) + Number(match[2]) * HOUR
    to = from + HOUR
    if (to > now) throw new Error('That hour has not ended.')
  } else {
    from = day(values[0])
    to = day(values[kind === 'day' ? 0 : 1]) + 24 * HOUR
    if (to <= from) throw new Error('--to is before --from.')
    if (to - from > 366 * 24 * HOUR) throw new Error('At most a year at a time.')
    // Only hours that have ended.
    to = Math.min(to, now - (now % HOUR))
  }
  const hours = Array.from({ length: Math.max(0, (to - from) / HOUR) }, (_, at) => hourDocument(records, from + at * HOUR))
  if (kind === 'hour') return hours[0]
  // A digest lists each hour's checksum, so a reader can tell which ones changed.
  return kind === 'day' ? hours : hours.map(({ period, digest, hasData }) => ({ period, digest, hasData }))
}

// Usage billed outside the agents' own histories: Cursor's Admin API and xAI's
// usage CSV. Events are kept once each and reported as imported sessions.
import { readFile } from 'node:fs/promises'
import { parseCsv } from './csv'
import { deriveRecord } from '../archive/derive'
import type { ArchiveRecord, UsageBucket } from '../archive/types'
import type { AgentProvider } from '../types'
import { panelPath, readJson, updateJson } from './jsonFile'

export type UsageEvent = {
  agent: string
  at: number
  model: string
  session: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
}
type Events = Record<string, UsageEvent>
const file = () => panelPath('usage-imports.json')

async function keep(found: [string, UsageEvent][]): Promise<{ added: number; total: number }> {
  let added = 0
  await updateJson<Events>(file(), {}, (events) => {
    added = new Set(found.map(([key]) => key).filter((key) => !events[key])).size
    return { ...events, ...Object.fromEntries(found) }
  })
  return { added, total: found.length }
}

const count = (value: unknown) => {
  const number = Number(value ?? 0)
  if (!Number.isInteger(number) || number < 0) throw new Error(`Not a token count: ${String(value)}`)
  return number
}

/** xAI's usage export. `Pricing Contracted` is the line's price in dollars. */
export async function importXaiCsv(target: string) {
  const [header = [], ...rows] = parseCsv(await readFile(target, 'utf8'))
  const columns = new Map(header.map((name, at) => [name.replace(/^﻿/, ''), at]))
  for (const name of ['Billing Item ID', 'Event Time', 'Product', 'Usage', 'Pricing Currency', 'Pricing Contracted', 'Model']) {
    if (!columns.has(name)) throw new Error(`The CSV has no “${name}” column.`)
  }
  return keep(
    rows.map((row, line): [string, UsageEvent] => {
      const get = (name: string) => row[columns.get(name)!] ?? ''
      const at = Date.parse(get('Event Time'))
      const cost = Number(get('Pricing Contracted'))
      if (!get('Billing Item ID').trim() || Number.isNaN(at) || !Number.isFinite(cost) || get('Pricing Currency') !== 'USD')
        throw new Error(`Line ${line + 2} is not a USD usage line.`)
      const usage = JSON.parse(get('Usage')) as Record<string, string>
      const of = (...names: string[]) => count(names.map((name) => usage[name]).find((value) => value !== undefined))
      return [
        `xai:${get('Billing Item ID')}`,
        {
          agent: get('Product') === 'grok-build' ? 'grok' : get('Product'),
          at,
          model: get('Model'),
          session: '',
          cost,
          input: of('Prompt text tokens', 'prompt-text-tokens'),
          output: of('Completion text tokens', 'completion-text-tokens'),
          cacheRead: of('Cached prompt text tokens', 'cached-prompt-text-tokens'),
          cacheWrite: of('cache-write-text-tokens'),
        },
      ]
    }),
  )
}

type CursorEvent = {
  conversationId?: string
  timestamp: string
  model?: string
  tokenUsage?: Record<string, number>
  chargedCents?: number
  userEmail?: string
}

/** Cursor team usage, for the days asked. Needs a team admin key. */
export async function importCursorUsage({
  key,
  days = 30,
  email,
  base = 'https://api.cursor.com',
  wait = 1000,
}: {
  key: string
  days?: number
  email?: string
  base?: string
  wait?: number
}) {
  const end = Date.now()
  const start = end - days * 86_400_000
  const found: [string, UsageEvent][] = []
  for (let page = 1, tries = 0; ;) {
    const response = await fetch(`${base}/teams/filtered-usage-events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
      body: JSON.stringify({ startDate: start, endDate: end, page, pageSize: 100, ...(email ? { email } : {}) }),
    })
    if ((response.status === 429 || response.status >= 500) && ++tries < 5) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(Number(response.headers.get('retry-after')) || tries * 2, 60) * wait))
      continue
    }
    if (!response.ok) throw new Error(`Cursor answered ${response.status}`)
    const body = (await response.json()) as { usageEvents?: CursorEvent[]; usageEventsDisplay?: CursorEvent[] }
    const events = body.usageEvents?.length ? body.usageEvents : (body.usageEventsDisplay ?? [])
    for (const event of events) {
      const at = Number(event.timestamp) || Date.parse(event.timestamp)
      const usage = event.tokenUsage ?? {}
      const entry = {
        agent: 'cursor',
        at,
        model: event.model || 'unknown',
        session: event.conversationId ?? '',
        cost: (event.chargedCents ?? 0) / 100,
        input: count(usage.inputTokens),
        output: count(usage.outputTokens),
        cacheRead: count(usage.cacheReadTokens),
        cacheWrite: count(usage.cacheWriteTokens),
      }
      found.push([`cursor:${at}:${entry.session}:${entry.model}:${entry.input}:${entry.output}:${event.userEmail ?? ''}`, entry])
    }
    if (events.length < 100) break
    page += 1
    tries = 0
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
  return keep(found)
}

const localDay = (at: number) => {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** One imported record per conversation, or per day where the source names none. */
export async function importedUsageRecords(): Promise<ArchiveRecord[]> {
  const events = Object.values(await readJson<Events>(file(), {}))
  const sessions = new Map<string, UsageEvent[]>()
  for (const event of events) {
    const id = `${event.agent}:${event.session || localDay(event.at)}`
    sessions.set(id, [...(sessions.get(id) ?? []), event])
  }
  return [...sessions].map(([id, found]) => {
    const buckets = new Map<string, UsageBucket>()
    for (const event of found) {
      const at = event.at - (event.at % 3_600_000)
      const bucket = buckets.get(`${at} ${event.model}`) ?? {
        day: localDay(event.at),
        at,
        model: event.model,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        cost: 0,
      }
      bucket.input += event.input
      bucket.output += event.output
      bucket.cacheRead += event.cacheRead
      bucket.cacheWrite += event.cacheWrite
      bucket.cost = (bucket.cost ?? 0) + event.cost
      buckets.set(`${at} ${event.model}`, bucket)
    }
    const times = found.map((event) => event.at)
    const record = deriveRecord(
      {
        key: `usage:${id}`,
        provider: found[0].agent as AgentProvider,
        sessionId: id,
        title: `${found[0].agent} usage ${localDay(Math.min(...times))}`,
        cwd: null,
        modified: Math.max(...times),
      },
      [],
    )
    return { ...record, startedAt: Math.min(...times), endedAt: Math.max(...times), usage: [...buckets.values()], imported: true }
  })
}

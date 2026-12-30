// Activity: when agents ran — concurrency, active and agent time, and the
// sessions and projects behind it.
import { fmtCost, fmtDuration, fmtNum } from '../../analytics'
import { localDay } from '../derive'
import type { ArchiveBlock, ArchiveRecord } from '../types'
import {
  CHART_COLUMNS,
  DAY_MS,
  SERIES_LIMIT,
  WEEKDAYS,
  columns,
  dayAxis,
  projectName,
  projectRoot,
  refOf,
  usageBy,
  when,
  type ReportContext,
  type Window,
} from './shared'
import { concurrency, spansIn, weekGrid, type Span } from './spans'

const HOUR_MS = 3_600_000
const MEASURES: [string, string][] = [
  ['concurrency', 'Concurrency'],
  ['user', 'User messages'],
  ['assistant', 'Assistant messages'],
]

export function activityReport({ window, option }: ReportContext): ArchiveBlock[] {
  const automation = option('automation', 'Sessions', [
    ['all', 'All sessions'],
    ['interactive', 'Interactive'],
    ['automated', 'Automated'],
  ])
  const filtered =
    automation === 'all'
      ? window
      : { ...window, records: window.records.filter((record) => (record.health.archetype === 'automation') === (automation === 'automated')) }
  const spans = spansIn(filtered)
  const active = new Map<string, ArchiveRecord>()
  for (const span of spans) active.set(span.record.key, span.record)
  const records = [...active.values()]
  const load = concurrency(spans)
  const grid = weekGrid()
  const perProject = new Map<string, number>()
  const minutes = new Map<string, { ms: number; first: number; last: number }>()
  const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value)
  for (const span of spans) {
    const ms = span.end - span.start
    add(perProject, projectRoot(span.record.cwd), ms)
    const own = minutes.get(span.record.key) ?? { ms: 0, first: span.start, last: span.end }
    minutes.set(span.record.key, { ms: own.ms + ms, first: Math.min(own.first, span.start), last: Math.max(own.last, span.end) })
    // Split at hour boundaries so a long span fills every hour it covered.
    for (let at = span.start; at < span.end;) {
      const date = new Date(at)
      const next = Math.min(span.end, new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours() + 1).getTime())
      const step = next > at ? next : span.end
      grid.add(localDay(at), date.getHours(), (step - at) / 60_000)
      at = step
    }
  }
  const known = new Map(records.map((record) => [record.key, record]))
  const usage = usageBy(records, window.fromDay, window.toDay, (record) => record.key)
  let cost = 0
  for (const value of usage.values()) cost += value.cost
  const interactive = records.filter((record) => record.health.archetype !== 'automation').length
  const automated = (record: ArchiveRecord) => record.health.archetype === 'automation'
  const idle = window.from ? Math.max(0, window.to - window.from - load.activeMs) : 0
  const measure = option('measure', 'Chart', MEASURES)
  const breakdown = option('breakdown', 'Breakdown', [
    ['project', 'Project'],
    ['model', 'Model'],
    ['agent', 'Agent'],
  ])
  const weigh = option('weigh', 'Weigh by', [
    ['minutes', 'Agent-min'],
    ['cost', 'Cost'],
  ])
  const keyOf = (record: ArchiveRecord, model: string) => (breakdown === 'model' ? model : breakdown === 'agent' ? record.provider : projectRoot(record.cwd))
  // Each row split by who drove the work.
  const split = new Map<string, [number, number]>()
  const credit = (record: ArchiveRecord, key: string, value: number) => {
    const own = split.get(key) ?? [0, 0]
    own[automated(record) ? 1 : 0] += value
    split.set(key, own)
  }
  if (weigh === 'minutes')
    for (const span of spans) credit(span.record, keyOf(span.record, span.record.usage.at(-1)?.model ?? 'unknown'), span.end - span.start)
  else
    for (const record of records) {
      for (const bucket of record.usage)
        if (bucket.day >= window.fromDay && bucket.day <= window.toDay && bucket.cost) credit(record, keyOf(record, bucket.model), bucket.cost)
    }
  const splitBy = option('split', 'Split by', [
    ['kind', 'Kind'],
    ['agent', 'Agent'],
  ])

  return [
    {
      kind: 'tiles',
      tiles: [
        { label: 'Peak concurrency', value: String(load.peak), detail: load.peak ? `at ${when(load.at)}` : undefined, strong: true },
        { label: 'Active', value: fmtDuration(load.activeMs), detail: idle ? `${fmtDuration(idle)} idle` : undefined },
        {
          label: 'Agent-minutes',
          value: fmtNum(load.agentMs / 60_000),
          detail: load.activeMs ? `${(load.agentMs / load.activeMs).toFixed(1)}× parallel` : undefined,
        },
        { label: 'Sessions', value: fmtNum(records.length), detail: `${interactive} interactive / ${records.length - interactive} automated` },
        { label: 'Projects', value: String(perProject.size) },
        { label: 'Models', value: String(new Set(records.flatMap((record) => record.usage.map((bucket) => bucket.model))).size) },
        { label: 'Total Cost', value: fmtCost(cost) },
      ],
    },
    measure === 'concurrency'
      ? concurrencyChart(
          splitBy === 'kind' ? [...spans, ...subagentSpans(filtered)] : spans,
          window,
          splitBy === 'kind' ? (span) => (span.subagent ? 'Subagents' : automated(span.record) ? 'Automated' : 'Interactive') : (span) => span.record.provider,
        )
      : messageChart(records, window, measure as 'user' | 'assistant'),
    { kind: 'heatmap', half: true, title: 'Agent minutes by day and hour', noun: 'agent minutes', rowLabels: WEEKDAYS, values: grid.values },
    {
      kind: 'bars',
      half: true,
      controls: ['breakdown', 'weigh'],
      title: weigh === 'cost' ? 'Cost breakdown' : 'Agent time breakdown',
      empty: 'No activity in this range.',
      rows: [...split]
        .sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1])
        .slice(0, 12)
        .map(([key, [own, auto]]) => ({
          label: breakdown === 'project' ? projectName(key) : key,
          value: own + auto,
          text: weigh === 'cost' ? fmtCost(own + auto) : fmtDuration(own + auto),
          detail: auto ? `${Math.round((auto / (own + auto)) * 100)}% automated` : undefined,
          parts: [
            { label: 'Interactive', value: own, color: 0 },
            { label: 'Automated', value: auto, color: 2 },
          ],
        })),
    },
    {
      kind: 'table',
      title: 'Sessions',
      empty: 'No activity in this range.',
      columns: [
        { label: 'Session', grow: true },
        { label: 'Kind' },
        { label: 'Model' },
        { label: 'Project' },
        { label: 'Agent' },
        { label: 'Agent-min', align: 'right' },
        { label: 'Cost', align: 'right' },
        { label: 'Window' },
      ],
      rows: [...minutes]
        .sort((a, b) => b[1].ms - a[1].ms)
        .slice(0, 50)
        .map(([key, value]) => {
          const record = known.get(key)!
          const own = [...new Set(record.usage.map((bucket) => bucket.model))]
          const spent = usage.get(key)
          return {
            cells: [
              record.title,
              automated(record) ? 'Auto' : '',
              own.length > 1 ? 'mixed' : (own[0] ?? '—'),
              projectName(projectRoot(record.cwd)),
              record.provider,
              fmtNum(value.ms / 60_000),
              spent ? fmtCost(spent.cost) : '—',
              `${when(value.first)}–${when(value.last)}`,
            ],
            ref: refOf(record),
          }
        }),
    },
  ]
}

function messageChart(records: ArchiveRecord[], window: Window, role: 'user' | 'assistant'): ArchiveBlock {
  // User messages count only interactive conversations.
  const own = role === 'user' ? records.filter((record) => record.health.archetype !== 'automation') : records
  const agents = [...new Set(own.map((record) => record.provider))].sort()
  const hourly = window.to - window.from <= 2 * DAY_MS
  const days = dayAxis(
    window.from,
    window.to,
    own.flatMap((record) => record.days.map((day) => day.day)),
  )
  const axis = columns(days)
  const labels = hourly ? days.flatMap((day) => Array.from({ length: 24 }, (_, hour) => `${day.slice(5)} ${String(hour).padStart(2, '0')}:00`)) : axis.labels
  const series = agents.map((name, color) => ({ name, color: color % SERIES_LIMIT, values: new Array<number>(labels.length).fill(0) }))
  for (const record of own) {
    const values = series[agents.indexOf(record.provider)].values
    for (const day of record.days) {
      if (day.day < window.fromDay || day.day > window.toDay) continue
      if (hourly) {
        // Only totals are kept per hour, so an hour is shared by the day's split.
        const share = day[role] / Math.max(1, day.user + day.assistant + day.other)
        day.hours.forEach((count, hour) => {
          values[days.indexOf(day.day) * 24 + hour] += Math.round(count * share)
        })
      } else values[axis.of.get(day.day)!] += day[role]
    }
  }
  return {
    kind: 'chart',
    controls: ['measure'],
    title: role === 'user' ? 'User messages' : 'Assistant messages',
    unit: 'count',
    labels,
    series,
    empty: 'No messages in this range.',
  }
}

/** The most agents of each kind working at once, per slice of the range. */
/** Subagents run beside the session that started them. */
function subagentSpans({ records, from, to }: Window): KindSpan[] {
  return records.flatMap((record) =>
    (record.subagentRuns ?? []).flatMap(([start, end]) => {
      const clipped = { start: Math.max(start, from), end: Math.min(end, to), record, subagent: true }
      return clipped.end > clipped.start ? [clipped] : []
    }),
  )
}

type KindSpan = Span & { subagent?: boolean }

function concurrencyChart(spans: KindSpan[], window: Window, nameOf: (span: KindSpan) => string): ArchiveBlock {
  const from = window.from || spans.reduce((first, span) => Math.min(first, span.start), window.to)
  const step =
    [HOUR_MS / 4, HOUR_MS, 2 * HOUR_MS, 6 * HOUR_MS, 12 * HOUR_MS, DAY_MS, 7 * DAY_MS].find((size) => (window.to - from) / size <= CHART_COLUMNS) ?? 30 * DAY_MS
  const count = Math.max(1, Math.ceil((window.to - from) / step))
  const labels = Array.from({ length: count }, (_, index) => {
    const at = from + index * step
    return step < DAY_MS && window.to - from <= 2 * DAY_MS ? new Date(at).toTimeString().slice(0, 5) : localDay(at)
  })
  const agents = [...new Set(spans.map((span) => nameOf(span)))].sort().reverse()
  const series = agents.map((name, color) => ({ name, color: color % SERIES_LIMIT, values: new Array<number>(count).fill(0) }))
  // One pass over the edges; at each new peak of a slice the split by agent is recorded.
  const edges = spans
    .flatMap((span) => {
      const agent = agents.indexOf(nameOf(span))
      return [
        [span.start, 1, agent],
        [span.end, -1, agent],
      ]
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const live = new Array<number>(agents.length).fill(0)
  const best = new Array<number>(count).fill(0)
  let total = 0
  let column = 0
  const record = (index: number) => {
    if (index < 0 || index >= count || total <= best[index]) return
    best[index] = total
    series.forEach((entry, agent) => {
      entry.values[index] = live[agent]
    })
  }
  for (const [time, change, agent] of edges) {
    const next = Math.min(count - 1, Math.floor((time - from) / step))
    // Slices passed over while agents kept working still hold them.
    while (column < next) {
      column += 1
      record(column)
    }
    live[agent] += change
    total += change
    record(column)
  }
  return {
    kind: 'chart',
    controls: ['measure', 'split'],
    title: 'Concurrency',
    unit: 'count',
    labels,
    series,
    caption: `peak agents at once per ${step >= DAY_MS ? `${Math.round(step / DAY_MS)}d` : step >= HOUR_MS ? `${step / HOUR_MS}h` : `${step / 60_000}m`}`,
    empty: 'No activity in this range.',
  }
}

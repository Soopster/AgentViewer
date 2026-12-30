// Usage & costs: cards, cost over time, attribution, pairwise comparison, top
// sessions, cache efficiency and which agents report usage at all.
import { fmtCost, fmtNum, knownPriceForModel } from '../../analytics'
import { localDay } from '../derive'
import type { ArchiveBlock, ArchiveRecord, UsageBucket } from '../types'
import { RANGE_DAYS } from '../types'
import {
  DAY_MS,
  SERIES_LIMIT,
  columns,
  dayAxis,
  pct,
  projectName,
  projectRoot,
  refOf,
  sumUsage,
  tokensOf,
  usageBy,
  type ReportContext,
  type Totals,
} from './shared'

const TOKEN_FIELDS = [
  ['input', 'Input'],
  ['cacheWrite', 'Cache writes'],
  ['cacheRead', 'Cached read'],
  ['output', 'Output'],
] as const

export function usageReport({ request, view, window, option }: ReportContext): ArchiveBlock[] {
  const { records, from, now, fromDay, toDay } = window
  if (view === 'coverage') return coverage(records, from, fromDay, toDay)

  const metric = option('metric', 'Metric', [
    ['cost', 'Cost'],
    ['tokens', 'Tokens'],
  ])
  const group = option('group', 'Group', [
    ['project', 'Project'],
    ['model', 'Model'],
    ['agent', 'Agent'],
  ])
  const tokenType =
    metric === 'tokens' ? option('tokens', 'Token type', [['all', 'All'], ...TOKEN_FIELDS.map(([id, label]) => [id, label] as [string, string])]) : 'all'
  const bucketValue = (bucket: UsageBucket) =>
    metric === 'cost'
      ? (bucket.cost ?? 0)
      : tokenType === 'all'
        ? bucket.input + bucket.output + bucket.cacheRead + bucket.cacheWrite
        : bucket[tokenType as 'input']
  const metricOf = (totals: Totals) => (metric === 'cost' ? totals.cost : tokenType === 'all' ? tokensOf(totals) : totals[tokenType as 'input'])
  const format = (value: number) => (metric === 'cost' ? fmtCost(value) : fmtNum(value))
  const text = (totals: Totals) => (metric === 'cost' && !totals.cost && totals.unpriced ? 'no price' : format(metricOf(totals)))
  const nameOf = (record: ArchiveRecord, bucket: UsageBucket) =>
    group === 'model' ? bucket.model : group === 'agent' ? record.provider : projectRoot(record.cwd)
  const label = (key: string) => (group === 'project' ? projectName(key) : key)

  const totals = sumUsage(records, fromDay, toDay)
  const groups = [...usageBy(records, fromDay, toDay, nameOf)].sort((a, b) => metricOf(b[1]) - metricOf(a[1]))
  const colorOf = new Map(groups.map(([key], index) => [key, Math.min(index, SERIES_LIMIT - 1)]))
  const daily = usageBy(records, fromDay, toDay, (_, bucket) => bucket.day)
  const days = request.from ? Math.round((window.to - from) / DAY_MS) : request.range === 'all' ? daily.size : RANGE_DAYS[(request.range ?? '30d') as '30d']
  let change = ''
  if (from) {
    const previous = metricOf(sumUsage(records, localDay(from - days * DAY_MS + DAY_MS / 2), localDay(from - DAY_MS / 2)))
    if (previous > 0) change = `${metricOf(totals) >= previous ? '+' : '−'}${Math.round((Math.abs(metricOf(totals) - previous) / previous) * 100)}% vs prior`
  }
  const peak = [...daily].sort((a, b) => metricOf(b[1]) - metricOf(a[1]))[0]
  const promptTokens = totals.input + totals.cacheRead + totals.cacheWrite
  const projects = new Set<string>()
  const models = new Set<string>()
  let saved = 0
  const axis = columns(dayAxis(from, window.to, daily.keys()))
  const stacked = new Map<number, number[]>()
  for (const record of records) {
    for (const bucket of record.usage) {
      if (bucket.day < fromDay || bucket.day > toDay) continue
      projects.add(projectRoot(record.cwd))
      models.add(bucket.model)
      const price = knownPriceForModel(bucket.model)
      if (price) saved += (bucket.cacheRead * (price.in - (price.cacheRead ?? price.in))) / 1_000_000
      const column = axis.of.get(bucket.day)
      if (column === undefined) continue
      const color = colorOf.get(nameOf(record, bucket)) ?? SERIES_LIMIT - 1
      const values = stacked.get(color) ?? new Array<number>(axis.labels.length).fill(0)
      values[column] += bucketValue(bucket)
      stacked.set(color, values)
    }
  }
  const seriesName = (color: number) => (color === SERIES_LIMIT - 1 && groups.length > SERIES_LIMIT ? 'Other' : label(groups[color]?.[0] ?? ''))
  const bySession = usageBy(records, fromDay, toDay, (record) => record.key)
  const known = new Map(records.map((record) => [record.key, record]))
  const whole = groups.reduce((sum, [, value]) => sum + metricOf(value), 0)
  const scale = option('scale', 'Scale', [
    ['linear', 'Linear'],
    ['sqrt', 'Sqrt'],
    ['log', 'Log'],
  ])
  const sized = (value: number) => (scale === 'sqrt' ? Math.sqrt(value) : scale === 'log' ? Math.log10(1 + value * (metric === 'cost' ? 100 : 1)) : value)
  const none = 'No usage recorded in this range.'

  const blocks: ArchiveBlock[] = [
    {
      kind: 'tiles',
      tiles: [
        {
          label: metric === 'cost' ? 'Total Cost' : 'Total Tokens',
          value: format(metricOf(totals)),
          detail: change || (metric === 'cost' ? 'list price' : undefined),
          strong: true,
        },
        { label: 'Total Input', value: fmtNum(promptTokens) },
        { label: 'Uncached Input', value: fmtNum(totals.input), detail: `+${fmtNum(totals.cacheRead)} cached` },
        { label: 'Output Tokens', value: fmtNum(totals.output) },
        { label: 'Daily Burn', value: format(daily.size ? metricOf(totals) / daily.size : 0), detail: 'avg/day' },
        { label: 'Peak Day', value: peak ? format(metricOf(peak[1])) : '—', detail: peak?.[0] },
        { label: 'Cache Hit', value: promptTokens ? `${((totals.cacheRead / promptTokens) * 100).toFixed(1)}%` : '—' },
        { label: 'Projects', value: String(projects.size) },
        { label: 'Models', value: String(models.size) },
        { label: 'Active Days', value: String(daily.size) },
      ],
    },
    {
      kind: 'chart',
      controls: ['group'],
      title: metric === 'cost' ? 'Cost over time' : 'Tokens over time',
      unit: metric === 'cost' ? 'cost' : 'count',
      labels: axis.labels,
      empty: none,
      series: [...stacked].sort((a, b) => a[0] - b[0]).map(([color, values]) => ({ name: seriesName(color), color, values })),
    },
    {
      kind: 'treemap',
      controls: ['group', 'scale'],
      title: metric === 'cost' ? 'Cost attribution' : 'Token attribution',
      empty: none,
      items: groups
        .filter(([, value]) => metricOf(value) > 0)
        .slice(0, 100)
        .map(([key, value]) => ({
          label: label(key),
          value: sized(metricOf(value)),
          text: text(value),
          share: whole ? metricOf(value) / whole : 0,
          color: colorOf.get(key)!,
          pick: key ? { control: group === 'agent' ? 'provider' : group, value: key } : undefined,
        })),
    },
  ]

  // Two slices side by side, by default the two largest.
  if (groups.length > 1) {
    const choices = groups.slice(0, 30).map(([key]) => [key, label(key)] as [string, string])
    const left = option('compareA', 'Compare', choices, choices[0][0])
    const right = option('compareB', 'With', choices, choices[1][0])
    const sides = [left, right].map((key) => groups.find(([entry]) => entry === key)![1])
    const rows: [string, (t: Totals) => number, (n: number) => string][] = [
      ['Total cost', (t) => t.cost, fmtCost],
      ['Sessions', (t) => t.sessions.size, fmtNum],
      ['Cost per session', (t) => (t.sessions.size ? t.cost / t.sessions.size : 0), fmtCost],
      ['Total tokens', tokensOf, fmtNum],
      ['Tokens per session', (t) => (t.sessions.size ? tokensOf(t) / t.sessions.size : 0), fmtNum],
      ['Uncached input', (t) => t.input, fmtNum],
      ['Output tokens', (t) => t.output, fmtNum],
    ]
    blocks.push({
      kind: 'table',
      controls: ['compareA', 'compareB'],
      title: 'Pairwise comparison',
      columns: [
        { label: 'Measure', grow: true },
        { label: label(left), align: 'right' },
        { label: label(right), align: 'right' },
        { label: 'Delta', align: 'right' },
        { label: '%', align: 'right' },
      ],
      rows: rows.map(([name, read, show]) => {
        const [a, b] = sides.map(read)
        return {
          cells: [
            name,
            show(a),
            show(b),
            `${b >= a ? '+' : '−'}${show(Math.abs(b - a))}`,
            a ? `${b >= a ? '+' : '−'}${Math.round((Math.abs(b - a) / a) * 100)}%` : '—',
          ],
        }
      }),
    })
  }

  blocks.push(
    {
      kind: 'ranked',
      half: true,
      title: metric === 'cost' ? 'Top sessions by cost' : 'Top sessions by tokens',
      empty: none,
      rows: [...bySession]
        .sort((a, b) => metricOf(b[1]) - metricOf(a[1]))
        .slice(0, 20)
        .map(([key, value]) => {
          const record = known.get(key)!
          return {
            pill: record.provider,
            label: record.title,
            sub: `${projectName(projectRoot(record.cwd))} · ${record.sessionId.slice(0, 8)}`,
            middle: fmtNum(tokensOf(value)),
            value: value.cost > 0 || !value.unpriced ? fmtCost(value.cost) : 'no price',
            ref: refOf(record),
          }
        }),
    },
    {
      kind: 'bars',
      half: true,
      title: 'Cache efficiency',
      empty: none,
      rows: tokensOf(totals)
        ? [
            { label: 'Cache Reads', value: totals.cacheRead, text: fmtNum(totals.cacheRead), color: 5 },
            { label: 'Cache Writes', value: totals.cacheWrite, text: fmtNum(totals.cacheWrite), color: 3 },
            { label: 'Uncached Input', value: totals.input, text: fmtNum(totals.input), color: 2 },
            { label: 'Output', value: totals.output, text: fmtNum(totals.output), color: 0 },
          ]
        : [],
      footer: saved > 0 ? { text: `${fmtCost(saved)} saved vs uncached`, tone: 'good' } : undefined,
    },
  )
  if (totals.unpriced > 0)
    blocks.push({ kind: 'note', tone: 'dim', text: `${fmtNum(totals.unpriced)} tokens belong to models with no listed price and are not in the cost.` })
  return blocks
}

function coverage(records: ArchiveRecord[], from: number, fromDay: string, toDay: string): ArchiveBlock[] {
  const rows = [...new Set(records.map((record) => record.provider))].sort().map((agent) => {
    const own = records.filter((record) => record.provider === agent && (record.endedAt ?? record.modified) >= from)
    const used = own.filter((record) => record.usage.length)
    const usage = sumUsage(own, fromDay, toDay)
    const tokens = tokensOf(usage)
    return {
      cells: [
        agent,
        fmtNum(own.length),
        fmtNum(used.length),
        pct(used.length, own.length),
        fmtNum(tokens),
        tokens ? pct(tokens - usage.unpriced, tokens) : '—',
        fmtCost(usage.cost),
      ],
      tone: own.length && !used.length ? ('warn' as const) : undefined,
    }
  })
  return [
    {
      kind: 'table',
      title: 'Agent coverage',
      empty: 'No sessions in this range.',
      columns: [
        { label: 'Agent', grow: true },
        { label: 'Sessions', align: 'right' },
        { label: 'With usage', align: 'right' },
        { label: 'Coverage', align: 'right' },
        { label: 'Tokens', align: 'right' },
        { label: 'Priced', align: 'right' },
        { label: 'Cost', align: 'right' },
      ],
      rows,
    },
    {
      kind: 'note',
      tone: 'dim',
      text: 'Totals come from the token counts each agent records. Codex keeps none in its history, so only turns sent from Brumby are counted. Cost is an estimate at list price; tokens of a model with no listed price are counted but not priced. Sessions without usage still appear in the other reports.',
    },
  ]
}

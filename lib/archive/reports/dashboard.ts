// The analytics dashboard: overview, session shape and velocity, tools and
// skills, agents, and what reached git.
import { fmtDuration, fmtNum } from '../../analytics'
import { archetypeLabel, type SessionArchetype } from '../../healthScore'
import { toolCategory } from '../toolStats'
import type { ArchiveBlock, ArchiveDay, ArchiveRecord, ArchiveToolUse } from '../types'
import type { ArchiveOutcomes } from '../outcomes'
import {
  SERIES_LIMIT,
  WEEKDAYS,
  columns,
  dayAxis,
  inRange,
  mean,
  pct,
  plural,
  projectName,
  projectRoot,
  quantile,
  refOf,
  sumUsage,
  tokensOf,
  type ReportContext,
} from './shared'
import { calendar, concurrency, spansIn, weekGrid } from './spans'

const SHAPES: SessionArchetype[] = ['automation', 'quick', 'standard', 'deep', 'marathon']
type Bucket = [string, (value: number) => boolean]

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const median = (values: number[]) => quantile(values, 0.5) ?? 0

export function dashboardReport(context: ReportContext, outcomes: ArchiveOutcomes | null): ArchiveBlock[] {
  const { window, view, option } = context
  const inWindow = (day: ArchiveDay) => day.day >= window.fromDay && day.day <= window.toDay
  let sessions = window.records
    .map((record) => {
      const days = record.days.filter(inWindow)
      return {
        record,
        days,
        user: sum(days.map((day) => day.user)),
        messages: sum(days.map((day) => day.user + day.assistant + day.other)),
        output: sum(days.map((day) => day.output)),
        chars: sum(days.map((day) => day.chars ?? 0)),
        // Only the part of each run inside the window, as the messages are.
        minutes: sum(record.intervals.map(([start, end]) => Math.max(0, Math.min(end, window.to) - Math.max(start, window.from)))) / 60_000,
      }
    })
    .filter((session) => session.messages > 0)
  // The overview can be narrowed to the sessions that were busy on a weekday or in an hour.
  if (view === 'overview') {
    const weekday = option('weekday', 'Day', [['', 'All days'], ...WEEKDAYS.map((name, index) => [String(index), name] as [string, string])])
    const hour = option('hour', 'Hour', [
      ['', 'All hours'],
      ...Array.from({ length: 24 }, (_, at) => [String(at), `${String(at).padStart(2, '0')}:00`] as [string, string]),
    ])
    if (weekday || hour) {
      sessions = sessions.filter((session) =>
        session.days.some(
          (day) => (!weekday || (new Date(`${day.day}T12:00:00`).getDay() + 6) % 7 === Number(weekday)) && (!hour || day.hours[Number(hour)] > 0),
        ),
      )
    }
  }
  const records = sessions.map((session) => session.record)

  if (view === 'shape') return shape(context, sessions)
  if (view === 'tools') return tools(context, records, inWindow)
  if (view === 'agents') return agents(context, sessions)
  if (view === 'outcomes') return outcomeBlocks(context, records, outcomes)

  const measure = option('heat', 'Measure', [
    ['messages', 'Messages'],
    ['sessions', 'Sessions'],
    ['output', 'Output tokens'],
  ])
  const perDay = new Map<string, number>()
  const roles = new Map<string, [number, number, number]>()
  const sessionsPerDay = new Map<string, number>()
  const grid = weekGrid()
  const activeDays = new Set<string>()
  for (const session of sessions) {
    for (const day of session.days) {
      activeDays.add(day.day)
      const total = day.user + day.assistant + day.other
      perDay.set(day.day, (perDay.get(day.day) ?? 0) + (measure === 'sessions' ? 1 : measure === 'output' ? day.output : total))
      sessionsPerDay.set(day.day, (sessionsPerDay.get(day.day) ?? 0) + 1)
      const own = roles.get(day.day) ?? [0, 0, 0]
      roles.set(day.day, [own[0] + day.user, own[1] + day.assistant, own[2] + day.other])
      day.hours.forEach((count, hour) => grid.add(day.day, hour, count))
    }
  }
  const messages = sessions.map((session) => session.messages)
  const projects = new Map<string, number[]>()
  for (const session of sessions) {
    const root = projectRoot(session.record.cwd)
    projects.set(root, [...(projects.get(root) ?? []), session.messages])
  }
  const busiest = [...projects].sort((a, b) => b[1].length - a[1].length)[0]

  const bucket = option(
    'bucket',
    'Bucket',
    [
      ['day', 'Day'],
      ['week', 'Week'],
      ['month', 'Month'],
    ],
    'week',
  )
  const counted = option('count', 'Count', [
    ['messages', 'Messages'],
    ['sessions', 'Sessions'],
  ])
  const share =
    counted === 'messages' &&
    option('share', 'Show', [
      ['absolute', 'Absolute'],
      ['percent', 'Percent'],
    ]) === 'percent'
  const axis = dayAxis(window.from, window.to, perDay.keys())
  const keyOf = (day: string) => {
    if (bucket === 'day') return day
    if (bucket === 'month') return day.slice(0, 7)
    const date = new Date(`${day}T12:00:00`)
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }
  const labels = [...new Set(axis.map(keyOf))]
  const series = (counted === 'sessions' ? ['Sessions'] : ['User', 'Assistant', 'Other']).map((name, color) => ({
    name,
    color: [5, 0, 7][color],
    values: new Array<number>(labels.length).fill(0),
  }))
  for (const day of axis) {
    const column = labels.indexOf(keyOf(day))
    if (counted === 'sessions') series[0].values[column] += sessionsPerDay.get(day) ?? 0
    else
      roles.get(day)?.forEach((value, index) => {
        series[index].values[column] += value
      })
  }
  if (share) {
    labels.forEach((_, column) => {
      const total = sum(series.map((entry) => entry.values[column]))
      if (total) for (const entry of series) entry.values[column] = Math.round((entry.values[column] / total) * 1000) / 10
    })
  }

  const rank = option('rank', 'Rank by', [
    ['messages', 'Messages'],
    ['duration', 'Duration'],
    ['output', 'Output tokens'],
  ])
  const rankOf = (session: (typeof sessions)[number]) => (rank === 'duration' ? session.minutes : rank === 'output' ? session.output : session.messages)
  const projectBy = option('projectBy', 'Sort by', [
    ['sessions', 'Sessions'],
    ['messages', 'Messages'],
  ])

  return [
    {
      kind: 'tiles',
      tiles: [
        { label: 'Sessions', value: fmtNum(sessions.length), strong: true },
        { label: 'Messages', value: fmtNum(sum(messages)) },
        { label: 'Projects', value: String(projects.size) },
        { label: 'Active Days', value: String(activeDays.size) },
        {
          label: 'Messages/Session',
          value: mean(messages).toFixed(1),
          detail: `med ${fmtNum(median(messages))} / p90 ${fmtNum(quantile(messages, 0.9) ?? 0)}`,
        },
        { label: 'Concentration', value: busiest ? pct(busiest[1].length, sessions.length) : '—', detail: busiest ? projectName(busiest[0]) : undefined },
      ],
    },
    { kind: 'calendar', controls: ['heat'], title: 'Activity', unit: 'count', ...calendar(axis, perDay) },
    {
      kind: 'chart',
      controls: ['bucket', 'count', ...(counted === 'messages' ? ['share'] : [])],
      title: 'Activity timeline',
      unit: 'count',
      labels,
      series,
      empty: 'No activity in this range.',
      ...(share ? { max: 100 } : {}),
    },
    { kind: 'heatmap', half: true, title: 'Messages by day and hour', noun: 'messages', rowLabels: WEEKDAYS, values: grid.values },
    {
      kind: 'ranked',
      half: true,
      controls: ['rank'],
      title: 'Top sessions',
      empty: 'No sessions in this range.',
      rows: [...sessions]
        .sort((a, b) => rankOf(b) - rankOf(a))
        .slice(0, 10)
        .map((session) => ({
          pill: session.record.provider,
          label: session.record.title,
          sub: projectName(projectRoot(session.record.cwd)),
          value: rank === 'duration' ? fmtDuration(session.minutes * 60_000) : fmtNum(rankOf(session)),
          ref: refOf(session.record),
        })),
    },
    {
      kind: 'bars',
      controls: ['projectBy'],
      title: 'Projects',
      empty: 'No sessions in this range.',
      rows: [...projects]
        .map(([root, counts]) => ({ root, counts, value: projectBy === 'sessions' ? counts.length : sum(counts) }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 25)
        .map((entry) => ({
          label: projectName(entry.root),
          value: entry.value,
          text: fmtNum(entry.value),
          detail: `avg ${mean(entry.counts).toFixed(1)} · med ${fmtNum(median(entry.counts))} messages`,
        })),
    },
  ]
}

type Session = { record: ArchiveRecord; days: ArchiveDay[]; user: number; messages: number; output: number; chars: number; minutes: number }

function histogram(title: string, values: number[], buckets: Bucket[]): ArchiveBlock {
  return {
    kind: 'bars',
    half: true,
    title,
    empty: 'No sessions in this range.',
    rows: values.length
      ? buckets.map(([label, match]) => {
          const n = values.filter(match).length
          return { label, value: n, text: fmtNum(n), color: 0 }
        })
      : [],
  }
}

const under = (low: number, high: number) => (value: number) => value >= low && value < high

function shape({ window }: ReportContext, sessions: Session[]): ArchiveBlock[] {
  const records = sessions.map((session) => session.record)
  const autonomy = sessions.map((session) => sum(Object.values(session.record.tools).map((tool) => tool.calls)) / Math.max(1, session.record.turns.length))
  const turnsOf = (record: ArchiveRecord) => record.turns.filter((turn) => inRange(window, turn.at) && turn.firstResponseMs !== null)
  const turns = records.flatMap(turnsOf)
  const first = turns.map((turn) => turn.firstResponseMs!)
  const cycle = turns.map((turn) => turn.durationMs)
  const activeMinutes = concurrency(spansIn(window)).agentMs / 60_000
  const calls = sum(records.map((record) => sum(Object.values(record.tools).map((tool) => tool.calls))))
  const rate = (value: number) => (activeMinutes ? (value / activeMinutes).toFixed(1) : '—')
  const byGroup = (title: string, keyOf: (record: ArchiveRecord) => string): ArchiveBlock => ({
    kind: 'table',
    half: true,
    title,
    empty: 'No timed turns in this range.',
    columns: [
      { label: title.replace('Velocity by ', ''), grow: true },
      { label: 'Turns', align: 'right' },
      { label: 'First reply p50', align: 'right' },
      { label: 'p90', align: 'right' },
      { label: 'Turn p50', align: 'right' },
      { label: 'p90', align: 'right' },
    ],
    rows: [...new Set(records.map(keyOf))].sort().flatMap((key) => {
      const own = records.filter((record) => keyOf(record) === key).flatMap(turnsOf)
      return own.length
        ? [
            {
              cells: [
                key,
                fmtNum(own.length),
                ...[own.map((turn) => turn.firstResponseMs!), own.map((turn) => turn.durationMs)].flatMap((values) => [
                  fmtDuration(quantile(values, 0.5)),
                  fmtDuration(quantile(values, 0.9)),
                ]),
              ],
            },
          ]
        : []
    }),
  })
  return [
    {
      kind: 'tiles',
      tiles: [
        { label: 'First response p50', value: fmtDuration(quantile(first, 0.5)), detail: `p90 ${fmtDuration(quantile(first, 0.9))}`, strong: true },
        { label: 'Turn cycle p50', value: fmtDuration(quantile(cycle, 0.5)), detail: `p90 ${fmtDuration(quantile(cycle, 0.9))}` },
        { label: 'Messages / active min', value: rate(sum(sessions.map((session) => session.messages))) },
        { label: 'Tool calls / active min', value: rate(calls) },
        { label: 'Chars / active min', value: activeMinutes ? fmtNum(sum(sessions.map((session) => session.chars)) / activeMinutes) : '—' },
        { label: 'Output tokens / active min', value: activeMinutes ? fmtNum(sum(sessions.map((session) => session.output)) / activeMinutes) : '—' },
      ],
    },
    {
      kind: 'bars',
      half: true,
      title: 'Session archetypes',
      empty: 'No sessions in this range.',
      rows: SHAPES.map((entry) => {
        const n = records.filter((record) => record.health.archetype === entry).length
        return { label: archetypeLabel(entry), value: n, text: fmtNum(n), color: SHAPES.indexOf(entry) }
      }).filter((row) => row.value),
    },
    histogram(
      'Session length (messages)',
      sessions.map((session) => session.messages),
      [
        ['1–5', under(0, 6)],
        ['6–15', under(6, 16)],
        ['16–30', under(16, 31)],
        ['31–60', under(31, 61)],
        ['61–120', under(61, 121)],
        ['121+', under(121, Infinity)],
      ],
    ),
    histogram(
      'Session duration (minutes)',
      sessions.map((session) => session.minutes),
      [
        ['<5', under(0, 5)],
        ['5–15', under(5, 15)],
        ['15–30', under(15, 30)],
        ['30–60', under(30, 60)],
        ['60–120', under(60, 120)],
        ['120+', under(120, Infinity)],
      ],
    ),
    histogram('Autonomy (tool calls per turn)', autonomy, [
      ['<1', under(0, 1)],
      ['1–2', under(1, 3)],
      ['3–5', under(3, 6)],
      ['6–10', under(6, 11)],
      ['11–20', under(11, 21)],
      ['21+', under(21, Infinity)],
    ]),
    byGroup('Velocity by Agent', (record) => record.provider),
    byGroup('Velocity by Complexity', (record) => archetypeLabel(record.health.archetype as SessionArchetype)),
  ]
}

function tools({ window }: ReportContext, records: ArchiveRecord[], inWindow: (day: ArchiveDay) => boolean): ArchiveBlock[] {
  const totals = new Map<string, ArchiveToolUse & { sessions: ArchiveRecord[] }>()
  const categories = new Map<string, number>()
  const categoryDays = new Map<string, Map<string, number>>()
  const skills = new Map<
    string,
    { calls: number; sessions: Set<string>; last: string; agents: Set<string>; projects: Set<string>; days: Map<string, number> }
  >()
  for (const record of records) {
    for (const [name, use] of Object.entries(record.tools)) {
      const entry = totals.get(name) ?? { calls: 0, errors: 0, empty: 0, repeats: 0, recovered: 0, abandoned: 0, sessions: [] }
      entry.calls += use.calls
      entry.errors += use.errors
      entry.empty += use.empty
      entry.repeats += use.repeats
      entry.recovered += use.recovered
      entry.abandoned += use.abandoned
      entry.sessions.push(record)
      totals.set(name, entry)
      categories.set(toolCategory(name), (categories.get(toolCategory(name)) ?? 0) + use.calls)
    }
    for (const day of record.days.filter(inWindow)) {
      for (const [category, count] of Object.entries(day.tools)) {
        const own = categoryDays.get(category) ?? new Map<string, number>()
        own.set(day.day, (own.get(day.day) ?? 0) + count!)
        categoryDays.set(category, own)
      }
      for (const [name, count] of Object.entries(day.skills)) {
        const entry = skills.get(name) ?? { calls: 0, sessions: new Set(), last: '', agents: new Set(), projects: new Set(), days: new Map() }
        entry.calls += count
        entry.sessions.add(record.key)
        entry.agents.add(record.provider)
        entry.projects.add(projectName(projectRoot(record.cwd)))
        entry.days.set(day.day, (entry.days.get(day.day) ?? 0) + count)
        if (day.day > entry.last) entry.last = day.day
        skills.set(name, entry)
      }
    }
  }
  const axis = columns(
    dayAxis(
      window.from,
      window.to,
      [...categoryDays.values()].flatMap((days) => [...days.keys()]),
    ),
    60,
  )
  const trend = (source: [string, Map<string, number>][]) => {
    const ranked = source.sort((a, b) => sum([...b[1].values()]) - sum([...a[1].values()]))
    return ranked.slice(0, SERIES_LIMIT).map(([name, days], color) => {
      const values = new Array<number>(axis.labels.length).fill(0)
      const parts = color === SERIES_LIMIT - 1 && ranked.length > SERIES_LIMIT ? ranked.slice(color).map((entry) => entry[1]) : [days]
      for (const part of parts)
        for (const [day, count] of part) {
          const column = axis.of.get(day)
          if (column !== undefined) values[column] += count
        }
      return { name: parts.length > 1 ? 'Other' : name, color, values }
    })
  }
  return [
    {
      kind: 'bars',
      half: true,
      title: 'Tool calls by category',
      empty: 'No tool calls in this range.',
      rows: [...categories]
        .sort((a, b) => b[1] - a[1])
        .map(([name, calls], index) => ({ label: name, value: calls, text: fmtNum(calls), color: index % SERIES_LIMIT })),
    },
    {
      kind: 'chart',
      half: true,
      title: 'Tool usage over time',
      unit: 'count',
      labels: axis.labels,
      series: trend([...categoryDays]),
      empty: 'No tool calls in this range.',
    },
    {
      kind: 'table',
      title: 'Tools',
      empty: 'No tool calls in this range.',
      columns: [
        { label: 'Tool', grow: true },
        { label: 'Calls', align: 'right' },
        { label: 'Share', align: 'right' },
        { label: 'Failed', align: 'right' },
        { label: 'Empty rate', align: 'right' },
        { label: 'Repeat rate', align: 'right' },
        { label: 'Recovery rate', align: 'right' },
        { label: 'Sessions', align: 'right' },
      ],
      rows: [...totals]
        .sort((a, b) => b[1].calls - a[1].calls)
        .slice(0, 30)
        .map(([name, use]) => ({
          cells: [
            name,
            fmtNum(use.calls),
            pct(
              use.calls,
              [...totals.values()].reduce((a, b) => a + b.calls, 0),
            ),
            pct(use.errors, use.calls),
            pct(use.empty, use.calls),
            pct(use.repeats, use.calls),
            use.recovered + use.abandoned ? pct(use.recovered, use.recovered + use.abandoned) : 'n/a',
            fmtNum(use.sessions.length),
          ],
          ref: refOf([...use.sessions].sort((a, b) => b.tools[name].errors - a.tools[name].errors)[0]),
        })),
    },
    {
      kind: 'table',
      title: 'Top skills',
      empty: 'No skill use recorded in this range.',
      columns: [
        { label: 'Skill', grow: true },
        { label: 'Calls', align: 'right' },
        { label: 'Sessions', align: 'right' },
        { label: 'Last used' },
        { label: 'Agents' },
        { label: 'Projects' },
      ],
      rows: [...skills]
        .sort((a, b) => b[1].calls - a[1].calls)
        .slice(0, 20)
        .map(([name, entry]) => ({
          cells: [name, fmtNum(entry.calls), fmtNum(entry.sessions.size), entry.last, [...entry.agents].join(', '), [...entry.projects].slice(0, 3).join(', ')],
        })),
    },
    {
      kind: 'chart',
      title: 'Skill usage over time',
      unit: 'count',
      labels: axis.labels,
      series: trend([...skills].map(([name, entry]) => [name, entry.days])),
      empty: 'No skill use recorded in this range.',
    },
  ]
}

function agents({ window }: ReportContext, sessions: Session[]): ArchiveBlock[] {
  const names = [...new Set(sessions.map((session) => session.record.provider))].sort()
  const rows = names.map((name) => {
    const own = sessions.filter((session) => session.record.provider === name)
    const records = own.map((session) => session.record)
    const usage = sumUsage(records, window.fromDay, window.toDay)
    const scored = records.flatMap((record) => (record.health.score === null ? [] : [record.health.score]))
    const first = records.flatMap((record) =>
      record.turns.flatMap((turn) => (inRange(window, turn.at) && turn.firstResponseMs !== null ? [turn.firstResponseMs] : [])),
    )
    return { name, own, records, usage, scored, first }
  })
  const models = new Map<string, number>()
  for (const record of window.records)
    for (const bucket of record.usage) {
      if (bucket.day >= window.fromDay && bucket.day <= window.toDay)
        models.set(bucket.model, (models.get(bucket.model) ?? 0) + bucket.input + bucket.output + bucket.cacheRead + bucket.cacheWrite)
    }
  const all = sumUsage(window.records, window.fromDay, window.toDay)
  const used = (names: RegExp) => sessions.filter((session) => Object.keys(session.record.tools).some((tool) => names.test(tool))).length
  return [
    {
      kind: 'table',
      title: 'Agent comparison',
      empty: 'No sessions in this range.',
      columns: [
        { label: 'Agent', grow: true },
        { label: 'Sessions', align: 'right' },
        { label: 'Messages', align: 'right' },
        { label: 'Msg/session', align: 'right' },
        { label: 'Avg min', align: 'right' },
        { label: 'Tool calls', align: 'right' },
        { label: 'Msg/min', align: 'right' },
        { label: 'Tools/min', align: 'right' },
        { label: 'First reply p50', align: 'right' },
        { label: 'Turn p50', align: 'right' },
        { label: 'Health', align: 'right' },
        { label: 'Cost', align: 'right' },
        { label: 'Top categories' },
      ],
      rows: rows.map(({ name, own, records, usage, scored, first }) => {
        const minutes = sum(own.map((session) => session.minutes))
        const messages = sum(own.map((session) => session.messages))
        const categories = new Map<string, number>()
        for (const record of records)
          for (const [tool, use] of Object.entries(record.tools)) categories.set(toolCategory(tool), (categories.get(toolCategory(tool)) ?? 0) + use.calls)
        const calls = sum([...categories.values()])
        const perMinute = (value: number) => (minutes ? (value / minutes).toFixed(1) : '—')
        const cycle = records.flatMap((record) => record.turns.flatMap((turn) => (inRange(window, turn.at) ? [turn.durationMs] : [])))
        return {
          cells: [
            name,
            fmtNum(own.length),
            fmtNum(messages),
            mean(own.map((session) => session.messages)).toFixed(1),
            mean(own.map((session) => session.minutes)).toFixed(1),
            fmtNum(calls),
            perMinute(messages),
            perMinute(calls),
            fmtDuration(quantile(first, 0.5)),
            fmtDuration(quantile(cycle, 0.5)),
            scored.length ? String(Math.round(mean(scored))) : '—',
            usage.cost ? `$${usage.cost.toFixed(2)}` : '—',
            [...categories]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([category]) => category)
              .join(', '),
          ],
        }
      }),
    },
    {
      kind: 'treemap',
      half: true,
      title: 'Agent mix (sessions)',
      empty: 'No sessions in this range.',
      items: rows
        .sort((a, b) => b.own.length - a.own.length)
        .map((row, color) => ({
          label: row.name,
          value: row.own.length,
          text: plural(row.own.length, 'session'),
          share: row.own.length / sessions.length,
          color,
        })),
    },
    {
      kind: 'bars',
      half: true,
      title: 'Model mix (tokens)',
      empty: 'No usage recorded in this range.',
      rows: [...models]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([model, tokens], color) => ({ label: model, value: tokens, text: fmtNum(tokens), color })),
    },
    {
      kind: 'tiles',
      tiles: [
        {
          label: 'Human sessions',
          value: fmtNum(sessions.filter((session) => session.record.health.archetype !== 'automation').length),
          detail: `${sessions.filter((session) => session.record.health.archetype === 'automation').length} automated`,
        },
        { label: 'Plan mode', value: pct(used(/^(ExitPlanMode|update_plan)$/), sessions.length), detail: 'sessions that planned' },
        {
          label: 'Subagents',
          value: pct(sessions.filter((session) => session.record.vitals.subagents).length, sessions.length),
          detail: `${fmtNum(sum(sessions.map((session) => session.record.vitals.subagents)))} launched`,
        },
        {
          label: 'Skills',
          value: pct(sessions.filter((session) => Object.keys(session.record.skills).length).length, sessions.length),
          detail: 'sessions that used one',
        },
        { label: 'Cache reads', value: pct(all.cacheRead, all.cacheRead + all.input + all.cacheWrite), detail: `${fmtNum(tokensOf(all))} tokens` },
      ],
    },
  ]
}

function outcomeBlocks({ option }: ReportContext, records: ArchiveRecord[], outcomes: ArchiveOutcomes | null): ArchiveBlock[] {
  const git = option('git', 'Git totals', [
    ['off', 'Off'],
    ['on', 'On'],
    ['github', 'With pull requests'],
  ])
  const count = (outcome: string) => records.filter((record) => record.health.outcome === outcome).length
  const blocks: ArchiveBlock[] = [
    {
      kind: 'split',
      title: 'Session outcomes',
      empty: 'No sessions in this range.',
      parts: [
        { label: 'success', value: count('completed'), tone: 'good' as const },
        { label: 'failure', value: count('abandoned') + count('errored'), tone: 'bad' as const },
        { label: 'unknown', value: count('unknown'), tone: 'dim' as const },
      ].filter((part) => part.value),
    },
  ]
  if (git === 'off')
    return [
      ...blocks,
      { kind: 'note', tone: 'dim', text: 'Turn on Git totals to count your commits and changed lines in the repositories these sessions worked in.' },
    ]
  if (!outcomes) return [...blocks, { kind: 'note', tone: 'dim', text: 'Reading git history…' }]
  blocks.push(
    {
      kind: 'tiles',
      tiles: [
        { label: 'Repositories', value: fmtNum(outcomes.repositories.length), strong: true },
        { label: 'Commits', value: fmtNum(sum(outcomes.repositories.map((repo) => repo.commits))) },
        { label: 'Lines added', value: `+${fmtNum(sum(outcomes.repositories.map((repo) => repo.added)))}`, tone: 'good' },
        { label: 'Lines removed', value: `−${fmtNum(sum(outcomes.repositories.map((repo) => repo.removed)))}`, tone: 'bad' },
        { label: 'Files changed', value: fmtNum(sum(outcomes.repositories.map((repo) => repo.files))) },
        ...(git === 'github'
          ? [
              {
                label: 'PRs opened',
                value: fmtNum(sum(outcomes.repositories.map((repo) => repo.opened ?? 0))),
                detail: `${sum(outcomes.repositories.map((repo) => repo.merged ?? 0))} merged`,
              },
            ]
          : []),
      ],
    },
    {
      kind: 'table',
      title: 'By repository',
      empty: 'No commits of yours in this range.',
      columns: [
        { label: 'Repository', grow: true },
        { label: 'Commits', align: 'right' },
        { label: 'Added', align: 'right' },
        { label: 'Removed', align: 'right' },
        { label: 'Files', align: 'right' },
        ...(git === 'github'
          ? [
              { label: 'PRs', align: 'right' as const },
              { label: 'Merged', align: 'right' as const },
            ]
          : []),
      ],
      rows: [...outcomes.repositories]
        .sort((a, b) => b.commits - a.commits)
        .slice(0, 30)
        .map((repo) => ({
          cells: [
            projectName(repo.root),
            fmtNum(repo.commits),
            fmtNum(repo.added),
            fmtNum(repo.removed),
            fmtNum(repo.files),
            ...(git === 'github' ? [repo.opened === undefined ? '—' : fmtNum(repo.opened), repo.merged === undefined ? '—' : fmtNum(repo.merged)] : []),
          ],
        })),
    },
  )
  if (outcomes.skipped.length) blocks.push({ kind: 'note', tone: 'warn', text: `Not counted: ${outcomes.skipped.slice(0, 8).join('; ')}` })
  return blocks
}

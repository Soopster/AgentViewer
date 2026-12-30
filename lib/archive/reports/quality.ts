// Session quality: health, quality patterns with their evidence, the daily
// friction log and the saved model-written insights.
import { fmtNum } from '../../analytics'
import { penaltyLabel } from '../../healthScore'
import { localDay } from '../derive'
import type { Diagnostic } from '../diagnostics'
import type { ArchiveBlock, ArchiveGroupRow, ArchiveRecord, FrictionKind } from '../types'
import { GRADE_LETTERS, GRADE_TONE, columns, dayAxis, inRange, mean, pct, plural, projectName, projectRoot, refOf, when, type ReportContext } from './shared'

export type ArchiveInsight = {
  id: string
  at: number
  title: string
  text: string
  /** The friction-log day this summarises. */
  day?: string
  /** The record this insight is about, for a tool-effectiveness review. */
  session?: string
  /** Its conclusions, each opening onto the calls it cites. */
  rows?: ArchiveGroupRow[]
}

export const INSIGHT_TEMPLATES: [string, string][] = [
  ['overview', 'Usage review'],
  ['prompts', 'Prompt maturity'],
  ['context', 'Context health'],
  ['tools', 'Tool reliability'],
]

export const FRICTION_LABELS: Record<FrictionKind, string> = {
  'tool-failures': 'Tool failures',
  correction: 'Corrections',
  frustration: 'Frustration',
  interrupt: 'Interrupted',
  workaround: 'Workarounds',
  deferral: 'Deferrals',
  'gave-up': 'Gave up',
}

const ADVICE: Record<string, string> = {
  tool_failure_signals: 'Fix the commands agents keep getting wrong: write the working invocation into CLAUDE.md / AGENTS.md.',
  tool_retries: 'Agents repeat identical calls. Say what to do when a command fails instead of retrying it.',
  edit_churn: 'The same files are rewritten many times. Plan first (plan mode), or give acceptance criteria up front.',
  consecutive_failures: 'Long failure runs: interrupt earlier, and record the fix so the next session starts with it.',
  compactions: 'Sessions outgrow their context. Split large tasks, or hand off to a fresh session.',
  mid_task_compactions: 'Compaction lands mid-task. Compact deliberately between tasks.',
  context_pressure_high: 'Context runs near its limit. Start a new session per task.',
  constraintless_first_prompt: 'Opening prompts are thin. State the goal, constraints and what done looks like.',
  missing_success_criteria: 'Say how the agent can check its own work (a test, a command, an expected output).',
  code_task_without_context: 'Name the files in the first prompt, or @-mention them.',
  stuck_repeated_prompts: 'The same prompt is re-sent while stuck. Change the ask or start over.',
  repeated_failing_tool_cycles: 'Tool loops happen. A permission rule or hook can stop the failing command.',
}

// The areas a penalty belongs to; anything else counts as workflow.
const SIGNAL_GROUPS: [string, string[]][] = [
  ['Prompt maturity', ['constraintless_first_prompt', 'missing_success_criteria', 'code_task_without_context']],
  ['Context health', ['compactions', 'mid_task_compactions', 'context_pressure_high']],
  ['Tool reliability', ['tool_failure_signals', 'tool_retries', 'consecutive_failures', 'repeated_failing_tool_cycles', 'edit_churn']],
  ['Workflow and outcome', []],
]

function signalTables(scored: ArchiveRecord[], penalties: Map<string, { points: number; records: ArchiveRecord[] }>): ArchiveBlock[] {
  const grouped = new Set(SIGNAL_GROUPS.flatMap(([, keys]) => keys))
  return SIGNAL_GROUPS.map(([title, keys]) => {
    const own = [...penalties]
      .filter(([key]) => (keys.length ? keys.includes(key) : !grouped.has(key)))
      .sort((a, b) => b[1].records.length - a[1].records.length)
    const affected = new Set(own.flatMap(([, entry]) => entry.records)).size
    return {
      kind: 'table' as const,
      half: true,
      title: `${title} · ${affected} of ${scored.length} sessions`,
      empty: 'No affected sessions.',
      columns: [
        { label: 'Signal', grow: true },
        { label: 'Sessions', align: 'right' as const },
        { label: 'Share', align: 'right' as const },
        { label: 'Outcome', align: 'right' as const },
      ],
      rows: own.map(([key, entry]) => ({
        cells: [
          penaltyLabel(key),
          fmtNum(entry.records.length),
          pct(entry.records.length, scored.length),
          key.startsWith('outcome_') ? '—' : outcomeLift(entry.records, scored).replace(' · ', '') || '—',
        ],
      })),
    }
  })
}

const severity = (points: number) => (points >= 15 ? 'high' : points >= 8 ? 'medium' : 'low')
const gradeOf = (score: number) => (score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F')

export function qualityReport(context: ReportContext, insights: readonly ArchiveInsight[], diagnostics: readonly Diagnostic[] = []): ArchiveBlock[] {
  const { window, view, option } = context
  const automation = option('automation', 'Sessions', [
    ['all', 'All sessions'],
    ['interactive', 'Interactive'],
    ['automated', 'Automated'],
  ])
  const records = window.records.filter(
    (record) =>
      (record.endedAt ?? 0) >= window.from &&
      (record.startedAt ?? 0) <= window.to &&
      (automation === 'all' || (record.health.archetype === 'automation') === (automation === 'automated')),
  )
  if (view === 'friction') return friction(context, records, insights, diagnostics)
  if (view === 'insights') return insightBlocks(context, insights)
  const scored = records.filter((record) => record.health.score !== null)
  const penalties = new Map<string, { points: number; records: ArchiveRecord[] }>()
  for (const record of scored) {
    for (const [key, points] of Object.entries(record.health.penalties)) {
      const entry = penalties.get(key) ?? { points: 0, records: [] }
      entry.points += points
      entry.records.push(record)
      penalties.set(key, entry)
    }
  }
  if (view === 'patterns') return patterns(records, scored, penalties)

  const average = scored.length ? mean(scored.map((record) => record.health.score!)) : null
  const outcomes = (outcome: string) => records.filter((record) => record.health.outcome === outcome).length
  const failing = records.filter((record) => Object.values(record.tools).some((tool) => tool.errors)).length
  const compactions = records.reduce((sum, record) => sum + record.health.compactions, 0)
  const midTask = records.reduce((sum, record) => sum + record.health.midTaskCompactions, 0)
  const byDay = new Map<string, number[]>()
  for (const record of scored) {
    const day = localDay(record.endedAt ?? record.modified)
    byDay.set(day, [...(byDay.get(day) ?? []), record.health.score!])
  }
  const axis = columns(dayAxis(window.from, window.to, byDay.keys()), 60)
  const trend = axis.labels.map(() => [] as number[])
  for (const [day, scores] of byDay) {
    const column = axis.of.get(day)
    if (column !== undefined) trend[column].push(...scores)
  }
  const trendValues = trend.map((scores) => Math.round(mean(scores)))
  const breakdown = (title: string, keyOf: (record: ArchiveRecord) => string, label: (key: string) => string): ArchiveBlock => {
    const groups = new Map<string, ArchiveRecord[]>()
    for (const record of scored) groups.set(keyOf(record), [...(groups.get(keyOf(record)) ?? []), record])
    return {
      kind: 'table',
      half: true,
      title,
      empty: 'No scored sessions in this range.',
      columns: [
        { label: title.replace('By ', ''), grow: true },
        { label: 'Sessions', align: 'right' },
        { label: 'Avg Score', align: 'right' },
        { label: 'Completed', align: 'right' },
      ],
      rows: [...groups]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 12)
        .map(([key, own]) => ({
          cells: [
            label(key),
            fmtNum(own.length),
            String(Math.round(mean(own.map((record) => record.health.score!)))),
            pct(own.filter((record) => record.health.outcome === 'completed').length, own.length),
          ],
        })),
    }
  }
  return [
    {
      kind: 'tiles',
      tiles: [
        {
          label: 'Avg score',
          value: average === null ? '—' : String(Math.round(average)),
          detail: average === null ? undefined : `Grade ${gradeOf(average)} · ${scored.length} scored · ${records.length - scored.length} unscored`,
          strong: true,
        },
        { label: 'Completed', value: pct(outcomes('completed'), records.length), detail: plural(outcomes('completed'), 'session'), tone: 'good' },
        {
          label: 'Errored',
          value: pct(outcomes('errored'), records.length),
          detail: plural(outcomes('errored'), 'session'),
          tone: outcomes('errored') ? 'bad' : undefined,
        },
        { label: 'Tool failures', value: pct(failing, records.length), detail: plural(failing, 'session'), tone: failing ? 'warn' : 'good' },
        {
          label: 'Compactions',
          value: fmtNum(compactions),
          detail: `${midTask} mid-task · avg ${records.length ? (compactions / records.length).toFixed(1) : '0'}/session`,
          tone: midTask ? 'bad' : undefined,
        },
      ],
    },
    {
      kind: 'bars',
      half: true,
      title: 'Grade distribution',
      empty: 'No scored sessions in this range.',
      rows: scored.length
        ? GRADE_LETTERS.map((grade) => {
            const n = scored.filter((record) => record.health.grade === grade).length
            return { label: grade, value: n, text: fmtNum(n), tone: GRADE_TONE[grade] }
          })
        : [],
    },
    {
      kind: 'split',
      half: true,
      title: 'Outcome distribution',
      empty: 'No sessions in this range.',
      parts: (
        [
          ['completed', 'good'],
          ['abandoned', 'warn'],
          ['errored', 'bad'],
          ['unknown', 'dim'],
        ] as const
      )
        .map(([label, tone]) => ({ label, tone, value: outcomes(label) }))
        .filter((part) => part.value),
    },
    {
      kind: 'chart',
      title: 'Health trend',
      unit: 'count',
      labels: axis.labels,
      max: 100,
      caption: 'Daily average health score · bar color = grade',
      empty: 'No scored sessions in this range.',
      series: scored.length ? [{ name: 'Average score', color: 0, values: trendValues }] : [],
      tones: trendValues.map((score) => (score ? GRADE_TONE[gradeOf(score)] : undefined)),
    },
    breakdown(
      'By Agent',
      (record) => record.provider,
      (key) => key,
    ),
    breakdown('By Project', (record) => projectRoot(record.cwd), projectName),
    {
      kind: 'table',
      title: 'Sessions to look at',
      empty: 'No scored sessions in this range.',
      columns: [{ label: 'Grade' }, { label: 'Session', grow: true }, { label: 'Outcome' }, { label: 'Main cause' }, { label: 'Agent' }],
      rows: scored
        .filter((record) => record.health.score! < 90)
        .sort((a, b) => a.health.score! - b.health.score!)
        .slice(0, 40)
        .map((record) => {
          const worst = Object.entries(record.health.penalties).sort((a, b) => b[1] - a[1])[0]
          return {
            cells: [
              `${record.health.grade} ${record.health.score}`,
              record.title,
              record.health.outcome,
              worst ? `-${worst[1]} ${penaltyLabel(worst[0])}` : '',
              record.provider,
            ],
            ref: refOf(record),
            tone: GRADE_TONE[record.health.grade],
          }
        }),
    },
  ]
}

/** How much more often sessions with a signal ended unfinished than those without it. */
function outcomeLift(affected: ArchiveRecord[], scored: ArchiveRecord[]): string {
  const unfinished = (record: ArchiveRecord) => record.health.outcome === 'abandoned' || record.health.outcome === 'errored'
  const own = new Set(affected)
  const others = scored.filter((record) => !own.has(record))
  const base = others.filter(unfinished).length / Math.max(1, others.length)
  const rate = affected.filter(unfinished).length / Math.max(1, affected.length)
  return base > 0 ? ` · ${(rate / base).toFixed(1)}x incomplete` : ''
}

function patterns(records: ArchiveRecord[], scored: ArchiveRecord[], penalties: Map<string, { points: number; records: ArchiveRecord[] }>): ArchiveBlock[] {
  const ranked = [...penalties].sort((a, b) => b[1].points - a[1].points)
  const recommendations = ranked.filter(([key, entry]) => ADVICE[key] && entry.records.length >= 3 && entry.records.length / scored.length >= 0.1).slice(0, 5)
  const tools = new Map<string, { calls: number; errors: number; records: ArchiveRecord[] }>()
  for (const record of records) {
    for (const [name, use] of Object.entries(record.tools)) {
      if (!use.errors) continue
      const entry = tools.get(name) ?? { calls: 0, errors: 0, records: [] }
      entry.calls += use.calls
      entry.errors += use.errors
      entry.records.push(record)
      tools.set(name, entry)
    }
  }
  return [
    {
      kind: 'table',
      title: 'Recommendations',
      empty: 'Nothing crosses a threshold in this range.',
      columns: [{ label: 'Next action', grow: true }, { label: 'Evidence' }],
      rows: recommendations.map(([key, entry]) => ({ cells: [ADVICE[key], `${entry.records.length} of ${scored.length} sessions`] })),
    },
    ...signalTables(scored, penalties),
    {
      kind: 'groups',
      title: `Quality patterns · ${scored.length} of ${records.length} sessions scored`,
      empty: 'No penalties in this range.',
      rows: ranked.map(([key, entry]) => {
        const mean = Math.round(entry.points / entry.records.length)
        return {
          id: `pattern:${key}`,
          label: penaltyLabel(key),
          right: `${entry.points} pts`,
          detail: `${severity(mean)} · ${plural(entry.records.length, 'session')} (${pct(entry.records.length, scored.length)}) · avg -${mean}${outcomeLift(entry.records, scored)}`,
          tone: severity(mean) === 'high' ? ('bad' as const) : severity(mean) === 'medium' ? ('warn' as const) : undefined,
          children: [...entry.records]
            .sort((a, b) => b.health.penalties[key] - a.health.penalties[key])
            .slice(0, 8)
            .map((record) => ({
              label: record.title,
              detail: projectName(projectRoot(record.cwd)),
              right: `-${record.health.penalties[key]}`,
              ref: refOf(record),
            })),
          more: Math.max(0, entry.records.length - 8),
        }
      }),
    },
    {
      kind: 'groups',
      title: 'Tools failing across sessions',
      empty: 'No tool failures in this range.',
      rows: [...tools]
        .sort((a, b) => b[1].errors - a[1].errors)
        .slice(0, 25)
        .map(([name, use]) => ({
          id: `tool:${name}`,
          label: name,
          right: `${use.errors} failed`,
          detail: `${pct(use.errors, use.calls)} of ${fmtNum(use.calls)} calls · ${plural(use.records.length, 'session')}`,
          children: [...use.records]
            .sort((a, b) => b.tools[name].errors - a.tools[name].errors)
            .slice(0, 8)
            .map((record) => ({
              label: record.title,
              detail: projectName(projectRoot(record.cwd)),
              right: String(record.tools[name].errors),
              ref: refOf(record),
            })),
          more: Math.max(0, use.records.length - 8),
        })),
    },
  ]
}

function friction(
  { window, option }: ReportContext,
  records: ArchiveRecord[],
  insights: readonly ArchiveInsight[],
  diagnostics: readonly Diagnostic[],
): ArchiveBlock[] {
  const all = records.flatMap((record) => record.friction.map((item) => ({ item, record, day: localDay(item.at) })))
  const outside = diagnostics.filter((entry) => inRange(window, entry.at))
  const days = [...new Set([...all.filter((entry) => inRange(window, entry.item.at)).map((entry) => entry.day), ...outside.map((entry) => localDay(entry.at))])]
    .sort()
    .reverse()
  const day = option('day', 'Day', [['all', 'Every day'], ...days.slice(0, 60).map((entry) => [entry, entry] as [string, string])], days[0] ?? 'all')
  const items = all.filter((entry) => (day === 'all' ? inRange(window, entry.item.at) : entry.day === day)).sort((a, b) => b.item.at - a.item.at)
  // A pattern is one kind of finding with the same shape of text; new when never seen before this day.
  const signature = (entry: (typeof all)[number]) =>
    `${entry.item.kind}|${
      entry.item.kind === 'tool-failures'
        ? entry.item.text
        : entry.item.text
            .toLowerCase()
            .replace(/[^a-z]+/g, ' ')
            .trim()
            .slice(0, 40)
    }`
  const before = new Set(all.filter((entry) => day !== 'all' && entry.day < day).map(signature))
  const groups = new Map<string, typeof items>()
  for (const entry of items) groups.set(signature(entry), [...(groups.get(signature(entry)) ?? []), entry])
  const patternRows = (match: (key: string, own: typeof items) => boolean) =>
    [...groups]
      .filter(([key, own]) => match(key, own))
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 20)
      .map(([key, own]) => ({
        id: `friction:${key}`,
        label: `${FRICTION_LABELS[own[0].item.kind]}: ${own[0].item.text}`,
        right: `×${own.length}`,
        detail: plural(new Set(own.map((entry) => entry.record.key)).size, 'session'),
        children: own.slice(0, 8).map((entry) => ({ label: entry.record.title, detail: when(entry.item.at), ref: refOf(entry.record, entry.item.uuid) })),
        more: Math.max(0, own.length - 8),
      }))
  const reported = new Map<string, { source: string; message: string; count: number; last: number }>()
  for (const entry of day === 'all' ? outside : diagnostics.filter((item) => localDay(item.at) === day)) {
    const own = reported.get(`${entry.source}\n${entry.message}`) ?? { source: entry.source, message: entry.message, count: 0, last: 0 }
    reported.set(`${entry.source}\n${entry.message}`, { ...own, count: own.count + 1, last: Math.max(own.last, entry.at) })
  }
  const kinds = (Object.keys(FRICTION_LABELS) as FrictionKind[]).map((kind) => ({ kind, own: items.filter((entry) => entry.item.kind === kind) }))
  return [
    {
      kind: 'tiles',
      controls: ['day'],
      tiles: kinds.map(({ kind, own }) => ({ label: FRICTION_LABELS[kind], value: fmtNum(own.length), tone: own.length ? undefined : ('dim' as const) })),
    },
    {
      kind: 'groups',
      title: 'Tools failing across sessions',
      empty: 'None.',
      rows: patternRows((_, own) => own[0].item.kind === 'tool-failures' && new Set(own.map((entry) => entry.record.key)).size > 1),
    },
    ...(day === 'all'
      ? []
      : [
          { kind: 'groups' as const, title: 'New patterns', empty: 'Nothing new this day.', rows: patternRows((key) => !before.has(key)) },
          { kind: 'groups' as const, title: 'Recurring patterns', empty: 'Nothing recurred.', rows: patternRows((key) => before.has(key)) },
        ]),
    ...(reported.size
      ? [
          {
            kind: 'table' as const,
            title: 'Outside agent sessions',
            columns: [{ label: 'Source' }, { label: 'Message', grow: true }, { label: 'Count', align: 'right' as const }, { label: 'Last' }],
            rows: [...reported.values()]
              .sort((a, b) => b.count - a.count)
              .map((entry) => ({ cells: [entry.source, entry.message, String(entry.count), when(entry.last)] })),
          },
        ]
      : []),
    ...kinds
      .filter(({ own }) => own.length)
      .map(({ kind, own }) => ({
        kind: 'table' as const,
        title: FRICTION_LABELS[kind],
        columns: [{ label: 'When' }, { label: 'Detail', grow: true }, { label: 'Session' }],
        rows: own.slice(0, 60).map(({ item, record }) => ({ cells: [when(item.at), item.text, record.title], ref: refOf(record, item.uuid) })),
      })),
    ...(items.length || reported.size ? [] : [{ kind: 'note' as const, tone: 'good' as const, text: 'No friction recorded for this day.' }]),
    ...insights
      .filter((insight) => insight.day === day)
      .slice(0, 1)
      .flatMap((insight) => insightBlock(insight)),
  ]
}

/** A saved insight: its prose, and the calls it cites. */
export function insightBlock(insight: ArchiveInsight, controls?: string[]): ArchiveBlock[] {
  return [
    { kind: 'prose', controls, title: `${insight.title} · ${when(insight.at)}`, text: insight.text },
    ...(insight.rows?.length ? [{ kind: 'groups' as const, title: 'Model assessment', rows: insight.rows }] : []),
  ]
}

function insightBlocks({ option }: ReportContext, insights: readonly ArchiveInsight[]): ArchiveBlock[] {
  option('template', 'Template', INSIGHT_TEMPLATES)
  if (!insights.length)
    return [{ kind: 'note', tone: 'dim', text: 'No saved insights. Generating one sends this report to a model (it spends usage); the answer is kept here.' }]
  const chosen = option(
    'insight',
    'Insight',
    insights.map((entry) => [entry.id, `${localDay(entry.at)} ${entry.title}`] as [string, string]),
  )
  return insightBlock(
    insights.find((entry) => entry.id === chosen)!,
    ['insight'],
  )
}

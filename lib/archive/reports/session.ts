// One session: health badge and penalties, vitals, friction findings and the
// observed tool sequences.
import { fmtCost, fmtDuration, fmtNum } from '../../analytics'
import { archetypeLabel, penaltyLabel, type SessionArchetype } from '../../healthScore'
import type { ArchiveBlock, ArchiveRecord } from '../types'
import { GRADE_TONE, pct, refOf, when } from './shared'
import { FRICTION_LABELS, insightBlock, type ArchiveInsight } from './quality'

const ENDING = { recovered: ['Recovered', 'good'], abandoned: ['Abandoned', 'bad'], open: ['Open', 'warn'], unknown: ['Unknown', undefined] } as const
const STATUS = { ok: 'returned content', error: 'error', empty: 'empty', open: 'no result' } as const

export function sessionReport(record: ArchiveRecord | undefined, insights: readonly ArchiveInsight[] = []): ArchiveBlock[] {
  if (!record) return [{ kind: 'note', tone: 'dim', text: 'This session has not been read yet. It appears after the next scan.' }]
  const { health, vitals } = record
  const calls = Object.values(record.tools).reduce((sum, tool) => sum + tool.calls, 0)
  const cost = record.usage.reduce((sum, bucket) => sum + (bucket.cost ?? 0), 0)
  const review = insights.find((entry) => entry.session === record.key)
  const penalties = Object.entries(health.penalties).sort((a, b) => b[1] - a[1])
  return [
    {
      kind: 'tiles',
      tiles: [
        {
          label: 'Session health',
          value: health.score === null ? 'Unscored' : `${health.grade}  ${health.score} / 100`,
          detail: health.basis.length ? `Based on ${health.basis.join(', ').replaceAll('_', ' ')}` : 'Too little to score',
          tone: GRADE_TONE[health.grade],
          strong: true,
        },
        { label: 'Outcome', value: health.outcome, detail: archetypeLabel(health.archetype as SessionArchetype) },
        { label: 'Compactions', value: String(health.compactions), detail: `${health.midTaskCompactions} mid-task` },
        {
          label: 'Tool calls',
          value: fmtNum(calls),
          detail: calls
            ? `${pct(
                Object.values(record.tools).reduce((sum, tool) => sum + tool.errors, 0),
                calls,
              )} failed`
            : undefined,
        },
        { label: 'Tool time', value: vitals.toolMs ? fmtDuration(vitals.toolMs) : 'Not measured' },
        { label: 'Slowest call', value: vitals.slowest ? fmtDuration(vitals.slowest.ms) : 'Not measured', detail: vitals.slowest?.name },
        { label: 'Turns', value: String(record.turns.length), detail: `${record.prompts} prompts` },
        { label: 'Subagents', value: String(vitals.subagents) },
        {
          label: 'Tokens',
          value: fmtNum(record.usage.reduce((sum, bucket) => sum + bucket.input + bucket.output + bucket.cacheRead + bucket.cacheWrite, 0)),
          detail: `${fmtNum(record.usage.reduce((sum, bucket) => sum + bucket.output, 0))} out`,
        },
        { label: 'Cost', value: fmtCost(cost) },
      ],
    },
    ...(review ? insightBlock(review) : []),
    {
      kind: 'bars',
      title: 'Turn activity',
      empty: 'No timed turns.',
      rows: record.turns.slice(-30).map((turn, index) => ({
        label: `${record.turns.length - Math.min(30, record.turns.length) + index + 1} · ${when(turn.at)}`,
        value: turn.durationMs,
        text: fmtDuration(turn.durationMs),
        detail: turn.firstResponseMs === null ? undefined : `first reply ${fmtDuration(turn.firstResponseMs)}`,
        color: 0,
      })),
    },
    {
      kind: 'table',
      title: 'Penalties',
      empty: 'No deductions.',
      columns: [
        { label: 'Points', align: 'right' },
        { label: 'Signal', grow: true },
      ],
      rows: penalties.map(([key, points]) => ({ cells: [`-${points}`, penaltyLabel(key)], tone: 'bad' as const })),
    },
    {
      kind: 'table',
      title: `Friction findings (${record.friction.length})`,
      empty: 'No friction findings in this session.',
      columns: [{ label: 'When' }, { label: 'What' }, { label: 'Detail', grow: true }],
      rows: record.friction.map((item) => ({ cells: [when(item.at), FRICTION_LABELS[item.kind], item.text], ref: refOf(record, item.uuid) })),
    },
    {
      kind: 'groups',
      title: 'Observed tool sequences',
      empty: 'No call started with an error or an empty result.',
      rows: record.sequences.map((sequence, index) => ({
        id: `sequence:${index}`,
        label: `${sequence.tool} → ${sequence.steps.length - 1} later call${sequence.steps.length === 2 ? '' : 's'}`,
        right: ENDING[sequence.ending][0],
        tone: ENDING[sequence.ending][1],
        ref: refOf(record, sequence.steps[0].uuid),
        children: sequence.steps.map((step) => ({
          label: `${step.tool}: ${step.input}`,
          detail: `${STATUS[step.status]} · ${step.ms ? fmtDuration(step.ms) : 'Not measured'}`,
          tone: step.status === 'ok' ? undefined : ('warn' as const),
          ref: refOf(record, step.uuid),
        })),
      })),
    },
    {
      kind: 'bars',
      title: 'Tools',
      empty: 'No tool calls.',
      rows: Object.entries(record.tools)
        .sort((a, b) => b[1].calls - a[1].calls)
        .slice(0, 15)
        .map(([name, use]) => ({ label: name, value: use.calls, text: fmtNum(use.calls), detail: use.errors ? `${use.errors} failed` : undefined, color: 0 })),
    },
  ]
}

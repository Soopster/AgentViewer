// What both renderers say about a repository's Spec Kit state. Pure.
import { STAGE_INFO, SPEC_STAGES, type ArtifactInfo, type SpecKitState, type SpecPipeline, type SpecStage, type StageState } from '../../lib/specKit/types'

export const TABS = ['overview', 'spec', 'plan', 'tasks', 'checklists', 'constitution', 'docs'] as const
export type SpecTab = (typeof TABS)[number]
export const TAB_LABELS: Record<SpecTab, string> = {
  overview: 'Overview',
  spec: 'Spec',
  plan: 'Plan',
  tasks: 'Tasks',
  checklists: 'Checklists',
  constitution: 'Constitution',
  docs: 'Docs',
}

export const STAGE_MARK: Record<StageState, string> = { done: '✓', current: '●', todo: '○', optional: '·' }

export const command = (stage: SpecStage, args = '') => `/speckit /${stage} ${args}`

export function tabArtifacts(state: SpecKitState | null, tab: SpecTab): ArtifactInfo[] {
  if (tab === 'overview') return []
  if (tab === 'constitution')
    return state?.constitution.exists ? [{ path: state.constitution.path, kind: 'constitution', label: 'Constitution', exists: true }] : []
  const artifacts = state?.active?.artifacts.filter((item) => item.exists) ?? []
  if (tab === 'checklists') return artifacts.filter((item) => item.kind === 'checklist')
  if (tab === 'docs') return artifacts.filter((item) => ['research', 'data-model', 'quickstart', 'contract'].includes(item.kind))
  return artifacts.filter((item) => item.kind === tab)
}

/** The command that creates what an empty tab is missing. */
export const tabStage: Partial<Record<SpecTab, SpecStage>> = {
  spec: 'specify',
  plan: 'plan',
  tasks: 'tasks',
  checklists: 'checklist',
  constitution: 'constitution',
  docs: 'plan',
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function healthLines(state: SpecKitState): { warn: boolean; text: string }[] {
  const active = state.active
  const lines: { warn: boolean; text: string }[] = []
  const constitution = state.constitution
  lines.push(
    !constitution.exists
      ? { warn: true, text: 'No constitution yet' }
      : constitution.placeholders.length
        ? { warn: true, text: `Constitution has ${count(constitution.placeholders.length, 'unfilled placeholder')}` }
        : { warn: false, text: `Constitution ${constitution.version ?? ''} · ${count(constitution.principles.length, 'principle')}` },
  )
  if (!active) return lines
  const { insights, spec, tasks } = active
  if (spec && !spec.template)
    lines.push({
      warn: false,
      text: `${count(spec.stories.length, 'story', 'stories')} · ${count(spec.requirements.length, 'requirement')} · ${count(spec.criteria.length, 'success criterion', 'success criteria')}`,
    })
  if (insights.clarifications) lines.push({ warn: true, text: count(insights.clarifications, 'open clarification') })
  if (insights.uncoveredRequirements.length) lines.push({ warn: true, text: `No task cites ${insights.uncoveredRequirements.join(', ')}` })
  if (insights.storiesWithoutTasks.length) lines.push({ warn: true, text: `No tasks for ${insights.storiesWithoutTasks.join(', ')}` })
  if (insights.checklistOpen) lines.push({ warn: true, text: `${count(insights.checklistOpen, 'checklist item')} unchecked` })
  if (tasks?.total) lines.push({ warn: false, text: `${tasks.done} of ${tasks.total} tasks done` })
  return lines
}

export function pipelineLine(pipeline: SpecPipeline): string {
  const label = STAGE_INFO[pipeline.stage].label
  if (pipeline.status === 'running') return `Pipeline running: ${label}`
  if (pipeline.status === 'gate') return `Gate after ${label}: ${pipeline.reason}`
  if (pipeline.status === 'paused') return `Paused at ${label}: ${pipeline.reason}`
  return `Pipeline ${pipeline.status}: ${pipeline.reason}`
}

export const pipelineAction = (pipeline: SpecPipeline | null) =>
  pipeline?.status === 'gate'
    ? { label: 'Approve', command: '/speckit /next' }
    : pipeline?.status === 'paused'
      ? { label: 'Retry', command: '/speckit /continue' }
      : null

export const rail = (state: SpecKitState) =>
  SPEC_STAGES.map((stage) => ({
    stage,
    label: STAGE_INFO[stage].label,
    state: state.active?.stages[stage] ?? (stage === 'specify' ? ('current' as const) : STAGE_INFO[stage].core ? ('todo' as const) : ('optional' as const)),
  }))

export const progressBar = (done: number, total: number, width = 10) =>
  total ? `${'█'.repeat(Math.round((done / total) * width))}${'░'.repeat(width - Math.round((done / total) * width))} ${done}/${total}` : ''

/** Stage suggestions while a /speckit command is being typed. */
export function draftSuggestions(draft: string): SpecStage[] {
  const match = draft.match(/^\s*\/speckit(?:\s+(\/?[a-z-]*))?$/)
  if (!match) return []
  const typed = (match[1] ?? '').replace(/^\//, '')
  return SPEC_STAGES.filter((stage) => stage.startsWith(typed))
}

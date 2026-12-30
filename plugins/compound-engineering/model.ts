// What both renderers say about a repository's Compound Engineering state. Pure.
import { CE_STAGES, STAGE_INFO, type CePipeline, type CeSolution, type CeState } from '../../lib/compound/types'

export const TABS = ['overview', 'plans', 'ideas', 'learnings', 'strategy', 'skills'] as const
export type CeTab = (typeof TABS)[number]
export const TAB_LABELS: Record<CeTab, string> = {
  overview: 'Overview',
  plans: 'Plans',
  ideas: 'Ideas',
  learnings: 'Learnings',
  strategy: 'Strategy',
  skills: 'Skills',
}

export const skillCommand = (skill: string, args = '') => `/ce /${skill.replace(/^ce-/, '')} ${args}`

/** Every word must appear somewhere in what a learning says about itself. */
export function filterSolutions(solutions: readonly CeSolution[], query: string): CeSolution[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...solutions]
  return solutions.filter((item) => {
    const text = [item.title, item.problemType, item.component, item.module, item.severity, item.path, ...item.tags].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export function pipelineLine(pipeline: CePipeline): string {
  const label = STAGE_INFO[pipeline.stage].label
  if (pipeline.status === 'running') return `Pipeline running: ${pipeline.fixing ? 'applying review fixes' : label}`
  if (pipeline.status === 'gate') return `Gate after ${label}: ${pipeline.reason}`
  if (pipeline.status === 'paused') return `Paused at ${label}: ${pipeline.reason}`
  return `Pipeline ${pipeline.status}: ${pipeline.reason}`
}

export const pipelineAction = (pipeline: CePipeline | null) =>
  pipeline?.status === 'gate' ? { label: 'Approve', command: '/ce /next' } : pipeline?.status === 'paused' ? { label: 'Retry', command: '/ce /continue' } : null

export function rail(state: CeState) {
  const pipeline = state.pipeline
  const at = pipeline ? CE_STAGES.indexOf(pipeline.stage) : -1
  return CE_STAGES.map((stage, index) => ({
    stage,
    ...STAGE_INFO[stage],
    state: !pipeline
      ? ('idle' as const)
      : pipeline.status === 'done' || index < at
        ? ('done' as const)
        : index === at
          ? ('current' as const)
          : ('todo' as const),
  }))
}
export const STAGE_MARK = { done: '✓', current: '●', todo: '○', idle: '·' } as const

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function healthLines(state: CeState): { warn: boolean; text: string }[] {
  const lines = [{ warn: false, text: `${count(state.plans.length, 'plan')} · ${count(state.solutions.length, 'learning')} under ${state.docs}/` }]
  const broken = state.solutions.filter((item) => item.issues.length).length
  if (broken) lines.push({ warn: true, text: `${count(broken, 'learning')} with frontmatter problems` })
  for (const kind of ['strategy', 'standards'] as const)
    if (!state.documents.some((item) => item.kind === kind))
      lines.push({ warn: true, text: kind === 'strategy' ? 'No STRATEGY.md yet' : 'No CODING_STANDARDS.md' })
  return lines
}

/** Skill suggestions while a /ce command is being typed. */
export function draftSuggestions(draft: string, state: CeState): string[] {
  const match = draft.match(/^\s*\/ce(?:\s+\/?([a-z0-9-]*))?$/)
  if (!match) return []
  const typed = (match[1] ?? '').replace(/^ce-/, '')
  const order = ['brainstorm', 'plan', 'work', 'code-review', 'compound', 'debug', 'ideate', 'commit-push-pr']
  const rank = (name: string) => {
    const index = order.indexOf(name)
    return index < 0 ? order.length : index
  }
  return state.skills
    .map((item) => item.name.replace(/^ce-/, ''))
    .filter((name) => name.startsWith(typed))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 6)
}

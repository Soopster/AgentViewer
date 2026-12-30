// Shared Spec Kit vocabulary. Pure: both renderers import it.

export const SPEC_STAGES = ['constitution', 'specify', 'clarify', 'plan', 'checklist', 'tasks', 'analyze', 'implement', 'converge'] as const
export type SpecStage = (typeof SPEC_STAGES)[number]

export interface SpecStageInfo {
  readonly label: string
  readonly summary: string
  /** Part of the short upstream path. */ readonly core: boolean
  readonly argumentHint: string
}
export const STAGE_INFO: Readonly<Record<SpecStage, SpecStageInfo>> = {
  constitution: { label: 'Constitution', summary: 'Project principles every plan is checked against', core: false, argumentHint: 'principles' },
  specify: { label: 'Specify', summary: 'Write the feature specification: what and why', core: true, argumentHint: 'feature description' },
  clarify: { label: 'Clarify', summary: 'Answer up to five questions about underspecified areas', core: false, argumentHint: 'focus' },
  plan: { label: 'Plan', summary: 'Technical plan, research, data model and contracts', core: true, argumentHint: 'tech stack and constraints' },
  checklist: { label: 'Checklist', summary: 'Requirements-quality checklist for a domain', core: false, argumentHint: 'domain' },
  tasks: { label: 'Tasks', summary: 'Break the plan into ordered tasks by user story', core: true, argumentHint: 'notes' },
  analyze: { label: 'Analyze', summary: 'Read-only consistency report across spec, plan and tasks', core: false, argumentHint: 'focus' },
  implement: { label: 'Implement', summary: 'Work through the tasks', core: true, argumentHint: 'scope, e.g. T001-T005' },
  converge: { label: 'Converge', summary: 'Compare the code with the spec and add what is missing', core: true, argumentHint: 'focus' },
}

export interface SpecStory {
  id: string
  title: string
  priority: string
  line: number
  scenarios: number
}
export interface SpecItem {
  id: string
  text: string
  line: number
}
export interface SpecClarification {
  index: number
  question: string
  line: number
}
export interface SpecDocument {
  title: string
  status: string
  /** Still the seeded template. */
  template: boolean
  stories: SpecStory[]
  requirements: SpecItem[]
  criteria: SpecItem[]
  clarifications: SpecClarification[]
}
export interface PlanDocument {
  title: string
  template: boolean
  context: { key: string; value: string }[]
  unknowns: number
  sections: string[]
}
export interface SpecTask {
  id: string
  done: boolean
  parallel: boolean
  story: string | null
  text: string
  line: number
  phase: number
  paths: string[]
}
export interface SpecTaskPhase {
  title: string
  line: number
  story: string | null
  tasks: SpecTask[]
}
export interface TasksDocument {
  template: boolean
  /** Requirement ids the list cites anywhere, ranges expanded. */ cites: string[]
  phases: SpecTaskPhase[]
  total: number
  done: number
}
export interface ChecklistItem {
  id: string | null
  text: string
  done: boolean
  line: number
  section: string
}
export interface ChecklistDocument {
  name: string
  path: string
  items: ChecklistItem[]
  done: number
}
export interface ConstitutionDocument {
  path: string
  exists: boolean
  title: string
  version: string | null
  placeholders: string[]
  principles: string[]
}

export type ArtifactKind = 'spec' | 'plan' | 'tasks' | 'research' | 'data-model' | 'quickstart' | 'contract' | 'checklist' | 'constitution'
export interface ArtifactInfo {
  path: string
  kind: ArtifactKind
  label: string
  exists: boolean
}

export type StageState = 'done' | 'current' | 'todo' | 'optional'
export interface SpecNextStep {
  stage: SpecStage
  command: string
  reason: string
}
export interface SpecInsights {
  clarifications: number
  uncoveredRequirements: string[]
  storiesWithoutTasks: string[]
  checklistOpen: number
  constitutionPlaceholders: number
}

export interface FeatureSummary {
  id: string
  dir: string
  title: string
  stage: SpecStage
  done: number
  total: number
}
export interface FeatureDetail extends FeatureSummary {
  artifacts: ArtifactInfo[]
  spec: SpecDocument | null
  plan: PlanDocument | null
  tasks: TasksDocument | null
  checklists: ChecklistDocument[]
  insights: SpecInsights
  stages: Record<SpecStage, StageState>
  next: SpecNextStep
}

export type PipelineStatus = 'running' | 'gate' | 'paused' | 'done' | 'stopped'
export type PipelineGate = 'specify' | 'plan' | 'tasks'
export interface SpecPipeline {
  id: string
  root: string
  /** The session's own directory: an unattended follow-up must resume there. */
  cwd: string
  feature: string
  session: string
  stages: SpecStage[]
  gates: PipelineGate[]
  stage: SpecStage
  status: PipelineStatus
  reason: string
  /** Unchecked tasks when the current implement round started. */
  remaining: number | null
  convergeRounds: number
  updatedAt: number
}

export interface SpecKitState {
  root: string
  initialized: boolean
  version: string
  features: FeatureSummary[]
  active: FeatureDetail | null
  constitution: ConstitutionDocument
  pipeline: SpecPipeline | null
}

export interface SpecArtifact {
  path: string
  content: string
  sha256: string
}

export type SpecKitAction =
  | { action: 'init' }
  | { action: 'select'; feature: string; session?: string }
  | { action: 'save'; path: string; content: string; sha256: string }
  | { action: 'toggle'; path: string; line: number; done: boolean; sha256: string }
  | { action: 'clarify'; path: string; index: number; answer: string; sha256: string }
  | { action: 'stop'; pipeline: string }

export function specKitSessionKey(session: { provider?: string; providerInstanceId?: string; sessionId: string }): string {
  const provider = session.provider ?? 'claude'
  // The default instance is named after its provider, and callers differ on whether they say so.
  const instance = session.providerInstanceId && session.providerInstanceId !== provider ? `@${session.providerInstanceId}` : ''
  return `${provider}${instance}:${session.sessionId}`
}

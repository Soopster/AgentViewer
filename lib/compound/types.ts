// Shared Compound Engineering vocabulary. Pure: both renderers import it.

export const CE_STAGES = ['brainstorm', 'plan', 'work', 'review', 'compound'] as const
export type CeStage = (typeof CE_STAGES)[number]

export const STAGE_INFO: Readonly<Record<CeStage, { label: string; skill: string; summary: string }>> = {
  brainstorm: { label: 'Brainstorm', skill: 'ce-brainstorm', summary: 'Settle what to build, as requirements' },
  plan: { label: 'Plan', skill: 'ce-plan', summary: 'Implementation units, decisions and verification' },
  work: { label: 'Work', skill: 'ce-work', summary: 'Build the plan and verify it' },
  review: { label: 'Review', skill: 'ce-code-review', summary: 'Reviewer personas over the diff, then fixes' },
  compound: { label: 'Compound', skill: 'ce-compound', summary: 'Keep the lesson so the next change is easier' },
}

export interface CePlanUnit {
  id: string
  title: string
  dependsOn: string[]
  files: string[]
  line: number
}
export interface CePlan {
  path: string
  title: string
  type: string
  date: string
  /** `ce-unified-plan/v1`, or empty for an older or other document. */
  contract: string
  source: string
  requirements: number
  decisions: number
  units: CePlanUnit[]
  /** Product Contract only until it has implementation units. */
  ready: boolean
}
export interface CeSolution {
  path: string
  title: string
  date: string
  problemType: string
  component: string
  module: string
  severity: string
  tags: string[]
  issues: string[]
}
export interface CeDocument {
  path: string
  title: string
  date: string
  kind: 'brainstorm' | 'ideation' | 'strategy' | 'concepts' | 'standards'
}
export interface CeSkill {
  name: string
  description: string
}

export interface CeFinding {
  severity: string
  title: string
  file: string
  line: string
}
export interface CeReview {
  status: string
  verdict: string
  findings: number
  actionable: CeFinding[]
}

export type CePipelineStatus = 'running' | 'gate' | 'paused' | 'done' | 'stopped'
export type CeGate = 'brainstorm' | 'plan'
export interface CePipeline {
  id: string
  root: string
  /** The session's own directory: an unattended follow-up must resume there. */
  cwd: string
  session: string
  idea: string
  gates: CeGate[]
  stage: CeStage
  status: CePipelineStatus
  reason: string
  /** The plan document this run is about, once one exists. */
  plan: string | null
  /** The documents as they were when the current stage started: path → content hash. */
  baseline: Record<string, string>
  /** The worktree tree when the work stage started. */
  tree: string | null
  /** The review stage has had its one round of fixes. */
  fixed: boolean
  fixing: boolean
  updatedAt: number
}

export interface CeState {
  root: string
  /** The artifact root, repo-relative (`docs` unless configured). */
  docs: string
  configured: boolean
  version: string
  plans: CePlan[]
  solutions: CeSolution[]
  documents: CeDocument[]
  skills: CeSkill[]
  pipeline: CePipeline | null
}

export interface CeArtifact {
  path: string
  content: string
  sha256: string
}

export type CeAction = { action: 'init' } | { action: 'save'; path: string; content: string; sha256: string } | { action: 'stop'; pipeline: string }

export function ceSessionKey(session: { provider?: string; providerInstanceId?: string; sessionId: string }): string {
  const provider = session.provider ?? 'claude'
  // The default instance is named after its provider, and callers differ on whether they say so.
  const instance = session.providerInstanceId && session.providerInstanceId !== provider ? `@${session.providerInstanceId}` : ''
  return `${provider}${instance}:${session.sessionId}`
}

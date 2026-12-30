// The gated pipeline: brainstorm → plan → work → review → compound, and what a settled turn means. Pure.
import type { CePipeline, CePlan, CeReview, CeSolution } from './types'
import { CE_STAGES, type CeGate, type CeStage } from './types'

/** What is on disk after a turn. */
export interface CeEvidence {
  /** Plans written or changed since the stage began, newest name first. */
  changedPlans: CePlan[]
  /** The run's plan, read now. */
  plan: CePlan | null
  /** The worktree differs from when the work stage began. */
  treeChanged: boolean
  review: CeReview | null
  /** Learnings written or changed since the stage began. */
  learnings: CeSolution[]
}

export function advance(pipeline: CePipeline): CePipeline {
  const next: CeStage | undefined = CE_STAGES[CE_STAGES.indexOf(pipeline.stage) + 1]
  return next
    ? { ...pipeline, stage: next, status: 'running', reason: '', baseline: {}, tree: null, fixed: false, fixing: false }
    : { ...pipeline, status: 'done', reason: 'Every stage has run.', fixing: false }
}

/** Judged from files and the worktree, never from the reply. `follow` means send the current stage without asking. */
export function settle(pipeline: CePipeline, evidence: CeEvidence): { pipeline: CePipeline; follow: boolean } {
  const stop = (status: 'gate' | 'paused' | 'done', reason: string, patch: Partial<CePipeline> = {}) => ({
    pipeline: { ...pipeline, ...patch, status, reason },
    follow: false,
  })
  const proceed = (current: CePipeline, gate: CeGate | null, what: string) => {
    if (gate && current.gates.includes(gate))
      return { pipeline: { ...current, status: 'gate' as const, reason: `Review ${what}, then approve.` }, follow: false }
    const next = advance(current)
    return { pipeline: next, follow: next.status === 'running' }
  }
  const retry = ' Answer any question in the chat, then retry.'
  switch (pipeline.stage) {
    case 'brainstorm': {
      const plan = evidence.changedPlans.find((item) => item.contract.startsWith('ce-unified-plan/'))
      if (!plan) return stop('paused', `The brainstorm wrote no requirements document.${retry}`)
      return proceed({ ...pipeline, plan: plan.path }, 'brainstorm', plan.path)
    }
    case 'plan': {
      const plan = evidence.changedPlans.find((item) => item.path === pipeline.plan && item.ready) ?? evidence.changedPlans.find((item) => item.ready)
      // Revising an approved-for-review plan need not touch it again.
      const found = plan ?? (evidence.plan?.ready ? evidence.plan : null)
      if (!found) return stop('paused', `No plan with implementation units (U1, U2, …) was written.${retry}`)
      return proceed({ ...pipeline, plan: found.path }, 'plan', found.path)
    }
    case 'work':
      return evidence.treeChanged ? proceed(pipeline, null, '') : stop('paused', `The work stage changed nothing.${retry}`)
    case 'review': {
      if (pipeline.fixing) return stop('gate', 'Review fixes were applied. Check them, then approve.', { fixing: false })
      const review = evidence.review
      if (!review) return stop('paused', `The review wrote no result file.${retry}`)
      if (review.status === 'failed') return stop('paused', 'The review reported that it failed. Retry it.')
      if (!review.actionable.length) return proceed(pipeline, null, '')
      if (pipeline.fixed) return stop('gate', `${review.actionable.length} actionable finding(s) remain. Approve to move on anyway.`)
      return { pipeline: { ...pipeline, status: 'running', reason: '', fixed: true, fixing: true }, follow: true }
    }
    case 'compound': {
      const learning = evidence.learnings[0]
      if (!learning) return stop('done', 'No learning was recorded.')
      return stop('done', `Learning recorded: ${learning.path}${learning.issues.length ? ` (needs fixing: ${learning.issues[0]})` : ''}`)
    }
  }
}

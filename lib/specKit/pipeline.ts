// The gated pipeline: which stage follows which, and what a settled turn means. Pure.
import { allTasks } from './parse'
import { planWritten, specWritten, tasksWritten, type FeatureArtifacts } from './insights'
import type { PipelineGate, SpecPipeline, SpecStage } from './types'

export const CONVERGE_ROUNDS = 3

export function pipelineStages(options: { clarify: boolean; analyze: boolean }): SpecStage[] {
  return [
    'specify',
    ...(options.clarify ? ['clarify' as const] : []),
    'plan',
    'tasks',
    ...(options.analyze ? ['analyze' as const] : []),
    'implement',
    'converge',
  ]
}

export function advance(pipeline: SpecPipeline): SpecPipeline {
  const next = pipeline.stages[pipeline.stages.indexOf(pipeline.stage) + 1]
  return next
    ? { ...pipeline, stage: next, status: 'running', reason: '', remaining: null }
    : { ...pipeline, status: 'done', reason: 'Every stage has run.', remaining: null }
}

const open = (artifacts: FeatureArtifacts) => allTasks(artifacts.tasks).filter((task) => !task.done).length

/**
 * What a settled turn of `pipeline.stage` leaves behind, judged from the files on disk and never
 * from the reply. `follow` means send the (new) current stage without asking anyone.
 */
export function settle(pipeline: SpecPipeline, artifacts: FeatureArtifacts): { pipeline: SpecPipeline; follow: boolean } {
  const stop = (status: 'gate' | 'paused' | 'done', reason: string) => ({ pipeline: { ...pipeline, status, reason }, follow: false })
  const proceed = (gate: PipelineGate | null, what: string) => {
    if (gate && pipeline.gates.includes(gate)) return stop('gate', `Review ${what}, then approve.`)
    const next = advance(pipeline)
    return { pipeline: next, follow: next.status === 'running' }
  }
  const missing = (what: string) => stop('paused', `The ${pipeline.stage} stage did not write ${what}. Answer any question in the chat, then retry.`)
  switch (pipeline.stage) {
    case 'specify':
      if (!specWritten(artifacts.spec)) return missing('spec.md')
      if (artifacts.spec!.clarifications.length && !pipeline.stages.includes('clarify'))
        return stop('gate', `${artifacts.spec!.clarifications.length} clarification(s) are open in the spec. Answer them, then approve.`)
      return proceed('specify', 'the spec')
    // Both talk to the person: clarify asks, analyze reports and writes nothing.
    case 'clarify':
      return stop('gate', artifacts.spec?.clarifications.length ? 'Answer the remaining questions, then approve.' : 'Check the clarifications, then approve.')
    case 'analyze':
      return stop('gate', 'Read the analysis, then approve to implement.')
    case 'plan':
      return planWritten(artifacts.plan) ? proceed('plan', 'the plan') : missing('plan.md')
    case 'tasks':
      return tasksWritten(artifacts.tasks) ? proceed('tasks', 'the task list') : missing('tasks.md')
    case 'implement': {
      if (!tasksWritten(artifacts.tasks)) return missing('tasks.md')
      const left = open(artifacts)
      if (!left) return proceed(null, '')
      if (pipeline.remaining !== null && left >= pipeline.remaining) return stop('paused', `The last implement turn ticked no task; ${left} remain.`)
      return { pipeline: { ...pipeline, status: 'running' as const, reason: '', remaining: left }, follow: true }
    }
    case 'converge': {
      const left = open(artifacts)
      if (!left) return stop('done', 'Converged: nothing is left to do.')
      if (pipeline.convergeRounds >= CONVERGE_ROUNDS) return stop('paused', `${left} tasks are still open after ${CONVERGE_ROUNDS} converge rounds.`)
      return {
        pipeline: {
          ...pipeline,
          stage: 'implement' as const,
          status: 'running' as const,
          reason: '',
          remaining: left,
          convergeRounds: pipeline.convergeRounds + 1,
        },
        follow: true,
      }
    }
    default:
      return stop('paused', `Spec Kit cannot judge the ${pipeline.stage} stage.`)
  }
}

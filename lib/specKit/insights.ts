// Where a feature is in the Spec Kit flow, and what is missing. Deterministic and pure.
import { allTasks } from './parse'
import {
  SPEC_STAGES,
  type ChecklistDocument,
  type ConstitutionDocument,
  type PlanDocument,
  type SpecDocument,
  type SpecInsights,
  type SpecNextStep,
  type SpecStage,
  type StageState,
  type TasksDocument,
} from './types'

export interface FeatureArtifacts {
  spec: SpecDocument | null
  plan: PlanDocument | null
  tasks: TasksDocument | null
  checklists: ChecklistDocument[]
  constitution: ConstitutionDocument
}

export const specWritten = (spec: SpecDocument | null): boolean => !!spec && !spec.template && (spec.requirements.length > 0 || spec.stories.length > 0)
export const planWritten = (plan: PlanDocument | null): boolean => !!plan && !plan.template
export const tasksWritten = (tasks: TasksDocument | null): boolean => !!tasks && !tasks.template && tasks.total > 0

export function featureInsights({ spec, plan, tasks, checklists, constitution }: FeatureArtifacts): SpecInsights {
  const stories = new Set(allTasks(tasks).map((task) => task.story))
  return {
    clarifications: (spec?.clarifications.length ?? 0) + (planWritten(plan) ? plan!.unknowns : 0),
    // A task list that cites no requirement at all is a style, not a gap.
    uncoveredRequirements:
      tasksWritten(tasks) && tasks!.cites.length ? (spec?.requirements.filter((item) => !tasks!.cites.includes(item.id)).map((item) => item.id) ?? []) : [],
    storiesWithoutTasks:
      tasksWritten(tasks) && [...stories].some(Boolean) ? (spec?.stories.filter((story) => !stories.has(story.id)).map((story) => story.id) ?? []) : [],
    checklistOpen: checklists.reduce((count, list) => count + list.items.length - list.done, 0),
    constitutionPlaceholders: constitution.exists ? constitution.placeholders.length : 0,
  }
}

export function stageCommand(stage: SpecStage): string {
  return `/speckit /${stage} `
}

export function nextStep(artifacts: FeatureArtifacts): SpecNextStep {
  const { spec, plan, tasks } = artifacts
  const step = (stage: SpecStage, reason: string): SpecNextStep => ({ stage, command: stageCommand(stage), reason })
  if (!specWritten(spec)) return step('specify', 'The specification has not been written yet.')
  if (spec!.clarifications.length)
    return step('clarify', `${spec!.clarifications.length} open clarification${spec!.clarifications.length === 1 ? '' : 's'} in the spec.`)
  if (!planWritten(plan)) return step('plan', 'The spec is ready for a technical plan.')
  if (!tasksWritten(tasks)) return step('tasks', 'The plan is ready to be broken into tasks.')
  if (tasks!.done < tasks!.total) return step('implement', `${tasks!.total - tasks!.done} of ${tasks!.total} tasks are open.`)
  return step('converge', 'Every task is ticked; check the code against the spec.')
}

export function featureStages(artifacts: FeatureArtifacts): Record<SpecStage, StageState> {
  const { spec, plan, tasks, checklists, constitution } = artifacts
  const next = nextStep(artifacts).stage
  const done: Partial<Record<SpecStage, boolean>> = {
    constitution: constitution.exists && !constitution.placeholders.length,
    specify: specWritten(spec),
    clarify: specWritten(spec) && !spec!.clarifications.length && planWritten(plan),
    plan: planWritten(plan),
    checklist: checklists.some((list) => list.name !== 'requirements'),
    tasks: tasksWritten(tasks),
    analyze: false,
    implement: tasksWritten(tasks) && tasks!.done === tasks!.total,
    converge: false,
  }
  const optional = new Set<SpecStage>(['constitution', 'clarify', 'checklist', 'analyze'])
  return Object.fromEntries(
    SPEC_STAGES.map((stage) => [stage, stage === next ? 'current' : done[stage] ? 'done' : optional.has(stage) ? 'optional' : 'todo']),
  ) as Record<SpecStage, StageState>
}

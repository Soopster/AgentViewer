// tasks.md as a Coordinator playbook: setup and foundations first, independent user stories side by
// side, polish after, and one lead who alone ticks tasks.md.
import { parseRunPlaybook, type RunPlaybook } from '../agentProtocol'
import type { SpecTaskPhase, TasksDocument } from './types'

const plain = (value: string) => value.replace(/\{\{/g, '{ {')
const MAX_DETAIL = 12_000

export function teamPlaybook(feature: string, directory: string, document: TasksDocument): RunPlaybook {
  const open = document.phases.map((phase) => ({ ...phase, tasks: phase.tasks.filter((task) => !task.done) })).filter((phase) => phase.tasks.length)
  if (!open.length) throw new Error('Every task is already ticked')
  const task = (phase: SpecTaskPhase, index: number) => {
    const lines = phase.tasks.map((item) => `- ${item.id}${item.parallel ? ' [P]' : ''} ${item.text}`).join('\n')
    const paths = [...new Set(phase.tasks.flatMap((item) => item.paths))].slice(0, 40)
    return {
      key: `phase-${index + 1}`,
      title: plain(phase.title.replace(/[^\p{L}\p{N}\p{P}\s]/gu, '').trim()).slice(0, 120),
      detail: plain(
        `Implement these Spec Kit tasks from specs/${feature}, in order unless marked [P].\n\n${lines}\n\nThe spec, plan and other design documents are in ${directory}; read what you need. Do NOT edit tasks.md (the lead ticks it). Finish by listing the task ids you completed and any you could not, with the reason.`,
      ).slice(0, MAX_DETAIL),
      role: 'teammate' as const,
      ...(paths.length ? { paths } : {}),
    }
  }
  const phases: RunPlaybook['phases'] = []
  const numbered = open.map((phase, index) => ({ phase, index }))
  for (let at = 0; at < numbered.length;) {
    const group = [numbered[at]!]
    // Adjacent story phases are independent by the task template's own rule.
    while (group[0]!.phase.story && numbered[at + group.length]?.phase.story) group.push(numbered[at + group.length]!)
    phases.push({ title: group.length > 1 ? 'User stories' : group[0]!.phase.title.slice(0, 120), tasks: group.map((item) => task(item.phase, item.index)) })
    at += group.length
  }
  phases.push({
    title: 'Reconcile',
    tasks: [
      {
        key: 'reconcile',
        title: 'Tick tasks.md and report',
        role: 'lead',
        detail: plain(
          `Read every teammate's result. In specs/${feature}/tasks.md mark [X] only the tasks that were completed and verified. List what is left, with the reason, and say whether /speckit /converge should run next.`,
        ),
      },
    ],
  })
  return parseRunPlaybook({
    name: `speckit-${feature}`
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 60)
      .replace(/-+$/, ''),
    description: `Spec Kit tasks of specs/${feature}`,
    maxAgents: Math.min(5, Math.max(2, ...phases.map((phase) => phase.tasks.length + 1))),
    phases,
  })
}

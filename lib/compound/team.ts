// A unified plan's implementation units as a Coordinator playbook: units layered by their
// dependencies, then one lead who checks the plan's Verification Contract.
import { parseRunPlaybook, type RunPlaybook } from '../agentProtocol'
import type { CePlan, CePlanUnit } from './types'

const plain = (value: string) => value.replace(/\{\{/g, '{ {')

export function unitLayers(units: readonly CePlanUnit[]): CePlanUnit[][] {
  const known = new Set(units.map((unit) => unit.id))
  const done = new Set<string>()
  const layers: CePlanUnit[][] = []
  let left = [...units]
  while (left.length) {
    const layer = left.filter((unit) => unit.dependsOn.every((id) => !known.has(id) || done.has(id)))
    if (!layer.length) throw new Error(`The plan's unit dependencies form a cycle: ${left.map((unit) => unit.id).join(', ')}`)
    for (const unit of layer) done.add(unit.id)
    layers.push(layer)
    left = left.filter((unit) => !done.has(unit.id))
  }
  return layers
}

export function teamPlaybook(plan: CePlan): RunPlaybook {
  if (!plan.units.length) throw new Error(`${plan.path} has no implementation units yet`)
  const phases: RunPlaybook['phases'] = unitLayers(plan.units).map((layer, index) => ({
    title: `Wave ${index + 1}`,
    tasks: layer.map((unit) => ({
      key: unit.id.toLowerCase(),
      title: plain(`${unit.id} ${unit.title}`).slice(0, 120),
      detail: plain(
        `Implement implementation unit ${unit.id} of ${plan.path}. Read the unit, the requirements it cites, the Planning Contract and the Verification Contract. Do not edit the plan. Verify your unit, then report what changed, the verification run and anything left undone.`,
      ),
      role: 'teammate' as const,
      ...(unit.files.length ? { paths: unit.files } : {}),
    })),
  }))
  phases.push({
    title: 'Verify',
    tasks: [
      {
        key: 'verify',
        title: 'Check the Definition of Done',
        role: 'lead',
        detail: plain(
          `Read every teammate's result. Run the Verification Contract of ${plan.path} on the integrated tree and check its Definition of Done. List each unit as met or not, with the evidence, and say whether /ce /code-review should run next. Do not commit, push or open a PR.`,
        ),
      },
    ],
  })
  return parseRunPlaybook({
    name: `ce-${plan.path
      .split('/')
      .at(-1)!
      .replace(/\.(md|html)$/, '')}`
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 60)
      .replace(/-+$/, ''),
    description: `Implementation units of ${plan.path}`.slice(0, 200),
    maxAgents: Math.min(5, Math.max(2, ...phases.map((phase) => phase.tasks.length + 1))),
    phases,
  })
}

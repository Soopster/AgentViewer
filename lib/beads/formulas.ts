// Formulas are reusable workflows; pouring one creates a molecule: an epic whose
// steps are child issues wired by their `needs`. Pure; files are read by ./store.ts.

import type { Bead, BeadBoard, BeadType } from './model'
import { createBead, resolveBeadId, type BeadContext } from './operations'

export type FormulaStep = {
  id: string
  title: string
  description?: string
  type?: BeadType
  priority?: number
  needs?: string[]
  gate?: { type: 'human' | 'timer'; timeout?: string }
}
export type Formula = {
  formula: string
  description?: string
  vars?: Record<string, { description?: string; required?: boolean; default?: string }>
  steps: FormulaStep[]
}

export const BUILTIN_FORMULAS: readonly Formula[] = [
  {
    formula: 'feature',
    description: 'Design, build, verify and review a feature',
    vars: { name: { description: 'The feature', required: true } },
    steps: [
      { id: 'design', title: 'Design {{name}}', description: 'Write the approach, the files it touches and how it will be verified.' },
      { id: 'approve', title: 'Approve the design of {{name}}', needs: ['design'], gate: { type: 'human' } },
      { id: 'build', title: 'Build {{name}}', needs: ['approve'] },
      { id: 'test', title: 'Test {{name}}', needs: ['approve'] },
      { id: 'review', title: 'Review {{name}}', needs: ['build', 'test'] },
    ],
  },
  {
    formula: 'bugfix',
    description: 'Reproduce, fix and guard against a bug',
    vars: { name: { description: 'The bug', required: true } },
    steps: [
      { id: 'reproduce', title: 'Reproduce {{name}}', type: 'bug', priority: 1 },
      { id: 'cause', title: 'Find the root cause of {{name}}', needs: ['reproduce'] },
      { id: 'fix', title: 'Fix {{name}}', needs: ['cause'] },
      { id: 'guard', title: 'Add a test that fails without the fix for {{name}}', needs: ['fix'] },
    ],
  },
  {
    formula: 'release',
    description: 'Cut a release',
    vars: { version: { required: true } },
    steps: [
      { id: 'notes', title: 'Write release notes for {{version}}' },
      { id: 'verify', title: 'Run the full verification for {{version}}' },
      { id: 'ship', title: 'Approve shipping {{version}}', needs: ['notes', 'verify'], gate: { type: 'human' } },
      { id: 'publish', title: 'Publish {{version}}', needs: ['ship'] },
    ],
  },
]

export function parseFormula(value: unknown): Formula {
  const raw = value as Partial<Formula> | null
  if (!raw || typeof raw !== 'object' || typeof raw.formula !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(raw.formula))
    throw new Error('A formula needs a lowercase "formula" name')
  if (!Array.isArray(raw.steps) || !raw.steps.length || raw.steps.length > 60) throw new Error(`Formula ${raw.formula} needs 1 to 60 steps`)
  const ids = new Set<string>()
  for (const step of raw.steps) {
    if (!step || typeof step.id !== 'string' || typeof step.title !== 'string' || !step.title.trim())
      throw new Error(`Formula ${raw.formula}: every step needs an id and a title`)
    if (ids.has(step.id)) throw new Error(`Formula ${raw.formula}: duplicate step ${step.id}`)
    // Needs point backwards only, so a formula can never describe a cycle.
    for (const need of step.needs ?? [])
      if (!ids.has(need)) throw new Error(`Formula ${raw.formula}: step ${step.id} needs "${need}", which is not an earlier step`)
    ids.add(step.id)
  }
  return raw as Formula
}

const DURATION: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }
/** `30m`, `2h`, `3d`, `1w`. */
export function parseDuration(value: string): number {
  const match = /^(\d{1,5})([mhdw])$/.exec(value.trim())
  if (!match) throw new Error(`"${value}" is not a duration like 30m, 2h, 3d or 1w`)
  return Number(match[1]) * DURATION[match[2]!]!
}

export function instantiateFormula(
  board: BeadBoard,
  formula: Formula,
  vars: Record<string, string>,
  context: BeadContext,
  options: { parent?: string; wisp?: boolean } = {},
): string[] {
  const values = new Map<string, string>()
  for (const [name, spec] of Object.entries(formula.vars ?? {})) {
    const value = vars[name]?.trim() || spec.default
    if (value) values.set(name, value)
    else if (spec.required) throw new Error(`Formula ${formula.formula} needs --var ${name}=…`)
  }
  for (const [name, value] of Object.entries(vars)) if (!values.has(name)) values.set(name, value)
  const fill = (text: string) => text.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (whole, name: string) => values.get(name) ?? whole)
  const parent = options.parent ? resolveBeadId(board, options.parent).id : undefined
  const subject = values.get('name') ?? values.get('version')
  const root = createBead(
    board,
    {
      title: `${formula.formula}${subject ? `: ${subject}` : ''}`,
      description: fill(formula.description ?? ''),
      type: 'epic',
      parent,
      ephemeral: options.wisp,
    },
    context,
  )
  root.formula = formula.formula
  const made = new Map<string, Bead>()
  const ids = [root.id]
  for (const step of formula.steps) {
    const blockedBy = (step.needs ?? []).map((need) => made.get(need)!.id)
    const gate = step.gate
      ? step.gate.type === 'timer'
        ? { kind: 'timer' as const, until: context.now + parseDuration(step.gate.timeout ?? '1h') }
        : { kind: 'human' as const }
      : undefined
    const bead = createBead(
      board,
      {
        title: fill(step.title),
        description: fill(step.description ?? ''),
        type: gate ? 'gate' : (step.type ?? 'task'),
        priority: step.priority,
        parent: root.id,
        blockedBy,
        gate,
        ephemeral: options.wisp,
      },
      context,
    )
    made.set(step.id, bead)
    ids.push(bead.id)
  }
  return ids
}

/** Turns an epic that was planned by hand back into a reusable formula. */
export function distillFormula(issues: readonly Bead[], rootId: string, name: string): Formula {
  const steps = issues
    .filter((bead) => bead.parent === rootId)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id, undefined, { numeric: true }))
  const inside = new Set(steps.map((step) => step.id))
  const ordered: Bead[] = []
  const placed = new Set<string>()
  const place = (bead: Bead) => {
    if (placed.has(bead.id)) return
    placed.add(bead.id)
    for (const dep of bead.deps) if (inside.has(dep.on)) place(steps.find((step) => step.id === dep.on)!)
    ordered.push(bead)
  }
  steps.forEach(place)
  const key = (id: string) => `step-${ordered.findIndex((step) => step.id === id) + 1}`
  return parseFormula({
    formula: name,
    description: issues.find((bead) => bead.id === rootId)?.title,
    steps: ordered.map((step) => ({
      id: key(step.id),
      title: step.title,
      ...(step.description ? { description: step.description } : {}),
      priority: step.priority,
      ...(step.gate && step.gate.kind !== 'gh:pr'
        ? { gate: { type: step.gate.kind, ...(step.gate.kind === 'timer' ? { timeout: '1d' } : {}) } }
        : { type: step.type === 'gate' ? 'task' : step.type }),
      needs: step.deps.filter((dep) => inside.has(dep.on) && dep.type === 'blocks').map((dep) => key(dep.on)),
    })),
  })
}

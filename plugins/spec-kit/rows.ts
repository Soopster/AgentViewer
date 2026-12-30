// The lines both renderers list for a tab: what can be selected, ticked, answered or run. Pure.
import { STAGE_INFO, type SpecKitState } from '../../lib/specKit/types'
import { command, rail, STAGE_MARK, type SpecTab } from './model'

export interface SpecRow {
  id: string
  text: string
  tone?: 'heading' | 'muted' | 'warn' | 'done' | 'active'
  /** A checkbox line of the open artifact. */
  box?: { line: number; done: boolean }
  /** A [NEEDS CLARIFICATION] of the spec. */
  clarification?: number
  feature?: string
  /** Put in the composer on ⏎. */
  command?: string
  indent?: number
}

export function overviewRows(state: SpecKitState): SpecRow[] {
  const rows: SpecRow[] = [{ id: 'h-features', text: 'FEATURES', tone: 'heading' }]
  if (!state.features.length) rows.push({ id: 'no-features', text: 'None yet. Type /speckit <what to build> in a chat.', tone: 'muted', command: '/speckit ' })
  for (const feature of state.features)
    rows.push({
      id: `f-${feature.id}`,
      feature: feature.id,
      tone: feature.id === state.active?.id ? 'active' : undefined,
      text: `${feature.id === state.active?.id ? '●' : '○'} ${feature.id}  ${STAGE_INFO[feature.stage].label}${feature.total ? ` ${feature.done}/${feature.total}` : ''}  ${feature.title}`,
    })
  rows.push({ id: 'h-stages', text: 'STAGES', tone: 'heading' })
  for (const step of rail(state))
    rows.push({
      id: `s-${step.stage}`,
      command: command(step.stage),
      tone: step.state === 'current' ? 'active' : step.state === 'done' ? 'done' : step.state === 'optional' ? 'muted' : undefined,
      text: `${STAGE_MARK[step.state]} ${step.label.padEnd(13)} ${STAGE_INFO[step.stage].summary}`,
    })
  return rows
}

export function tabRows(state: SpecKitState, tab: SpecTab, path: string | null, story: string | null = null): SpecRow[] {
  const active = state.active
  if (tab === 'overview') return overviewRows(state)
  if (!active) return []
  if (tab === 'spec' && active.spec) {
    const { spec, tasks } = active
    const all = tasks?.phases.flatMap((phase) => phase.tasks) ?? []
    const rows: SpecRow[] = []
    if (spec.clarifications.length)
      rows.push(
        { id: 'h-c', text: 'NEEDS CLARIFICATION', tone: 'heading' },
        ...spec.clarifications.map((item) => ({ id: `c-${item.index}`, clarification: item.index, tone: 'warn' as const, text: `? ${item.question}` })),
      )
    if (spec.stories.length)
      rows.push(
        { id: 'h-s', text: 'USER STORIES', tone: 'heading' },
        ...spec.stories.map((item) => {
          const mine = all.filter((task) => task.story === item.id)
          return {
            id: item.id,
            text: `${item.priority || '--'} ${item.id} ${item.title}${mine.length ? `  ${mine.filter((task) => task.done).length}/${mine.length} tasks` : ''}`,
            tone: mine.length && mine.every((task) => task.done) ? ('done' as const) : undefined,
          }
        }),
      )
    if (spec.requirements.length)
      rows.push(
        { id: 'h-r', text: 'REQUIREMENTS', tone: 'heading' },
        ...spec.requirements.map((item) => {
          const citing = all.filter((task) => new RegExp(`\\b${item.id}\\b`).test(task.text)).map((task) => task.id)
          return {
            id: item.id,
            text: `${item.id} ${item.text}${citing.length ? `  (${citing.join(' ')})` : ''}`,
            tone: active.insights.uncoveredRequirements.includes(item.id) ? ('warn' as const) : undefined,
          }
        }),
      )
    if (spec.criteria.length)
      rows.push({ id: 'h-sc', text: 'SUCCESS CRITERIA', tone: 'heading' }, ...spec.criteria.map((item) => ({ id: item.id, text: `${item.id} ${item.text}` })))
    return rows
  }
  if (tab === 'tasks' && active.tasks) {
    const rows: SpecRow[] = []
    for (const phase of active.tasks.phases) {
      const tasks = story ? phase.tasks.filter((task) => task.story === story) : phase.tasks
      if (!tasks.length) continue
      const done = tasks.filter((task) => task.done).length
      rows.push({
        id: `p-${phase.line}`,
        tone: 'heading',
        text: `${phase.title}  ${done}/${tasks.length}`,
        command: done < tasks.length ? command('implement', `Only the phase "${phase.title}".`) : undefined,
      })
      for (const task of tasks)
        rows.push({
          id: task.id,
          box: { line: task.line, done: task.done },
          indent: 1,
          tone: task.done ? 'done' : undefined,
          command: command('implement', `Only task ${task.id}.`),
          text: `${task.id}${task.parallel ? ' [P]' : ''}${task.story ? ` [${task.story}]` : ''} ${task.text}`,
        })
    }
    return rows
  }
  if (tab === 'checklists') {
    const list = active.checklists.find((item) => item.path === path)
    const rows: SpecRow[] = []
    let section = ''
    for (const item of list?.items ?? []) {
      if (item.section !== section) {
        section = item.section
        rows.push({ id: `h-${item.line}`, tone: 'heading', text: section })
      }
      rows.push({
        id: `i-${item.line}`,
        box: { line: item.line, done: item.done },
        indent: 1,
        tone: item.done ? 'done' : undefined,
        text: `${item.id ? `${item.id} ` : ''}${item.text}`,
      })
    }
    return rows
  }
  return []
}

export const selectable = (row: SpecRow) => row.tone !== 'heading' || !!row.command

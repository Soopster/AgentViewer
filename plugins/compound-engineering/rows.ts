// The lines both renderers list for a tab: what can be opened or put in the composer. Pure.
import type { CePlan, CeState } from '../../lib/compound/types'
import { filterSolutions, rail, skillCommand, STAGE_MARK, type CeTab } from './model'

export interface CeRow {
  id: string
  text: string
  tone?: 'heading' | 'muted' | 'warn' | 'done' | 'active'
  /** A repository document to open. */
  open?: string
  /** A plan that can be worked on or handed to a team. */
  plan?: CePlan
  /** Put in the composer. */
  command?: string
}

const planText = (plan: CePlan) =>
  `${plan.date || '          '}  ${plan.ready ? `${plan.units.length} unit${plan.units.length === 1 ? '' : 's'}` : 'requirements'}  ${plan.title}`
const planRow = (plan: CePlan): CeRow => ({
  id: plan.path,
  open: plan.path,
  plan,
  command: skillCommand(plan.ready ? 'ce-work' : 'ce-plan', plan.path),
  text: planText(plan),
  tone: plan.ready ? undefined : 'muted',
})

export function tabRows(state: CeState, tab: CeTab, query = ''): CeRow[] {
  const empty = (text: string, command?: string): CeRow[] => [{ id: 'empty', text, tone: 'muted', command }]
  if (tab === 'overview') {
    const rows: CeRow[] = [{ id: 'h-loop', text: 'THE LOOP', tone: 'heading' }]
    for (const step of rail(state))
      rows.push({
        id: `s-${step.stage}`,
        command: skillCommand(step.skill),
        tone: step.state === 'current' ? 'active' : step.state === 'done' ? 'done' : undefined,
        text: `${STAGE_MARK[step.state]} ${step.label.padEnd(11)} ${step.summary}`,
      })
    if (state.plans.length) rows.push({ id: 'h-plans', text: 'LATEST PLANS', tone: 'heading' }, ...state.plans.slice(0, 5).map(planRow))
    return rows
  }
  if (tab === 'plans') return state.plans.length ? state.plans.map(planRow) : empty('No plans yet. Type /ce <idea> in a chat.', '/ce ')
  if (tab === 'ideas') {
    const documents = state.documents.filter((item) => item.kind === 'ideation' || item.kind === 'brainstorm')
    return documents.length
      ? documents.map((item) => ({
          id: item.path,
          open: item.path,
          command: skillCommand('ce-brainstorm', item.path),
          text: `${item.date || '          '}  ${item.kind}  ${item.title}`,
        }))
      : empty('No ideation or brainstorm notes yet.', skillCommand('ce-ideate'))
  }
  if (tab === 'learnings') {
    const found = filterSolutions(state.solutions, query)
    if (!found.length)
      return empty(
        query ? `No learning matches "${query}".` : 'No learnings yet. Run /ce /compound after solving something.',
        query ? undefined : skillCommand('ce-compound'),
      )
    return found.map((item) => ({
      id: item.path,
      open: item.path,
      command: skillCommand('ce-compound', `Refresh ${item.path}`),
      tone: item.issues.length ? ('warn' as const) : undefined,
      text: `${item.issues.length ? '▲ ' : ''}${[item.date, item.severity, item.problemType, item.component].filter(Boolean).join(' · ')}  ${item.title}${item.issues.length ? `  (${item.issues[0]})` : ''}`,
    }))
  }
  if (tab === 'strategy') {
    const documents = state.documents.filter((item) => ['strategy', 'concepts', 'standards'].includes(item.kind))
    const rows: CeRow[] = documents.map((item) => ({
      id: item.path,
      open: item.path,
      command: item.kind === 'strategy' ? skillCommand('ce-strategy') : undefined,
      text: `${item.path.padEnd(20)} ${item.title}`,
    }))
    if (!documents.some((item) => item.kind === 'strategy'))
      rows.push({ id: 'new-strategy', tone: 'muted', command: skillCommand('ce-strategy'), text: 'No STRATEGY.md yet. Write one with /ce /strategy.' })
    return rows
  }
  return state.skills.map((item) => ({
    id: item.name,
    command: skillCommand(item.name),
    text: `${skillCommand(item.name).trim().padEnd(30)} ${item.description}`,
  }))
}

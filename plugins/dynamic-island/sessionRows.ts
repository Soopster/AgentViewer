// What a session's row says, and the turns that ended where nobody was looking.
import type { PluginActivitySnapshot, PluginWaiting } from '../../lib/plugins/application'

type Session = PluginActivitySnapshot['sessions'][number]
export type EndedTurn = { readonly at: number; readonly ran?: number; readonly unread: boolean; session?: Session }

const ENDED_LIMIT = 20
/** Kept outside the activation, so an unread turn survives a workspace switch. */
export const endedTurns = new Map<string, EndedTurn>()

export function noteEndedTurn(key: string, turn: EndedTurn): void {
  endedTurns.delete(key)
  endedTurns.set(key, turn)
  for (const oldest of endedTurns.keys()) {
    if (endedTurns.size <= ENDED_LIMIT) break
    endedTurns.delete(oldest)
  }
}

/** Which of several sessions this is: its project and its agent. */
export function sessionContext(session: Session | undefined): string {
  const project = session?.cwd
    ?.replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop()
  return [project, session?.target?.provider].filter(Boolean).join(' · ')
}

export function waitingDetail(waiting: PluginWaiting | undefined): string {
  if (!waiting) return 'Waiting'
  const [first, ...rest] = waiting.tasks
  if (first) return `Waiting on ${first.description.replace(/\s+/g, ' ').trim() || 'a background task'}${rest.length ? ` +${rest.length} more` : ''}`
  return waiting.wakeups ? 'Waiting for a scheduled wake-up' : 'Waiting'
}

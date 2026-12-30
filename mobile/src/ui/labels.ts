import { getAssistantDisplayName } from '../../../lib/provider'
import { pathBasename } from '../../../lib/projectPaths'
import type { Session } from '../../../lib/types'

export function sessionTitle(session: Session): string {
  const title = session.customTitle || session.summary || session.firstPrompt || ''
  return title.replace(/\s+/g, ' ').trim().slice(0, 120) || 'New session'
}

export function agentName(session: Session): string {
  return session.providerDisplayName || getAssistantDisplayName(session.provider)
}

export function sessionPlace(session: Session): string {
  return [agentName(session), pathBasename(session.cwd)].filter(Boolean).join(' · ')
}

export function ago(time: number | undefined, now = Date.now()): string {
  if (!time) return ''
  const minutes = Math.max(0, Math.floor((now - time) / 60_000))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 60 / 24)}d`
}

/** The provider instance a session belongs to, as `/api/provider` names it. */
export function agentId(session: Pick<Session, 'provider' | 'providerInstanceId'>): string {
  return session.providerInstanceId ?? session.provider ?? 'claude'
}

/** 1234567 as "1.2M". */
export function compact(value: number): string {
  for (const [size, unit] of [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ] as const)
    if (value >= size) return `${(value / size).toFixed(value >= size * 100 ? 0 : 1)}${unit}`
  return String(Math.round(value))
}

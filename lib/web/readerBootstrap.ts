import type { Session } from '../types'
import { sharedJson, type SharedJson } from './poll'

export type WebReaderSection = 'info' | 'bookmarks' | 'composer' | 'commands'

type ReaderTarget = Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId'>

/** One part of what the reader shows about a session. Parts asked for together travel together (batch.ts). */
export function readWebReaderSection(session: ReaderTarget, section: WebReaderSection): Promise<SharedJson> {
  const params = new URLSearchParams()
  const provider = session.provider ?? (section === 'commands' ? 'claude' : undefined)
  if (provider) params.set('provider', provider)
  if (session.providerInstanceId) params.set('providerInstanceId', session.providerInstanceId)
  return sharedJson(`/api/sessions/${encodeURIComponent(session.sessionId)}${section === 'info' ? '' : `/${section}`}${params.size ? `?${params}` : ''}`)
}

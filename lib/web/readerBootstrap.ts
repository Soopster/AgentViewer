import type { Session } from '../types'
import { sharedJson, type SharedJson } from './poll'

/** `known-commands`: the commands as far as they can be told without starting a provider. */
export type WebReaderSection = 'info' | 'bookmarks' | 'composer' | 'commands' | 'known-commands'

type ReaderTarget = Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId'>

/** One part of what the reader shows about a session. Parts asked for together travel together (batch.ts). */
export function readWebReaderSection(session: ReaderTarget, section: WebReaderSection): Promise<SharedJson> {
  const params = new URLSearchParams()
  const known = section === 'known-commands'
  const route = known ? 'commands' : section
  const provider = session.provider ?? (route === 'commands' ? 'claude' : undefined)
  if (provider) params.set('provider', provider)
  if (session.providerInstanceId) params.set('providerInstanceId', session.providerInstanceId)
  if (known) params.set('known', '1')
  return sharedJson(`/api/sessions/${encodeURIComponent(session.sessionId)}${route === 'info' ? '' : `/${route}`}${params.size ? `?${params}` : ''}`)
}

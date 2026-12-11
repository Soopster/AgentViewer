import type { Session } from '../types'
import { sharedJson, type SharedJson } from './poll'

export const WEB_READER_SECTIONS = ['info', 'bookmarks', 'composer', 'commands'] as const
export type WebReaderSection = typeof WEB_READER_SECTIONS[number]

type ReaderTarget = Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId' | 'isPending'>

export async function readWebReaderSection(session: ReaderTarget, section: WebReaderSection): Promise<SharedJson> {
  const base = `/api/sessions/${encodeURIComponent(session.sessionId)}`
  const params = new URLSearchParams()
  if (session.provider) params.set('provider', session.provider)
  if (session.providerInstanceId) params.set('providerInstanceId', session.providerInstanceId)

  if (session.provider) {
    const batchParams = new URLSearchParams(params)
    if (session.isPending) batchParams.set('pending', '1')
    const batch = await sharedJson(`${base}/reader?${batchParams}`).catch(() => null)
    const result = (batch?.ok ? batch.body as Partial<Record<WebReaderSection, SharedJson>> | null : null)?.[section]
    if (typeof result?.ok === 'boolean') return result
  }

  if (section === 'commands' && !session.provider) params.set('provider', 'claude')
  const query = params.size ? `?${params}` : ''
  return sharedJson(`${base}${section === 'info' ? '' : `/${section}`}${query}`)
}

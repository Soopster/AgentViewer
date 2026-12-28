import type { Session } from '../../../lib/types'
import { alertId } from '../api/alerts'
import { sessionKey } from '../api/session'
import { sessionTitle } from '../ui/labels'
import { phone } from './phone'
import { createStore } from './store'

/** The conversation on screen, by its alert id. The list beside it marks that row. */
export const openSession = createStore('')

/** The details panel takes the side of an iPhone Duo after the fold. Elsewhere the system decides. */
export const panelWidth = createStore<number | undefined>(undefined)

/** Also tells Siri what "this session" is. */
export function showingSession(machine: string, session: Session): () => void {
  const id = alertId(machine, sessionKey(session))
  openSession.set(id)
  phone?.setOnscreenSession(id, sessionTitle(session))
  return () => {
    // The next conversation may have opened before this one closed.
    if (openSession.get() !== id) return
    openSession.set('')
    phone?.setOnscreenSession('', '')
  }
}

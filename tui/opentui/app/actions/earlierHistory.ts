// Loads what Claude's compactions dropped from a session's transcript: the
// palette command and the strip above a compacted transcript both run this.
import type { MutableRefObject } from 'react'
import type { Session } from '../../../../lib/types'
import type { TranscriptSessionLoader } from '../../transcriptSessionLoader'
import { loadTuiEarlierHistoryAsync } from '../../threadingWorkerClient'
import { sessionKey } from '../sessionList'

export async function loadEarlierHistory(ctx: {
  loader: Pick<TranscriptSessionLoader, 'invalidate'>
  selectedSession: Session | null | undefined
  sessionDetailMtimeRef: MutableRefObject<Map<string, number>>
  refreshSelectedSessionDetail: (session: Session, quiet?: boolean) => Promise<unknown>
  showNotice: (tone: 'info' | 'error', text: string) => void
}, session: Session): Promise<void> {
  const { loader, selectedSession, sessionDetailMtimeRef, refreshSelectedSessionDetail, showNotice } = ctx
  try {
    const { added, more } = await loadTuiEarlierHistoryAsync(session)
    if (added === 0) { showNotice('info', 'Nothing earlier: this conversation has not been compacted'); return }
    // Without both, the cached detail is shown again and nothing changes.
    sessionDetailMtimeRef.current.delete(sessionKey(session))
    loader.invalidate(session)
    if (selectedSession && sessionKey(selectedSession) === sessionKey(session)) await refreshSelectedSessionDetail(session, true)
    showNotice('info', `Showing ${added} earlier messages${more ? '; there are more' : ''}`)
  } catch (error) {
    showNotice('error', error instanceof Error ? error.message : 'Could not load earlier history')
  }
}

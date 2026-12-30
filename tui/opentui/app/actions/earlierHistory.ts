// Loads what Claude's compactions dropped from a session's transcript: the
// palette command and the strip above a compacted transcript both run this.
import type { MutableRefObject } from 'react'
import type { Session } from '../../../../lib/types'
import type { TranscriptSessionLoader } from '../../transcriptSessionLoader'
import { loadTuiEarlierHistoryAsync } from '../../threadingWorkerClient'
import { hasEarlier, type HistoryDirection } from '../../../../lib/earlierHistory'
import { sessionKey } from '../sessionList'

export async function loadEarlierHistory(
  ctx: {
    loader: Pick<TranscriptSessionLoader, 'invalidate'>
    selectedSession: Session | null | undefined
    sessionDetailMtimeRef: MutableRefObject<Map<string, number>>
    refreshSelectedSessionDetail: (session: Session, quiet?: boolean) => Promise<unknown>
    showNotice: (tone: 'info' | 'error', text: string) => void
  },
  session: Session,
  direction: HistoryDirection = 'earlier',
): Promise<void> {
  const { loader, selectedSession, sessionDetailMtimeRef, refreshSelectedSessionDetail, showNotice } = ctx
  try {
    const { added, view } = await loadTuiEarlierHistoryAsync(session, direction)
    if (!view) {
      showNotice('info', direction === 'later' ? 'Everything later is showing' : 'Nothing earlier: this is the start of the conversation')
      return
    }
    // Without both, the cached detail is shown again and nothing changes.
    sessionDetailMtimeRef.current.delete(sessionKey(session))
    loader.invalidate(session)
    if (selectedSession && sessionKey(selectedSession) === sessionKey(session)) await refreshSelectedSessionDetail(session, true)
    showNotice(
      'info',
      `Showing ${added} earlier messages${hasEarlier(view) ? '; there are more' : ''}${view.from > 0 ? `; ${view.from} later part${view.from === 1 ? '' : 's'} put away` : ''}`,
    )
  } catch (error) {
    showNotice('error', error instanceof Error ? error.message : 'Could not load earlier history')
  }
}

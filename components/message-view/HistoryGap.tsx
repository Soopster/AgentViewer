'use client'

import { createContext, useContext } from 'react'
import { Button } from '@/components/ui/button'
import type { EarlierHistoryControl, HistoryDirection } from '@/lib/earlierHistory'

/** What moves the transcript's view, for the row that stands where later parts were put away. */
export const HistoryContext = createContext<EarlierHistoryControl | undefined>(undefined)

export function HistoryButton({ history, direction }: { history: EarlierHistoryControl; direction: HistoryDirection }) {
  return (
    <Button variant="outline" size="sm" disabled={history.loading !== undefined} onClick={() => history.move(direction)}>
      {history.loading === direction ? `Loading ${direction} history…` : `Load ${direction} history`}
    </Button>
  )
}

export function HistoryGap({ text }: { text: string }) {
  const history = useContext(HistoryContext)
  return (
    <div data-history-gap style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', fontSize: 12, color: 'var(--text-2)' }}>
      <span>{text}</span>
      {history?.later && <HistoryButton history={history} direction="later" />}
    </div>
  )
}

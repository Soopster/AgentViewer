'use client'

import { useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { Session } from '@/lib/types'
import type { IndexedSession } from '@/lib/sessionListModel'
import { liveStateKey } from '@/lib/sessionSidebarModel'
import { SidebarRowsContext } from './contexts'
import { SessionBatches } from './SessionBatches'
import { sessionTabKey } from './presentation'
import { currentSessionInbox, isSessionPinned, useSessionInboxVersion } from './useSessionInbox'
import { sessionLimited, subscribeSessionLimits, limitVersion } from './sessionLimits'

export function ActivitySidebar({
  recentExpanded,
  settledExpanded,
  entries,
  selectedId,
  revealKey,
  searching,
  loading,
  error,
  renderRow,
}: {
  recentExpanded: boolean
  settledExpanded: boolean
  entries: IndexedSession[]
  selectedId: string | null
  revealKey?: string
  searching: boolean
  loading: boolean
  error: string | null
  renderRow: (session: Session) => ReactNode
}) {
  const { liveStates, openKeys, renameKey } = useContext(SidebarRowsContext)
  const inboxVersion = useSessionInboxVersion()
  const version = useSyncExternalStore(subscribeSessionLimits, limitVersion, () => 0)
  const groups = useMemo(() => {
    const active: Session[] = [],
      recent: Session[] = [],
      settled: Session[] = []
    for (const { session } of entries) {
      const key = sessionTabKey(session)
      if (selectedId === key || liveStates?.has(liveStateKey(session)) || sessionLimited(key)) active.push(session)
      else if (currentSessionInbox(session)?.settledAt) settled.push(session)
      else if (openKeys.has(key) || isSessionPinned(session)) active.push(session)
      else recent.push(session)
    }
    const newest = (a: Session, b: Session) => (b.lastModified ?? 0) - (a.lastModified ?? 0)
    return { active: active.sort(newest), Recent: recent.sort(newest), Settled: settled.sort(newest) }
  }, [entries, selectedId, liveStates, openKeys, inboxVersion, version])
  const [expanded, setExpanded] = useState<{ Recent?: boolean; Settled?: boolean }>({})
  const list = (items: Session[]) => (
    <SessionBatches items={items} sessionKey={sessionTabKey} revealKey={revealKey}>
      {renderRow}
    </SessionBatches>
  )
  return (
    <div className="brumby-activity-list">
      {error && <p role="alert">{error}</p>}
      {!entries.length && <p>{loading ? 'Loading sessions…' : 'No matching sessions'}</p>}
      {list(groups.active)}
      <div className="brumby-activity-history">
        {(['Recent', 'Settled'] as const).map((label) => {
          const items = groups[label]
          if (!items.length) return null
          const forced = searching || items.some((item) => sessionTabKey(item) === renameKey || sessionTabKey(item) === revealKey)
          const open = forced || (expanded[label] ?? (label === 'Settled' ? settledExpanded : recentExpanded))
          return (
            <section key={label} aria-label={label}>
              <button type="button" disabled={forced} aria-expanded={open} onClick={() => setExpanded((prev) => ({ ...prev, [label]: !open }))}>
                {label}
                <span>{items.length}</span>
                {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </button>
              {open && list(items)}
            </section>
          )
        })}
      </div>
    </div>
  )
}

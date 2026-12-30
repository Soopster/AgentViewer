'use client'

import { useLayoutEffect, useRef } from 'react'
import { sessionSelectionKey as sessionTabKey } from '@/components/session-catalog/selectionKey'

import type { Session } from '@/lib/types'
import { pathBasename } from '@/lib/projectPaths'
import ProviderIcon from './ProviderIcon'
import { useWebViewStyle } from './message-view/webViewStyle'

function sessionTabTitle(session: Session): string {
  return (
    (session.customTitle ??
      (session.n as string | undefined) ??
      session.summary ??
      (typeof session.firstPrompt === 'string' ? session.firstPrompt.slice(0, 40) : undefined) ??
      session.sessionId.slice(-8)) ||
    'Untitled'
  )
}

type Props = {
  tabs: Session[]
  activeId: string | null
  onSelect: (session: Session) => void
  onClose: (sessionKey: string) => void
  /** Pinned tabs' keys: marked, and with no close button until unpinned. */
  pinned?: readonly string[]
}

export default function TabBar({ tabs, activeId, onSelect, onClose, pinned = [] }: Props) {
  const view = useWebViewStyle()
  const activeButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const button = activeButton.current
    const strip = button?.parentElement
    if (!button || !strip) return
    // Keep the selection in view when a side panel changes the available width.
    const reveal = () => {
      const bounds = strip.getBoundingClientRect()
      const tab = button.getBoundingClientRect()
      if (tab.left < bounds.left) strip.scrollLeft += tab.left - bounds.left
      else if (tab.right > bounds.right) strip.scrollLeft += tab.right - bounds.right
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [activeId, tabs.length, view.tabs])
  if (tabs.length === 0 || view.tabs === false) return null

  return (
    <div
      className="scrollbar-none brumby-tab-strip"
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'stretch',
        backgroundColor: 'var(--surface-2)',
        borderBottom: '1px solid var(--border)',
        height: 34,
        flexShrink: 0,
        overflowX: 'auto',
      }}
    >
      {tabs.map((session, index) => {
        const tabKey = sessionTabKey(session)
        const isActive = tabKey === activeId
        const fullTitle = sessionTabTitle(session)
        const folder = session.cwd ? pathBasename(session.cwd) : ''
        const title = view.tabTitle === 'folder' && folder ? folder : view.tabTitle === 'folder-title' && folder ? `${folder} · ${fullTitle}` : fullTitle
        const isPinned = pinned.includes(tabKey)
        return (
          // Fades in with CSS. A view transition photographs the whole page and holds
          // later updates back until it ends, which is a lot for one small button.
          <button
            key={tabKey}
            ref={isActive ? activeButton : undefined}
            type="button"
            onClick={() => onSelect(session)}
            title={title}
            aria-current={isActive ? 'page' : undefined}
            data-provider={session.provider}
            className={isActive ? 'brumby-session-tab brumby-hover-control brumby-active' : 'brumby-session-tab brumby-hover-control'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              paddingLeft: 12,
              paddingRight: 4,
              backgroundColor: isActive ? 'var(--surface-3)' : 'transparent',
              border: 'none',
              borderRight: '1px solid var(--border)',
              borderBottom: isActive ? '2px solid var(--cyan)' : '2px solid transparent',
              cursor: 'pointer',
              minWidth: 80,
              maxWidth: 200,
              color: isActive ? 'var(--cyan)' : 'var(--text-2)',
              fontSize: 12,
              fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
              whiteSpace: 'nowrap',
              flexShrink: 0,
              outline: 'none',
              transition: 'background-color 0.1s, color 0.1s, border-color 0.1s, box-shadow 0.14s ease, filter 0.14s ease, transform 0.14s ease',
            }}
          >
            <span
              className="brumby-session-tab-title"
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                flex: 1,
                textAlign: 'left',
              }}
            >
              {isPinned ? (
                <span data-tab-pinned aria-label="Pinned" style={{ color: 'var(--cyan)', marginRight: 4 }}>
                  ◆
                </span>
              ) : null}
              {view.tabNumbers ? `${index + 1} ` : null}
              {view.tabIcons === 'provider' ? <ProviderIcon provider={session.provider ?? 'claude'} size={13} /> : null}
              {view.tabTruncate === 'middle' && title.length > 28 ? `${title.slice(0, 13)}…${title.slice(-13)}` : title}
            </span>
            {isPinned || view.tabClose === 'never' ? null : (
              <span
                className="brumby-session-tab-close"
                data-active={isActive || undefined}
                role="button"
                aria-label="Close tab"
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(sessionTabKey(session))
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.1)'
                  e.currentTarget.style.color = 'var(--text)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                  e.currentTarget.style.color = 'var(--text-3)'
                }}
                style={{
                  color: 'var(--text-3)',
                  fontSize: 15,
                  lineHeight: 1,
                  padding: '2px 5px',
                  borderRadius: 3,
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'background 0.1s, color 0.1s',
                }}
              >
                ×
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

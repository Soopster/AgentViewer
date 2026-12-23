'use client'

import type { SessionMetadataCallbacks } from '@/components/session-catalog/actions'

import { useSessionRowEditing } from './useSessionRowEditing'
import { SessionAttentionBadge } from './SessionAttentionBadge'
import { SessionRowMetadata } from './SessionRowMetadata'

import { CircleAlert, Clock, Eye, RefreshCw } from 'lucide-react'
import { memo, useState, useMemo, useContext, useEffect, type ReactNode } from 'react'
import { ShowProviderContext, SidebarRowsContext } from './contexts'

import type { Session } from '@/lib/types'
import { liveStateKey } from '@/lib/sessionSidebarModel'

import { Input } from '@/components/ui/input'

import { timeAgo, formatTimestamp, formatStableTimestamp, formatStableTimeLabel, getSessionTitle, getSessionPreview, providerLabel, sessionTabKey } from './presentation'

const EXPLORER_STATES = {
  'needs-input': { label: 'Needs input', Icon: CircleAlert, title: 'var(--amber)', mark: 'var(--amber)' },
  running: { label: 'Working', Icon: RefreshCw, title: 'var(--green)', mark: 'var(--green)' },
  waiting: { label: 'Waiting', Icon: Clock, title: 'var(--green)', mark: 'var(--cyan)' },
} as const

export const SessionRow = memo(function SessionRow({
  session,
  selected,
  hydrated,
  onSelect,
  onRename,
  onTag,
  disclosure,
}: {
  session: Session
  selected: boolean
  hydrated: boolean
  onSelect: (session: Session) => void
  onRename: SessionMetadataCallbacks['onRename']
  onTag: SessionMetadataCallbacks['onTag']
  disclosure?: ReactNode
}) {
  const [hovered, setHovered] = useState(false)
  const editor = useSessionRowEditing(session, { onRename, onTag })
  const { editing, editValue, setEditValue, inputRef, startEdit, commitTitleEdit, handleKeyDown } = editor
  
  const sessionTitle = getSessionTitle(session)
  const sessionPreview = useMemo(() => getSessionPreview(session, sessionTitle), [session, sessionTitle])
  
  const rows = useContext(SidebarRowsContext)
  const showProvider = useContext(ShowProviderContext)
  // An explorer colours a file's name by its state, as the TUI's does.
  const liveState = rows.explorer ? rows.liveStates?.get(liveStateKey(session)) : undefined
  const live = liveState && EXPLORER_STATES[liveState]
  const titleColor = !rows.explorer ? undefined : live ? live.title : session.inbox?.settledAt ? 'var(--text-2)' : 'var(--text)'
  // The menu's Rename opens this row's title editor.
  useEffect(() => {
    if (rows.renameKey !== sessionTabKey(session)) return
    rows.clearRename()
    startEdit('title', sessionTitle ?? '')({ stopPropagation() {} } as never)
  }, [rows, session, sessionTitle, startEdit])
  const activityTime = session.lastModified ?? session.createdAt
  const activityTitle = useMemo(
    () => (hydrated ? formatTimestamp(activityTime) : formatStableTimestamp(activityTime)),
    [activityTime, hydrated],
  )
  
  
  // Waiting outranks a finished result, and a result alone never reads as
  // urgent — the same split the TUI badge makes.

  return (
    <div
      onClick={() => !editing && onSelect(session)}
      onContextMenu={(event) => { event.preventDefault(); rows.openMenu(session, { x: event.clientX, y: event.clientY }) }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`av-session-row ${rows.explorer ? 'av-explorer-row ' : ''}${selected ? 'av-selected' : ''}`}
      data-session-key={sessionTabKey(session)}
      style={{
        // Compact rows are one line, the TUI's outside comfortable density.
        padding: rows.explorer ? '3px 12px 3px var(--av-explorer-indent, 12px)' : rows.compact ? '4px 12px 4px 24px' : '6px 12px 6px 24px',
        // Windowed lists already bound the mounted rows. Measure their real
        // height on mount so they don't resize again near the viewport.
        contentVisibility: rows.windowRows ? undefined : 'auto',
        // Keep the measured height after the row scrolls out of view.
        containIntrinsicSize: rows.compact ? 'auto 26px' : 'auto 58px',
      }}
    >
      {/* Title + id */}
      <div style={{ display: 'flex', alignItems: rows.explorer ? 'center' : 'baseline', gap: 8 }}>
        {rows.explorer && disclosure && <span className="-mr-1 grid size-4 shrink-0 place-items-center">{disclosure}</span>}
        <div style={{ flex: 1, minWidth: 0 }}>
        {editing === 'title' ? (
          <Input
            ref={inputRef}
            value={editValue}
            onChange={e => setEditValue(e.target.value)}
            onBlur={commitTitleEdit}
            onKeyDown={handleKeyDown}
            onClick={e => e.stopPropagation()}
            autoFocus
            style={{
              fontSize: 13,
              background: 'var(--surface-3)',
              border: '1px solid var(--violet)',
              borderRadius: 6,
              color: 'var(--text)',
              padding: '4px 7px',
              outline: 'none',
              width: '100%',
              maxWidth: 210,
            }}
          />
        ) : sessionTitle ? (
          <div
            onDoubleClick={startEdit('title', sessionTitle)}
            title="Double-click to rename title"
            className="av-session-title"
            style={{
              fontSize: 13,
              fontWeight: rows.explorer ? 400 : 600,
              color: titleColor,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {sessionTitle}
          </div>
        ) : (
          <span
            onDoubleClick={startEdit('title', '')}
            onClick={e => { e.stopPropagation(); startEdit('title', '')(e) }}
            title="Click to add a title"
            style={{
              fontSize: 13,
              color: 'var(--text-3)',
              opacity: hovered ? 1 : 0.6,
            }}
          >
            {hovered ? 'Add a title' : 'Untitled'}
          </span>
        )}
        </div>
        {rows.explorer && showProvider && session.provider && (
          <span className="shrink-0 text-[10px] text-[var(--text-3)]">{providerLabel(session.provider)}</span>
        )}
        {rows.openKeys.has(sessionTabKey(session)) && (
          <span title="Open in a tab" aria-label="Open in a tab" role="img" data-testid="session-open-mark" style={{ alignSelf: 'center', display: 'flex', color: 'var(--cyan)', flexShrink: 0 }}><Eye size={12} aria-hidden /></span>
        )}
        <SessionAttentionBadge sessionKey={sessionTabKey(session)} />
        {live && <span title={live.label} aria-label={live.label} role="img" data-live-state={liveState} className="flex shrink-0" style={{ color: live.mark }}><live.Icon size={12} aria-hidden /></span>}
        {editing !== 'title' && activityTime != null && (
          <span
            title={activityTitle}
            style={{ fontSize: 11, color: rows.explorer ? 'var(--text-3)' : 'var(--text-2)', flexShrink: 0, ...(rows.explorer && { minWidth: 24, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }) }}
          >
            {hydrated ? timeAgo(activityTime) : formatStableTimeLabel(activityTime)}
          </span>
        )}
      </div>
      {!rows.compact && session.parentSessionId && (
        <div
          title={`Subagent of ${session.parentSessionId}`}
          style={{
            marginTop: 2,
            fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
            fontSize: 10,
            color: 'var(--text-3)',
          }}
        >
          ↪ child of {session.parentSessionId.slice(-8)}
        </div>
      )}

      {!rows.compact && sessionPreview && editing !== 'title' && (
        <div
          title={sessionPreview}
          style={{
            marginTop: 2,
            fontSize: 12,
            color: 'var(--text-2)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {sessionPreview}
        </div>
      )}

      {!rows.compact && session.recap && editing !== 'title' && (
        <div
          title={`Recap: ${session.recap.text}`}
          style={{
            marginTop: 2,
            fontSize: 11,
            fontStyle: 'italic',
            color: 'var(--text-3)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {session.recap.text}
        </div>
      )}

      {/* Tag + time */}
      {rows.compact ? null : <SessionRowMetadata session={session} selected={selected} hovered={hovered} editor={editor} />}
    </div>
  )
})

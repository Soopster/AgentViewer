'use client'

import { openMessageStreamEarly } from '@/components/session-reader/messageStream'
import type { SessionMetadataCallbacks } from '@/components/session-catalog/actions'

import { useWebViewStyle } from '../message-view/webViewStyle'
import { useSessionRowEditing } from './useSessionRowEditing'
import { SessionAttentionBadge } from './SessionAttentionBadge'
import { SessionRowMetadata } from './SessionRowMetadata'

import ProviderIcon from '../ProviderIcon'
import { pathBasename } from '@/lib/projectPaths'
import { subscribeGitSummary } from '@/lib/web/gitSummary'
import { sessionLimited, subscribeSessionLimits } from './sessionLimits'
import { Laptop, GitBranch, GitPullRequest, SquareTerminal, CircleAlert, Clock, Eye, RefreshCw } from 'lucide-react'
import { useSyncExternalStore, useRef, memo, useState, useMemo, useContext, useEffect, type ReactNode } from 'react'
import { ShowProviderContext, SidebarRowsContext } from './contexts'

import type { Session } from '@/lib/types'
import { liveStateKey } from '@/lib/sessionSidebarModel'

import { Input } from '@/components/ui/input'

import {
  timeAgo,
  formatTimestamp,
  formatStableTimestamp,
  formatStableTimeLabel,
  getSessionTitle,
  getSessionPreview,
  providerLabel,
  sessionTabKey,
} from './presentation'

const EXPLORER_STATES = {
  'needs-input': { label: 'Needs input', Icon: CircleAlert, title: 'var(--amber)', mark: 'var(--amber)' },
  running: { label: 'Working', Icon: RefreshCw, title: 'var(--green)', mark: 'var(--green)' },
  waiting: { label: 'Waiting', Icon: Clock, title: 'var(--green)', mark: 'var(--cyan)' },
} as const

function SessionCardFooter({ session, selected }: { session: Session; selected: boolean }) {
  const footer = useRef<HTMLDivElement>(null)
  const [branch, setBranch] = useState<string>()
  const cwd = session.cwd
  useEffect(() => {
    setBranch(undefined)
    if (!selected || !cwd || !footer.current) return
    // Only the visible selection shares the composer's existing checkout poll.
    let stop: (() => void) | undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) stop ??= subscribeGitSummary(cwd, (summary) => setBranch(summary?.branch))
      else {
        stop?.()
        stop = undefined
      }
    })
    observer.observe(footer.current)
    return () => {
      observer.disconnect()
      stop?.()
    }
  }, [cwd, selected])
  const refName = branch || (typeof session.gitBranch === 'string' ? session.gitBranch : '')
  const { providerIcons } = useWebViewStyle()
  const pr = session.inbox?.linkedPr
  const host = typeof window === 'undefined' ? '' : window.location.hostname
  const machine = typeof session.machineName === 'string' ? session.machineName : ['localhost', '127.0.0.1', '[::1]'].includes(host) ? 'Local' : host
  return (
    <div ref={footer} className="brumby-session-card-footer">
      <span title={session.cwd}>
        <Laptop size={13} />
        <span>{machine}</span>
      </span>
      {refName && (
        <span className="brumby-card-branch" title={refName}>
          <GitBranch size={12} />
          <span>{refName}</span>
        </span>
      )}
      {pr && (
        <span title={pr.repo} className="brumby-session-card-pr">
          <GitPullRequest size={12} />#{pr.number}
        </span>
      )}
      {session.provider && (
        <span className="brumby-session-card-provider" title={session.providerDisplayName || providerLabel(session.provider)}>
          <ProviderIcon provider={session.provider} size={14} />
          <span className={providerIcons ? 'sr-only' : undefined}>{session.providerDisplayName || providerLabel(session.provider)}</span>
        </span>
      )}
    </div>
  )
}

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
  const liveState = rows.liveStates?.get(liveStateKey(session))
  const limited = useSyncExternalStore(
    subscribeSessionLimits,
    () => sessionLimited(sessionTabKey(session)),
    () => false,
  )
  const card =
    rows.sessionCards &&
    rows.cardMetadata !== 'title' &&
    !rows.explorer &&
    (selected || !!liveState || limited || rows.openKeys.has(sessionTabKey(session)) || session.isPinned || !!session.inbox?.pinnedAt)
  const age = hydrated ? timeAgo(session.lastModified ?? session.createdAt) : formatStableTimeLabel(session.lastModified ?? session.createdAt)
  const live = liveState && EXPLORER_STATES[liveState]
  const titleColor = !rows.explorer ? undefined : live ? live.title : session.inbox?.settledAt ? 'var(--text-2)' : 'var(--text)'
  // The menu's Rename opens this row's title editor.
  useEffect(() => {
    if (rows.renameKey !== sessionTabKey(session)) return
    rows.clearRename()
    startEdit('title', sessionTitle ?? '')({ stopPropagation() {} } as never)
  }, [rows, session, sessionTitle, startEdit])
  const activityTime = session.lastModified ?? session.createdAt
  const activityTitle = useMemo(() => (hydrated ? formatTimestamp(activityTime) : formatStableTimestamp(activityTime)), [activityTime, hydrated])

  // Waiting outranks a finished result, and a result alone never reads as
  // urgent — the same split the TUI badge makes.

  return (
    <div
      onClick={() => !editing && onSelect(session)}
      onContextMenu={(event) => {
        event.preventDefault()
        rows.openMenu(session, { x: event.clientX, y: event.clientY })
      }}
      // Reading starts with the press; the row opens on release.
      onPointerDown={(event) => {
        if (event.button === 0 && !editing && !selected && !(event.target as Element).closest('button, input, a')) openMessageStreamEarly(session)
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`brumby-session-row ${rows.explorer ? 'brumby-explorer-row ' : ''}${selected ? 'brumby-selected' : ''}`}
      data-session-key={sessionTabKey(session)}
      data-row-kind={card ? 'card' : rows.sessionCards ? 'history' : undefined}
      tabIndex={rows.sessionCards && !editing ? 0 : undefined}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || !rows.sessionCards || editing) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(session)
        }
      }}
      style={{
        // Compact rows are one line, the TUI's outside comfortable density.
        padding: rows.explorer ? '1px 12px 1px var(--brumby-explorer-indent, 12px)' : rows.compact ? '4px 12px 4px 24px' : '6px 12px 6px 24px',
        // Windowed lists already bound the mounted rows. Measure their real
        // height on mount so they don't resize again near the viewport.
        contentVisibility: rows.windowRows ? undefined : 'auto',
        // Keep the measured height after the row scrolls out of view.
        containIntrinsicSize: rows.compact ? 'auto 26px' : 'auto 58px',
      }}
    >
      {card && (
        <div className="brumby-compact-session-project">
          <img src="/icon.png" alt="" width={16} height={16} />
          <span title={session.cwd}>{pathBasename(session.cwd?.replace(/[\\/]+$/, '')) || 'Session'}</span>
          {limited ? (
            <small style={{ color: 'var(--amber)' }}>
              <CircleAlert size={13} />
              Limited
            </small>
          ) : live ? (
            <small style={{ color: live.mark }}>
              <live.Icon size={12} />
              {live.label}
            </small>
          ) : (
            <small title={activityTitle}>{age === '0m' ? 'now' : age}</small>
          )}
        </div>
      )}
      {!card && rows.sessionCards && <SquareTerminal className="brumby-history-icon" size={13} aria-hidden />}
      <div style={{ display: 'flex', alignItems: rows.explorer ? 'center' : 'baseline', gap: 8 }}>
        {rows.explorer && disclosure && <span className="-mr-1 grid size-4 shrink-0 place-items-center">{disclosure}</span>}
        <div style={{ flex: 1, minWidth: 0 }}>
          {editing === 'title' ? (
            <Input
              ref={inputRef}
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={commitTitleEdit}
              onKeyDown={handleKeyDown}
              onClick={(e) => e.stopPropagation()}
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
              className="brumby-session-title"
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
              onClick={(e) => {
                e.stopPropagation()
                startEdit('title', '')(e)
              }}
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
          <span
            title="Open in a tab"
            aria-label="Open in a tab"
            role="img"
            data-testid="session-open-mark"
            style={{ alignSelf: 'center', display: 'flex', color: 'var(--cyan)', flexShrink: 0 }}
          >
            <Eye size={12} aria-hidden />
          </span>
        )}
        <SessionAttentionBadge sessionKey={sessionTabKey(session)} />
        {rows.explorer && live && (
          <span title={live.label} aria-label={live.label} role="img" data-live-state={liveState} className="flex shrink-0" style={{ color: live.mark }}>
            <live.Icon size={12} aria-hidden />
          </span>
        )}
        {!card && editing !== 'title' && activityTime != null && (
          <span
            title={activityTitle}
            style={{
              fontSize: 11,
              color: rows.explorer ? 'var(--text-3)' : 'var(--text-2)',
              flexShrink: 0,
              ...(rows.explorer && { minWidth: 24, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }),
            }}
          >
            {age}
          </span>
        )}
      </div>
      {card && rows.cardMetadata !== 'project' && <SessionCardFooter session={session} selected={selected} />}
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
          className="brumby-session-preview"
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
          className="brumby-session-recap"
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

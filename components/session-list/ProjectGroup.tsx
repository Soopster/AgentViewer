'use client'

import type { SessionMetadataCallbacks } from '@/components/session-catalog/actions'

import { memo, useState, useEffect, useMemo } from 'react'

import { sameProjectPath } from '@/lib/projectPaths'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { sessionActivityMs } from '@/lib/sessionListModel'
import { isDateBucketCollapsedByDefault, splitSidebarDates } from '@/lib/sessionSidebarModel'
import type { Session } from '@/lib/types'

import { sessionTabKey } from './presentation'

import { ExplorerChevron, ExplorerFolderIcon } from './ExplorerIcons'
import { SessionBatches } from './SessionBatches'
import { SessionRowGroup } from './SessionRowGroup'

const EMPTY_SESSIONS: Session[] = []

export const ProjectGroup = memo(function ProjectGroup({
  name,
  projectKey,
  sessions,
  selectedId,
  selectedProject,
  hydrated,
  scrollToSessionKey,
  childrenByParentId,
  onSelect,
  onSelectProject,
  onRename,
  onTag,
  defaultCollapsed = false,
  dateGroups = false,
  explorer = false,
  tone,
}: {
  name: string
  projectKey: string
  sessions: Session[]
  selectedId: string | null
  selectedProject: string | null
  hydrated: boolean
  scrollToSessionKey?: string | null
  childrenByParentId?: Map<string, Session[]>
  onSelect: (session: Session) => void
  /** Omitted for groups that are not a project (NEEDS YOU, RUNNING, PINNED). */
  onSelectProject?: (projectDir: string, projectName: string, sessions: Session[]) => void
  onRename: SessionMetadataCallbacks['onRename']
  onTag: SessionMetadataCallbacks['onTag']
  /** Coordinator runs start folded, as in the TUI. */
  defaultCollapsed?: boolean
  /** Split the sessions into Today / Yesterday / Older when they span more than one. */
  dateGroups?: boolean
  explorer?: boolean
  /** The header's colour (the lifted groups'). */
  tone?: string
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [collapsedDates, setCollapsedDates] = useState<ReadonlySet<string>>(() => new Set())
  const dated = useMemo(() => (dateGroups ? splitSidebarDates(sessions, sessionActivityMs) : null), [dateGroups, sessions])
  const [hovered, setHovered] = useState(false)
  const isProjectSelected = sameProjectPath(selectedProject, projectKey)
  const hasSelected = isProjectSelected || sessions.some((s) => sessionTabKey(s) === selectedId)

  useEffect(() => {
    if (!scrollToSessionKey) return
    if (sessions.some((session) => sessionTabKey(session) === scrollToSessionKey)) {
      setCollapsed(false)
      const bucket = dated?.find((group) => group.items.some((session) => sessionTabKey(session) === scrollToSessionKey))
      if (bucket) {
        const key = `${projectKey}:date:${bucket.label}`
        const foldedByDefault = isDateBucketCollapsedByDefault(bucket.label)
        setCollapsedDates((current) => {
          if (current.has(key) === foldedByDefault) return current
          const next = new Set(current)
          if (foldedByDefault) next.add(key)
          else next.delete(key)
          return next
        })
      }
    }
  }, [dated, projectKey, scrollToSessionKey, sessions])

  const toggleDate = (key: string) =>
    setCollapsedDates((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const renderSessions = (items: Session[]) => (
    <SessionBatches items={items} sessionKey={sessionTabKey} revealKey={scrollToSessionKey}>
      {(session) => (
        <SessionRowGroup
          key={sessionTabKey(session)}
          session={session}
          selected={sessionTabKey(session) === selectedId}
          selectedId={selectedId}
          hydrated={hydrated}
          knownChildren={childrenByParentId?.get(sessionIdentityKey(session)) ?? EMPTY_SESSIONS}
          onSelect={onSelect}
          onRename={onRename}
          onTag={onTag}
        />
      )}
    </SessionBatches>
  )

  // The TUI's explorer: folders and date folders on indent guides, one quiet row each.
  if (explorer) {
    return (
      <div>
        <div className={`brumby-project-header brumby-explorer-folder ${isProjectSelected ? 'brumby-selected' : ''}`}>
          <button
            type="button"
            aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${name}`}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
            className="flex shrink-0 cursor-pointer items-center gap-1"
          >
            <ExplorerChevron collapsed={collapsed} />
            {onSelectProject && <ExplorerFolderIcon collapsed={collapsed} />}
          </button>
          <span
            onClick={() => (onSelectProject ? onSelectProject(projectKey, name, sessions) : setCollapsed((value) => !value))}
            title={`${name} · ${sessions.length} session${sessions.length === 1 ? '' : 's'}`}
            className="brumby-explorer-name min-w-0 flex-1 truncate"
            style={tone ? { fontWeight: 600 } : undefined}
          >
            {name}
          </span>
        </div>
        {!collapsed && (
          <div className="brumby-explorer-branch">
            {dated
              ? dated.map((bucket) => {
                  const bucketKey = `${projectKey}:date:${bucket.label}`
                  const folded = collapsedDates.has(bucketKey) !== isDateBucketCollapsedByDefault(bucket.label)
                  return (
                    <div key={bucketKey}>
                      <button
                        type="button"
                        aria-expanded={!folded}
                        data-date-group={bucket.label}
                        onClick={() => toggleDate(bucketKey)}
                        title={`${bucket.items.length} session${bucket.items.length === 1 ? '' : 's'}`}
                        className="brumby-explorer-date"
                      >
                        <ExplorerChevron collapsed={folded} />
                        {bucket.label}
                      </button>
                      {!folded && <div className="brumby-explorer-branch brumby-explorer-branch-date">{renderSessions(bucket.items)}</div>}
                    </div>
                  )
                })
              : renderSessions(sessions)}
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      {/* Group header */}
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={`brumby-project-header ${isProjectSelected ? 'brumby-selected' : ''}`}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          padding: '6px 12px 6px 14px',
          userSelect: 'none',
          position: 'sticky',
          top: 0,
          borderBottom: '1px solid var(--border)',
          zIndex: 1,
        }}
      >
        {/* Chevron: collapses/expands */}
        <span
          onClick={() => setCollapsed((v) => !v)}
          style={{ color: 'var(--text-3)', fontSize: 10, flexShrink: 0, cursor: 'pointer', padding: '2px 4px 2px 0' }}
        >
          {collapsed ? '▶' : '▼'}
        </span>
        {/* Name: loads project consolidated view */}
        <span
          onClick={() => (onSelectProject ? onSelectProject(projectKey, name, sessions) : setCollapsed((v) => !v))}
          className="brumby-project-name"
          style={{
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: '0.01em',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            color: tone,
          }}
        >
          {name}
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: isProjectSelected ? 'var(--violet)' : 'var(--text-3)',
            background: isProjectSelected ? 'rgba(139,128,240,0.12)' : 'var(--surface-3)',
            border: `1px solid ${isProjectSelected ? 'rgba(139,128,240,0.3)' : 'var(--border)'}`,
            borderRadius: 3,
            padding: '1px 6px',
            flexShrink: 0,
          }}
        >
          {sessions.length}
        </span>
      </div>

      {/* Sessions, by day when they span more than one */}
      {!collapsed &&
        dated &&
        dated.map((bucket) => {
          const bucketKey = `${projectKey}:date:${bucket.label}`
          // This month and Older start folded, as in the TUI; a click flips the default.
          const folded = collapsedDates.has(bucketKey) !== isDateBucketCollapsedByDefault(bucket.label)
          return (
            <div key={bucketKey}>
              <div
                onClick={() => toggleDate(bucketKey)}
                data-date-group={bucket.label}
                style={{ display: 'flex', gap: 6, padding: '4px 16px 4px 26px', fontSize: 11, color: 'var(--text-3)', cursor: 'pointer', userSelect: 'none' }}
              >
                <span style={{ fontSize: 9 }}>{folded ? '▶' : '▼'}</span>
                <span>{bucket.label}</span>
                <span style={{ marginLeft: 'auto' }}>{bucket.items.length}</span>
              </div>
              {folded ? null : renderSessions(bucket.items)}
            </div>
          )
        })}
      {!collapsed && !dated && renderSessions(sessions)}
    </div>
  )
})

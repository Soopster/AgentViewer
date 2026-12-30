'use client'

import type { SessionMetadataCallbacks } from '@/components/session-catalog/actions'

import { ChevronRight } from 'lucide-react'
import { memo, useState, useContext, type MouseEvent } from 'react'

import type { Session, SubagentSummary } from '@/lib/types'

import { sessionTabKey, formatCompactTokens } from './presentation'

import { SessionRow } from './SessionRow'
import { SidebarRowsContext } from './contexts'
import { useExpandedClaudeSubagents } from './useSidebarSubagents'

const SubagentSidebarRow = memo(function SubagentSidebarRow({
  summary,
  session,
  onSelect,
}: {
  summary: SubagentSummary
  session: Session
  onSelect: (session: Session) => void
}) {
  const { explorer } = useContext(SidebarRowsContext)
  const label = summary.taskDescription?.trim() || summary.agentId
  return (
    <div
      onClick={() => onSelect(session)}
      className="brumby-session-row brumby-hover-control"
      title={summary.taskDescription || summary.agentId}
      style={{
        padding: explorer ? '1px 12px 1px calc(var(--brumby-explorer-indent, 12px) + 16px)' : '7px 16px 7px 44px',
        borderBottom: explorer ? undefined : '1px solid var(--border)',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
    >
      <div
        style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          color: 'var(--text-2)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </div>
      <div style={{ display: 'flex', gap: 8, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
        <span>{summary.agentId.slice(-8)}</span>
        <span>{summary.messageCount} msgs</span>
        <span>
          {formatCompactTokens(summary.usage.inputTokens)} ctx / {formatCompactTokens(summary.usage.outputTokens)} out
        </span>
      </div>
    </div>
  )
})

function SubagentDisclosure({ explorer, expanded, onToggle }: { explorer: boolean; expanded: boolean; onToggle: (event: MouseEvent) => void }) {
  const label = expanded ? 'Collapse subagents' : 'Expand subagents'
  if (explorer)
    return (
      <button
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        title={label}
        onClick={onToggle}
        className="brumby-hover-control grid size-4 place-items-center rounded text-[var(--text-3)]"
      >
        <ChevronRight size={12} aria-hidden="true" className={expanded ? 'rotate-90' : undefined} />
      </button>
    )
  return (
    <span
      onClick={onToggle}
      title={label}
      style={{
        position: 'absolute',
        left: 8,
        top: 12,
        fontSize: 11,
        color: 'var(--text-3)',
        cursor: 'pointer',
        zIndex: 1,
        padding: 4,
      }}
    >
      {expanded ? '▾' : '▸'}
    </span>
  )
}

export const SessionRowGroup = memo(function SessionRowGroup({
  session,
  selected,
  selectedId,
  hydrated,
  knownChildren,
  onSelect,
  onRename,
  onTag,
}: {
  session: Session
  selected: boolean
  selectedId: string | null
  hydrated: boolean
  knownChildren: Session[]
  onSelect: (session: Session) => void
  onRename: SessionMetadataCallbacks['onRename']
  onTag: SessionMetadataCallbacks['onTag']
}) {
  const [expanded, setExpanded] = useState(false)
  const { explorer, subagentSummaries } = useContext(SidebarRowsContext)
  const canHaveClaudeSubagents = (session.provider ?? 'claude') === 'claude'
  const { subagents: claudeSubagents, loading: loadingSubagents } = useExpandedClaudeSubagents(session, !explorer && expanded && canHaveClaudeSubagents)
  const summaries = explorer ? subagentSummaries?.get(sessionTabKey(session)) : claudeSubagents
  const subagentCount = (summaries?.length ?? 0) + knownChildren.length
  const showDisclosure = subagentCount > 0 || (!explorer && canHaveClaudeSubagents)
  const disclosure = showDisclosure ? (
    <SubagentDisclosure
      explorer={explorer}
      expanded={expanded}
      onToggle={(event) => {
        event.stopPropagation()
        setExpanded((value) => !value)
      }}
    />
  ) : null

  return (
    <div data-expanded-session={expanded || undefined}>
      <div style={{ position: 'relative' }}>
        {!explorer && disclosure}
        <SessionRow
          session={session}
          selected={selected}
          hydrated={hydrated}
          onSelect={onSelect}
          onRename={onRename}
          onTag={onTag}
          disclosure={explorer && disclosure}
        />
      </div>
      {expanded && showDisclosure && (
        <div>
          {subagentCount > 0 && (
            <div
              style={{
                padding: explorer ? '1px 12px 1px calc(var(--brumby-explorer-indent, 12px) + 16px)' : '4px 16px 4px 32px',
                fontSize: 11,
                color: 'var(--text-3)',
              }}
            >
              Subagents ({subagentCount})
            </div>
          )}
          {knownChildren.map((child) => (
            <div key={sessionTabKey(child)} style={{ paddingLeft: 20 }}>
              <SessionRow
                session={child}
                selected={sessionTabKey(child) === selectedId}
                hydrated={hydrated}
                onSelect={onSelect}
                onRename={onRename}
                onTag={onTag}
              />
            </div>
          ))}
          {loadingSubagents && (
            <div style={{ padding: '6px 16px 6px 44px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>Loading…</div>
          )}
          {summaries?.map((summary) => (
            <SubagentSidebarRow key={summary.agentId} summary={summary} session={session} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  )
})

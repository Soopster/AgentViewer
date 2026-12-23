'use client'
// The rail's Coordinator tab, drawn as the TUI's explorer: date folders, runs
// under them, one row an agent, and whoever waits on you lifted to the top.
import { PanelRightOpen, Search, X } from 'lucide-react'
import { memo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelectOption } from '@/components/ui/native-select'
import { COORDINATOR_FILTER_LABELS, type CoordinatorSidebarEntry } from '@/lib/coordinatorSidebarModel'
import { COORDINATOR_PICKER_FILTERS, type CoordinatorPickerFilter, type CoordinatorPickerState } from '@/lib/coordinatorSignals'
import { providerBadge } from '@/lib/providerBadge'
import type { Session } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ExplorerChevron, ExplorerFolderIcon } from './ExplorerIcons'
import { providerChipStyle, providerLabel, sessionTabKey, timeAgo } from './presentation'
import { QuietSelect } from './SidebarSessionFilters'
import type { CoordinatorRail } from './useCoordinatorRail'

type Entry<T extends CoordinatorSidebarEntry['type']> = Extract<CoordinatorSidebarEntry, { type: T }>
type RunNode = { entry: Entry<'run'>; agents: Entry<'agent'>[] }
type Section = { entry: Entry<'group'> | Entry<'date'>; agents: Entry<'agent'>[]; runs: RunNode[] }

const AGENT_STATE: Record<CoordinatorPickerState, { glyph: string; label: string; mark: string; name: string }> = {
  blocked: { glyph: '!', label: 'Needs you', mark: 'var(--amber)', name: 'var(--amber)' },
  working: { glyph: '●', label: 'Working', mark: 'var(--green)', name: 'var(--green)' },
  done: { glyph: '✓', label: 'To review', mark: 'var(--green)', name: 'var(--text)' },
  idle: { glyph: '○', label: 'Idle', mark: 'var(--text-3)', name: 'var(--text)' },
  unknown: { glyph: '?', label: 'Unknown', mark: 'var(--text-3)', name: 'var(--text)' },
}
const RUN_STATUS: Record<string, { glyph: string; color: string }> = {
  running: { glyph: '●', color: 'var(--green)' },
  synthesizing: { glyph: '●', color: 'var(--green)' },
  planning: { glyph: '○', color: 'var(--cyan)' },
  blocked: { glyph: '!', color: 'var(--amber)' },
  failed: { glyph: '×', color: 'var(--red)' },
  completed: { glyph: '✓', color: 'var(--text-3)' },
}

/** The flat rows as the tree they describe, so each branch draws one guide. */
function nest(entries: readonly CoordinatorSidebarEntry[]): Section[] {
  const sections: Section[] = []
  for (const entry of entries) {
    const section = sections.at(-1)
    if (entry.type === 'group' || entry.type === 'date') sections.push({ entry, agents: [], runs: [] })
    else if (entry.type === 'run') section?.runs.push({ entry, agents: [] })
    else if (entry.type === 'agent') (section?.runs.at(-1) ?? section)?.agents.push(entry)
  }
  return sections
}

const isLead = ({ agent }: Entry<'agent'>) => agent.role === 'lead'

function agentSession({ agent }: Entry<'agent'>): Session {
  return {
    sessionId: agent.sessionId, provider: agent.provider, providerInstanceId: agent.providerInstanceId,
    cwd: agent.worktreePath || undefined, createdAt: Date.now(), lastModified: Date.now(), summary: `${agent.name} · ${agent.role}`,
  }
}

function AgentRow({ entry, selectedId, onOpen }: { entry: Entry<'agent'>; selectedId: string | null; onOpen: (session: Session) => void }) {
  const { agent, taskTitle } = entry
  const state = AGENT_STATE[entry.state]
  const session = agentSession(entry)
  // An agent in another program joins under a placeholder id: there is no session here to open.
  const external = agent.sessionId.startsWith('external:')
  return (
    <button type="button" disabled={!agent.sessionId || external} onClick={() => onOpen(session)} data-agent-state={entry.state}
      title={[`${agent.name} · ${providerLabel(agent.provider)} · ${state.label}`, taskTitle, external && 'Runs in its own CLI'].filter(Boolean).join('\n')}
      className={cn('av-session-row av-explorer-row av-explorer-agent disabled:cursor-default', agent.sessionId && sessionTabKey(session) === selectedId && 'av-selected')}>
      <span className="shrink-0 text-[10px] font-semibold" style={{ color: providerChipStyle(agent.provider).color }}>{providerBadge(agent.provider)}</span>
      <span className="max-w-[60%] shrink-0 truncate" style={{ color: state.name }}>{agent.name}{isLead(entry) && <span className="ml-1.5 align-middle text-[10px]">◆</span>}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-3)]">{taskTitle}</span>
      {(entry.state !== 'idle' || taskTitle) && <span className="shrink-0 text-[11px]" style={{ color: state.mark }}>{state.glyph}</span>}
      <Age value={agent.lastSeenAt} />
    </button>
  )
}

function Age({ value }: { value?: string }) {
  return <span className="min-w-6 shrink-0 text-right text-[11px] text-[var(--text-3)] tabular-nums">{timeAgo(value)}</span>
}

const Note = ({ children, error }: { children: ReactNode; error?: boolean }) => (
  <p role={error ? 'alert' : undefined} className={cn('px-3 py-4 text-xs', error ? 'text-[var(--red)]' : 'text-[var(--text-3)]')}>{children}</p>
)

export const SidebarCoordinatorRuns = memo(function SidebarCoordinatorRuns({ entries, error, loading, query, filter, toggleFold, selectedId, onOpenRun, onOpenSession }:
Pick<CoordinatorRail, 'entries' | 'error' | 'loading' | 'query' | 'filter' | 'toggleFold'> & {
  selectedId: string | null
  onOpenRun: (runId: string) => void
  onOpenSession: (session: Session) => void
}) {
  // A search opens every fold, so there is nothing to toggle.
  const searching = Boolean(query.trim())
  const agentRows = (agents: Entry<'agent'>[]) => agents.map((entry) => <AgentRow key={entry.key} entry={entry} selectedId={selectedId} onOpen={onOpenSession} />)
  return (
    <div data-testid="sidebar-coordinator-runs">
      {error && <Note error>{error}</Note>}
      {loading && <Note>Loading runs…</Note>}
      {!loading && !error && entries.length === 0 && <Note>
        {searching ? 'No runs or agents match the search.' : filter === 'all' ? 'No Coordinator runs yet.' : `No agents: ${COORDINATOR_FILTER_LABELS[filter].toLowerCase()}.`}
      </Note>}
      {nest(entries).map(({ entry, agents, runs }) => (
        <section key={entry.key} aria-label={entry.label}>
          {entry.type === 'group' ? (
            <h2 className="av-project-header av-explorer-folder font-semibold text-[var(--text)]">
              <span className="flex-1">{entry.label}</span><Count value={entry.count} />
            </h2>
          ) : (
            <button type="button" aria-expanded={!entry.folded} disabled={searching} onClick={() => toggleFold(entry.key)}
              className="av-project-header av-explorer-folder w-full text-left">
              <span className="flex shrink-0 items-center gap-1"><ExplorerChevron collapsed={entry.folded} /><ExplorerFolderIcon collapsed={entry.folded} /></span>
              <span className="av-explorer-name min-w-0 flex-1 truncate">{entry.label}</span><Count value={entry.count} />
            </button>
          )}
          <div className="av-explorer-branch">
            {agentRows(agents)}
            {runs.map(({ entry: { key, run, runId, folded, agentCount }, agents: runAgents }) => {
              const status = RUN_STATUS[run.status] ?? { glyph: '·', color: 'var(--text-3)' }
              return (
                <div key={key}>
                  <div className="group relative">
                    <button type="button" aria-expanded={!folded} disabled={searching} onClick={() => toggleFold(key)} data-run-id={runId}
                      title={`${run.prompt.slice(0, 400)}\n${run.status} · ${agentCount} agent${agentCount === 1 ? '' : 's'}`} className="av-explorer-date av-explorer-run">
                      <ExplorerChevron collapsed={folded} />
                      <span className="min-w-0 flex-1 truncate text-left">{run.prompt.split('\n')[0]?.trim() || run.id}</span>
                      <span className="flex shrink-0 items-center gap-1.5 group-focus-within:invisible group-hover:invisible">
                        <span className="text-[11px]" style={{ color: status.color }}>{status.glyph}</span>
                        <Count value={agentCount} />
                        <Age value={run.updatedAt || run.createdAt} />
                      </span>
                    </button>
                    <button type="button" aria-label="Open run in the Coordinator" title="Open in the Coordinator" onClick={() => onOpenRun(runId)}
                      className="av-hover-control absolute top-1/2 right-2.5 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded text-[var(--text-2)] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                      <PanelRightOpen size={13} aria-hidden="true" />
                    </button>
                  </div>
                  {runAgents.length > 0 && <div className="av-explorer-branch av-explorer-branch-date">
                    {agentRows(runAgents.filter(isLead))}
                    <div className={cn(runAgents.some(isLead) && 'av-explorer-team')}>{agentRows(runAgents.filter((agent) => !isLead(agent)))}</div>
                  </div>}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
})

const Count = ({ value }: { value: number }) => <span className="shrink-0 text-[11px] font-normal text-[var(--text-3)] tabular-nums">{value}</span>

/** The tab's search and agent-state filter, in the Sessions tab's form. It lists every run, so there is no scope. */
export function CoordinatorFilters({ rail }: { rail: CoordinatorRail }) {
  return (
    <div role="group" aria-label="Coordinator filters" className="flex items-center gap-1.5 border-b border-[var(--border)] px-3 py-1.5">
      <div className="relative min-w-0 flex-1">
        <Search size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[var(--text-3)]" />
        <Input aria-label="Search runs and agents" placeholder="Search runs and agents…" value={rail.query} onChange={(event) => rail.setQuery(event.target.value)}
          className="av-hover-control h-7 border-[var(--border)] bg-[var(--surface-2)] pr-7 pl-7 text-xs text-[var(--text)] shadow-none" />
        {rail.query && <Button variant="ghost" size="icon" aria-label="Clear search" onClick={() => rail.setQuery('')}
          className="absolute top-1/2 right-0.5 size-6 -translate-y-1/2 text-[var(--text-3)]"><X size={14} /></Button>}
      </div>
      <QuietSelect aria-label="Show agents" value={rail.filter} onChange={(event) => rail.setFilter(event.target.value as CoordinatorPickerFilter)}>
        {COORDINATOR_PICKER_FILTERS.map((filter) => <NativeSelectOption key={filter} value={filter}>{COORDINATOR_FILTER_LABELS[filter]}</NativeSelectOption>)}
      </QuietSelect>
    </div>
  )
}

/** How many agents there are, then who waits on you and what waits for review, whatever is filtered out. */
export function coordinatorSummary({ counts }: Pick<CoordinatorRail, 'counts'>): string {
  if (!counts) return 'Coordinator'
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0)
  return [`${total} agent${total === 1 ? '' : 's'}`, counts.blocked && `${counts.blocked} need${counts.blocked === 1 ? 's' : ''} you`, counts.done && `${counts.done} to review`].filter(Boolean).join(' · ')
}

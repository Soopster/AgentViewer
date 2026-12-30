'use client'

/**
 * Every workspace at once, as the terminal app's overview (tui/opentui/WorkspaceOverview.tsx): a tile
 * each, with the session it shows in front and its other tabs under it.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { MoreHorizontal, PanelsTopLeft, Plus, X } from 'lucide-react'
import { liveStateKey, type SidebarLiveState } from '@/lib/sessionSidebarModel'
import { LEGACY_SESSION_PROVIDER } from '@/lib/extensions/providers/catalog'
import { brumbySessionKey } from '@/components/brumby-navigation/model'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { pathBasename } from '@/lib/projectPaths'
import { overviewColumns, firstAsked, overviewStep, shownAround, tileHeading, type CardDirection } from '@/lib/spaces/cards'
import { spaceLabels } from '@/lib/spaces/labels'
import { NEW_SPACE_ID, newWorkspaceIn, shortPath, spacesCount, spacesRows } from '@/lib/spaces/list'
import type { WebSpace, WebWorkspace, WebWorkspaceTab } from '@/lib/spaces/web'
import { providerChipStyle, providerLabel } from '../session-list/presentation'
import { SessionLine, badgeColor, titleOf, type SpacesManagerRequest } from './SpacesUi'
import type { SpacesModel } from './useSpaces'

/** Tabs a tile lists under the one in front before it says how many more there are. */
const LISTED = 4

type Tile = {
  space: WebSpace
  workspace: WebWorkspace
  front: WebWorkspaceTab | null
  project: string | null
  others: WebWorkspaceTab[]
  /** Open in the terminal app and not here. */
  terminal: WebWorkspaceTab[]
  /** The one in front is open in the terminal app. */
  borrowed: boolean
  stops: WebWorkspaceTab[]
}

export function WorkspaceOverview({
  spaces,
  live,
  activeTabs,
  activeKey,
  onOpenSession,
  onManage,
  onClose,
}: {
  spaces: SpacesModel
  live?: Map<string, SidebarLiveState>
  /** The active workspace's tabs and the one it shows, which are newer than what was last saved. */
  activeTabs: WebWorkspaceTab[]
  activeKey: string | null
  onOpenSession: (tab: WebWorkspaceTab, workspaceId: string) => void
  onManage: (request: SpacesManagerRequest) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  /** Unmoved, the choice is where you are, or what a search found. */
  const [cursor, setCursor] = useState<number | null>(null)
  /** Workspaces whose whole list is shown. */
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set())
  const inputRef = useRef<HTMLInputElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const activeId = spaces.activeWorkspace?.id ?? null
  const labels = useMemo(() => spaceLabels(spaces.spaces), [spaces.spaces])
  const tiles = useMemo<Tile[]>(() => {
    const tabsOf = (workspace: { id: string }) => (workspace.id === activeId ? activeTabs : (workspace as WebWorkspace).web.tabs)
    const contents = (workspace: { id: string }) => [...tabsOf(workspace), ...(workspace as WebWorkspace).terminal].map(titleOf).join(' ')
    return spacesRows(spaces.spaces, query, false, contents).flatMap(({ space, workspace }) => {
      if (!workspace) return []
      const tabs = tabsOf(workspace)
      const { location } = workspace.web
      const shown = workspace.id === activeId ? activeKey : location.kind === 'session' ? location.key : null
      const here = new Set(tabs.map((tab) => brumbySessionKey(tab)))
      const listed = [...new Map(workspace.terminal.map((tab) => [brumbySessionKey(tab), tab])).entries()].flatMap(([key, tab]) => (here.has(key) ? [] : [tab]))
      const inFront = tabs.find((tab) => brumbySessionKey(tab) === shown) ?? null
      const project = !inFront && workspace.id !== activeId && location.kind === 'project' ? pathBasename(location.dir) : null
      // Used only in the terminal app, it shows what is open there rather than an empty tile.
      const borrowed = !tabs.length && !project && listed.length > 0
      const front = borrowed ? listed[0]! : inFront
      const others = tabs.filter((tab) => tab !== front)
      const terminal = borrowed ? listed.slice(1) : listed
      return [{ space, workspace, front, project, others, terminal, borrowed, stops: [...(front ? [front] : []), ...others, ...terminal] }]
    })
  }, [spaces.spaces, activeId, activeTabs, activeKey, query])
  const stops = useMemo(
    () => tiles.flatMap((tile) => [{ tile, tab: null as WebWorkspaceTab | null }, ...tile.stops.map((tab) => ({ tile, tab: tab as WebWorkspaceTab | null }))]),
    [tiles],
  )
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const found = terms.length
    ? stops.findIndex(({ tab }) => tab && terms.every((term) => titleOf(tab).toLowerCase().includes(term)))
    : stops.findIndex(({ tile }) => tile.workspace.id === activeId)
  const index = Math.min(cursor ?? Math.max(0, found), Math.max(0, stops.length - 1))
  const chosen = stops[index]
  const before = useRef<Element | null>(null)
  useEffect(() => {
    before.current = document.activeElement
    inputRef.current?.focus()
  }, [])
  const leave = () => {
    onClose()
    if (before.current instanceof HTMLElement) before.current.focus()
  }
  useEffect(() => {
    gridRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen?.tile.workspace.id])

  const open = (tile: Tile, tab: WebWorkspaceTab | null) => {
    if (tab) onOpenSession(tab, tile.workspace.id)
    else spaces.activate(tile.space.id, tile.workspace.id)
    onClose()
  }
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const { key } = event
    const inSearch = event.target === inputRef.current
    const arrows: Record<string, CardDirection> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
    const direction = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ? undefined : arrows[key]
    if (key === 'Escape' && query) {
      setQuery('')
      setCursor(null)
    } else if (key === 'Escape') leave()
    else if (key === 'Enter' && inSearch && chosen) open(chosen.tile, chosen.tab)
    // With text in the search, left and right move in it.
    else if (direction && !(query && (direction === 'left' || direction === 'right'))) {
      // The page decides how many tiles share a line, so it is asked.
      const columns = gridRef.current ? getComputedStyle(gridRef.current).gridTemplateColumns.split(' ').length : 1
      setCursor(
        overviewStep(
          tiles.map((tile) => tile.stops.length + 1),
          columns,
          index,
          direction,
        ),
      )
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  const statesOf = (tile: Tile) => tile.stops.map((tab) => live?.get(liveStateKey(tab)))
  const waiting = tiles.filter((tile) => statesOf(tile).includes('needs-input')).length
  const count = spaces.spaces.reduce((sum, space) => sum + space.workspaces.length, 0)
  return (
    <div
      className="spaces-backdrop"
      data-size="overview"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) leave()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Workspace overview"
        data-testid="workspace-overview-dialog"
        data-size="overview"
        className="spaces-dialog"
        style={{ '--overview-columns': overviewColumns(count) } as CSSProperties}
        onKeyDown={onKeyDown}
      >
        <header className="spaces-header">
          <PanelsTopLeft size={15} aria-hidden />
          <h2>Workspace overview</h2>
          <span className="spaces-count">{spacesCount(spaces.spaces)}</span>
          {waiting ? <span className="overview-waiting">{waiting === 1 ? '1 needs you' : `${waiting} need you`}</span> : null}
          <input
            ref={inputRef}
            className="spaces-search"
            value={query}
            role="combobox"
            aria-expanded
            aria-controls="overview-grid"
            aria-activedescendant={chosen ? `overview-tile-${chosen.tile.workspace.id}` : undefined}
            aria-label="Search workspaces and sessions"
            placeholder="Search workspaces and sessions…"
            onChange={(event) => {
              setQuery(event.target.value)
              setCursor(null)
            }}
          />
          {spaces.workspacesEnabled ? (
            <button
              type="button"
              className="spaces-button"
              aria-label="New workspace"
              onClick={() => {
                const space = chosen?.tile.space.id ?? spaces.activeSpace?.id
                onManage({ initialId: space ? newWorkspaceIn(space) : NEW_SPACE_ID })
              }}
            >
              <Plus size={13} aria-hidden />
              <span className="overview-new-label">New workspace</span>
            </button>
          ) : null}
          <button type="button" className="spaces-button" onClick={() => onManage({})}>
            Manage
          </button>
          <button type="button" className="spaces-icon" aria-label="Close" onClick={leave}>
            <X size={15} aria-hidden />
          </button>
        </header>
        <div className="spaces-list scrollbar-thin">
          {tiles.length === 0 ? <div className="spaces-note">No matching workspaces or sessions</div> : null}
          <div ref={gridRef} id="overview-grid" role="listbox" aria-label="Workspaces" className="overview-grid">
            {tiles.map((tile) => {
              const { space, workspace, front, project, others, terminal, borrowed } = tile
              const on = chosen?.tile === tile
              const states = statesOf(tile)
              const said = states.includes('needs-input') ? 'Needs you' : states.includes('running') ? 'Running' : ''
              const heading = tileHeading(labels.get(space.id) ?? space.name, workspace.name, space.workspaces.length, spaces.spaces.length)
              const list = [...others, ...terminal]
              const over = list.length > LISTED && !whole.has(workspace.id)
              const shown = over ? shownAround(list, LISTED - 1, on && chosen.tab ? list.indexOf(chosen.tab) : -1) : list
              return (
                <div
                  key={workspace.id}
                  id={`overview-tile-${workspace.id}`}
                  role="option"
                  aria-selected={on}
                  aria-current={workspace.id === activeId || undefined}
                  data-waiting={said === 'Needs you' || undefined}
                  data-testid={`overview-tile:${workspace.id}`}
                  className="spaces-card overview-tile"
                  title={shortPath(space.cwd)}
                  onMouseDown={(event) => {
                    if (event.button !== 0 || (event.target as Element).closest('button')) return
                    event.preventDefault()
                    open(tile, null)
                  }}
                >
                  <div className="spaces-card-title">
                    {heading.space ? (
                      <span className="spaces-name" data-quiet={heading.name ? true : undefined}>
                        {heading.space}
                      </span>
                    ) : null}
                    {heading.name ? <span className="spaces-name">{heading.name}</span> : null}
                    <span className="spaces-gap" />
                    {said ? (
                      <span className="spaces-state" style={{ color: badgeColor(said === 'Needs you' ? '?' : '●') }}>
                        {said}
                      </span>
                    ) : null}
                    {workspace.id === activeId ? <span className="spaces-here">Here</span> : null}
                    <button
                      type="button"
                      className="spaces-icon"
                      aria-label={`Manage ${heading.name ?? heading.space}`}
                      title="Rename, move or close"
                      onClick={() => onManage({ initialId: workspace.id })}
                    >
                      <MoreHorizontal size={14} aria-hidden />
                    </button>
                  </div>
                  {front ? (
                    <button type="button" className="overview-front" data-chosen={(on && chosen.tab === front) || undefined} onClick={() => open(tile, front)}>
                      <span className="overview-front-title">
                        <span>{titleOf(front)}</span>
                        <FrontState state={live?.get(liveStateKey(front))} />
                      </span>
                      <span className="overview-front-body">
                        <span className="overview-provider" style={{ color: providerChipStyle(front.provider ?? LEGACY_SESSION_PROVIDER).color }}>
                          {providerLabel(front.provider ?? LEGACY_SESSION_PROVIDER)}
                          {borrowed ? <span className="overview-borrowed"> · in the terminal app</span> : null}
                        </span>
                        <span className="overview-asked">{firstAsked(front.firstPrompt, titleOf(front), 36)}</span>
                      </span>
                    </button>
                  ) : (
                    <div className="overview-empty">{project ? `Project ${project}` : others.length ? 'No session in front' : 'Nothing open'}</div>
                  )}
                  {shown.map((tab, at) => (
                    <Fragment key={sessionIdentityKey(tab)}>
                      {!borrowed && terminal.includes(tab) && !terminal.includes(shown[at - 1]!) ? (
                        <span className="overview-label">In the terminal app</span>
                      ) : null}
                      <SessionLine tab={tab} state={live?.get(liveStateKey(tab))} chosen={on && chosen.tab === tab} onOpen={() => open(tile, tab)} />
                    </Fragment>
                  ))}
                  {over ? (
                    <button type="button" className="spaces-more overview-more" onClick={() => setWhole((ids) => new Set(ids).add(workspace.id))}>
                      +{list.length - shown.length} more
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
        <div className="spaces-hint">←→ workspace · ↑↓ session · Enter open · Esc close</div>
      </div>
    </div>
  )
}

function FrontState({ state }: { state?: SidebarLiveState }) {
  const said = state === 'needs-input' ? 'Needs you' : state === 'running' ? 'Running' : ''
  return said ? <span aria-label={said} title={said} className="spaces-dot" style={{ background: badgeColor(state === 'needs-input' ? '?' : '●') }} /> : null
}

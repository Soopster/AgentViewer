'use client'

import { WEB_VIEW_PANELS_EVENT, useWebViewStyle, type WebViewPanelsDetail } from './message-view/webViewStyle'
import { usePluginDashboards } from './shell/usePluginDashboards'
import { DashboardIcon } from './shell/dashboardIcons'
import { dispatchPluginCommand } from '@/lib/plugins/commandBus'
import { useSidebarResize } from './session-list/useSidebarResize'

import {
  sidebarFilterSelectClassName,
  providerNativeSelectClassName,
  collapsedPrimaryButtonStyle,
  sidebarHeaderPrimaryActionStyle,
  collapsedIconButtonStyle,
  sidebarHeaderIconActionStyle,
  segmentStyle,
} from './session-list/appearance'
import { sessionTabKey, providerLabel } from './session-list/presentation'
import { ShowProviderContext, EMPTY_TEAM_ATTENTION, TeamAttentionContext, SidebarRowsContext } from './session-list/contexts'
import { SessionContextMenu, type SessionMenuState } from './session-list/SessionContextMenu'
import { CoordinatorFilters, coordinatorSummary, SidebarCoordinatorRuns } from './session-list/SidebarCoordinatorRuns'
import { useCoordinatorRail } from './session-list/useCoordinatorRail'
import { type SessionListProps, type CollapsedPanel } from './session-list/types'
import { ActivitySidebar } from './session-list/ActivitySidebar'
import { SessionRow } from './session-list/SessionRow'
import { SessionRowGroup } from './session-list/SessionRowGroup'
import { useSidebarSubagents } from './session-list/useSidebarSubagents'
import { sessionIdentityKey } from '@/lib/sessionIdentity'

import { SESSION_WINDOW_THRESHOLD, SessionBatches } from './session-list/SessionBatches'
import { ProjectGroup } from './session-list/ProjectGroup'

import { memo, useState, useRef, useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { Session } from '@/lib/types'
import { DEFAULT_COLOR_TREATMENT, getCurrentColorTreatment, subscribeColorTreatment, type ColorTreatment } from '@/lib/colorTreatment'
import { sameProjectPath } from '@/lib/projectPaths'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption, nativeSelectBaseClassName } from '@/components/ui/native-select'
import { SIDEBAR_ACTIVITY_OPTIONS, liveStateKey, openTranscriptSessions, type RailSection, type SidebarActivity } from '@/lib/sessionSidebarModel'
import { QuietSelect, SidebarSessionFilters } from './session-list/SidebarSessionFilters'
import { SidebarActivityBar } from './session-list/SidebarActivityBar'
import { SidebarContent, SidebarFooter, SidebarHeader, SidebarGlyph, SidebarRail, SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'
import { SquarePen, Settings, BookOpen, Bot, Command, GitBranch, LayoutDashboard, ListTree, Search, SlidersHorizontal, X } from 'lucide-react'
import ThemeToggle from './ThemeToggle'
import { useSessionListModel } from './session-list/useSessionListModel'

const EMPTY_SESSIONS: Session[] = []

function timeEntryKey(entry: { type: 'header' } | { type: 'session'; session: Session }) {
  return entry.type === 'session' ? sessionTabKey(entry.session) : null
}

function SessionListInner({
  sessions,
  loading,
  error,
  provider,
  providerInstanceId,
  providerInstances,
  switchingProvider,
  selectedId,
  selectedProject,
  selectedDashboard = null,
  teamAttention,
  openSessions,
  scrollToSessionRequest,
  onSelect,
  onSelectProject,
  onRename,
  onTag,
  onChangeProvider,
  scopeMode,
  scopeProjectName,
  canScopeToProject,
  includeWorktrees,
  onChangeScope,
  onToggleWorktrees,
  onOpenCommandPalette,
  onOpenCoordinator,
  canOpenGit,
  onOpenGit,
  onNewSession,
  onNewScratchSession,
  creatingSession = false,
  spacesSlot,
}: SessionListProps) {
  const pluginDashboards = usePluginDashboards()
  const [showSidebarTools, setShowSidebarTools] = useState(false)
  const { state: sidebarState, width: sidebarWidth, setWidth: setSidebarWidth, applyWidth, setOpen } = useSidebar()
  const collapsed = sidebarState === 'collapsed'
  const colorTreatment = useSyncExternalStore<ColorTreatment>(subscribeColorTreatment, getCurrentColorTreatment, () => DEFAULT_COLOR_TREATMENT)
  const { resizing, startResize, resetWidth } = useSidebarResize(sidebarWidth, applyWidth, setSidebarWidth)
  const [collapsedPanel, setCollapsedPanel] = useState<CollapsedPanel | null>(null)
  const providerSelectClassName =
    colorTreatment === 'flat'
      ? cn(
          nativeSelectBaseClassName,
          'brumby-hover-control h-8 rounded-md border-transparent bg-[var(--surface-2)] bg-none px-3 text-[12px] font-medium shadow-none',
        )
      : providerNativeSelectClassName
  const providerSelectRef = useRef<HTMLSelectElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const previousProviderRef = useRef(provider)

  const expandAndFocus = useCallback(
    (target: 'provider' | 'search' | 'project' | 'view') => {
      setOpen(true)
      setSidebarTabState('sessions') // The Coordinator tab has filters of its own.
      requestAnimationFrame(() => {
        if (target === 'provider') providerSelectRef.current?.focus()
        if (target === 'search') searchInputRef.current?.focus()
      })
    },
    [setOpen],
  )
  const handleCollapsedAction = useCallback(
    (panel: CollapsedPanel) => {
      if (!collapsed) {
        if (panel === 'sessions') {
          setCollapsedPanel(null)
          return
        }
        if (panel === 'provider') expandAndFocus('provider')
        else if (panel === 'search') expandAndFocus('search')
        else expandAndFocus('view')
        return
      }
      setCollapsedPanel((current) => (current === panel ? null : panel))
    },
    [collapsed, expandAndFocus],
  )
  useEffect(() => {
    if (!collapsed) setCollapsedPanel(null)
  }, [collapsed])
  useEffect(() => {
    if (!collapsedPanel) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCollapsedPanel(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [collapsedPanel])

  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(true)
  }, [])
  const viewStyle = useWebViewStyle()
  const explorer = viewStyle.railStyle === 'explorer'
  const railEdge = viewStyle.railSections
  const sectionsEnabled = railEdge === 'top' || railEdge === 'bottom'
  const [sidebarTab, setSidebarTabState] = useState<'sessions' | 'coordinator'>('sessions')
  const [railSection, setRailSection] = useState<Exclude<RailSection, 'coordinator'>>('sessions')
  const section = sidebarTab === 'coordinator' ? 'coordinator' : railSection === 'spaces' && !spacesSlot ? 'sessions' : railSection
  const activitySidebar = viewStyle.activitySidebar && !showSidebarTools && !sectionsEnabled && !explorer && sidebarTab === 'sessions'
  const sessionCards = viewStyle.sessionCards
  const searchEnabled = !sectionsEnabled || section === 'search'
  const fixedSection = sectionsEnabled && (section === 'open' || section === 'active' || section === 'spaces')
  const {
    searchText,
    setSearchText,
    activeTag,
    setActiveTag,
    sortMode,
    setSortMode,
    filteredSessions,
    groups,
    childrenByParentId,
    showProviderPerRow,
    timeEntries,
    popularTags,
    hideScratch,
    setHideScratch,
    showSettled,
    setShowSettled,
    activity,
    setActivity,
    hiddenScratch,
    hiddenSettled,
    liftedGroups,
    liveStates,
  } = useSessionListModel(sessions, selectedId, sessionTabKey, openSessions, {
    explorer,
    searchEnabled,
    liftActivity: !sectionsEnabled,
    includeSettled: !!activitySidebar,
  })
  const openRows = useMemo(
    () => (explorer || sectionsEnabled ? openTranscriptSessions(openSessions ?? [], sessions, sessionTabKey) : []),
    [explorer, sectionsEnabled, openSessions, sessions],
  )
  const activeRows = useMemo(
    () =>
      sectionsEnabled
        ? [...new Map([...openRows, ...sessions].map((session) => [sessionTabKey(session), session])).values()].filter((session) => {
            const state = liveStates.get(liveStateKey(session))
            return state === 'needs-input' || state === 'running'
          })
        : [],
    [sectionsEnabled, openRows, sessions, liveStates],
  )
  const sectionRows = section === 'active' ? activeRows : openRows
  const selectedRailSession =
    explorer && selectedId != null
      ? (sessions.find((session) => sessionTabKey(session) === selectedId) ?? openRows.find((session) => sessionTabKey(session) === selectedId))
      : undefined
  const subagentSummaries = useSidebarSubagents(selectedRailSession, explorer)
  const sectionProviders = new Set(sectionRows.map((session) => session.provider ?? 'claude'))
  const mixedProviders = fixedSection
    ? sectionProviders.size > 1
    : showProviderPerRow ||
      (explorer &&
        !sectionsEnabled &&
        openRows.some((session) => (session.provider ?? 'claude') !== (filteredSessions[0]?.session.provider ?? openRows[0]?.provider ?? 'claude')))
  // The TUI rail's Sessions / Coordinator tabs, compact one-row entries and
  // right-click session menu.
  const [compactRows, setCompactRowsState] = useState(false)
  const [sessionMenu, setSessionMenu] = useState<SessionMenuState | null>(null)
  const [renameKey, setRenameKey] = useState<string | null>(null)
  useEffect(() => {
    try {
      if (window.localStorage.getItem('brumby:sidebarTab') === 'coordinator') setSidebarTabState('coordinator')
      if (window.localStorage.getItem('brumby:sidebarCompact') === '1') setCompactRowsState(true)
    } catch {
      /* ignore storage failures */
    }
  }, [])
  useEffect(() => {
    const enter = (event: Event) => {
      const tab = (event as CustomEvent<WebViewPanelsDetail>).detail.sidebarView
      if (tab) setSidebarTabState(tab)
      if (tab === 'sessions') setRailSection('sessions')
    }
    window.addEventListener(WEB_VIEW_PANELS_EVENT, enter)
    return () => window.removeEventListener(WEB_VIEW_PANELS_EVENT, enter)
  }, [])
  const setSidebarTab = (tab: 'sessions' | 'coordinator') => {
    setSidebarTabState(tab)
    try {
      window.localStorage.setItem('brumby:sidebarTab', tab)
    } catch {
      /* ignore */
    }
  }
  const coordinatorRail = useCoordinatorRail(sidebarTab === 'coordinator' && !collapsed)
  const selectSection = (next: RailSection) => {
    setSidebarTab(next === 'coordinator' ? 'coordinator' : 'sessions')
    if (next !== 'coordinator') setRailSection(next)
    const content = rootRef.current?.querySelector<HTMLElement>('[data-slot="sidebar-content"]')
    if (content) content.scrollTop = 0
    if (next === 'search') requestAnimationFrame(() => searchInputRef.current?.focus())
  }
  useEffect(() => {
    if (scrollToSessionRequest && sectionsEnabled) {
      setRailSection('sessions')
      setSidebarTabState('sessions')
    }
  }, [scrollToSessionRequest, sectionsEnabled])
  const setCompactRows = (value: boolean) => {
    setCompactRowsState(value)
    try {
      window.localStorage.setItem('brumby:sidebarCompact', value ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  const windowRows = filteredSessions.length > SESSION_WINDOW_THRESHOLD
  const sidebarRows = useMemo(
    () => ({
      windowRows,
      sessionCards,
      cardMetadata: viewStyle.cardMetadata,
      compact: compactRows || explorer || !!activitySidebar,
      explorer,
      liveStates,
      subagentSummaries,
      openKeys: new Set((openSessions ?? []).map(sessionTabKey)),
      openMenu: (session: Session, point: { x: number; y: number }) => setSessionMenu({ session, ...point }),
      renameKey,
      clearRename: () => setRenameKey(null),
    }),
    [activitySidebar, viewStyle.cardMetadata, sessionCards, compactRows, explorer, liveStates, openSessions, renameKey, subagentSummaries, windowRows],
  )

  useEffect(() => {
    if (previousProviderRef.current === provider) return
    previousProviderRef.current = provider
    const frameId = window.requestAnimationFrame(() => {
      const content = rootRef.current?.querySelector<HTMLElement>('[data-slot="sidebar-content"]')
      if (content) content.scrollTop = 0
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [provider])

  useEffect(() => {
    if (!scrollToSessionRequest) return
    const targetExists = sessions.some((session) => sessionTabKey(session) === scrollToSessionRequest.sessionKey)
    if (!targetExists) return
    const targetVisible = filteredSessions.some((indexed) => sessionTabKey(indexed.session) === scrollToSessionRequest.sessionKey)
    if (targetVisible) return
    setSearchText('')
    setActiveTag(null)
  }, [filteredSessions, scrollToSessionRequest, sessions])

  useEffect(() => {
    if (!scrollToSessionRequest || collapsed || loading) return

    let frameId: number | null = null
    let attempts = 0
    const scrollToRow = () => {
      const root = rootRef.current
      const row = root?.querySelector<HTMLElement>(`[data-session-key="${CSS.escape(scrollToSessionRequest.sessionKey)}"]`)

      if (row) {
        // Animating through thousands of unmeasured rows moves the target
        // during the animation. Jump directly and align after nearby rows mount.
        const content = row.closest('[data-slot="sidebar-content"]')
        const distant = content && Math.abs(row.getBoundingClientRect().top - content.getBoundingClientRect().top) > content.clientHeight * 2
        row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: distant ? 'instant' : 'smooth' })
        if (distant) {
          // IntersectionObserver delivers after layout, then React mounts the
          // neighboring batches. Correct only if those measurements hide the row.
          let frames = 0
          const checkTarget = () => {
            if (!row.isConnected) return
            const viewport = content.getBoundingClientRect()
            const target = row.getBoundingClientRect()
            if (target.top < viewport.top || target.bottom > viewport.bottom + 1) {
              row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
            }
            if (++frames < 5) frameId = requestAnimationFrame(checkTarget)
          }
          frameId = requestAnimationFrame(checkTarget)
        }
        return
      }

      attempts += 1
      if (attempts <= 12) frameId = window.requestAnimationFrame(scrollToRow)
    }

    frameId = window.requestAnimationFrame(scrollToRow)
    return () => {
      if (frameId != null) window.cancelAnimationFrame(frameId)
    }
  }, [collapsed, filteredSessions, loading, scrollToSessionRequest, section, sortMode])
  const summaryText =
    sidebarTab === 'coordinator' && !collapsed
      ? coordinatorSummary(coordinatorRail)
      : loading
        ? 'syncing…'
        : sortMode === 'time'
          ? filteredSessions.length === sessions.length
            ? `${sessions.length} session${sessions.length !== 1 ? 's' : ''} · by time`
            : `${filteredSessions.length}/${sessions.length} sessions · by time`
          : filteredSessions.length === sessions.length
            ? `${groups.length} project${groups.length !== 1 ? 's' : ''} · ${sessions.length} session${sessions.length !== 1 ? 's' : ''}`
            : `${filteredSessions.length}/${sessions.length} sessions · ${groups.length} projects`

  if (collapsed) {
    return (
      <div
        ref={rootRef}
        style={{
          width: '100%',
          minWidth: 0,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          background: 'var(--surface)',
          overflow: 'hidden',
          flexShrink: 0,
          position: 'relative',
        }}
      >
        <div
          style={{
            display: 'flex',
            flex: 1,
            minHeight: 0,
            background: colorTreatment === 'flat' ? 'var(--surface)' : 'linear-gradient(180deg, var(--surface) 0%, var(--surface-2) 100%)',
          }}
        >
          <div
            style={{
              width: 76,
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 9,
              padding: '11px 0 13px',
              borderRight: '1px solid var(--border)',
              background: 'var(--surface)',
            }}
          >
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="brumby-hover-control"
              style={{
                width: 24,
                height: 24,
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--surface-2)',
                color: 'var(--text-3)',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                boxShadow: 'none',
                backdropFilter: 'blur(4px)',
                marginBottom: 8,
              }}
            >
              <SidebarGlyph size={15} strokeWidth={2} style={{ transform: 'scaleX(-1)' }} />
            </button>

            <button
              type="button"
              onClick={() => handleCollapsedAction('sessions')}
              aria-label="Show sessions"
              title="Show sessions"
              className="brumby-hover-control"
              style={collapsedPrimaryButtonStyle}
            >
              <ListTree size={22} strokeWidth={2.3} />
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, marginTop: 8 }}>
              {pluginDashboards.map((dashboard) => (
                <button
                  key={dashboard.id}
                  type="button"
                  onClick={() => {
                    setCollapsedPanel(null)
                    dispatchPluginCommand(dashboard.command)
                  }}
                  aria-label={dashboard.launcherLabel ?? `Open ${dashboard.title}`}
                  title={dashboard.title}
                  className="brumby-hover-control"
                  style={collapsedIconButtonStyle(selectedDashboard === dashboard.id)}
                >
                  <DashboardIcon icon={dashboard.icon} glyph={dashboard.glyph} size={20} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleCollapsedAction('provider')}
                aria-label="Provider controls"
                title="Provider"
                className="brumby-hover-control"
                style={collapsedIconButtonStyle(collapsedPanel === 'provider')}
              >
                <Bot size={20} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                onClick={() => handleCollapsedAction('search')}
                aria-label="Search"
                title="Search"
                className="brumby-hover-control"
                style={collapsedIconButtonStyle(collapsedPanel === 'search')}
              >
                <Search size={20} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                onClick={() => handleCollapsedAction('project')}
                aria-label="Project scope"
                title="Projects"
                className="brumby-hover-control"
                style={collapsedIconButtonStyle(collapsedPanel === 'project')}
              >
                <LayoutDashboard size={20} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                onClick={() => handleCollapsedAction('filters')}
                aria-label="Filters"
                title="Filters"
                className="brumby-hover-control"
                style={collapsedIconButtonStyle(collapsedPanel === 'filters')}
              >
                <SlidersHorizontal size={20} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                onClick={() => handleCollapsedAction('overview')}
                aria-label="Overview"
                title="Overview"
                className="brumby-hover-control"
                style={collapsedIconButtonStyle(collapsedPanel === 'overview')}
              >
                <BookOpen size={20} strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </div>
        {collapsedPanel && (
          <div
            onClick={() => setCollapsedPanel(null)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 40,
              background: 'transparent',
            }}
          >
            <div
              onClick={(event) => event.stopPropagation()}
              style={{
                position: 'absolute',
                top: 76,
                left: 106,
                width: 318,
                maxWidth: 'calc(100vw - 114px)',
                maxHeight: 'calc(100vh - 104px)',
                borderRadius: 16,
                border: '1px solid var(--border)',
                background: colorTreatment === 'flat' ? 'var(--surface)' : 'linear-gradient(180deg, var(--surface) 0%, var(--surface-2) 100%)',
                boxShadow: '0 24px 60px var(--shadow, rgba(0,0,0,0.22))',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 12px',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--surface-2)',
                }}
              >
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-2)',
                    textTransform: 'capitalize',
                  }}
                >
                  {collapsedPanel}
                </div>
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  onClick={() => setCollapsedPanel(null)}
                  className="brumby-hover-control"
                  style={{
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text-2)',
                    borderRadius: 8,
                    padding: '4px 8px',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: 12,
                  display: 'grid',
                  gap: 10,
                }}
              >
                {collapsedPanel === 'sessions' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: 'var(--text)',
                        }}
                      >
                        Sessions
                      </div>
                      <div style={{ flex: 1 }} />
                      <div
                        style={{
                          fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                          fontSize: 10,
                          color: 'var(--text-3)',
                          background: 'var(--surface-3)',
                          border: '1px solid var(--border)',
                          borderRadius: 6,
                          padding: '3px 8px',
                        }}
                      >
                        {filteredSessions.length}
                      </div>
                    </div>
                    <div
                      data-session-popover
                      style={{
                        maxHeight: 'min(72vh, 720px)',
                        overflowY: 'auto',
                        borderRadius: 12,
                        border: '1px solid var(--border)',
                        background: 'var(--surface)',
                      }}
                    >
                      {sortMode === 'project' &&
                        groups.map(({ projectDir, projectName, sessions: groupSessions }) => (
                          <ProjectGroup
                            key={projectDir}
                            name={projectName}
                            projectKey={projectDir}
                            sessions={groupSessions}
                            selectedId={selectedId}
                            selectedProject={selectedProject}
                            hydrated={hydrated}
                            childrenByParentId={childrenByParentId}
                            onSelect={onSelect}
                            onSelectProject={onSelectProject}
                            onRename={onRename}
                            onTag={onTag}
                          />
                        ))}
                      {sortMode === 'time' && (
                        <SessionBatches items={timeEntries} sessionKey={timeEntryKey} revealKey={scrollToSessionRequest?.sessionKey}>
                          {(entry) => {
                            if (entry.type === 'header') {
                              const isProjectSelected = sameProjectPath(selectedProject, entry.projectDir)
                              return (
                                <div
                                  key={entry.key}
                                  onClick={() => onSelectProject(entry.projectDir, entry.projectName, entry.projectSessions)}
                                  className={`brumby-project-header ${isProjectSelected ? 'brumby-selected' : ''}`}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 7,
                                    padding: '8px 12px 8px 14px',
                                    userSelect: 'none',
                                    borderBottom: '1px solid var(--border)',
                                  }}
                                >
                                  <span
                                    className="brumby-project-name"
                                    style={{
                                      fontSize: 12,
                                      fontWeight: 600,
                                      letterSpacing: '0.01em',
                                      flex: 1,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {entry.projectName}
                                  </span>
                                  <span
                                    style={{
                                      fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                      fontSize: 11,
                                      color: isProjectSelected ? 'var(--violet)' : 'var(--text-3)',
                                      background: isProjectSelected ? 'rgba(139,128,240,0.12)' : 'var(--surface-3)',
                                      border: `1px solid ${isProjectSelected ? 'var(--border-2)' : 'var(--border)'}`,
                                      borderRadius: 3,
                                      padding: '1px 6px',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {entry.count}
                                  </span>
                                </div>
                              )
                            }
                            return (
                              <SessionRow
                                key={entry.key}
                                session={entry.session}
                                selected={sessionTabKey(entry.session) === selectedId}
                                hydrated={hydrated}
                                onSelect={onSelect}
                                onRename={onRename}
                                onTag={onTag}
                              />
                            )
                          }}
                        </SessionBatches>
                      )}
                    </div>
                  </>
                )}

                {collapsedPanel === 'provider' && (
                  <>
                    <div style={{ display: 'grid', gap: 6 }}>
                      <NativeSelect
                        ref={providerSelectRef}
                        aria-label="Provider"
                        value={provider === 'all' ? 'all' : providerInstanceId}
                        onChange={(event) => {
                          if (event.target.value === 'all') return onChangeProvider('all')
                          const instance = providerInstances.find((candidate) => candidate.id === event.target.value)
                          if (instance) onChangeProvider(instance.provider, instance.id)
                        }}
                        disabled={switchingProvider}
                        className={cn(providerSelectClassName, switchingProvider ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}
                      >
                        {providerInstances.map((instance) => (
                          <NativeSelectOption key={instance.id} value={instance.id}>
                            {instance.displayName}
                          </NativeSelectOption>
                        ))}
                        <NativeSelectOption value="all">All providers</NativeSelectOption>
                      </NativeSelect>
                    </div>
                    <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
                      Choose the provider to scope the session list. This panel behaves like the shadcn sidebar pop-out pattern.
                    </div>
                  </>
                )}

                {collapsedPanel === 'search' && (
                  <>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Input
                        ref={searchInputRef}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        placeholder="Search title, tags, path, prompt…"
                        className="brumby-hover-control"
                        style={{
                          flex: 1,
                          height: 34,
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          background: 'var(--surface-2)',
                          color: 'var(--text)',
                          padding: '0 10px',
                          fontSize: 12,
                          outline: 'none',
                        }}
                      />
                      {(searchText || activeTag) && (
                        <Button
                          onClick={() => {
                            setSearchText('')
                            setActiveTag(null)
                          }}
                          variant="outline"
                          size="sm"
                          className="brumby-hover-control"
                          style={{
                            height: 34,
                            padding: '0 10px',
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            background: 'var(--surface-2)',
                            color: 'var(--text-3)',
                            fontSize: 12,
                            cursor: 'pointer',
                          }}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                    <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
                      Search the current provider and scope. Popular tags stay available in the filter panel.
                    </div>
                  </>
                )}

                {collapsedPanel === 'project' && (
                  <>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button
                        onClick={() => setSortMode('project')}
                        variant="outline"
                        size="sm"
                        className={sortMode === 'project' ? 'brumby-control-btn brumby-hover-control brumby-active' : 'brumby-control-btn brumby-hover-control'}
                        style={{
                          flex: 1,
                          height: 32,
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      >
                        By project
                      </Button>
                      <Button
                        onClick={() => setSortMode('time')}
                        variant="outline"
                        size="sm"
                        className={sortMode === 'time' ? 'brumby-control-btn brumby-hover-control brumby-active' : 'brumby-control-btn brumby-hover-control'}
                        style={{
                          flex: 1,
                          height: 32,
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      >
                        By time
                      </Button>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button
                        onClick={() => onChangeScope('all')}
                        variant="outline"
                        size="sm"
                        className={scopeMode === 'all' ? 'brumby-control-btn brumby-hover-control brumby-active' : 'brumby-control-btn brumby-hover-control'}
                        style={{
                          flex: 1,
                          height: 32,
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      >
                        All projects
                      </Button>
                      <Button
                        onClick={() => canScopeToProject && onChangeScope('project')}
                        disabled={!canScopeToProject}
                        title={canScopeToProject ? 'Show only sessions for the current project' : 'Select a session or project first'}
                        variant="outline"
                        size="sm"
                        className={
                          scopeMode === 'project' ? 'brumby-control-btn brumby-hover-control brumby-active' : 'brumby-control-btn brumby-hover-control'
                        }
                        style={{
                          flex: 1,
                          height: 32,
                          borderRadius: 8,
                          fontSize: 12,
                          opacity: canScopeToProject ? 1 : 0.45,
                        }}
                      >
                        This project
                      </Button>
                    </div>
                    {scopeMode === 'project' && scopeProjectName && (
                      <Label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                          fontSize: 11,
                          color: 'var(--text-3)',
                          cursor: 'pointer',
                        }}
                      >
                        <Checkbox
                          checked={includeWorktrees}
                          onCheckedChange={(checked) => onToggleWorktrees(checked === true)}
                          style={{
                            borderColor: 'var(--border)',
                            background: includeWorktrees ? 'var(--violet)' : 'var(--surface-2)',
                            color: includeWorktrees ? 'var(--bg)' : 'var(--text)',
                          }}
                        />
                        worktrees
                      </Label>
                    )}
                  </>
                )}

                {collapsedPanel === 'filters' && (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      {popularTags.length > 0 ? (
                        popularTags.map(([tag, count]) => {
                          const selected = activeTag?.toLowerCase() === tag.toLowerCase()
                          return (
                            <Button
                              key={tag}
                              onClick={() => setActiveTag((prev) => (prev?.toLowerCase() === tag.toLowerCase() ? null : tag))}
                              variant="outline"
                              size="sm"
                              className="brumby-hover-control"
                              style={{
                                height: 26,
                                padding: '0 8px',
                                borderRadius: 999,
                                border: `1px solid ${selected ? 'var(--border-2)' : 'var(--border)'}`,
                                background: selected ? 'rgba(139,128,240,0.12)' : 'var(--surface-2)',
                                color: selected ? 'var(--violet)' : 'var(--text-3)',
                                fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                fontSize: 10,
                                letterSpacing: '0.04em',
                                cursor: 'pointer',
                              }}
                              title={`${count} session${count === 1 ? '' : 's'}`}
                            >
                              #{tag} · {count}
                            </Button>
                          )
                        })
                      ) : (
                        <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)' }}>No tags available.</div>
                      )}
                    </div>
                    <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
                      Filter by the most common tags in the current session set.
                    </div>
                  </>
                )}

                {collapsedPanel === 'overview' && (
                  <>
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        border: '1px solid var(--border)',
                        background: 'var(--surface-2)',
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{summaryText}</div>
                      <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
                        {provider === 'all' ? 'All providers' : providerLabel(provider)} · {sortMode === 'time' ? 'sorted by time' : 'grouped by project'}
                        {scopeMode === 'project' && scopeProjectName ? ` · ${scopeProjectName}` : ''}
                      </div>
                    </div>
                    <Button
                      onClick={() => setOpen(true)}
                      variant="outline"
                      size="sm"
                      className="brumby-hover-control"
                      style={{
                        height: 34,
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: 'var(--surface-2)',
                        color: 'var(--text)',
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 11,
                        letterSpacing: '0.06em',
                        cursor: 'pointer',
                      }}
                    >
                      OPEN FULL SIDEBAR
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  // Sort, scope, scratch/settled and tags live behind one button; the dot marks a narrowing the list does not otherwise show.
  const filtersChanged = (!explorer && scopeMode === 'project') || Boolean(activeTag)
  // The explorer's filters are the TUI's row of quiet menus, with the scope among them.
  const FilterSelect = explorer ? QuietSelect : NativeSelect
  const filterSelectClassName = explorer ? undefined : cn(sidebarFilterSelectClassName, 'min-w-0 flex-1')
  const scopeSelect = (
    <FilterSelect
      aria-label="Session scope"
      value={scopeMode}
      className={explorer ? undefined : sidebarFilterSelectClassName}
      title={canScopeToProject ? undefined : 'Select a session or project to use This project'}
      onChange={(event) => onChangeScope(event.target.value === 'project' ? 'project' : 'all')}
    >
      <NativeSelectOption value="all">All projects</NativeSelectOption>
      <NativeSelectOption value="project" disabled={!canScopeToProject}>
        This project
      </NativeSelectOption>
    </FilterSelect>
  )
  const activityBar = sectionsEnabled ? (
    <SidebarActivityBar
      section={section}
      edge={railEdge}
      showSpaces={Boolean(spacesSlot)}
      onSelect={selectSection}
      badges={{
        open: { count: openRows.length },
        active: { count: activeRows.length, urgent: activeRows.some((session) => liveStates.get(liveStateKey(session)) === 'needs-input') },
        coordinator: { count: Object.values(teamAttention ?? EMPTY_TEAM_ATTENTION).reduce((count, team) => count + team.waiting, 0), urgent: true },
      }}
    />
  ) : null
  const renderSessionRow = (session: Session) =>
    explorer ? (
      <SessionRowGroup
        key={sessionTabKey(session)}
        session={session}
        selected={sessionTabKey(session) === selectedId}
        selectedId={selectedId}
        hydrated={hydrated}
        knownChildren={childrenByParentId.get(sessionIdentityKey(session)) ?? EMPTY_SESSIONS}
        onSelect={onSelect}
        onRename={onRename}
        onTag={onTag}
      />
    ) : (
      <SessionRow
        key={sessionTabKey(session)}
        session={session}
        selected={sessionTabKey(session) === selectedId}
        hydrated={hydrated}
        onSelect={onSelect}
        onRename={onRename}
        onTag={onTag}
      />
    )

  return (
    <TeamAttentionContext.Provider value={teamAttention ?? EMPTY_TEAM_ATTENTION}>
      <ShowProviderContext.Provider value={mixedProviders}>
        <div
          ref={rootRef}
          data-activity-sidebar={activitySidebar || undefined}
          style={{
            width: '100%',
            minWidth: 0,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            background: 'var(--surface)',
            overflow: 'hidden',
            flexShrink: 0,
            position: 'relative',
          }}
        >
          <SidebarRail
            className="w-1.5"
            onMouseDown={(e) => {
              e.preventDefault()
              startResize(e.clientX)
            }}
            onDoubleClick={resetWidth}
            title="Drag to resize · double-click to reset"
            style={{
              background: resizing ? (colorTreatment === 'flat' ? 'color-mix(in srgb, var(--violet) 30%, transparent)' : 'var(--violet-glow)') : 'transparent',
            }}
          />
          <SidebarHeader>
            {activitySidebar ? (
              <div className="brumby-activity-search">
                <Search size={15} />
                <input
                  ref={searchInputRef}
                  aria-label="Search sessions"
                  placeholder="Search"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                />
                {(searchText || activeTag) && (
                  <button
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchText('')
                      setActiveTag(null)
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
                <button title="Sidebar tools" aria-label="Sidebar tools" onClick={() => setShowSidebarTools(true)}>
                  <img src="/icon.png" alt="" width={16} height={16} />
                </button>
                {onNewSession && (
                  <button disabled={creatingSession} title="New session" aria-label="Start a new agent session" onClick={onNewSession}>
                    <SquarePen size={16} />
                  </button>
                )}
              </div>
            ) : (
              <>
                <div
                  className="grid gap-2 border-b border-[var(--border)] px-3 py-2"
                  style={{
                    background: colorTreatment === 'flat' ? 'var(--surface)' : 'linear-gradient(160deg, rgba(139,128,240,0.07) 0%, transparent 60%)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <div className="mr-auto flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                      <img src="/icon.png" alt="" width={16} height={16} className="rounded-sm" />
                      <span>Brumby</span>
                    </div>
                    <button
                      type="button"
                      className="brumby-compact-sidebar-tools"
                      style={viewStyle.activitySidebar ? { display: 'block' } : undefined}
                      aria-label="Sidebar tools"
                      title="Sidebar tools"
                      aria-expanded={showSidebarTools}
                      onClick={() => setShowSidebarTools((open) => !open)}
                    >
                      ···
                    </button>
                    <ThemeToggle />
                    <SidebarTrigger
                      title="Collapse sidebar"
                      className="size-7 shrink-0 rounded-md border-transparent bg-transparent px-0 text-[var(--text-3)] shadow-none hover:bg-[var(--surface-3)]"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {(onNewSession || onNewScratchSession) && (
                      <div role="group" aria-label="Create session" className="flex items-center gap-1">
                        {onNewSession && (
                          <Button
                            onClick={onNewSession}
                            disabled={creatingSession}
                            variant="outline"
                            size="sm"
                            aria-label="Start a new agent session"
                            className="brumby-hover-control shadow-none"
                            style={sidebarHeaderPrimaryActionStyle}
                          >
                            <span aria-hidden="true">{creatingSession ? '…' : '+'}</span>
                            New
                          </Button>
                        )}
                        {onNewScratchSession && (
                          <Button
                            onClick={onNewScratchSession}
                            disabled={creatingSession}
                            variant="outline"
                            size="sm"
                            title="New scratch chat — not tied to a repository"
                            aria-label="Start a scratch chat, not tied to a repository"
                            className="brumby-hover-control shadow-none"
                            style={sidebarHeaderPrimaryActionStyle}
                          >
                            Scratch
                          </Button>
                        )}
                      </div>
                    )}
                    <div role="group" aria-label="Sidebar shortcuts" className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-0">
                      {pluginDashboards.map((dashboard) => {
                        const label = dashboard.launcherLabel ?? `Open ${dashboard.title}`
                        return (
                          <Button
                            key={dashboard.id}
                            onClick={() => dispatchPluginCommand(dashboard.command)}
                            variant="outline"
                            size="sm"
                            aria-label={label}
                            title={label}
                            className="brumby-hover-control shadow-none"
                            style={sidebarHeaderIconActionStyle({ active: selectedDashboard === dashboard.id, accent: 'cyan' })}
                          >
                            <DashboardIcon icon={dashboard.icon} glyph={dashboard.glyph} size={15} />
                          </Button>
                        )
                      })}
                      <Button
                        onClick={onOpenCommandPalette}
                        variant="outline"
                        size="sm"
                        aria-label="Open command palette"
                        title="Open command palette"
                        className="brumby-hover-control shadow-none"
                        style={sidebarHeaderIconActionStyle()}
                      >
                        <Command size={15} strokeWidth={2.2} />
                      </Button>
                      <Button
                        onClick={onOpenGit}
                        disabled={!canOpenGit}
                        variant="outline"
                        size="sm"
                        aria-label={canOpenGit ? 'Open git status' : 'Select a session or project to open git status'}
                        title={canOpenGit ? 'Open git status' : 'Select a session or project to open git status'}
                        className="brumby-hover-control shadow-none"
                        style={sidebarHeaderIconActionStyle({ disabled: !canOpenGit })}
                      >
                        <GitBranch size={15} strokeWidth={2.2} />
                      </Button>
                    </div>
                  </div>
                </div>
                {railEdge === 'top' && activityBar}
                {!collapsed && sidebarTab === 'coordinator' && <CoordinatorFilters rail={coordinatorRail} />}
                {!fixedSection && sidebarTab === 'sessions' && (
                  <div
                    role="group"
                    aria-label="Session filters"
                    className={cn('grid gap-1.5 px-3', explorer ? 'border-b border-[var(--border)] py-1' : 'py-2')}
                  >
                    {searchEnabled && (
                      <div className="relative">
                        <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)]" />
                        <Input
                          ref={searchInputRef}
                          aria-label="Search sessions"
                          value={searchText}
                          onChange={(event) => setSearchText(event.target.value)}
                          placeholder="Search sessions…"
                          className="brumby-hover-control h-8 border-[var(--border)] bg-[var(--surface-2)] pr-8 pl-8 text-xs text-[var(--text)] shadow-none"
                        />
                        {(searchText || activeTag) && (
                          <Button
                            onClick={() => {
                              setSearchText('')
                              setActiveTag(null)
                              searchInputRef.current?.focus()
                            }}
                            variant="ghost"
                            size="icon"
                            aria-label="Clear session search and tag"
                            title="Clear session search and tag"
                            className="absolute top-1/2 right-1 size-6 -translate-y-1/2 text-[var(--text-3)]"
                          >
                            <X size={14} />
                          </Button>
                        )}
                      </div>
                    )}
                    <div className="flex min-w-0 items-center gap-1.5">
                      <FilterSelect
                        ref={providerSelectRef}
                        aria-label="Provider"
                        value={provider === 'all' ? 'all' : providerInstanceId}
                        onChange={(event) => {
                          if (event.target.value === 'all') return onChangeProvider('all')
                          const instance = providerInstances.find((candidate) => candidate.id === event.target.value)
                          if (instance) onChangeProvider(instance.provider, instance.id)
                        }}
                        disabled={switchingProvider}
                        className={filterSelectClassName}
                      >
                        {providerInstances.map((instance) => (
                          <NativeSelectOption key={instance.id} value={instance.id}>
                            {instance.displayName}
                          </NativeSelectOption>
                        ))}
                        <NativeSelectOption value="all">All providers</NativeSelectOption>
                      </FilterSelect>
                      {explorer && scopeSelect}
                      {sidebarTab === 'sessions' && (
                        <FilterSelect
                          aria-label="Show sessions"
                          value={activity ?? 'all'}
                          className={filterSelectClassName}
                          onChange={(event) => setActivity(event.target.value === 'all' ? null : (event.target.value as SidebarActivity))}
                        >
                          {SIDEBAR_ACTIVITY_OPTIONS.map(([value, label]) => (
                            <NativeSelectOption key={value} value={value}>
                              {label}
                            </NativeSelectOption>
                          ))}
                        </FilterSelect>
                      )}
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label="More filters"
                            title={explorer ? 'Scratch, settled and tags' : 'Sort, scope, scratch, settled and tags'}
                            className={cn('brumby-hover-control relative shrink-0 shadow-none', explorer && 'ml-auto')}
                            style={sidebarHeaderIconActionStyle({ active: filtersChanged })}
                          >
                            <SlidersHorizontal size={14} strokeWidth={2.2} />
                            {filtersChanged && <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-[var(--violet)]" />}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="grid w-64 gap-2 border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)]">
                          {!explorer && (
                            <div className="grid gap-1.5">
                              <NativeSelect
                                aria-label="Sort sessions"
                                value={sortMode}
                                className={sidebarFilterSelectClassName}
                                onChange={(event) => setSortMode(event.target.value === 'project' ? 'project' : 'time')}
                              >
                                <NativeSelectOption value="project">By project</NativeSelectOption>
                                <NativeSelectOption value="time">By time</NativeSelectOption>
                              </NativeSelect>
                              {scopeSelect}
                            </div>
                          )}
                          {scopeMode === 'project' && scopeProjectName && (
                            <div className="flex min-w-0 items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                              <span className="truncate" title={scopeProjectName}>
                                {scopeProjectName}
                              </span>
                              <Label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px]">
                                <Checkbox
                                  checked={includeWorktrees}
                                  onCheckedChange={(checked) => onToggleWorktrees(checked === true)}
                                  style={{
                                    borderColor: 'var(--border)',
                                    background: includeWorktrees ? 'var(--violet)' : 'var(--surface-2)',
                                    color: includeWorktrees ? 'var(--bg)' : 'var(--text)',
                                  }}
                                />
                                Worktrees
                              </Label>
                            </div>
                          )}
                          {sidebarTab === 'sessions' && (
                            <SidebarSessionFilters
                              hideScratch={hideScratch}
                              onHideScratch={setHideScratch}
                              showSettled={showSettled}
                              onShowSettled={setShowSettled}
                              hiddenScratch={hiddenScratch}
                              hiddenSettled={hiddenSettled}
                              compact={compactRows || explorer}
                              onCompact={explorer ? undefined : setCompactRows}
                            />
                          )}
                          {popularTags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {popularTags.map(([tag, count]) => {
                                const selected = activeTag?.toLowerCase() === tag.toLowerCase()
                                return (
                                  <Button
                                    key={tag}
                                    onClick={() => setActiveTag((prev) => (prev?.toLowerCase() === tag.toLowerCase() ? null : tag))}
                                    variant="outline"
                                    size="sm"
                                    aria-pressed={selected}
                                    className="brumby-hover-control h-5 max-w-full min-w-0 rounded-full border-[var(--border)] bg-[var(--surface-2)] px-2 text-[10px] text-[var(--text-2)] shadow-none aria-pressed:bg-[var(--surface-3)] aria-pressed:text-[var(--violet)]"
                                    title={`#${tag} · ${count} session${count === 1 ? '' : 's'}`}
                                  >
                                    <span className="truncate">
                                      #{tag} · {count}
                                    </span>
                                  </Button>
                                )
                              })}
                            </div>
                          )}
                        </PopoverContent>
                      </Popover>
                    </div>
                  </div>
                )}
              </>
            )}
          </SidebarHeader>
          {!collapsed && (
            <SidebarContent className="mr-1.5 scroll-pt-10 overflow-x-hidden">
              <SidebarRowsContext.Provider value={sidebarRows}>
                {activitySidebar ? (
                  <ActivitySidebar
                    key={String(viewStyle.recentExpanded) + String(viewStyle.settledExpanded)}
                    recentExpanded={!!viewStyle.recentExpanded}
                    settledExpanded={viewStyle.settledExpanded ?? true}
                    entries={filteredSessions}
                    selectedId={selectedId}
                    revealKey={scrollToSessionRequest?.sessionKey}
                    searching={!!searchText.trim() || !!activeTag}
                    loading={loading}
                    error={error}
                    renderRow={renderSessionRow}
                  />
                ) : (
                  <>
                    {(!sectionsEnabled || section === 'spaces') && spacesSlot && <div className="brumby-sidebar-spaces contents">{spacesSlot}</div>}
                    {!sectionsEnabled && (
                      <div
                        role="tablist"
                        aria-label="Sidebar"
                        className="sticky top-0 z-10 flex gap-1 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-1.5"
                      >
                        {(['sessions', 'coordinator'] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={sidebarTab === tab}
                            data-testid={`sidebar-tab-${tab}`}
                            onClick={() => setSidebarTab(tab)}
                            style={{
                              flex: 1,
                              padding: '3px 8px',
                              fontSize: 12,
                              borderRadius: 6,
                              cursor: 'pointer',
                              border: '1px solid transparent',
                              background: sidebarTab === tab ? 'var(--surface-3)' : 'transparent',
                              color: sidebarTab === tab ? 'var(--text)' : 'var(--text-3)',
                            }}
                          >
                            {tab === 'sessions' ? 'Sessions' : 'Coordinator'}
                          </button>
                        ))}
                      </div>
                    )}
                    {sidebarTab === 'coordinator' ? (
                      <SidebarCoordinatorRuns
                        explorer={explorer}
                        entries={coordinatorRail.entries}
                        error={coordinatorRail.error}
                        loading={coordinatorRail.loading}
                        query={coordinatorRail.query}
                        filter={coordinatorRail.filter}
                        toggleFold={coordinatorRail.toggleFold}
                        selectedId={selectedId}
                        onOpenRun={onOpenCoordinator}
                        onOpenSession={onSelect}
                      />
                    ) : fixedSection ? (
                      section !== 'spaces' && (
                        <section aria-label={section === 'active' ? 'Needs you · running' : 'Open sessions'}>
                          <h2 className="border-b border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-2)]">
                            {section === 'active' ? 'Needs you · running' : 'Open sessions'}
                          </h2>
                          {sectionRows.length ? (
                            <SessionBatches items={sectionRows} sessionKey={sessionTabKey} revealKey={scrollToSessionRequest?.sessionKey}>
                              {renderSessionRow}
                            </SessionBatches>
                          ) : (
                            <p className="px-3 py-4 text-xs text-[var(--text-3)]">
                              {section === 'active' ? 'No sessions need input or are running.' : 'No open sessions.'}
                            </p>
                          )}
                        </section>
                      )
                    ) : (
                      <>
                        {explorer && !sectionsEnabled && openRows.length > 0 && (
                          <section aria-label="Open sessions" className="border-b border-[var(--border)]">
                            <h2 className="px-3 py-1.5 text-xs font-medium text-[var(--text-2)]">Open sessions</h2>
                            <SessionBatches items={openRows} sessionKey={sessionTabKey} revealKey={scrollToSessionRequest?.sessionKey}>
                              {renderSessionRow}
                            </SessionBatches>
                          </section>
                        )}
                        {error && (
                          <div
                            style={{
                              padding: '12px 18px',
                              fontSize: 12,
                              color: 'var(--red)',
                              borderBottom: '1px solid var(--border)',
                              fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                            }}
                          >
                            {error}
                          </div>
                        )}

                        {!loading &&
                          !error &&
                          liftedGroups.map((group) => (
                            <ProjectGroup
                              key={`lifted:${group.key}`}
                              name={group.label}
                              projectKey={`lifted:${group.key}`}
                              sessions={group.sessions}
                              selectedId={selectedId}
                              selectedProject={selectedProject}
                              hydrated={hydrated}
                              scrollToSessionKey={scrollToSessionRequest?.sessionKey ?? null}
                              childrenByParentId={childrenByParentId}
                              onSelect={onSelect}
                              onRename={onRename}
                              onTag={onTag}
                              explorer={explorer}
                              tone={group.key === 'needs-you' ? 'var(--amber)' : group.key === 'running' ? 'var(--cyan)' : 'var(--violet)'}
                            />
                          ))}
                        {!loading &&
                          !error &&
                          sortMode === 'project' &&
                          groups.map(({ projectDir, projectName, sessions: groupSessions }) => (
                            <ProjectGroup
                              key={projectDir}
                              name={projectName}
                              projectKey={projectDir}
                              sessions={groupSessions}
                              selectedId={selectedId}
                              selectedProject={selectedProject}
                              hydrated={hydrated}
                              scrollToSessionKey={scrollToSessionRequest?.sessionKey ?? null}
                              childrenByParentId={childrenByParentId}
                              onSelect={onSelect}
                              onSelectProject={projectDir === 'coordinator-runs' ? undefined : onSelectProject}
                              onRename={onRename}
                              onTag={onTag}
                              defaultCollapsed={projectDir === 'coordinator-runs'}
                              explorer={explorer}
                              dateGroups
                            />
                          ))}
                        {!loading && !error && sortMode === 'time' && (
                          <SessionBatches items={timeEntries} sessionKey={timeEntryKey} revealKey={scrollToSessionRequest?.sessionKey}>
                            {(entry) => {
                              if (entry.type === 'header') {
                                const isProjectSelected = sameProjectPath(selectedProject, entry.projectDir)
                                return (
                                  <div
                                    key={entry.key}
                                    onClick={() => onSelectProject(entry.projectDir, entry.projectName, entry.projectSessions)}
                                    className={`brumby-project-header ${isProjectSelected ? 'brumby-selected' : ''}`}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 7,
                                      padding: '6px 12px 6px 14px',
                                      userSelect: 'none',
                                      borderBottom: '1px solid var(--border)',
                                    }}
                                  >
                                    <span
                                      className="brumby-project-name"
                                      style={{
                                        fontSize: 12,
                                        fontWeight: 600,
                                        letterSpacing: '0.01em',
                                        flex: 1,
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {entry.projectName}
                                    </span>
                                    <span
                                      style={{
                                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                        fontSize: 11,
                                        color: isProjectSelected ? 'var(--violet)' : 'var(--text-3)',
                                        background: isProjectSelected ? 'rgba(139,128,240,0.12)' : 'var(--surface-3)',
                                        border: `1px solid ${isProjectSelected ? 'var(--border-2)' : 'var(--border)'}`,
                                        borderRadius: 3,
                                        padding: '1px 6px',
                                        flexShrink: 0,
                                      }}
                                    >
                                      {entry.count}
                                    </span>
                                  </div>
                                )
                              }
                              return (
                                <SessionRow
                                  key={entry.key}
                                  session={entry.session}
                                  selected={sessionTabKey(entry.session) === selectedId}
                                  hydrated={hydrated}
                                  onSelect={onSelect}
                                  onRename={onRename}
                                  onTag={onTag}
                                />
                              )
                            }}
                          </SessionBatches>
                        )}
                        {!loading && !error && filteredSessions.length === 0 && (
                          <div
                            style={{
                              padding: '18px',
                              fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                              fontSize: 11,
                              color: 'var(--text-3)',
                              lineHeight: 1.6,
                            }}
                          >
                            No sessions match the current search/filter.
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
                {sessionMenu ? (
                  <SessionContextMenu
                    menu={sessionMenu}
                    onClose={() => setSessionMenu(null)}
                    onOpen={onSelect}
                    onRename={(session) => setRenameKey(sessionTabKey(session))}
                  />
                ) : null}
              </SidebarRowsContext.Provider>
            </SidebarContent>
          )}
          {!collapsed && (
            <SidebarFooter>
              {railEdge === 'bottom' && activityBar}
              {activitySidebar
                ? viewStyle.sidebarFooter !== 'hidden' && (
                    <div className="brumby-activity-footer">
                      <button title="Sidebar settings" aria-label="Sidebar settings" onClick={() => setShowSidebarTools(true)}>
                        <Settings size={15} />
                      </button>
                      {viewStyle.sidebarFooter !== 'essential' && (
                        <>
                          <button title="Git status" aria-label="Open git status" disabled={!canOpenGit} onClick={onOpenGit}>
                            <GitBranch size={15} />
                          </button>
                          <button title="Command palette" aria-label="Open command palette" onClick={onOpenCommandPalette}>
                            <Command size={15} />
                          </button>
                          <button
                            title="Coordinator"
                            aria-label="Coordinator"
                            onClick={() => {
                              setShowSidebarTools(true)
                              setSidebarTab('coordinator')
                            }}
                          >
                            <ListTree size={15} />
                          </button>
                        </>
                      )}
                      <SidebarTrigger title="Collapse sidebar" className="ml-auto" />
                    </div>
                  )
                : !fixedSection && (
                    <div
                      style={{
                        padding: '7px 12px',
                        borderTop: '1px solid var(--border)',
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 11,
                        color: 'var(--text-3)',
                        letterSpacing: '0.03em',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: 'var(--green)',
                            flexShrink: 0,
                            animation: 'live-pulse 2.5s ease-in-out infinite',
                            display: 'inline-block',
                          }}
                        />
                        <span>{summaryText}</span>
                      </div>
                    </div>
                  )}
            </SidebarFooter>
          )}
        </div>
      </ShowProviderContext.Provider>
    </TeamAttentionContext.Provider>
  )
}

const SessionList = memo(SessionListInner)
export default SessionList

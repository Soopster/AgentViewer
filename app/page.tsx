'use client'

import { useSpaces } from '@/components/spaces/useSpaces'
import { useWorkspaceNavigation } from '@/components/spaces/useWorkspaceNavigation'
import {
  NEW_SPACE_ID,
  SidebarSpaces,
  SpacesManager,
  WorkspaceBar,
  useLiveSessionStates,
  useSpacesShortcuts,
  workspaceBadges,
  type SpacesManagerRequest,
} from '@/components/spaces/SpacesUi'
import { LEGACY_SESSION_PROVIDER } from '@/lib/extensions/providers/catalog'
import { usePluginDashboards, usePluginDashboardCommands } from '@/components/shell/usePluginDashboards'
import type { PluginDashboardId } from '@/lib/plugins/dashboard'
import type { DashboardTab } from '@/components/brumby-navigation/model'
import { DashboardViews, DashboardView } from '@/components/shell/DashboardViews'
import { ReaderPane, ReaderPaneCollapseButton, CollapsedReaderPane } from '@/components/shell/ReaderPane'
import { PanelPluginSurface } from '@/components/shell/PanelPluginSurface'
import { createWebTaskControls } from '@/components/shell/taskControls'
import { panelSurfaceTitle } from '@/components/right-panel/presentation'
import { RightPanelContent } from '@/components/right-panel/RightPanelContent'
import { useSessionCreation } from '@/components/session-creation/useSessionCreation'
import { sessionCreationTarget } from '@/components/session-creation/target'
import { useBrumbyNavigation } from '@/components/brumby-navigation/useBrumbyNavigation'
import { RUN_DASHBOARD_KEY, materializeSessionList } from '@/components/brumby-navigation/model'
import { useReaderPresentation } from '@/components/shell/useReaderPresentation'
import { useShellShortcuts } from '@/components/shell/useShellShortcuts'
import { useDocumentVisible } from '@/components/shell/useDocumentVisible'
import { useTeamAttention } from '@/components/shell/useTeamAttention'
import { useProviderSelection } from '@/components/provider-selection/useProviderSelection'
import { useSessionTranscript } from '@/components/session-reader/useSessionTranscript'
import { useProjectTranscript } from '@/components/session-reader/useProjectTranscript'
import {
  createSessionMetadataCallbacks,
  createSessionDeleteCallback,
  patchSessionList,
  removeSessionFromList,
  type SessionMetadataPatch,
} from '@/components/session-catalog/actions'
import { sessionIdentityKey, type SessionIdentity } from '@/lib/sessionIdentity'
import { useSessionCatalog } from '@/components/session-catalog/useSessionCatalog'
import { useSessionCatalogQuery } from '@/components/session-catalog/useSessionCatalogQuery'
import { ApplicationPluginHost } from '@/components/shell/ApplicationPluginHost'
import type { PluginSessionRef } from '@/lib/plugins/bookmarks'

import { useState, useEffect, useRef, useCallback, useMemo, startTransition, ViewTransition } from 'react'
import type { PluginSessionTabs } from '@/lib/plugins/sessionTabs'
import { WebTopBar } from '@/components/shell/WebTopBar'
import { sessionSelectionKey } from '@/components/session-catalog/selectionKey'
import dynamic from 'next/dynamic'
import SessionList from '@/components/SessionList'
import MessageView from '@/components/MessageView'
import { CodeThemeProvider } from '@/components/CodeThemeContext'
import { Sidebar, SidebarProvider } from '@/components/ui/sidebar'
import { pathBasename } from '@/lib/projectPaths'
import { startClientPerf } from '@/lib/clientPerf'
import type { ProviderSelection, Session } from '@/lib/types'
import { useRightPanel } from '@/components/useRightPanel'
import { panelSurfaceAvailability, RIGHT_PANEL_SURFACE_KINDS, type RightPanelSurfaceKind } from '@/lib/rightPanel'
import { WEB_VIEW_PANELS_EVENT, type WebViewPanelsDetail } from '@/components/message-view/webViewStyle'
import { getPluginCommand, getPluginSurface, isPluginPanelSurfaceId, isPluginSurfaceId, type PluginSurfaceId } from '@/lib/plugins/catalog'
import { dispatchPluginCommand, subscribePluginCommands } from '@/lib/plugins/commandBus'
import type { WebPluginServices } from '@/components/shell/pluginTypes'
import { isPluginEnabled } from '@/lib/plugins/enablement'
import { WebStartupProvider } from '@/components/shell/WebStartupProvider'
import { usePluginSettingsSync } from '@/components/shell/usePluginSettingsSync'

import { PaletteActionsPublisher, type PaletteActionsInput } from '@/components/command-palette/paletteActions'
import { onDemandDialog } from '@/components/shell/onDemandDialog'
const CommandPalette = onDemandDialog(() => import('@/components/CommandPalette'))
const WorkspaceOverview = dynamic(() => import('@/components/spaces/WorkspaceOverview').then((module) => module.WorkspaceOverview), { ssr: false })
const PluginSurfaceHost = dynamic(() => import('@/components/shell/PluginSurfaceHost'), { ssr: false })
const PluginManager = onDemandDialog(() => import('@/components/shell/PluginManager'))
const PluginWidgetHost = dynamic(() => import('@/components/shell/PluginWidgetHost').then((module) => module.PluginWidgetHost), { ssr: false })
const RightPanel = dynamic(() => import('@/components/RightPanel'), { ssr: false })

type SessionScopeMode = 'all' | 'project'
type ComposerInsertRequest = {
  requestId: number
  text: string
}

export default function Home() {
  return (
    <WebStartupProvider>
      <Brumby />
    </WebStartupProvider>
  )
}

function Brumby() {
  const {
    sessions,
    loading: catalogLoading,
    error: catalogError,
    load: loadCatalog,
    cancel: cancelCatalog,
    update: updateCatalog,
    refresh: fetchSessions,
  } = useSessionCatalog()
  const {
    provider,
    providerInstanceId,
    instances: providerInstances,
    ready: providerReady,
    switching: switchingProvider,
    error: providerError,
    adopt: adoptProvider,
    select: selectProvider,
    currentTarget: currentProviderTarget,
  } = useProviderSelection()
  const loadingSessions = !providerReady || catalogLoading
  const { creating: creatingNewSession, error: sessionsError, clearError: clearCreationError, create: createSession } = useSessionCreation()
  const [sessionScope, setSessionScope] = useState<SessionScopeMode>('all')
  const {
    selectedSession,
    openTabSessions,
    selectedTabKey,
    selectedProject,
    targetMessage,
    dashboardTab,
    sessionListScrollRequest,
    empty: navigationEmpty,
    openSession: navigateSession,
    openProject: navigateProject,
    openDashboard: navigateDashboard,
    setDashboardTab,
    scrollToSession: scrollSessionListToSession,
    closeTab: closeNavigationTab,
    clear: clearNavigation,
    updateProjectSessions,
    patch: patchNavigation,
    remove: removeNavigation,
    materialize: materializeNavigation,
    addTab: addNavigationTab,
    pinTab,
    moveTab,
    pinnedTabKeys,
    isActiveTab,
    isCurrentSession,
    isDashboardContext,
    isEmpty: navigationIsEmpty,
    currentProjectDir,
    currentSession,
    captureIntent,
    invalidateIntent,
    restore: restoreNavigation,
    navigationState,
  } = useBrumbyNavigation({ sessions, provider, scope: sessionScope })
  const [includeWorktrees, setIncludeWorktrees] = useState(true)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  // A repository-pinned plugin surface (Git) open as an overlay on the active project.
  const [repositoryOverlay, setRepositoryOverlay] = useState<{
    surface: PluginSurfaceId
    cwd: string
    launch?: import('../lib/plugins/runLaunch').PluginRunLaunchService
  } | null>(null)
  const [dashboardRun, setDashboardRun] = useState<string | null>(null)
  const [composerInsertRequest, setComposerInsertRequest] = useState<ComposerInsertRequest | null>(null)
  const composerInsertRequestRef = useRef(0)
  const [pluginManagerOpen, setPluginManagerOpen] = useState(false)
  usePluginSettingsSync()
  const rightPanel = useRightPanel()
  const { openSurface: openPanelSurface, collapse: collapsePanel } = rightPanel
  useEffect(() => {
    const enter = (event: Event) => {
      const kind = (event as CustomEvent<WebViewPanelsDetail>).detail.sidePanel
      if (kind === 'closed') collapsePanel()
      else if (kind && (RIGHT_PANEL_SURFACE_KINDS as readonly string[]).includes(kind)) openPanelSurface(kind as RightPanelSurfaceKind)
    }
    window.addEventListener(WEB_VIEW_PANELS_EVENT, enter)
    return () => window.removeEventListener(WEB_VIEW_PANELS_EVENT, enter)
  }, [openPanelSurface, collapsePanel])
  const documentVisible = useDocumentVisible()
  // Spaces and workspaces, shared with the terminal app: each workspace keeps its own tabs and selection.
  const spaces = useSpaces(documentVisible)
  const revealInOtherWorkspace = useWorkspaceNavigation({
    spaces,
    navigation: navigationState,
    restore: restoreNavigation,
    scope: sessionScope,
    setScope: setSessionScope,
  })
  const [spacesManager, setSpacesManager] = useState<SpacesManagerRequest | null>(null)
  const openSpacesManager = useCallback((request: SpacesManagerRequest) => setSpacesManager(request), [])
  useSpacesShortcuts(spaces, openSpacesManager)
  const liveSessionStates = useLiveSessionStates(documentVisible)
  const workspaceBadgeMarks = useMemo(
    () => workspaceBadges(spaces.spaces, spaces.activeWorkspace?.id ?? null, openTabSessions, liveSessionStates),
    [spaces.spaces, spaces.activeWorkspace?.id, openTabSessions, liveSessionStates],
  )
  const spaceProjectDirs = useMemo(() => [...new Set(sessions.map((session) => session.cwd).filter((cwd): cwd is string => !!cwd))].sort(), [sessions])
  const spacesCommands = useMemo(
    () => ({
      openOverview: () => setSpacesManager({ overview: true }),
      openManager: () => setSpacesManager({}),
      newSpace: () => setSpacesManager({ initialId: NEW_SPACE_ID }),
      newWorkspace: () => {
        if (spaces.activeSpace) void spaces.addWorkspace(spaces.activeSpace.id).catch(() => {})
      },
      stepWorkspace: (delta: -1 | 1) => {
        const space = spaces.activeSpace
        if (!space || space.workspaces.length < 2) return
        const at = space.workspaces.findIndex((workspace) => workspace.id === spaces.activeWorkspace?.id)
        spaces.activate(space.id, space.workspaces[(at + delta + space.workspaces.length) % space.workspaces.length]!.id)
      },
    }),
    [spaces],
  )
  const {
    messages: sessionMessages,
    loading: loadingSessionMessages,
    earlierHistory,
    error: transcriptError,
    retry: retryTranscript,
    externalWriter: codexExternalWriter,
    todos: openCodeTodosForView,
    plan: codexPlanForView,
    load: loadSessionTranscript,
    clear: clearSessionTranscript,
  } = useSessionTranscript({ session: selectedProject ? null : selectedSession, visible: documentVisible })
  const {
    messages: projectMessages,
    loading: loadingProjectMessages,
    load: loadProjectTranscript,
    clear: clearProjectTranscript,
  } = useProjectTranscript({
    dir: selectedProject?.dir ?? null,
    provider,
    providerInstanceId,
    includeWorktrees,
    visible: documentVisible,
    onSessions: updateProjectSessions,
  })
  const messages = selectedProject ? projectMessages : sessionMessages
  const loadingMessages = selectedProject ? loadingProjectMessages : loadingSessionMessages
  const clearTranscripts = useCallback(() => {
    clearSessionTranscript()
    clearProjectTranscript()
  }, [clearSessionTranscript, clearProjectTranscript])
  // With nothing selected, the active space is the project.
  const activeProjectDir = selectedProject?.dir ?? selectedSession?.cwd ?? spaces.activeSpace?.cwd ?? null
  const activeProjectName = selectedProject?.key ?? (pathBasename(activeProjectDir) || null)
  const dashboardSelected = selectedTabKey === RUN_DASHBOARD_KEY && !selectedProject
  const messageAreaKey = dashboardSelected ? RUN_DASHBOARD_KEY : 'reader'
  // Bundle the projectView prop so it only gets a new identity when one of
  // its fields actually changes — otherwise <MessageView /> sees a new object
  // on every parent render.
  const projectViewProp = useMemo(
    () =>
      selectedProject
        ? {
            key: selectedProject.key,
            sessionCount: selectedProject.sessions.length,
            providerMode: (provider === 'all' ? 'all' : 'current') as 'all' | 'current',
          }
        : undefined,
    [provider, selectedProject],
  )
  const canMaximizeMessageView = !dashboardSelected && !selectedProject && !!selectedSession
  const {
    paneCollapsed: messagePaneCollapsed,
    maximized: isMessageViewMaximized,
    fullscreen: messageViewFullscreen,
    togglePane: toggleMessagePane,
    toggleMaximized: toggleMessageViewMaximized,
    enterFullscreen: enterMessageViewFullscreen,
  } = useReaderPresentation(canMaximizeMessageView)

  const openGitPopover = useCallback(() => {
    dispatchPluginCommand('git')
  }, [])
  // Commands whose surface is pinned to a repository open on the active project;
  // session-pinned ones are the message view's.
  useEffect(
    () =>
      subscribePluginCommands((commandId) => {
        const command = getPluginCommand(commandId)
        if (!command || command.placement === 'panel' || !command.renderers.includes('web') || !isPluginSurfaceId(command.opens)) return false
        if (getPluginSurface(command.opens).pin !== 'cwd' || !activeProjectDir || !isPluginEnabled(command.pluginId)) return false
        setRepositoryOverlay({ surface: command.opens, cwd: activeProjectDir })
        return true
      }),
    [activeProjectDir],
  )

  const consumeComposerInsertRequest = useCallback((requestId: number) => {
    setComposerInsertRequest((current) => (current?.requestId === requestId ? null : current))
  }, [])

  const insertFilePathToComposer = useCallback((path: string) => {
    composerInsertRequestRef.current += 1
    setComposerInsertRequest({
      requestId: composerInsertRequestRef.current,
      text: `@${path} `,
    })
  }, [])

  const openRunDashboard = useCallback(() => {
    clearCreationError()
    clearProjectTranscript()
    navigateDashboard('sessions')
  }, [clearCreationError, clearProjectTranscript, navigateDashboard])

  const openCommandPalette = useCallback(() => setCommandPaletteOpen(true), [])
  const openCoordinator = useCallback(
    (runId?: string) => {
      clearCreationError()
      clearProjectTranscript()
      setDashboardRun(runId ?? null)
      navigateDashboard('agents')
    },
    [clearCreationError, clearProjectTranscript, navigateDashboard],
  )

  const pluginDashboards = usePluginDashboards({ includeDisabled: true })
  const openPluginDashboard = useCallback(
    (id: PluginDashboardId) => {
      clearCreationError()
      clearProjectTranscript()
      setDashboardRun(null)
      navigateDashboard(id)
    },
    [clearCreationError, clearProjectTranscript, navigateDashboard],
  )
  usePluginDashboardCommands(openPluginDashboard)

  const catalogProjectDir = sessionScope === 'project' ? activeProjectDir : null
  const catalogIncludesWorktrees = catalogProjectDir ? includeWorktrees : true
  const catalogQuery = useMemo(
    () => ({
      provider,
      providerInstanceId,
      projectDir: catalogProjectDir,
      includeWorktrees: catalogIncludesWorktrees,
    }),
    [provider, providerInstanceId, catalogProjectDir, catalogIncludesWorktrees],
  )
  useSessionCatalogQuery({ query: catalogQuery, enabled: providerReady, visible: documentVisible, load: loadCatalog, cancel: cancelCatalog })

  const insertTextToComposer = useCallback((text: string) => {
    composerInsertRequestRef.current += 1
    setComposerInsertRequest({ requestId: composerInsertRequestRef.current, text })
  }, [])
  // Links a pull request to the selected session, which then settles itself when the PR merges.
  const linkPullRequestToSession = useCallback(
    (pr: { repo: string; number: number; url: string; cwd: string }) => {
      const target = selectedSession
      if (!target) return
      void fetch(`/api/sessions/${encodeURIComponent(target.sessionId)}/inbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'link-pr',
          provider: target.provider,
          providerInstanceId: target.providerInstanceId,
          linkedPr: pr,
        }),
      })
        .then(() => {
          void fetchSessions()
        })
        .catch(() => {})
    },
    [selectedSession, fetchSessions],
  )
  // What a repository-pinned plugin surface (Git, Files, pull requests) is given on the active project.
  const liveSession = selectedSession && !selectedSession.isPending ? selectedSession : null
  const linkedPrNumber = selectedSession?.inbox?.linkedPr?.number
  const repositoryServices = useMemo<WebPluginServices | null>(
    () =>
      activeProjectDir
        ? {
            repository: { cwd: activeProjectDir, sessionId: liveSession?.sessionId ?? null, provider: liveSession?.provider ?? null },
            // A question for the agent always has a composer to go to; a file path only a session's.
            composer: { insertText: insertTextToComposer, ...(!selectedProject && selectedSession ? { insertPath: insertFilePathToComposer } : {}) },
            'session-pull-request': { linkedNumber: linkedPrNumber, ...(selectedSession ? { link: linkPullRequestToSession } : {}) },
          }
        : null,
    [
      activeProjectDir,
      liveSession?.sessionId,
      liveSession?.provider,
      selectedProject,
      selectedSession,
      insertFilePathToComposer,
      insertTextToComposer,
      linkedPrNumber,
      linkPullRequestToSession,
    ],
  )

  // Opt-in client perf monitor (?perf=1 or localStorage 'brumby:perf'=1).
  useEffect(() => startClientPerf(), [])
  const toggleCommandPalette = useCallback(() => setCommandPaletteOpen((previous) => !previous), [])
  useShellShortcuts({
    repositoryAvailable: !!activeProjectDir,
    onToggleRightPanel: rightPanel.toggle,
    onToggleCommandPalette: toggleCommandPalette,
  })
  const teamAttention = useTeamAttention(documentVisible)

  useEffect(() => {
    if (sessionScope === 'project' && !activeProjectDir && !currentProjectDir()) setSessionScope('all')
  }, [activeProjectDir, sessionScope, currentProjectDir])
  useEffect(() => {
    if (navigationEmpty && navigationIsEmpty()) clearTranscripts()
  }, [navigationEmpty, navigationIsEmpty, clearTranscripts])

  const selectSession = useCallback(
    async (session: Session, nextTargetMessageId?: string) => {
      clearCreationError()
      const nextProvider = session.provider ?? LEGACY_SESSION_PROVIDER
      const nextProviderInstanceId = session.providerInstanceId ?? nextProvider
      adoptProvider(nextProvider, nextProviderInstanceId)
      if (nextProvider !== provider || nextProviderInstanceId !== providerInstanceId) {
        setSessionScope('all')
      }
      // One commit: apart, the reader drew the session being left with nothing in
      // it, threw its rows away, and then drew the next one.
      let loaded: Promise<void> | undefined
      startTransition(() => {
        navigateSession(session, nextTargetMessageId)
        clearProjectTranscript()
        loaded = loadSessionTranscript(session, nextTargetMessageId)
      })
      await loaded
    },
    [clearCreationError, adoptProvider, clearProjectTranscript, loadSessionTranscript, provider, providerInstanceId, navigateSession],
  )

  const selectOpenTab = useCallback(
    (session: Session) => {
      scrollSessionListToSession(session)
      void selectSession(session)
    },
    [scrollSessionListToSession, selectSession],
  )

  const selectCommandPaletteSession = useCallback(
    (session: Session, nextTargetMessageId?: string) => {
      scrollSessionListToSession(session)
      void selectSession(session, nextTargetMessageId)
    },
    [scrollSessionListToSession, selectSession],
  )

  // The `session-navigation` service: plugins name a session, the page selects it.
  const openSessionFromPlugin = useCallback(
    (ref: PluginSessionRef, messageUuid?: string) => {
      const session = {
        ...ref.createdSession,
        sessionId: ref.sessionId,
        provider: ref.provider,
        ...(ref.providerInstanceId ? { providerInstanceId: ref.providerInstanceId } : {}),
      } as Session
      const show = () => selectCommandPaletteSession(session, messageUuid)
      if (!revealInOtherWorkspace(session, show)) show()
    },
    [selectCommandPaletteSession, revealInOtherWorkspace],
  )

  const openWorkspaceSession = useCallback(
    (session: Session, workspaceId: string) => {
      const show = () => selectCommandPaletteSession(session)
      if (!revealInOtherWorkspace(session, show, workspaceId)) show()
    },
    [selectCommandPaletteSession, revealInOtherWorkspace],
  )

  const closeTab = useCallback(
    (sessionKey: string) => {
      const { wasActive, adjacent } = closeNavigationTab(sessionKey)
      if (!wasActive) return
      clearCreationError()
      if (adjacent) void selectSession(adjacent)
      else clearTranscripts()
    },
    [closeNavigationTab, clearCreationError, clearTranscripts, selectSession],
  )
  // The tab strip as the Tab manager plugin's `session-tabs` service (the TUI serves the same contract).
  const sessionTabs = useMemo<PluginSessionTabs>(
    () => ({
      sessions: openTabSessions,
      pinned: new Set(pinnedTabKeys),
      selectedKey: selectedTabKey,
      keyOf: sessionSelectionKey,
      togglePin: (session) => {
        pinTab(sessionSelectionKey(session))
        return true
      },
      move: (session, delta) => moveTab(sessionSelectionKey(session), delta),
      close: (session) => closeTab(sessionSelectionKey(session)),
      select: selectOpenTab,
    }),
    [openTabSessions, pinnedTabKeys, selectedTabKey, pinTab, moveTab, closeTab, selectOpenTab],
  )

  const selectProject = useCallback(
    async (projectDir: string, projectName: string, projectSessions: Session[]) => {
      clearCreationError()
      let loading: ReturnType<typeof loadProjectTranscript> | undefined
      startTransition(() => {
        navigateProject({ key: projectName, dir: projectDir, sessions: projectSessions })
        clearSessionTranscript()
        loading = loadProjectTranscript(projectDir)
      })
      const loaded = await loading
      if (loaded) updateProjectSessions(projectDir, loaded)
    },
    [clearCreationError, navigateProject, clearSessionTranscript, loadProjectTranscript, updateProjectSessions],
  )

  const applySessionMetadata = useCallback(
    (target: SessionIdentity, patch: SessionMetadataPatch) => {
      const update = (previous: Session[]) => patchSessionList(previous, target, patch)
      updateCatalog(update, target)
      patchNavigation(target, patch)
    },
    [updateCatalog, patchNavigation],
  )
  const { onRename: handleRename, onTag: handleTag } = useMemo(() => createSessionMetadataCallbacks(applySessionMetadata), [applySessionMetadata])

  // A background materialization updates its copies without stealing focus.
  const handleFork = useCallback(
    (newSessionId: string, sourceSession: Session | null = selectedSession) => {
      if (!sourceSession?.provider) return
      const follow = isCurrentSession(sourceSession)
      if (sourceSession.isPending) {
        const materialized: Session = { ...sourceSession, sessionId: newSessionId, isPending: false, lastModified: Date.now() }
        materializeNavigation(sourceSession, materialized)
        updateCatalog((previous) => materializeSessionList(previous, sourceSession, materialized), sourceSession)
        if (follow) void selectSession(materialized)
        return
      }
      const forked: Session = {
        sessionId: newSessionId,
        provider: sourceSession.provider,
        providerInstanceId: sourceSession.providerInstanceId,
        providerDisplayName: sourceSession.providerDisplayName,
        providerAccentColor: sourceSession.providerAccentColor,
      }
      if (follow) void selectSession(forked)
      else addNavigationTab(forked)
    },
    [isCurrentSession, materializeNavigation, updateCatalog, selectSession, addNavigationTab, selectedSession],
  )

  const removeSession = useCallback(
    (target: SessionIdentity) => {
      const remove = (previous: Session[]) => removeSessionFromList(previous, target)
      updateCatalog(remove, target)
      const dashboardContext = isDashboardContext(target)
      if (dashboardContext || isActiveTab(target)) clearCreationError()
      removeNavigation(target)
      if (dashboardContext) clearSessionTranscript()
    },
    [updateCatalog, isDashboardContext, isActiveTab, clearCreationError, removeNavigation, clearSessionTranscript],
  )
  const handleDelete = useMemo(
    () =>
      createSessionDeleteCallback({
        remove: removeSession,
        isActive: isActiveTab,
        clearActive: clearTranscripts,
      }),
    [removeSession, isActiveTab, clearTranscripts],
  )

  const startNewSession = useCallback(
    async (scratch: boolean) => {
      const isCurrent = captureIntent()
      const target = sessionCreationTarget({
        ...currentProviderTarget(),
        session: currentSession(),
        projectDir: scratch ? null : currentProjectDir(),
      })
      const draft = await createSession(scratch ? { ...target, cwd: undefined, scratch: true } : target, { isCurrent })
      if (!draft) return
      if (isCurrent()) await selectSession(draft)
      else addNavigationTab(draft)
    },
    [captureIntent, currentProviderTarget, currentSession, currentProjectDir, createSession, selectSession, addNavigationTab],
  )
  const handleNewSession = useCallback(() => startNewSession(false), [startNewSession])
  const handleNewScratchSession = useCallback(() => startNewSession(true), [startNewSession])
  // The page's own actions, for the Omni bar's `shell-overview` service.
  const activeSpaceName = spaces.activeSpace?.name
  const activeSpaceId = spaces.activeSpace?.id
  const activeWorkspaceName = spaces.activeWorkspace?.name
  const shellPr = selectedSession?.inbox?.linkedPr
  const shellPrCwd = shellPr?.cwd ?? selectedSession?.cwd
  // Keyed on the pull request itself: a listing hands out a new object every poll.
  const shellLinkedPr = useMemo(
    () => (shellPr && shellPrCwd ? { ...shellPr, cwd: shellPrCwd } : undefined),
    [shellPr?.url, shellPr?.number, shellPr?.repo, shellPrCwd],
  )
  const shellActions = useMemo(
    () => ({
      linkedPr: shellLinkedPr,
      insertText: insertTextToComposer,
      openPalette: openCommandPalette,
      newSession: () => {
        void handleNewSession()
      },
      openSpaces: () => openSpacesManager({ quickSwitch: true }),
      spaces: spaces.loaded ? { id: activeSpaceId, name: activeSpaceName, workspace: activeWorkspaceName } : undefined,
    }),
    [
      openCommandPalette,
      handleNewSession,
      openSpacesManager,
      spaces.loaded,
      activeSpaceId,
      activeSpaceName,
      activeWorkspaceName,
      shellLinkedPr,
      insertTextToComposer,
    ],
  )

  const handleChangeProvider = useCallback(
    async (nextProvider: ProviderSelection, nextProviderInstanceId?: string) => {
      clearCreationError()
      invalidateIntent()
      if (!(await selectProvider(nextProvider, nextProviderInstanceId))) return
      clearNavigation()
      clearTranscripts()
    },
    [clearCreationError, invalidateIntent, clearTranscripts, selectProvider, clearNavigation],
  )

  // ── Right-hand surface panel ────────────────────────────────────────────────
  // A docked view uses the plugin's shared component and the current reader target.
  const panelSession = selectedProject ? null : selectedSession
  const { rightPanelAvailability, rightPanelHints } = useMemo(() => {
    const availability = panelSurfaceAvailability('web', { browser: true, terminal: true, agents: true })
    const hints: Partial<Record<RightPanelSurfaceKind, string>> = {}
    for (const kind of RIGHT_PANEL_SURFACE_KINDS) {
      if (!isPluginPanelSurfaceId(kind)) continue
      const spec = getPluginSurface(kind)
      if (!panelSession && (spec.pin === 'session' || spec.services.includes('session') || spec.services.includes('session-transcript'))) {
        hints[kind] = 'Select a session to open this surface.'
      } else if (!activeProjectDir && spec.services.includes('repository')) {
        hints[kind] = 'Open a project to use this surface.'
      }
      if (hints[kind]) availability[kind] = false
    }
    return { rightPanelAvailability: availability, rightPanelHints: hints }
  }, [activeProjectDir, panelSession])

  const openRightPanelSurface = rightPanel.openSurface
  useEffect(
    () =>
      subscribePluginCommands((commandId, _input, target) => {
        const command = getPluginCommand(commandId)
        if (
          command?.placement !== 'panel' ||
          command.webReader ||
          !command.renderers.includes('web') ||
          !isPluginPanelSurfaceId(command.opens) ||
          !isPluginEnabled(command.pluginId) ||
          !rightPanelAvailability[command.opens]
        )
          return false
        if (target && (!panelSession || sessionIdentityKey(target) !== sessionIdentityKey(panelSession))) return false
        openRightPanelSurface(command.opens)
        return true
      }),
    [openRightPanelSurface, panelSession, rightPanelAvailability],
  )

  // The control center (Coordination plugin) in the side panel and the run dashboard.
  const panelCoordinationServices = useMemo<WebPluginServices>(
    () => ({
      coordination: {
        provider,
        selectedSession,
        openSession: selectCommandPaletteSession,
        sessionsChanged: () => {
          void fetchSessions()
        },
      },
    }),
    [provider, selectedSession, selectCommandPaletteSession, fetchSessions],
  )
  const workspaceNavigation = useMemo<NonNullable<WebPluginServices['workspace-navigation']>>(
    () => ({
      openGit(cwd) {
        setRepositoryOverlay({ surface: 'diff', cwd })
      },
      openRun(id) {
        if (!isPluginEnabled('coordination')) throw new Error('Enable the Coordination plugin to open a team.')
        setRepositoryOverlay(null)
        setDashboardRun(id)
        clearCreationError()
        clearProjectTranscript()
        navigateDashboard('agents')
      },
      openWorkflow(cwd, launch) {
        if (!isPluginEnabled('coordination')) throw new Error('Enable the Coordination plugin to start a team.')
        setRepositoryOverlay({ surface: 'new-workflow', cwd, launch })
      },
    }),
    [navigateDashboard, clearCreationError, clearProjectTranscript],
  )
  const dashboardCoordinationServices = useMemo<WebPluginServices>(
    () => ({
      coordination: {
        ...panelCoordinationServices.coordination!,
        initialRunId: dashboardRun ?? undefined,
        sessionsChanged: () => {
          void fetchSessions(false)
        },
      },
    }),
    [panelCoordinationServices, fetchSessions, dashboardRun],
  )
  // What every dashboard plugin may use; each receives only what it declares.
  const dashboardServices = useMemo<WebPluginServices>(
    () => ({
      session: { session: selectedSession },
      coordination: dashboardCoordinationServices.coordination,
      'workspace-navigation': workspaceNavigation,
      'session-navigation': { open: openSessionFromPlugin },
      'session-fleet': {
        sessions,
        selected: selectedSession,
        selectedMessages: messages,
        loading: loadingSessions,
        providerLabel: provider,
        scopeLabel: sessionScope === 'project' ? activeProjectName : null,
        select: selectSession,
      },
    }),
    [
      selectedSession,
      dashboardCoordinationServices,
      workspaceNavigation,
      openSessionFromPlugin,
      sessions,
      messages,
      loadingSessions,
      provider,
      sessionScope,
      activeProjectName,
      selectSession,
    ],
  )
  const openPluginManager = useCallback(() => setPluginManagerOpen(true), [])
  // The palette's props, shared with the publisher that offers its actions to the Omni bar.
  const paletteActionProps: PaletteActionsInput = {
    selectedSession: selectedSession,
    selectedProject: selectedProject,
    provider: provider,
    providerInstanceId: providerInstanceId,
    providerInstances: providerInstances,
    scopeMode: sessionScope,
    scopeProjectName: activeProjectName,
    includeWorktrees: includeWorktrees,
    messagePaneCollapsed: messagePaneCollapsed,
    messageViewMaximized: isMessageViewMaximized,
    messageViewFullscreen: messageViewFullscreen,
    canMaximizeMessageView: canMaximizeMessageView,
    canOpenGit: !!activeProjectDir,
    onChangeProvider: handleChangeProvider,
    onChangeScope: setSessionScope,
    onToggleWorktrees: setIncludeWorktrees,
    onToggleMessagePane: toggleMessagePane,
    rightPanelOpen: rightPanel.open,
    rightPanelAvailability: rightPanelAvailability,
    onToggleRightPanel: rightPanel.toggle,
    onOpenRightPanelSurface: rightPanel.openSurface,
    onToggleMessageViewMaximized: toggleMessageViewMaximized,
    onEnterMessageViewFullscreen: enterMessageViewFullscreen,
    onOpenPlugins: openPluginManager,
    spacesCommands: spacesCommands,
  }
  const contextServices = useMemo<WebPluginServices>(() => {
    const navigation = {
      'session-navigation': {
        open: (ref: PluginSessionRef, messageUuid?: string) => {
          if (messageUuid && rightPanel.expanded) rightPanel.toggleExpanded()
          openSessionFromPlugin(ref, messageUuid)
        },
      },
    }
    if (!panelSession) return navigation
    const jumpTo = (uuid: string) => selectCommandPaletteSession(panelSession, uuid)
    return {
      ...navigation,
      session: { session: panelSession },
      composer: {
        insertPath: insertFilePathToComposer,
        attachContext: (attachment) => {
          window.dispatchEvent(new CustomEvent('brumby:insert-context', { detail: attachment }))
        },
      },
      'task-control': panelSession.isPending ? { jumpTo } : createWebTaskControls(panelSession, () => isCurrentSession(panelSession), jumpTo),
    }
  }, [
    panelSession,
    openSessionFromPlugin,
    insertFilePathToComposer,
    isCurrentSession,
    selectCommandPaletteSession,
    rightPanel.expanded,
    rightPanel.toggleExpanded,
  ])

  return (
    <CodeThemeProvider>
      <ApplicationPluginHost
        teamAttention={teamAttention}
        sessions={sessions}
        selectedSession={selectedSession}
        cwd={activeProjectDir}
        insertText={insertTextToComposer}
        openSession={openSessionFromPlugin}
        sessionTabs={sessionTabs}
        sessionFleet={dashboardServices['session-fleet']}
        shellActions={shellActions}
      />
      <SidebarProvider defaultOpen>
        <div suppressHydrationWarning style={{ display: 'flex', height: '100vh' }}>
          {!isMessageViewMaximized && (
            <Sidebar variant="inset">
              <SessionList
                openSessions={openTabSessions}
                sessions={sessions}
                loading={loadingSessions}
                error={sessionsError ?? providerError ?? catalogError}
                provider={provider}
                providerInstanceId={providerInstanceId}
                providerInstances={providerInstances}
                switchingProvider={switchingProvider || !providerReady}
                selectedId={selectedTabKey}
                selectedProject={selectedProject?.dir ?? null}
                selectedDashboard={dashboardSelected ? dashboardTab : null}
                teamAttention={teamAttention}
                scrollToSessionRequest={sessionListScrollRequest}
                onSelect={selectSession}
                onSelectProject={selectProject}
                onRename={handleRename}
                onTag={handleTag}
                onChangeProvider={handleChangeProvider}
                scopeMode={sessionScope}
                scopeProjectName={activeProjectName}
                canScopeToProject={!!activeProjectDir}
                includeWorktrees={includeWorktrees}
                onChangeScope={setSessionScope}
                onToggleWorktrees={setIncludeWorktrees}
                onOpenCommandPalette={openCommandPalette}
                onOpenCoordinator={openCoordinator}
                canOpenGit={!!activeProjectDir}
                onOpenGit={openGitPopover}
                onNewSession={handleNewSession}
                onNewScratchSession={handleNewScratchSession}
                creatingSession={creatingNewSession}
                spacesSlot={spaces.loaded ? <SidebarSpaces spaces={spaces} badges={workspaceBadgeMarks} onManage={openSpacesManager} /> : null}
              />
            </Sidebar>
          )}
          {rightPanel.open && rightPanel.expanded && !isMessageViewMaximized ? null : messagePaneCollapsed && !isMessageViewMaximized ? (
            <CollapsedReaderPane onExpand={toggleMessagePane} />
          ) : (
            <ReaderPane>
              {!isMessageViewMaximized && <ReaderPaneCollapseButton onClick={toggleMessagePane} />}
              {!isMessageViewMaximized && <WorkspaceBar spaces={spaces} badges={workspaceBadgeMarks} onManage={openSpacesManager} />}
              {!isMessageViewMaximized && <WebTopBar {...shellActions} />}
              <ViewTransition key={messageAreaKey} enter="fade-in" exit="fade-out" default="none">
                {dashboardSelected ? (
                  <DashboardViews value={dashboardTab} onValueChange={setDashboardTab}>
                    {pluginDashboards.map((dashboard) => (
                      <DashboardView key={dashboard.id} value={dashboard.id as DashboardTab}>
                        <PluginSurfaceHost
                          surfaceId={dashboard.surface}
                          placement="window"
                          sessionKey={null}
                          services={dashboardServices}
                          onClose={openRunDashboard}
                        />
                      </DashboardView>
                    ))}
                  </DashboardViews>
                ) : (
                  <MessageView
                    messages={messages}
                    loading={loadingMessages}
                    transcriptError={selectedProject ? undefined : transcriptError}
                    onRetryTranscript={retryTranscript}
                    earlierHistory={selectedProject ? undefined : earlierHistory}
                    session={selectedSession}
                    targetMessageId={targetMessage?.messageId ?? null}
                    targetMessageRequestId={targetMessage?.requestId ?? 0}
                    projectView={projectViewProp}
                    onFork={handleFork}
                    onDelete={handleDelete}
                    openTabs={openTabSessions}
                    selectedTabId={selectedTabKey}
                    onSelectTab={selectOpenTab}
                    onCloseTab={closeTab}
                    pinnedTabKeys={pinnedTabKeys}
                    onOpenSession={selectCommandPaletteSession}
                    onNavigateSession={openSessionFromPlugin}
                    composerInsertRequest={composerInsertRequest}
                    onComposerInsertConsumed={consumeComposerInsertRequest}
                    openCodeTodos={openCodeTodosForView}
                    codexPlan={codexPlanForView}
                    codexExternalWriter={codexExternalWriter}
                    onOpenGit={openGitPopover}
                    maximized={isMessageViewMaximized}
                    onToggleMaximized={toggleMessageViewMaximized}
                    onEnterFullscreen={enterMessageViewFullscreen}
                    rightPanelOpen={rightPanel.open}
                    onToggleRightPanel={rightPanel.toggle}
                  />
                )}
              </ViewTransition>
              {spacesManager?.overview ? (
                <WorkspaceOverview
                  spaces={spaces}
                  live={liveSessionStates}
                  activeTabs={openTabSessions}
                  activeKey={selectedTabKey}
                  onOpenSession={openWorkspaceSession}
                  onManage={openSpacesManager}
                  onClose={() => setSpacesManager(null)}
                />
              ) : spacesManager ? (
                <SpacesManager
                  spaces={spaces}
                  request={spacesManager}
                  projectDirs={spaceProjectDirs}
                  badges={workspaceBadgeMarks}
                  live={liveSessionStates}
                  activeTabs={openTabSessions}
                  onOpenSession={openWorkspaceSession}
                  onClose={() => setSpacesManager(null)}
                />
              ) : null}
              <PaletteActionsPublisher {...paletteActionProps} />
              {commandPaletteOpen ? (
                <CommandPalette
                  {...paletteActionProps}
                  open={commandPaletteOpen}
                  onOpenChange={setCommandPaletteOpen}
                  sessions={sessions}
                  onSelectSession={selectCommandPaletteSession}
                  onSelectProject={selectProject}
                />
              ) : null}
            </ReaderPane>
          )}
          {rightPanel.open && !isMessageViewMaximized ? (
            <RightPanel
              surfaces={rightPanel.surfaces}
              activeId={rightPanel.activeId}
              width={rightPanel.width}
              expanded={rightPanel.expanded}
              availability={rightPanelAvailability}
              unavailableHints={rightPanelHints}
              onOpenSurface={rightPanel.openSurface}
              onActivate={rightPanel.activate}
              onClose={rightPanel.close}
              onCloseAll={rightPanel.closeAll}
              onCollapse={rightPanel.collapse}
              onToggleExpanded={rightPanel.toggleExpanded}
              onWidthChange={rightPanel.setWidth}
              surfaceTitle={panelSurfaceTitle}
            >
              {rightPanel.surfaces.map((surface) => (
                <RightPanelContent key={surface.id} surfaceId={surface.id}>
                  <PanelPluginSurface
                    surface={surface}
                    repositoryServices={repositoryServices}
                    contextServices={contextServices}
                    coordinationServices={panelCoordinationServices}
                    sessionMessages={sessionMessages}
                    unavailableHint={rightPanelHints[surface.kind]}
                    onClose={rightPanel.close}
                    onBrowserNavigate={rightPanel.setBrowserUrl}
                  />
                </RightPanelContent>
              ))}
            </RightPanel>
          ) : null}
          {repositoryOverlay ? (
            <PluginSurfaceHost
              surfaceId={repositoryOverlay.surface}
              placement="overlay"
              sessionKey={null}
              cwd={repositoryOverlay.cwd}
              services={{
                ...(repositoryOverlay.cwd === activeProjectDir ? repositoryServices : {}),
                repository:
                  repositoryOverlay.cwd === activeProjectDir && repositoryServices?.repository
                    ? repositoryServices.repository
                    : { cwd: repositoryOverlay.cwd, sessionId: null, provider: null },
                ...(repositoryOverlay.launch ? { 'run-launch': repositoryOverlay.launch, 'workspace-navigation': workspaceNavigation } : {}),
              }}
              onClose={() => setRepositoryOverlay(null)}
            />
          ) : null}
          {pluginManagerOpen ? (
            <PluginManager
              open
              onClose={() => setPluginManagerOpen(false)}
              context={{
                hasSession: Boolean(liveSession && !selectedProject && !dashboardSelected),
                hasRepository: Boolean(activeProjectDir),
                provider: selectedSession?.provider ?? (provider === 'all' ? undefined : provider),
              }}
            />
          ) : null}
          <PluginWidgetHost slot="top-center" />
          <PluginWidgetHost slot="composer-status" />
          <PluginWidgetHost slot="viewport" />
          {!isMessageViewMaximized ? <PluginWidgetHost slot="corner" /> : null}
        </div>
      </SidebarProvider>
    </CodeThemeProvider>
  )
}

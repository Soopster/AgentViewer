/** @jsxImportSource @opentui/react */
// The services handed to plugin surfaces.
import { listAddressable } from '../../shell/messagingService'
import { useMemo, useEffect } from 'react'
import { liveService } from '../../shell/liveServices'
import { useDerivedCell } from '../../cell'
import type { TuiPluginServices, TuiProvidedPluginServices } from '../../shell/pluginTypes'
import { readTuiSubagentTranscriptAsync } from '../../sessionDetailWorkerClient'
import type { SelectionAskInput } from '../../../../lib/selectionAsk'
import { writeClipboard, readClipboardText } from '../clipboard'
import { viewStudioWidth } from '../viewStudioLayout'
import { isLightThemeMode } from '../themes'
import { tuiPlaybooks } from '../../shell/playbooksService'
import { tuiBookmarks } from '../../shell/bookmarksService'
import { tuiSchedules } from '../../shell/schedulesService'
import { tuiBeads } from '../../shell/beadsService'
import { tuiProjects } from '../../shell/projectsService'
import { tuiChiefOfStaff } from '../../shell/chiefOfStaffService'
import { tuiPstack } from '../../shell/pstackService'
import { tuiMattSkills } from '../../shell/mattSkillsService'
import { tuiSpecKit } from '../../shell/specKitService'
import { tuiCompound } from '../../shell/compoundService'
import { isPluginEnabled } from '../../../../lib/plugins/enablement'
import { tuiProvenance } from '../../shell/provenanceService'
import { tuiLineCost } from '../../shell/lineCostService'
import { tuiArchive, tuiSessionExport } from '../../shell/archiveService'
import { tuiPanels } from '../../shell/panelService'
import { tuiComprehension } from '../../shell/comprehensionService'
import { tuiMultiplayer } from '../../shell/multiplayerService'
import { tuiCheckpoints } from '../../shell/checkpointsService'
import { tuiSessionInsights } from '../../shell/sessionInsightsService'
import { tuiRemoteAccess } from '../../shell/remoteAccessService'
import { tuiHandoff } from '../../shell/handoffService'
import type { Session } from '../../../../lib/types'
import { runTuiSessionAction, sendTuiCrossSessionMessage, readTuiSessionDiagnostics } from '../../../../lib/tui/service'
import { sessionKey } from '../sessionList'
import { rawDocument } from '../../rawTranscript'
import { type PluginSurfaceId, getPluginSurface } from '../../../../lib/plugins/catalog'
import { pluginSurfaceWants } from '../pluginCommands'
import type { PluginServiceId } from '../../../../lib/plugins/types'
import { usePluginSessionForGroup } from '../slices/pluginSessionFor'
import { closeInteractiveCoordinator } from '../../interactiveCoordinatorStore'
import { useRegisterTeammatesKeysGroup } from '../slices/registerTeammatesKeys'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { SidebarRows } from './sidebarRows'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginHost } from './pluginCommands'
import type { ShellOverview } from './overview'
import type { Later } from './later'

export type PluginServices = ReturnType<typeof usePluginServices>

export function usePluginServices({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
  composer,
  geometry,
  reader,
  views,
  sessionActions,
  creation,
  sidebarRows,
  position,
  presentation,
  layouts,
  surfaces,
  pluginCommands,
  overview,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  transcript: TranscriptModel
  rail: RailModel
  composer: ComposerModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  views: ViewSettings
  sessionActions: SessionActions
  creation: SessionCreation
  sidebarRows: SidebarRows
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  surfaces: SurfaceWindows
  pluginCommands: PluginHost
  overview: ShellOverview
  later: Later
}) {
  const { selectedSessionKey } = props
  const {
    setScopedRepositoryOverlay,
    workspaceContext,
    renderer,
    themeMode,
    setThemeMode,
    themeFollowsTerminal,
    showBorders,
    density,
    allCustomViews,
    viewDraft,
    builtinViewEdits,
    globalDensity,
    focusMode,
    splitArrangement,
    splitReaderLast,
    windowSurfaceMeta,
    width,
    height,
    windowShellSelectionRef,
    setContextMenu,
  } = shell
  const {
    velocityScrollEnabled,
    setSurfacePanelOpen,
    setSurfacePanelFocused,
    surfacePanel,
    setSurfacePanel,
    surfaceBrowserRecentCell,
    setSurfaceBrowserRecent,
    surfacePluginKeyCaptureRef,
    sessions,
    sessionDetail,
  } = selection
  const {
    setFocusedPane,
    themeMenuOpen,
    folderPickerKeyHandlerRef,
    setEditorInitialPath,
    setEditorInitialLine,
    setFolderPickerForNewSession,
    pluginOverlay,
    setPluginOverlay,
    pluginOpenRequestsCell,
    disabledPlugins,
    pluginOverlayKeyHandlerRef,
    routeComposerToBridge,
    routeComposerToIde,
    worktreeModalOpen,
    setWorktreeModalOpen,
    worktreeDraftCell,
    setWorktreeDraft,
    worktreeBusyCell,
    selectedWorktreeTaskCell,
    worktreeConfirm,
    setWorktreeConfirm,
    coordBoardRunIdCell,
    setCoordBoardRunId,
    setCheckpointFocusPrompt,
    fileHistoryPath,
    setFileHistoryPath,
    fileHistoryKeyHandlerRef,
    setComposerActive,
    composerLiveSlashCommandsCell,
    setOpenTabSessions,
    composerTextareaRef,
    themeMenuOriginRef,
    composerDraftRef,
    teammatesKeyHandlerRef,
    teammatesModalOpen,
  } = interaction
  const { selectedSession } = lifecycle
  const {
    transcriptSession,
    canUseChannelBridge,
    canUseIdeBridge,
    attentionItemsCell,
    sidebarSessionActivityCell,
    fleetViewShown,
    fleetAlertsCell,
    composerAccentColor,
  } = attention
  const { liveTranscriptMessagesForSession, transcriptCards } = transcript
  const { gitRepoCwd, subagentTranscriptSelection } = rail
  const { appendDiffCommentPromptToComposer, askAgentAboutSelection } = composer
  const { reconciledSplitTree, stackedSplit, visibleSplitPaneCount, openTabByKey } = geometry
  const { visibleTabSessions, closeThemeMenu } = reader
  const { toggleThemeFollowsTerminal, toggleBorders, changeViewDraft, saveViewDraft, discardViewDraft, deleteViewDraft } = views
  const {
    closeSessionTab,
    selectTabSession,
    readTaskOutput,
    openAttentionSession,
    submitWorktreeTask,
    mergeSelectedWorktreeTask,
    discardSelectedWorktreeTask,
  } = sessionActions
  const { handleNewSessionFolderSelected, copyCoordinationJoinCommand, openCoordinationAgentSession, watchCoordinatorRun, watchCoordinationAgentSessions } =
    creation
  const { pinnedTabs, pinnedTabsRowOption } = sidebarRows
  const { showNotice } = position
  const { insertComposerTextAtCursor, toggleComposerBridgeRoute, toggleComposerIdeRoute, insertComposerPromptText, openSessionAtMessage } = presentation
  const { moveSessionTab, toggleSessionTabsRow, toggleSessionTabPin } = layouts
  const {
    openSurfaceWindow,
    returningPopoverRef,
    closeSurfaceWindow,
    pinnedSessionOf,
    setPopoverOpen,
    readerPin,
    openPopoverWindow,
    openPopoverInNewTab,
    openPopoverTab,
  } = surfaces
  const {
    activityControl,
    toggleVelocityScroll,
    registerAcceptedRun,
    revealAcceptedRun,
    runLaunchService,
    choosePluginTheme,
    readPluginDailySummary,
    readPluginWhatsNew,
  } = pluginCommands
  const { jumpToTaskCard, shellOverviewCell } = overview

  const shellOverviewService = useMemo(() => liveService(shellOverviewCell), [shellOverviewCell])
  // Services whose value moves while a view is open. Only the view that declares one follows it.
  const browserLocationCell = useDerivedCell<NonNullable<TuiPluginServices['browser-location']>>(
    [surfaceBrowserRecentCell],
    () => ({
      recent: surfaceBrowserRecentCell.get(),
      opened: (url: string) => setSurfaceBrowserRecent((current) => [url, ...current.filter((entry) => entry !== url)].slice(0, 12)),
    }),
    [],
  )
  const coordinationServiceCell = useDerivedCell<NonNullable<TuiPluginServices['coordination']>>(
    [coordBoardRunIdCell],
    () => ({
      initialRunId: coordBoardRunIdCell.get(),
      revealRun: revealAcceptedRun,
      openAgentSession: openCoordinationAgentSession,
      watchAgentSessions: watchCoordinationAgentSessions,
      watchRun: watchCoordinatorRun,
      copyJoinCommand: copyCoordinationJoinCommand,
    }),
    [revealAcceptedRun],
  )
  const worktreeTasksCell = useDerivedCell<NonNullable<TuiPluginServices['worktree-tasks']>>(
    [worktreeDraftCell, worktreeBusyCell, selectedWorktreeTaskCell],
    () => ({
      draft: worktreeDraftCell.get(),
      setDraft: setWorktreeDraft,
      busy: worktreeBusyCell.get(),
      submit: submitWorktreeTask,
      cancel: () => {
        setWorktreeModalOpen(false)
        setWorktreeDraft('')
      },
      pending: worktreeConfirm,
      task: selectedWorktreeTaskCell.get(),
      confirmPending: () => {
        const action = worktreeConfirm
        setWorktreeConfirm(null)
        if (action === 'merge') void mergeSelectedWorktreeTask()
        else void discardSelectedWorktreeTask()
      },
      dismissPending: () => setWorktreeConfirm(null),
    }),
    [worktreeConfirm],
  )
  const pluginServices = useMemo(
    (): TuiProvidedPluginServices => ({
      ...(subagentTranscriptSelection
        ? {
            'subagent-transcript': {
              label: subagentTranscriptSelection.agent.taskDescription || subagentTranscriptSelection.agent.agentId,
              agentId: subagentTranscriptSelection.agent.agentId,
              load: (signal: AbortSignal) =>
                readTuiSubagentTranscriptAsync(subagentTranscriptSelection.parent, subagentTranscriptSelection.agent.agentId, density, signal),
            },
          }
        : {}),
      composer: {
        insertPrompt: insertComposerPromptText,
        appendDiffNote: (prompt: string, notice?: string) => {
          appendDiffCommentPromptToComposer(prompt)
          showNotice('info', notice ?? 'Diff comment added to composer')
        },
        askAboutSelection: (request: SelectionAskInput) => {
          void askAgentAboutSelection(request)
        },
        insertText: (text: string, notice?: string) => {
          insertComposerTextAtCursor(text)
          setComposerActive(true)
          showNotice('info', notice ?? 'Added to composer')
        },
        readDraft: () => composerTextareaRef.current?.plainText ?? composerDraftRef.current,
        liveCommands: () => composerLiveSlashCommandsCell.get(),
        appendPrompt: (prompt: string, notice: string) => {
          appendDiffCommentPromptToComposer(prompt)
          setSurfacePanelFocused(false)
          showNotice('info', notice)
        },
      },
      clipboard: { write: (text: string) => writeClipboard(text, renderer), read: readClipboardText },
      'open-file': { open: (path: string, line?: number | null) => openEditorAt(path, line ?? null) },
      notices: { show: (kind: 'info' | 'error', text: string, durationMs?: number) => showNotice(kind, text, durationMs) },
      'browser-location': liveService(browserLocationCell),
      ...(gitRepoCwd ? { 'file-history': { open: (path: string, where?: 'overlay' | 'window') => openFileHistory(path, where) } } : {}),
      'scroll-preferences': { velocity: velocityScrollEnabled, toggleVelocity: toggleVelocityScroll },
      coordination: liveService(coordinationServiceCell),
      ...(worktreeModalOpen || worktreeConfirm ? { 'worktree-tasks': liveService(worktreeTasksCell) } : {}),
      ...(viewDraft
        ? {
            'view-studio': {
              draft: viewDraft,
              saved: viewDraft.builtin
                ? { ...viewDraft, overrides: builtinViewEdits[viewDraft.base] ?? {} }
                : (allCustomViews.find((view) => view.id === viewDraft.id) ?? null),
              layout: { top: focusMode ? 1 : 4, width: viewStudioWidth(width), height: Math.max(height - (focusMode ? 1 : 4) - 1, 16) },
              density: globalDensity,
              change: changeViewDraft,
              save: saveViewDraft,
              discard: discardViewDraft,
              remove: deleteViewDraft,
            },
          }
        : {}),
      themes: {
        mode: themeMode,
        light: isLightThemeMode(themeMode),
        choose: choosePluginTheme,
        origin: themeMenuOriginRef.current,
        preview: setThemeMode,
        cancel: closeThemeMenu,
        following: themeFollowsTerminal,
        toggleFollow: toggleThemeFollowsTerminal,
        showBorders,
        toggleBorders,
      },
      playbooks: tuiPlaybooks,
      bookmarks: tuiBookmarks,
      schedules: tuiSchedules,
      beads: tuiBeads,
      projects: tuiProjects,
      'chief-of-staff': tuiChiefOfStaff,
      pstack: tuiPstack,
      'matt-skills': tuiMattSkills,
      'spec-kit': tuiSpecKit,
      compound: tuiCompound,
      'session-navigation': { open: openSessionAtMessage },
      'workspace-navigation': {
        openGit: (cwd) => {
          setPluginOverlay(null)
          openSurfaceWindow('diff', { cwd })
        },
        openRun: (id) => {
          if (!isPluginEnabled('coordination')) throw new Error('Enable the Coordination plugin to open a team.')
          setCoordBoardRunId(id)
          setPluginOverlay('coordination')
        },
        openWorkflow: (cwd, launch) => {
          if (!isPluginEnabled('coordination')) throw new Error('Enable the Coordination plugin to start a team.')
          setScopedRepositoryOverlay({
            surface: 'new-workflow',
            cwd,
            launch: {
              ...launch,
              start: async (params, signal) => {
                const result = await launch.start(params, signal)
                registerAcceptedRun(result)
                return result
              },
            },
          })
          setPluginOverlay('new-workflow')
        },
      },
      'activity-control': activityControl,
      provenance: tuiProvenance,
      'line-cost': tuiLineCost,
      archive: tuiArchive,
      panels: tuiPanels,
      'session-export': tuiSessionExport,
      comprehension: tuiComprehension,
      multiplayer: tuiMultiplayer,
      checkpoints: tuiCheckpoints,
      'session-insights': tuiSessionInsights,
      'remote-access': tuiRemoteAccess,
      'daily-summary': { read: readPluginDailySummary },
      'whats-new': { read: readPluginWhatsNew },
      handoff: tuiHandoff,
      'run-launch': runLaunchService,
      'task-control': {
        jumpTo: jumpToTaskCard,
        readOutput: (session: Session, taskId: string) => readTaskOutput(session, taskId),
        stop: async (session: Session, taskId: string, signal?: AbortSignal) => {
          signal?.throwIfAborted()
          if (session.provider !== 'claude' || session.isPending) throw new Error('This session cannot stop background tasks')
          const result = await runTuiSessionAction(session, { action: 'stopTask', taskId, provider: 'claude' })
          signal?.throwIfAborted()
          if (result.stopped !== true) throw new Error('No running task to stop (session not warm)')
        },
      },
      messaging: { list: listAddressable, send: sendTuiCrossSessionMessage },
      'session-diagnostics': {
        read: async (session: Session) => (await readTuiSessionDiagnostics(session)).sections ?? [],
        run: (session: Session, action: string, extra: Record<string, unknown>) => runTuiSessionAction(session, { ...extra, action }),
        hasControls: (session: Session) => session.provider === 'claude',
      },
      // The bridges are offered only while a Claude session can use one (pluginServiceGaps says so otherwise).
      ...(canUseChannelBridge
        ? { 'channel-bridge': { routed: routeComposerToBridge, toggleRoute: toggleComposerBridgeRoute, accentColor: composerAccentColor } }
        : {}),
      ...(canUseIdeBridge
        ? {
            'ide-bridge': {
              routed: routeComposerToIde,
              toggleRoute: toggleComposerIdeRoute,
              accentColor: composerAccentColor,
              sendComment: (text: string) => insertComposerPromptText(text),
            },
          }
        : {}),
      // The callbacks are the root's stable events and setters.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }),
    [
      subagentTranscriptSelection,
      density,
      renderer,
      velocityScrollEnabled,
      Boolean(gitRepoCwd),
      canUseChannelBridge,
      canUseIdeBridge,
      routeComposerToBridge,
      routeComposerToIde,
      composerAccentColor,
      browserLocationCell,
      coordinationServiceCell,
      worktreeTasksCell,
      themeMode,
      runLaunchService,
      revealAcceptedRun,
      // The theme picker and View Studio read these through their services while open.
      themeFollowsTerminal,
      showBorders,
      themeMenuOpen,
      worktreeModalOpen,
      worktreeConfirm,
      viewDraft,
      builtinViewEdits,
      allCustomViews,
      focusMode,
      width,
      height,
      globalDensity,
    ],
  )
  // The session fleet changes on every poll, so only a view that asks for it is
  // handed a bag holding it; the rest keep the stable one above.
  const fleetDetailOwned = Boolean(sessionDetail && selectedSession && transcriptSession && sessionKey(transcriptSession) === sessionKey(selectedSession))
  const sessionFleetCell = useDerivedCell<NonNullable<TuiPluginServices['session-fleet']>>(
    [sidebarSessionActivityCell, fleetAlertsCell],
    () => ({
      sessions,
      activity: sidebarSessionActivityCell.get(),
      alerts: fleetAlertsCell.get(),
      selected: selectedSession,
      // The selected session's transcript counts only once the detail on screen is that session's.
      selectedCards: fleetDetailOwned ? transcriptCards : null,
      selectedContext: fleetDetailOwned ? (sessionDetail?.contextUsage ?? null) : null,
      selectedModel: fleetDetailOwned ? (sessionDetail?.info?.currentModel ?? null) : null,
      selectedMessageCount: fleetDetailOwned && sessionDetail ? rawDocument(sessionDetail).length : null,
      tabs: {
        sessions: visibleTabSessions,
        pinned: pinnedTabs,
        selectedKey: selectedSessionKey,
        row: pinnedTabsRowOption,
        toggleRow: toggleSessionTabsRow,
        togglePin: toggleSessionTabPin,
        move: moveSessionTab,
        close: closeSessionTab,
      },
      select: (session: Session) => selectTabSession(session),
      open: (session: Session) => {
        // A session found outside the sidebar's page (an index search hit) has no list entry to resolve
        // from, so it is a tab first; the selection falls back to the open tabs.
        const key = sessionKey(session)
        if (!sessions.some((listed) => sessionKey(listed) === key)) {
          setOpenTabSessions((current) => (current.some((tab) => sessionKey(tab) === key) ? current : [...current, session]))
        }
        selectTabSession(session)
        setFocusedPane('messages')
      },
      openAlert: (alertKey: string) => {
        const item = attentionItemsCell.get().find((candidate) => candidate.key === alertKey)
        if (!item) return false
        openAttentionSession(item)
        return true
      },
    }),
    [
      sessions,
      selectedSession,
      fleetDetailOwned,
      transcriptCards,
      sessionDetail,
      visibleTabSessions,
      pinnedTabs,
      pinnedTabsRowOption,
      toggleSessionTabsRow,
      selectedSessionKey,
      toggleSessionTabPin,
      moveSessionTab,
      closeSessionTab,
    ],
  )
  const fleetPluginServices = useMemo(
    (): TuiProvidedPluginServices =>
      fleetViewShown
        ? {
            ...pluginServices,
            'session-fleet': liveService(sessionFleetCell),
            // The strip itself, for the Tab manager (the same contract the Web's tabs serve).
            'session-tabs': {
              sessions: visibleTabSessions,
              pinned: pinnedTabs,
              selectedKey: selectedSessionKey,
              keyOf: sessionKey,
              row: pinnedTabsRowOption,
              toggleRow: toggleSessionTabsRow,
              togglePin: toggleSessionTabPin,
              move: moveSessionTab,
              close: closeSessionTab,
              select: (session: Session) => {
                selectTabSession(session)
                setFocusedPane('messages')
              },
            },
          }
        : pluginServices,
    [
      fleetViewShown,
      pluginServices,
      sessionFleetCell,
      visibleTabSessions,
      pinnedTabs,
      pinnedTabsRowOption,
      toggleSessionTabsRow,
      selectedSessionKey,
      toggleSessionTabPin,
      moveSessionTab,
      closeSessionTab,
    ],
  )
  const overviewPluginServices = useMemo(() => ({ ...pluginServices, 'shell-overview': shellOverviewService }), [pluginServices, shellOverviewService])
  const topBarServices = useMemo(() => ({ 'shell-overview': shellOverviewService }), [shellOverviewService])
  const pluginServicesFor = (surfaceId: PluginSurfaceId): TuiProvidedPluginServices =>
    pluginSurfaceWants(surfaceId, 'shell-overview')
      ? overviewPluginServices
      : pluginSurfaceWants(surfaceId, 'session-fleet') || pluginSurfaceWants(surfaceId, 'session-tabs')
        ? fleetPluginServices
        : pluginServices
  // Why a service the root offers only sometimes is missing right now.
  const pluginServiceGaps = useMemo(
    (): Partial<Record<PluginServiceId, string>> => ({
      ...(canUseChannelBridge ? {} : { 'channel-bridge': 'Select a Claude session to use the channel bridge' }),
      ...(canUseIdeBridge ? {} : { 'ide-bridge': 'Select a Claude session to use the IDE bridge' }),
    }),
    [canUseChannelBridge, canUseIdeBridge],
  )
  later.pluginServiceGaps = pluginServiceGaps
  // An overlay whose service went away closes, as the bridge panels did when the session stopped being Claude's.
  useEffect(() => {
    if (pluginOverlay && getPluginSurface(pluginOverlay).services.some((id) => pluginServiceGaps[id])) setPluginOverlay(null)
  }, [pluginOverlay, pluginServiceGaps])
  const pluginSessionForGroup = usePluginSessionForGroup({
    pinnedSessionOf,
    selectedSession,
    pluginOpenRequestsCell,
    selectedSessionKey,
    liveTranscriptMessagesForSession,
    pluginServices,
    windowShellSelectionRef,
    setFolderPickerForNewSession,
    handleNewSessionFolderSelected,
    folderPickerKeyHandlerRef,
    surfacePluginKeyCaptureRef,
    pluginOverlay,
    setEditorInitialPath,
    setEditorInitialLine,
    setCheckpointFocusPrompt,
    setPluginOverlay,
    showNotice,
    openPopoverWindow,
    setFileHistoryPath,
    fileHistoryKeyHandlerRef,
    askAgentAboutSelection,
  })
  const { openFileHistory, openEditorAt, closeFolderPicker } = pluginSessionForGroup
  later.closeFolderPicker = closeFolderPicker
  later.openEditorAt = openEditorAt
  // Turning a plugin off closes its overlay; its windows say it is off.
  useEffect(() => {
    if (pluginOverlay && disabledPlugins.has(getPluginSurface(pluginOverlay).pluginId)) setPluginOverlay(null)
    if (fileHistoryPath && disabledPlugins.has('file-history')) setFileHistoryPath(null)
  }, [pluginOverlay, fileHistoryPath, disabledPlugins])
  // The teammates panel is the store's, so any opener (⌃K t, the attention
  // badge) can raise it: with its plugin off it closes again and says why. The
  // team is untouched — closing the panel never stops a teammate.
  useEffect(() => {
    if (!teammatesModalOpen || !disabledPlugins.has(getPluginSurface('teammates').pluginId)) return
    showNotice('info', 'Teammates are off · turn Coordination on in Plugins (⌃K palette)')
    closeInteractiveCoordinator()
  }, [teammatesModalOpen, disabledPlugins])
  const registerTeammatesKeysGroup = useRegisterTeammatesKeysGroup({
    teammatesKeyHandlerRef,
    pluginOverlayKeyHandlerRef,
    selectedSessionKey,
    sessionDetail,
    openPopoverWindow,
    setPopoverOpen,
    openSurfaceWindow,
    setContextMenu,
    width,
    openPopoverTab,
    openPopoverInNewTab,
    readerPin,
    pinnedSessionOf,
    windowSurfaceMeta,
    workspaceContext,
    returningPopoverRef,
    closeSurfaceWindow,
    openTabByKey,
    setOpenTabSessions,
    selectTabSession,
    surfacePanel,
    gitRepoCwd,
    setSurfacePanelOpen,
    setSurfacePanelFocused,
    setSurfacePanel,
    reconciledSplitTree,
    visibleSplitPaneCount,
    splitArrangement,
    stackedSplit,
    splitReaderLast,
  })
  const { moveSurfaceToPanel: moveStandardSurfaceToPanel, pluginSelectedDetail } = registerTeammatesKeysGroup
  later.pluginSelectedDetail = pluginSelectedDetail

  return {
    ...pluginSessionForGroup,
    ...registerTeammatesKeysGroup,
    pluginServices,
    topBarServices,
    pluginServicesFor,
    pluginServiceGaps,
    moveStandardSurfaceToPanel,
  } as const
}

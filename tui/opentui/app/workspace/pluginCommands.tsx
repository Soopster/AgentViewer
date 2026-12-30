/** @jsxImportSource @opentui/react */
// Running plugin commands, and what a plugin or mod may ask of the app.
import { COMMANDS } from '../commands'
import { useStableEvent } from '../../useStableEvent'
import { mergeComposerRewrite } from '../../../../lib/plugins/composer'
import { useDerived, useDerivedCell } from '../../cell'
import { useComposerTurnContext } from '../../../../lib/plugins/useComposerTurnContext'
import React from 'react'
import { useMemo, useEffect } from 'react'
import { usePluginCommands } from '../../../../lib/plugins/usePluginCommands'
import { tuiPluginCommands } from '../../shell/pluginCommands'
import { type ResolvedPluginCommand, isPluginSurfaceId, getPluginCommand } from '../../../../lib/plugins/catalog'
import type { Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { isPluginEnabled } from '../../../../lib/plugins/enablement'
import type { NoticeTone } from '../types'
import { readTuiSessionDetailAsync } from '../../sessionDetailWorkerClient'
import { tuiSchedules } from '../../shell/schedulesService'
import { pluginSurfaceWants } from '../pluginCommands'
import { runRunPluginCommand } from '../actions/commandPalette'
import { useSessionPrAutoLink, useSessionPrActions } from '../slices/sessionPr'
import { useActivityControl } from '../slices/activityControl'
import { formatSessionTitle } from '../../../format'
import { activeSurface } from '../../surfacePanelState'
import { ModAppPublisher } from '../overlays/ModAppPublisher'
import { writeTuiVelocityScroll, startTuiProtocolRun, readTuiDailySummary, readTuiWhatsNew } from '../../../../lib/tui/service'
import type { StartProtocolRunResult, ProtocolRunSnapshot } from '../../../../lib/agentProtocol'
import { createTuiRunLaunchService } from '../../shell/runLaunchService'
import { liveService } from '../../shell/liveServices'
import type { TuiThemeMode } from '../../../theme'
import type { DailySummaryRange } from '../../../../lib/dailySummary'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { ComposerSending } from './sending'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { Later } from './later'

const HOST_PALETTE_COMMAND_IDS: ReadonlySet<string> = new Set(COMMANDS.map((command) => command.id))

export type PluginHost = ReturnType<typeof usePluginHost>

export function usePluginHost({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  rail,
  composer,
  geometry,
  reader,
  sessionActions,
  creation,
  sending,
  position,
  presentation,
  layouts,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  rail: RailModel
  composer: ComposerModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  sessionActions: SessionActions
  creation: SessionCreation
  sending: ComposerSending
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  later: Later
}) {
  const { pendingStartupCommand, selectedSessionKey } = props
  const { setScopedRepositoryOverlay, provider, providerInstanceId, themeMode, density, windowSurfaces, popoverTabs } = shell
  const {
    setVelocityScrollEnabled,
    surfacePanelOpen,
    setSurfacePanelOpen,
    surfacePanelFocused,
    setSurfacePanelFocused,
    surfacePanel,
    setSurfacePanel,
    sessions,
    setSessions,
    showToolCalls,
    sessionDetail,
  } = selection
  const {
    setError,
    setEditorInitialPath,
    setEditorInitialLine,
    pluginOverlay,
    setPluginOverlay,
    setPluginOpenRequests,
    setCoordWatchIds,
    coordWatchStateRef,
    setCoordBoardRunId,
    setCheckpointFocusPrompt,
    composerOwnerKey,
    setComposerActive,
    setComposerWindowOpen,
    composerDraft,
    setComposerDraft,
    setComposerMentionAttachments,
    setComposerPromptParts,
    composerSendStartedAt,
    pendingPermissions,
    reattachedRunning,
    tuiEffortCell,
    tuiModelOverrideCell,
    openTabSessions,
    setOpenTabSessions,
    composerAccessories,
    composerInterruptPendingRef,
    composerTextareaRef,
    selectedSessionKeyRef,
    composerDraftRef,
  } = interaction
  const { selectedSession } = lifecycle
  const { composerTargetSession, composerTargetSessionIdentity, canUseChannelBridge, canUseIdeBridge, attentionItemsCell, sidebarSessionActivityCell } =
    attention
  const { gitRepoCwd } = rail
  const { applyComposerSnapshot, visibleComposerSending, visibleAwaitingPersistedTurn, visibleComposerErrorCell } = composer
  const { focusedWindowSurface } = geometry
  const { chooseTheme } = reader
  const { selectTabSession, openTeammatesPanel } = sessionActions
  const { openCoordinationAgentSession, terminalFocusedRef } = creation
  const { sendComposerMessage } = sending
  const { showNotice } = position
  const {
    showToggleOutcome,
    rememberComposerCursor,
    insertComposerTextAtCursor,
    toggleComposerBridgeRoute,
    toggleComposerIdeRoute,
    openSessionAtMessage,
    goToSession,
  } = presentation
  const { openSessionMenuDialog, runDeferredSessionCommand } = layouts

  // Where the ⧉ button puts a popover: one menu for every popover — Git, Files
  // and pull requests included, which are side-panel surface kinds as well.
  // A plugin command opens its surface: in the window already showing it for
  // this pin when there is one (the open-popover effect routes it), else as an overlay.
  // `session` is the one the command is for (a pane's, a slash command's
  // target); by default the selected one.
  const sendAccessoryDraft = useStableEvent((text: string) => {
    composerTextareaRef.current?.setText('')
    composerTextareaRef.current?.extmarks.clear()
    setComposerDraft('')
    setComposerMentionAttachments([])
    setComposerPromptParts([])
    return sendComposerMessage(text)
  })
  const stageAccessoryDraft = useStableEvent((text: string, original: string) => {
    const current = composerTextareaRef.current?.plainText ?? composerDraftRef.current
    const next = mergeComposerRewrite(current, original, text)
    composerTextareaRef.current?.setText(next)
    setComposerDraft(next)
    setComposerActive(true)
  })
  const hasComposerError = useDerived([visibleComposerErrorCell], () => Boolean(visibleComposerErrorCell.get()))
  const accessoryTurn = useComposerTurnContext(
    composerTargetSession ?? selectedSession,
    (visibleComposerSending || reattachedRunning) && !visibleAwaitingPersistedTurn,
    pendingPermissions.length > 0 || hasComposerError || composerInterruptPendingRef.current,
    composerSendStartedAt,
  )
  const composerAccessoryServices = useMemo(
    () => ({ composer: { sendDraft: sendAccessoryDraft, stageDraft: stageAccessoryDraft }, commands: { run: runDeferredSessionCommand } }),
    [sendAccessoryDraft, stageAccessoryDraft, runDeferredSessionCommand],
  )
  const executeSessionPluginAction = usePluginCommands('tui', tuiPluginCommands, composerOwnerKey)
  const executeApplicationPluginAction = usePluginCommands('tui', tuiPluginCommands, 'application')
  const executeRepositoryPluginAction = usePluginCommands('tui', tuiPluginCommands, gitRepoCwd)
  const runPluginCommand = useStableEvent(
    (command: ResolvedPluginCommand, session: Session | null = selectedSession, input?: import('../../../../lib/plugins/commands').PluginCommandInput) => {
      if (command.handler) {
        if (
          (command.services.includes('composer-accessories') || command.services.includes('bridge-routing')) &&
          session &&
          sessionKey(session) !== (composerTargetSession ? sessionKey(composerTargetSession) : null)
        ) {
          openSessionMenuDialog(session, command.id)
          return
        }
        if (!isPluginEnabled(command.pluginId)) {
          showNotice('info', `${command.label} is off · turn its plugin on in Plugins`)
          return
        }
        const notices = { show: (kind: NoticeTone, text: string) => showNotice(kind, text) }
        const target = {
          session: command.scope === 'application' ? null : session,
          cwd: command.scope === 'application' ? null : session?.cwd || gitRepoCwd || null,
        }
        const run =
          command.scope === 'application'
            ? executeApplicationPluginAction
            : command.scope === 'repository'
              ? executeRepositoryPluginAction
              : executeSessionPluginAction
        const source = session && later.pluginSelectedDetail.key === sessionKey(session) ? later.pluginSelectedDetail.read() : undefined
        void run(
          command.id,
          target,
          command.scope === 'session' && session
            ? {
                ...(canUseChannelBridge || canUseIdeBridge
                  ? {
                      'bridge-routing': {
                        ...(canUseChannelBridge ? { channel: { toggle: toggleComposerBridgeRoute } } : {}),
                        ...(canUseIdeBridge ? { ide: { toggle: toggleComposerIdeRoute } } : {}),
                      },
                    }
                  : {}),
                'composer-accessories': {
                  open: (id, request) => {
                    if (!composerAccessories.controller.open(id, request)) throw new Error(`Composer accessory unavailable: ${id}`)
                  },
                },
                transcript: {
                  read: async () => source?.threadedMessages ?? (await readTuiSessionDetailAsync(session, density, showToolCalls)).threadedMessages,
                },
                composer: {
                  insertText: (text) => {
                    insertComposerTextAtCursor(text)
                    setComposerActive(true)
                  },
                  replaceText: (text) => {
                    applyComposerSnapshot({ text, attachments: [], promptParts: [], cursorOffset: text.length })
                    setComposerActive(true)
                  },
                },
                schedules: tuiSchedules,
                commands: {
                  run: (id) => {
                    runCommandForPlugin(id)
                  },
                },
                notices,
              }
            : { notices },
          input,
        ).catch((error) => {
          if (!(error instanceof Error && error.name === 'AbortError')) showNotice('error', error instanceof Error ? error.message : 'Plugin command failed')
        })
        return
      }
      if (isPluginSurfaceId(command.opens)) setScopedRepositoryOverlay(null)
      if (isPluginSurfaceId(command.opens) && pluginSurfaceWants(command.opens, 'composer')) rememberComposerCursor()
      runRunPluginCommand(
        {
          selectedSession,
          showNotice,
          pluginServiceGaps: later.pluginServiceGaps,
          gitRepoCwd,
          setEditorInitialPath,
          setEditorInitialLine,
          setCheckpointFocusPrompt,
          setCoordBoardRunId,
          openTeammatesPanel,
          setSurfacePanelOpen,
          setSurfacePanelFocused,
          setSurfacePanel,
          setPluginOpenRequests,
          setPluginOverlay,
        },
        command,
        session,
      )
    },
  )
  later.runPluginCommand = runPluginCommand
  const runPluginCommandId = useStableEvent((id: string, session?: Session | null) => {
    const command = getPluginCommand(id)
    if (command) runPluginCommand(command, session === undefined ? selectedSession : session)
  })
  later.runPluginCommandId = runPluginCommandId
  useEffect(() => {
    const command = pendingStartupCommand.current
    pendingStartupCommand.current = undefined
    const surface = command ? getPluginCommand(command) : undefined
    if (surface && !surface.handler && surface.scope === 'application') runPluginCommandId(surface.id)
  }, [pendingStartupCommand, runPluginCommandId])
  const runComposerWindowWidgetCommand = useStableEvent((id: string) => {
    setComposerWindowOpen(false)
    runPluginCommandId(id)
  })
  // The linked pull request: auto-linked when this transcript shows it being
  // opened, and acted on from the window's bottom border, the menu or the palette.
  useSessionPrAutoLink(selectedSession, sessionDetail, setSessions)
  const sessionPr = useSessionPrActions({
    openReview: (session) => runPluginCommandId('pull-requests', session),
    selectSession: (session) => selectTabSession(session),
    composerTargetSession,
    insertPrompt: (text) => {
      insertComposerTextAtCursor(text)
      setComposerActive(true)
      showNotice('info', 'Added to composer — review it, then send')
    },
    notify: (message) => showNotice('info', message),
  })
  later.sessionPr = sessionPr
  // What a plugin view's runCommand reaches: another plugin's command, or a host
  // command a plugin may ask for by id. Plugins never import each other.
  const runCommandForPlugin = useStableEvent((id: string): boolean => {
    const command = getPluginCommand(id)
    if (command) {
      runPluginCommand(command)
      return true
    }
    // A host command runs as the palette would run it (`runCommand` promises both kinds).
    if (HOST_PALETTE_COMMAND_IDS.has(id)) {
      later.executeCommandPalette(id)
      return true
    }
    return false
  })
  const { control: activityControl, resume: resumeActivity } = useActivityControl({
    sessions,
    openTabSessions,
    selectedSessionKeyRef,
    goToSession,
    runCommand: runPluginCommandId,
    composerTargetSession,
    composerTargetSessionIdentity,
    composerTextareaRef,
    composerDraftRef,
    applyComposerSnapshot,
    setComposerActive,
    showNotice,
  })
  const modOpenFile = useStableEvent((path: string, line?: number) => later.openEditorAt(path, line ?? null))
  const modAppActions = useMemo(
    () => ({ runCommand: runCommandForPlugin, openSession: openSessionAtMessage, openFile: modOpenFile, readFocus: () => terminalFocusedRef.current }),
    [runCommandForPlugin, openSessionAtMessage, modOpenFile],
  )
  // Selection changes independently of the session catalogue.
  const modSessionsCell = useDerivedCell<import('../../../../lib/plugins/modApp').ModAppSnapshot['sessions']>(
    [sidebarSessionActivityCell],
    () => {
      const sidebarSessionActivity = sidebarSessionActivityCell.get()
      const byKey = new Map(sessions.map((session) => [sessionKey(session), session]))
      for (const session of openTabSessions) byKey.set(sessionKey(session), session)
      return Array.from(byKey, ([key, session]) => {
        const activity = sidebarSessionActivity.get(key)
        return {
          key,
          title: formatSessionTitle(session),
          cwd: session.cwd || null,
          activity: activity === 'needs-input' || activity === 'running' || activity === 'waiting' ? activity : 'idle',
          target: { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId },
        }
      })
    },
    [sessions, openTabSessions],
  )
  const modAppSnapshot = useMemo<React.ComponentProps<typeof ModAppPublisher>['snapshot']>(
    () =>
      ({
        renderer: 'tui',
        cwd: gitRepoCwd || null,
        theme: themeMode,
        focused: terminalFocusedRef.current,
        focusedSurface: pluginOverlay ?? (surfacePanelOpen && surfacePanelFocused ? activeSurface(surfacePanel)?.kind : null) ?? focusedWindowSurface ?? null,
        surfaces: [
          ...new Set([
            ...windowSurfaces,
            ...popoverTabs,
            ...(pluginOverlay ? [pluginOverlay] : []),
            ...(surfacePanelOpen ? surfacePanel.surfaces.map((surface) => surface.kind) : []),
          ]),
        ].map((id) => ({
          id,
          placement:
            id === pluginOverlay
              ? 'overlay'
              : surfacePanelOpen && surfacePanel.surfaces.some((surface) => surface.kind === id)
                ? 'panel'
                : popoverTabs.includes(id)
                  ? 'tab'
                  : 'window',
        })),
        selectedKey: selectedSessionKey,
      }) as const,
    [
      gitRepoCwd,
      themeMode,
      pluginOverlay,
      surfacePanelOpen,
      surfacePanel,
      surfacePanelFocused,
      focusedWindowSurface,
      windowSurfaces,
      popoverTabs,
      selectedSessionKey,
    ],
  )
  const toggleVelocityScroll = useStableEvent(() => {
    setVelocityScrollEnabled((v) => {
      const next = !v
      showToggleOutcome('Velocity scroll', next)
      void writeTuiVelocityScroll(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store velocity scroll'))
      return next
    })
  })
  const registerAcceptedRun = useStableEvent((result: StartProtocolRunResult) => {
    const now = Date.now()
    const drafts: Session[] = result.sessions.map((session) => ({ ...session, createdAt: now, lastModified: now }))
    setOpenTabSessions((previous) => {
      const seen = new Set(previous.map(sessionKey))
      return [...previous, ...drafts.filter((session) => !seen.has(sessionKey(session)))]
    })
    coordWatchStateRef.current.set(result.snapshot.run.id, { status: result.snapshot.run.status, blockedAgents: new Set() })
    setCoordWatchIds((previous) => (previous.includes(result.snapshot.run.id) ? previous : [...previous, result.snapshot.run.id]))
  })
  const revealAcceptedRun = useStableEvent((snapshot: ProtocolRunSnapshot) => {
    if (!isPluginEnabled('coordination')) return
    setCoordBoardRunId(snapshot.run.id)
    const lead = snapshot.agents.find((agent) => agent.role === 'lead')
    if (lead) openCoordinationAgentSession(lead)
    setPluginOverlay('coordination')
  })
  const runLaunchCell = useDerivedCell(
    [tuiModelOverrideCell, tuiEffortCell],
    () => {
      const tuiModelOverride = tuiModelOverrideCell.get(),
        tuiEffort = tuiEffortCell.get()
      const suggestedProvider = provider === 'all' ? (selectedSession?.provider ?? 'claude') : provider
      return createTuiRunLaunchService(startTuiProtocolRun, registerAcceptedRun, {
        provider: suggestedProvider,
        providerInstanceId: selectedSession?.provider === suggestedProvider ? selectedSession.providerInstanceId : (providerInstanceId ?? undefined),
        model: tuiModelOverride[selectedSessionKey ?? ''] || undefined,
        effort: tuiEffort === 'auto' ? undefined : tuiEffort,
        prompt: composerDraft.trim() || selectedSession?.firstPrompt || '',
      })
    },
    [provider, providerInstanceId, selectedSession, selectedSessionKey, composerDraft, registerAcceptedRun],
  )
  const runLaunchService = useMemo(() => liveService(runLaunchCell), [runLaunchCell])
  const choosePluginTheme = useStableEvent((mode: TuiThemeMode) => chooseTheme(mode))
  // The inbox changes while a summary is open; each read files what it holds at the ask.
  const readPluginDailySummary = useStableEvent((range: DailySummaryRange, signal?: AbortSignal) => {
    const attentionItems = attentionItemsCell.get()
    signal?.throwIfAborted()
    return readTuiDailySummary({
      range,
      waiting: attentionItems.map((item) => ({ provider: item.provider, sessionId: item.sessionId, kind: item.kind, text: item.title })),
    })
  })
  const readPluginWhatsNew = useStableEvent((options?: { cwd?: string; limit?: number }, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    return readTuiWhatsNew({ cwd: options?.cwd ?? selectedSession?.cwd ?? undefined, limit: options?.limit })
  })

  return {
    accessoryTurn,
    composerAccessoryServices,
    runPluginCommand,
    runPluginCommandId,
    runComposerWindowWidgetCommand,
    sessionPr,
    runCommandForPlugin,
    activityControl,
    resumeActivity,
    modAppActions,
    modSessionsCell,
    modAppSnapshot,
    toggleVelocityScroll,
    registerAcceptedRun,
    revealAcceptedRun,
    runLaunchService,
    choosePluginTheme,
    readPluginDailySummary,
    readPluginWhatsNew,
  } as const
}

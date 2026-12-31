/** @jsxImportSource @opentui/react */
// New sessions, forks, rewinds and handoffs, and the Coordinator's sessions.
import { useCell, useDerivedCell, useCellEffect } from '../../cell'
import { useStableEvent } from '../../useStableEvent'
import { type InlineTextSegment, inlineSegmentIndexAt, inlineSegmentActionAt } from '../inlineText'
import { type Rect, sameRect } from '../backdropHole'
import { useLayoutEffect, useEffect, useRef, useMemo } from 'react'
import { LayoutEvents } from '@opentui/core'
import type { AgentProvider, Session } from '../../../../lib/types'
import { enabledNewSessionProviders } from '../../NewSessionModal'
import { isPluginEnabled } from '../../../../lib/plugins/enablement'
import { NEW_SPACE_ID } from '../../SpacesNavigation'
import { runPrepareCreatedSessionForComposer, runForkIntoNewSession, runStartFreshSession } from '../actions/sessionData'
import { sessionKey } from '../sessionList'
import type { RewindCandidate } from '../../rewindTargets'
import { runRewindConversationToPrompt, runHandoffToProvider } from '../actions/interaction'
import {
  listTuiCheckpoints,
  restoreTuiCheckpoint,
  runTuiSessionAction,
  listTuiProtocolRuns,
  stopTuiProtocolRun,
  cleanupTuiProtocolRunWorktrees,
} from '../../../../lib/tui/service'
import { checkpointForPrompt } from '../../../../lib/rewindCheckpoint'
import { runRunTuiLocalCommand } from '../actions/commandPalette'
import { useProgramStatus } from '../../programStatus'
import { NATIVE_OSC_ENABLED } from '../timing'
import type { ProtocolAgent, ProtocolRunSnapshot } from '../../../../lib/agentProtocol'
import { resolveCoordinationTranscriptTarget } from '../../splitPaneState'
import { runWatchCoordinatorRun, runWatchCoordinationAgentSessions } from '../actions/coordination'
import { toBmpSafe } from '../../bmp'
import { tuiActivityFeed } from '../../../../lib/plugins/activityFeed'
import { readGitSummaryCached } from '../../gitSummaryCache'
import { tuiNotifications } from '../../../../lib/plugins/notifications'
import { tuiFocus } from '../../shell/focusService'
import { tuiIde } from '../../shell/ideService'
import type { PluginApplicationServices } from '../../../../lib/plugins/application'
import { type PendingPermission, initialQuestionState } from '../../../../lib/permissions'
import { useApplicationPlugins } from '../../../../lib/plugins/useApplicationPlugins'
import { tuiApplicationPlugins } from '../../shell/applicationPlugins'
import { formatSessionTitle } from '../../../format'
import { freezeActivitySessions } from '../../../../lib/plugins/applicationHost'
import { pluginWaiting } from '../../../../lib/plugins/runtimeActivity'
import { runRendererListenersEffect } from '../effects/app'
import { runCoordWatchEffect } from '../effects/coordination'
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
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { Later } from './later'

export type SessionCreation = ReturnType<typeof useSessionCreation>

export function useSessionCreation({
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
  views,
  sessionActions,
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
  views: ViewSettings
  sessionActions: SessionActions
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey } = props
  const {
    workspaceCwd,
    setWorkspaceLaunched,
    setWorkspaceHasSession,
    setSpacesMenuOpen,
    openSpaces,
    writeWorkspaceDraft,
    renderer,
    provider,
    providerInstanceId,
    providerInstances,
    setFullscreenMode,
    splitPaneCount,
    setSplitPaneCount,
    splitPinnedKeys,
    setSplitPinnedKeys,
    splitOrientation,
    splitReaderShare,
    setWindowSplitTree,
    setCoordinatorWorkspace,
    setCoordinatorWorkspaceRunId,
    watchedRosterRef,
    setWindowSurfacePeek,
    setWindowSurfaces,
    setWindowOrder,
    setContextMenu,
    setWindowZoom,
    setSplitFocusIndex,
    setComposerPreferredTargetKey,
    setComposerPreparingTargetKey,
    composerPreparingTargetKeyRef,
  } = shell
  const { sessions, runningSessionsCell, waitingSessionsCell, brumbyAttentionNotesCell, otherWorkspaceOpenSessions, setSelectedSessionKey, sessionDetail } =
    selection
  const {
    setError,
    setFocusedPane,
    setExitConfirmOpen,
    newSessionModalOpen,
    setNewSessionModalOpen,
    newSessionProviderCell,
    setNewSessionProvider,
    newSessionCwdCell,
    setNewSessionCwd,
    newSessionBusyCell,
    setNewSessionBusy,
    setFolderPickerForNewSession,
    backgroundPromptsCell,
    setBackgroundPrompts,
    coordWatchIdsCell,
    setCoordWatchIds,
    coordWatchStateRef,
    coordinationActionBusyCell,
    setCoordinationActionBusy,
    setSessionSearchMode,
    contextUsageCell,
    setComposerActive,
    composerWindowOpen,
    setComposerDraft,
    setComposerRewindItems,
    setComposerRewindIndex,
    composerLiveSlashCommandsCell,
    composerSendState,
    setPendingPermissions,
    pendingPermissions,
    reattachedRunningRef,
    setQuestionFocusIndex,
    setQuestionOptionIndex,
    setQuestionSelections,
    setQuestionFreeformAnswers,
    setQuestionFreeformEditing,
    questionPermissionIdRef,
    setLocalCommandOutputs,
    runningRegistryReady,
    tuiEffortCell,
    tuiAddedDirsByKeyCell,
    setTuiAddedDirsByKey,
    setCodexCollaborationMode,
    tuiModelOverrideCell,
    openTabSessions,
    setOpenTabSessions,
    loader,
    composerTextareaRef,
    sessionDetailMtimeRef,
  } = interaction
  const { sessionsByKeyRef, selectedSession } = lifecycle
  const { composerTargetSession, teamAttention, sidebarSessionActivityCell, composerPermissionModeCell } = attention
  const { gitRepoCwd } = rail
  const {
    composerCurrentModelCell,
    composerWorkingDirectory,
    pluginStripItemsCell,
    fetchComposerAffordances,
    editComposerInExternalEditor,
    mainContentHeight,
    readerAreaWidth,
  } = composer
  const { windowTargets } = geometry
  const { refreshSessions, refreshSelectedSessionDetail } = reader
  const { openModelPicker, switchComposerModel, setFastMode } = views
  const { selectTabSession, openDiagnostics } = sessionActions

  // A click on the composer's status row acts on the segment under the pointer:
  // model and effort open the model picker, the folder shows its full path, and
  // the branch and change counts open the Git view for the composer's session.
  const composerStatusHoverCell = useCell<{ site: 'chat' | 'dock'; index: number } | null>(null),
    setComposerStatusHover = composerStatusHoverCell.set
  const hoverComposerStatus = useStableEvent(
    (site: 'chat' | 'dock', event: { x: number; currentTarget: { x: number } | null }, segments: InlineTextSegment[], width: number) => {
      const index = inlineSegmentIndexAt(segments, width, event.x - (event.currentTarget?.x ?? 0))
      const next = index !== null && segments[index]?.action ? { site, index } : null
      setComposerStatusHover((current) => (current?.site === next?.site && current?.index === next?.index ? current : next))
    },
  )
  const clickComposerStatus = useStableEvent(
    (
      event: { button: number; x: number; y: number; currentTarget: { x: number } | null; stopPropagation: () => void },
      segments: InlineTextSegment[],
      width: number,
    ) => {
      if (event.button !== 0) return
      const action = inlineSegmentActionAt(segments, width, event.x - (event.currentTarget?.x ?? 0))
      if (!action) return
      event.stopPropagation()
      if (action === 'model') void openModelPicker()
      else if (action === 'analytics') later.runPluginCommandId('analytics', composerTargetSession)
      else if (action.startsWith('popover:')) {
        const popover = pluginStripItemsCell.get().find((item) => item.part === action.slice('popover:'.length))?.popover
        if (popover)
          setContextMenu({
            x: event.x,
            y: event.y,
            title: popover.title ?? 'Details',
            items: [
              ...popover.rows.map((row) => ({
                label: row.label ?? row.value ?? '',
                ...(row.label && row.value ? { value: row.value } : {}),
                ...(row.tone ? { tone: row.tone } : {}),
                ...(row.heading ? { heading: true } : { inert: true }),
                run: () => {},
              })),
              ...(popover.footer ? [{ label: popover.footer, tone: 'dim' as const, inert: true, run: () => {} }] : []),
            ],
          })
      } else if (action.startsWith('plugin:')) later.runPluginCommandId(action.slice('plugin:'.length), composerTargetSession)
      else if (action === 'path') later.showNotice('info', composerWorkingDirectory ?? 'No working directory', 10_000)
      else later.runPluginCommandId('git', composerTargetSession)
    },
  )

  // The composer window's backdrop leaves the spaces rail uncovered (see backdropHole.ts). The rail's rect
  // is read on every layout pass while the window is open — a rail that just mounted or grew has no
  // geometry until layout runs — and the listener is gone while the window is closed.
  const composerBackdropHoleCell = useCell<Rect | null>(null),
    setComposerBackdropHole = composerBackdropHoleCell.set
  useLayoutEffect(() => {
    if (!composerWindowOpen) return
    const measure = () => {
      const rail = renderer.root.findDescendantById('spaces-rail')
      const next = rail && rail.visible !== false && rail.width > 0 ? { x: rail.x, y: rail.y, width: rail.width, height: rail.height } : null
      setComposerBackdropHole((current) => (sameRect(current, next) ? current : next))
    }
    measure()
    renderer.root.on(LayoutEvents.LAYOUT_CHANGED, measure)
    return () => {
      renderer.root.off(LayoutEvents.LAYOUT_CHANGED, measure)
    }
  }, [composerWindowOpen, renderer])

  // A chat tied to no repository (lib/scratchSessions.ts): the dialog's Scratch row.
  const newSessionScratchCell = useCell(false),
    setNewSessionScratch = newSessionScratchCell.set
  useEffect(() => {
    if (!newSessionModalOpen) setNewSessionScratch(false)
  }, [newSessionModalOpen])

  const openNewSessionModal = useStableEvent(() => {
    setNewSessionScratch(false)
    const defaultProvider: AgentProvider = provider === 'all' ? (selectedSession?.provider ?? 'claude') : provider
    const choices = enabledNewSessionProviders()
    setNewSessionProvider(choices.includes(defaultProvider) ? defaultProvider : (choices[0] ?? 'claude'))
    setNewSessionCwd(selectedSession?.cwd ?? process.cwd())
    setNewSessionBusy(false)
    setFolderPickerForNewSession(false)
    setNewSessionModalOpen(true)
  })

  const openNewScratchSession = useStableEvent(() => {
    openNewSessionModal()
    setNewSessionScratch(true)
  })

  const cycleNewSessionProvider = useStableEvent((direction: 1 | -1) => {
    setNewSessionProvider((current) => {
      const choices = enabledNewSessionProviders()
      const index = Math.max(0, choices.indexOf(current))
      return choices[(index + direction + choices.length) % choices.length] ?? current
    })
  })

  const openNewSessionFolderPicker = useStableEvent(() => {
    if (!isPluginEnabled('files')) {
      later.showNotice('info', 'Folder browsing needs Files · turn it on in Plugins')
      return
    }
    setFolderPickerForNewSession(true)
  })

  const handleNewSessionFolderSelected = useStableEvent((path: string) => {
    setFolderPickerForNewSession(false)
    // The picker was opened from "New space": hand the folder back to it.
    if (folderPickerForSpaceRef.current) {
      folderPickerForSpaceRef.current = false
      setSpacesPickedFolder(path)
      openSpaces(NEW_SPACE_ID)
      return
    }
    setNewSessionCwd(path)
  })
  // The Spaces manager's "New space" borrows the new-session folder picker. Both take keys ahead of the
  // workspace, and the manager's come first, so it closes while the picker is up and reopens with the result.
  const folderPickerForSpaceRef = useRef(false)
  const spacesPickedFolderCell = useCell<string | undefined>(),
    setSpacesPickedFolder = spacesPickedFolderCell.set
  const browseFolderForSpace = useStableEvent((from: string) => {
    if (!isPluginEnabled('files')) {
      later.showNotice('info', 'Folder browsing needs Files · turn it on in Plugins')
      return
    }
    folderPickerForSpaceRef.current = true
    setSpacesMenuOpen(false)
    setNewSessionCwd(from.trim() || process.cwd())
    setFolderPickerForNewSession(true)
  })
  const closeFolderPickerFor = useStableEvent(() => {
    if (!folderPickerForSpaceRef.current) {
      later.closeFolderPicker()
      return
    }
    folderPickerForSpaceRef.current = false
    setFolderPickerForNewSession(false)
    openSpaces(NEW_SPACE_ID)
  })

  const prepareCreatedSessionForComposer = useStableEvent(async (draft: Session) =>
    runPrepareCreatedSessionForComposer(
      {
        composerPreparingTargetKeyRef,
        setComposerPreparingTargetKey,
        refreshSessions,
        provider,
        tuiModelOverride: tuiModelOverrideCell.get(),
        tuiEffort: tuiEffortCell.get(),
        refreshSelectedSessionDetail,
        fetchComposerAffordances,
      },
      draft,
    ),
  )
  later.prepareCreatedSessionForComposer = prepareCreatedSessionForComposer

  const submitNewSession = useStableEvent(() => {
    const newSessionBusy = newSessionBusyCell.get(),
      newSessionProvider = newSessionProviderCell.get(),
      newSessionCwd = newSessionCwdCell.get(),
      newSessionScratch = newSessionScratchCell.get()
    if (newSessionBusy) return
    void startFreshSession(newSessionProvider, newSessionCwd.trim() || workspaceCwd, newSessionScratch)
  })

  const pendingForkSendRef = useRef<{ key: string; text: string } | null>(null)
  const openCreatedSession = useStableEvent(async (draft: Session) => {
    setOpenTabSessions((prev) => (prev.some((s) => sessionKey(s) === sessionKey(draft)) ? prev : [...prev, draft]))
    setSelectedSessionKey(sessionKey(draft))
    setComposerPaneTargetKey(sessionKey(draft))
    setComposerPreferredTargetKey(sessionKey(draft))
    await prepareCreatedSessionForComposer(draft)
    setComposerActive(true)
  })

  // /rewind: return the conversation to just before an earlier prompt and put
  // that prompt back in the composer, as Claude Code's rewind and Codex's
  // backtrack do. Codex and OpenCode rewind in place; the Claude SDK has no
  // in-place conversation rewind, so Claude continues in a fork taken just
  // before the prompt. Files are left as they are — ⇧U's checkpoints restore code.
  const rewindConversationToPrompt = useStableEvent(async (chosen: RewindCandidate) =>
    runRewindConversationToPrompt(
      {
        composerTargetSession,
        sessionDetail,
        composerTextareaRef,
        setComposerDraft,
        setComposerActive,
        sessionDetailMtimeRef,
        loader,
        refreshSelectedSessionDetail,
        showNotice: later.showNotice,
        startFreshSession,
        writeWorkspaceDraft,
        openCreatedSession,
      },
      chosen,
    ),
  )

  // Rewind the conversation, and with `restoreFiles` the working tree too: the
  // checkpoint taken as that prompt's turn began is the file state to return to.
  const rewindToPrompt = useStableEvent(async (chosen: RewindCandidate, options?: { restoreFiles?: boolean }) => {
    const target = composerTargetSession
    const checkpoints = options?.restoreFiles && target?.cwd ? await listTuiCheckpoints(target.cwd).catch(() => []) : []
    const checkpoint = target ? checkpointForPrompt(checkpoints, { sessionId: target.sessionId, text: chosen.text, timestamp: chosen.timestamp }) : null
    if (!(await rewindConversationToPrompt(chosen)) || !options?.restoreFiles || !target?.cwd) return
    if (!checkpoint) {
      later.showNotice('info', 'Rewound the conversation — no checkpoint was taken at that prompt, so files are unchanged', 7000)
      return
    }
    try {
      const result = await restoreTuiCheckpoint(target.cwd, checkpoint.sha, undefined, {
        sessionId: target.sessionId,
        provider: target.provider,
        providerInstanceId: target.providerInstanceId,
      })
      later.showNotice('info', `Rewound conversation and files — ${result.restored} restored, ${result.deleted} removed`, 7000)
    } catch (err) {
      later.showNotice('error', `Rewound the conversation, but restoring files failed: ${err instanceof Error ? err.message : String(err)}`, 8000)
    }
  })

  // /fork: continue in a copy of this conversation, leaving the original as it is.
  const forkIntoNewSession = useStableEvent(async (target: Session, sendInFork?: string) =>
    runForkIntoNewSession(
      {
        showNotice: later.showNotice,
        pendingForkSendRef,
        openCreatedSession,
      },
      target,
      sendInFork,
    ),
  )

  // Create a session and open it with the composer focused — the New Session
  // dialog's action, and what /clear and /new do, as in the native CLIs.
  const startFreshSession = useStableEvent(async (targetProvider: AgentProvider, cwd: string, scratch?: boolean) =>
    runStartFreshSession(
      {
        setWorkspaceHasSession,
        setWorkspaceLaunched,
        newSessionBusy: newSessionBusyCell.get(),
        setNewSessionBusy,
        selectedSession,
        provider,
        providerInstances,
        providerInstanceId,
        openCreatedSession,
        setNewSessionModalOpen,
        showNotice: later.showNotice,
        setError,
      },
      targetProvider,
      cwd,
      scratch,
    ),
  )

  // /handoff <provider>: continue this conversation on another provider. A new
  // session opens in the same folder with the handoff — the brief plus the recent
  // exchange — as its draft, so the user reads it (and edits it) before it is sent.
  const handoffToProvider = useStableEvent(async (target: Session, providerName: string) =>
    runHandoffToProvider(
      {
        showNotice: later.showNotice,
        newSessionBusy: newSessionBusyCell.get(),
        sessionDetail,
        setNewSessionBusy,
        writeWorkspaceDraft,
        openCreatedSession,
      },
      target,
      providerName,
    ),
  )

  // CLI built-ins that are TUI views rather than agent requests. The Claude SDK
  // answers these "isn't available in this environment" (or, for /todos, not at
  // all — it went to the model as prompt text); the native CLIs show them.
  const runTuiLocalCommand = useStableEvent((target: Session, text: string) =>
    runRunTuiLocalCommand(
      {
        startFreshSession,
        setCodexCollaborationMode,
        sendComposerMessage: later.sendComposerMessage,
        showNotice: later.showNotice,
        setComposerActive,
        executeCommandPalette: later.executeCommandPalette,
        editComposerInExternalEditor,
        sessionDetailMtimeRef,
        loader,
        refreshSelectedSessionDetail,
        forkIntoNewSession,
        composerSendState,
        reattachedRunningRef,
        sessionDetail,
        setComposerRewindIndex,
        setComposerRewindItems,
        handoffToProvider,
        composerTextareaRef,
        setComposerDraft,
        runPluginCommandId: later.runPluginCommandId,
        openDiagnostics,
        setFocusedPane,
        setSessionSearchMode,
        setExitConfirmOpen,
        renderer,
        openModelPicker,
        switchComposerModel,
        composerCurrentModel: composerCurrentModelCell.get(),
        contextUsage: contextUsageCell.get(),
        composerPermissionMode: composerPermissionModeCell.get(),
        tuiAddedDirsByKey: tuiAddedDirsByKeyCell.get(),
        setTuiAddedDirsByKey,
        composerLiveSlashCommands: composerLiveSlashCommandsCell.get(),
        setLocalCommandOutputs,
        openEditorAt: later.openEditorAt,
        setFastMode,
      },
      target,
      text,
    ),
  )

  const copyCoordinationJoinCommand = useStableEvent((runId: string) => {
    const attachUrl = process.env.BRUMBY_ATTACH?.trim().replace(/\/+$/, '') || 'http://127.0.0.1:3000'
    const command = `brumby coord worker --join ${runId} --name <name> --provider codex --attach ${attachUrl}`
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.osc52 !== false) {
      renderer.copyToClipboardOSC52(command)
      later.showNotice('info', 'External CLI join command copied', 4000)
    } else {
      later.showNotice('info', command, 8000)
    }
  })

  // Jump from an Agent Operations row straight into that agent's transcript.
  // External MCP participants carry a synthetic `external:` session id with no
  // transcript behind it — refuse those with an honest notice instead of
  // letting the reader fall back to an unrelated session. Sessions the
  // sidebar has not indexed yet (other provider, or not materialised) are
  // pinned as open tabs BEFORE selecting, so resolveSelectedSession can never
  // fall through to sessions[0] and open the wrong agent's transcript.
  const openCoordinationAgentSession = useStableEvent((agent: ProtocolAgent) => {
    const target = resolveCoordinationTranscriptTarget(agent, sessionsByKeyRef.current, Date.now())
    if (target.kind === 'unreadable') {
      later.showNotice('info', target.reason, 5000)
      return
    }
    if (!target.indexed) {
      setOpenTabSessions((prev) => (prev.some((tab) => sessionKey(tab) === target.sessionKey) ? prev : [...prev, target.session]))
    }
    if (windowTargets.some((entry) => entry.key === target.sessionKey)) later.pickWindowTarget(target.sessionKey)
    else {
      selectTabSession(target.session)
      setFocusedPane('messages')
    }
  })
  later.openCoordinationAgentSession = openCoordinationAgentSession

  const watchCoordinatorRun = useStableEvent((snapshot: ProtocolRunSnapshot) =>
    runWatchCoordinatorRun(
      {
        sessionsByKeyRef,
        showNotice: later.showNotice,
        checkpointWindowLayout: later.checkpointWindowLayout,
        watchedRosterRef,
        setCoordinatorWorkspace,
        setCoordinatorWorkspaceRunId,
        setOpenTabSessions,
        selectTabSession,
        setSplitPinnedKeys,
        setSplitPaneCount,
        setWindowOrder,
        setWindowSplitTree,
        setWindowSurfaces,
        setWindowZoom,
        setWindowSurfacePeek,
        setFullscreenMode,
        setSplitFocusIndex,
        setFocusedPane,
      },
      snapshot,
    ),
  )

  // Herdr's everyday view: the lead's chat in the reader and teammates live
  // beside it. Each watched teammate becomes an open tab pinned to a split
  // pane, first in the order given (the panel passes attention order), so the
  // teammate that needs the user is the one that gets a pane when there are
  // more teammates than panes.
  const watchCoordinationAgentSessions = useStableEvent((agents: ProtocolAgent[]) =>
    runWatchCoordinationAgentSessions(
      {
        sessionsByKeyRef,
        selectedSessionKey,
        splitPinnedKeys,
        splitPaneCount,
        showNotice: later.showNotice,
        setOpenTabSessions,
        setSplitPinnedKeys,
        setSplitPaneCount,
        setError,
        splitOrientation,
        mainContentHeight,
        readerAreaWidth,
        splitReaderShare,
      },
      agents,
    ),
  )

  // Desktop-notify a team event (run finished, teammate blocked) — the whole
  // point of a team is walking away while it works.
  const notifyTeamEvent = useStableEvent((title: string, body: string) => {
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.notifications !== false) {
      try {
        renderer.triggerNotification(toBmpSafe(body), toBmpSafe(`brumby · ${title}`))
      } catch {
        // terminal doesn't support OSC notifications — silently ignore
      }
    }
  })

  // Interactive teammates notify on transitions, not on what a read already
  // held (the store baselines each conversation's first read). Herdr's rule for
  // quiet: the user is looking at that team AND the terminal is not known to be
  // blurred — focus is unknown until the terminal reports it, which counts as
  // focused so a terminal without focus reporting is not spammed.
  const terminalFocusedRef = useRef<boolean | null>(null)
  const applicationNotice = useStableEvent((text: string) => later.showNotice('info', text, 6000))
  const applicationServices = useMemo<PluginApplicationServices>(
    () => ({
      activity: tuiActivityFeed,
      repository: {
        readGit: (cwd) => readGitSummaryCached(cwd, { maxAgeMs: 4_000 }),
        readProof: async (cwd, signal) => (await import('../../shell/proofService')).tuiProof.read(cwd, signal),
      },
      permissions: {
        respond: async (target, permissionId, response) => {
          await runTuiSessionAction({ sessionId: target.sessionId, provider: target.provider, providerInstanceId: target.providerInstanceId } as Session, {
            action: 'respondPermission',
            permissionId,
            response,
            provider: target.provider,
          })
          // The ask is answered; drop it now rather than waiting for the next registry poll.
          setPendingPermissions((prev) => prev.filter((entry) => entry.id !== permissionId))
          setBackgroundPrompts((prev) => prev.filter((entry) => entry.id !== permissionId))
        },
        answer: async (target, permissionId, answers) => {
          await runTuiSessionAction({ sessionId: target.sessionId, provider: target.provider, providerInstanceId: target.providerInstanceId } as Session, {
            action: 'respondQuestion',
            permissionId,
            answers,
            provider: target.provider,
          })
          setPendingPermissions((prev) => prev.filter((entry) => entry.id !== permissionId))
          setBackgroundPrompts((prev) => prev.filter((entry) => entry.id !== permissionId))
        },
      },
      notifications: {
        ...tuiNotifications.service,
        notice: applicationNotice,
        desktop: notifyTeamEvent,
      },
      focus: tuiFocus,
      ide: tuiIde,
    }),
    [applicationNotice, notifyTeamEvent],
  )
  const pendingAsksByKeyCell = useDerivedCell(
    [backgroundPromptsCell],
    () => {
      const backgroundPrompts = backgroundPromptsCell.get()
      const byKey = new Map<string, PendingPermission[]>()
      for (const ask of [...pendingPermissions, ...backgroundPrompts]) {
        if (!ask.sessionId || !ask.provider) continue
        const key = sessionKey({ sessionId: ask.sessionId, provider: ask.provider, providerInstanceId: ask.providerInstanceId } as Session)
        const list = byKey.get(key) ?? []
        if (!list.some((entry) => entry.id === ask.id)) byKey.set(key, [...list, ask])
      }
      return byKey
    },
    [pendingPermissions],
  )
  useProgramStatus(renderer, runningSessionsCell, pendingAsksByKeyCell, NATIVE_OSC_ENABLED && runningRegistryReady)
  const { publish: publishApplicationActivity, observesActivity } = useApplicationPlugins('tui', tuiApplicationPlugins, applicationServices)
  const activitySessionsCell = useDerivedCell(
    [runningSessionsCell, waitingSessionsCell, brumbyAttentionNotesCell],
    () => {
      const runningSessions = runningSessionsCell.get(),
        waitingSessions = waitingSessionsCell.get(),
        brumbyAttentionNotes = brumbyAttentionNotesCell.get()
      if (!runningRegistryReady || !observesActivity) return null
      // A turn in another workspace may be in neither this listing nor these tabs: it is named from that
      // workspace's open sessions, and failing that by the registry's own reference, so it can still be opened.
      const listed = new Map(
        [...otherWorkspaceOpenSessions, ...openTabSessions, ...sessions].map((session) => [
          sessionKey(session),
          {
            key: sessionKey(session),
            title: formatSessionTitle(session),
            cwd: session.cwd ?? (null as string | null),
            target: { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId },
          },
        ]),
      )
      for (const ref of [...runningSessions, ...waitingSessions, ...brumbyAttentionNotes]) {
        const key = sessionKey(ref)
        if (!listed.has(key))
          listed.set(key, {
            key,
            title: '',
            cwd: null,
            target: { provider: ref.provider ?? 'claude', providerInstanceId: ref.providerInstanceId, sessionId: ref.sessionId },
          })
      }
      // Focus and selection publish independently of session metadata.
      // Freeze once so observers can reuse the same immutable catalogue.
      return freezeActivitySessions([...listed.values()])
    },
    [runningRegistryReady, observesActivity, sessions, openTabSessions, otherWorkspaceOpenSessions],
  )
  useCellEffect(
    [activitySessionsCell, sidebarSessionActivityCell, pendingAsksByKeyCell],
    () => {
      const activitySessions = activitySessionsCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get(),
        pendingAsksByKey = pendingAsksByKeyCell.get(),
        waitingSessions = waitingSessionsCell.get()
      if (!activitySessions) return
      const publish = () =>
        publishApplicationActivity({
          now: Date.now(),
          activity: sidebarSessionActivity,
          sessions: activitySessions,
          selectedKey: selectedSessionKey,
          focused: terminalFocusedRef.current,
          cwd: gitRepoCwd || workspaceCwd || null,
          pending: pendingAsksByKey,
          teams: teamAttention,
          waiting: pluginWaiting(waitingSessions),
          started: new Map([...later.runningRegistryByKeyRef.current].flatMap(([key, entry]) => (entry.startedAt ? [[key, entry.startedAt] as const] : []))),
        })
      publish()
      // Coming back to the terminal is seeing the conversation in front of you.
      const focused = () => {
        terminalFocusedRef.current = true
        publish()
      }
      renderer.on('focus', focused)
      // Running times and long-turn rows move with the clock, not with any state here.
      const timer = sidebarSessionActivity.size ? setInterval(publish, 30_000) : undefined
      return () => {
        renderer.off('focus', focused)
        clearInterval(timer)
      }
    },
    [selectedSessionKey, publishApplicationActivity, teamAttention, gitRepoCwd, workspaceCwd],
  )

  useEffect(
    () =>
      runRendererListenersEffect({
        terminalFocusedRef,
        renderer,
        showNotice: later.showNotice,
        notifyTeamEvent,
      }),
    [renderer],
  )

  // Watch active runs started this session: notify on terminal status and on
  // newly blocked teammates, then drop finished runs from the watch list.
  useCellEffect([coordWatchIdsCell], () =>
    runCoordWatchEffect({
      coordWatchIds: coordWatchIdsCell.get(),
      coordWatchStateRef,
      setCoordWatchIds,
      showNotice: later.showNotice,
      notifyTeamEvent,
    }),
  )

  // Palette actions resolve the latest run on demand — the interactive board
  // (CoordinationPopover) has its own run-scoped stop/cleanup keys.
  const stopActiveCoordinatedRun = useStableEvent(async () => {
    const coordinationActionBusy = coordinationActionBusyCell.get()
    if (coordinationActionBusy) return
    setCoordinationActionBusy(true)
    try {
      const runs = await listTuiProtocolRuns(1)
      const runId = runs[0]?.id
      if (!runId) {
        later.showNotice('info', 'No coordinated run to stop', 3000)
        return
      }
      await stopTuiProtocolRun(runId)
      later.showNotice('info', 'Stopped coordinated run', 4000)
    } catch (err) {
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to stop coordinated run')
    } finally {
      setCoordinationActionBusy(false)
    }
  })

  const cleanupCompletedCoordinatedRunWorktrees = useStableEvent(async () => {
    const coordinationActionBusy = coordinationActionBusyCell.get()
    if (coordinationActionBusy) return
    setCoordinationActionBusy(true)
    try {
      const runs = await listTuiProtocolRuns(1)
      const runId = runs[0]?.id
      if (!runId) {
        later.showNotice('info', 'No coordinated run to clean up', 3000)
        return
      }
      const result = await cleanupTuiProtocolRunWorktrees(runId)
      const removed = result.results.filter((entry) => entry.status === 'removed').length
      const skipped = result.results.filter((entry) => entry.status === 'skipped').length
      const failed = result.results.filter((entry) => entry.status === 'failed').length
      later.showNotice(
        'info',
        `Cleaned ${removed} worktree${removed === 1 ? '' : 's'}${skipped || failed ? ` · skipped ${skipped} · failed ${failed}` : ''}`,
        5000,
      )
    } catch (err) {
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to clean up worktrees')
    } finally {
      setCoordinationActionBusy(false)
    }
  })

  // Reset picker state whenever the active question prompt changes.
  useEffect(() => {
    const active = pendingPermissions[0]
    const qid = active?.questions && active.questions.length > 0 ? active.id : null
    if (questionPermissionIdRef.current !== qid) {
      questionPermissionIdRef.current = qid
      const initial = initialQuestionState(active?.questions ?? [])
      setQuestionSelections(initial.selections)
      setQuestionFreeformAnswers(initial.freeformAnswers)
      setQuestionFreeformEditing(false)
      setQuestionFocusIndex(0)
      setQuestionOptionIndex(0)
    }
  }, [pendingPermissions])

  return {
    composerStatusHoverCell,
    setComposerStatusHover,
    hoverComposerStatus,
    clickComposerStatus,
    composerBackdropHoleCell,
    newSessionScratchCell,
    setNewSessionScratch,
    openNewSessionModal,
    openNewScratchSession,
    cycleNewSessionProvider,
    openNewSessionFolderPicker,
    handleNewSessionFolderSelected,
    spacesPickedFolderCell,
    setSpacesPickedFolder,
    browseFolderForSpace,
    closeFolderPickerFor,
    prepareCreatedSessionForComposer,
    submitNewSession,
    pendingForkSendRef,
    openCreatedSession,
    rewindToPrompt,
    forkIntoNewSession,
    runTuiLocalCommand,
    copyCoordinationJoinCommand,
    openCoordinationAgentSession,
    watchCoordinatorRun,
    watchCoordinationAgentSessions,
    terminalFocusedRef,
    stopActiveCoordinatedRun,
    cleanupCompletedCoordinatedRunWorktrees,
  } as const
}

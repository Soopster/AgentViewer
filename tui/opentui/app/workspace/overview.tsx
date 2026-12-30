/** @jsxImportSource @opentui/react */
// What the Omni bar and the overview read, and what they can do.
import { pendingOverviewOpen } from './shared'
import { useStableEvent } from '../../useStableEvent'
import type { ShellOverviewAction, ShellOverviewSession, ShellOverviewPr, PluginShellOverview } from '../../../../lib/plugins/shellOverview'
import { EMPTY_COMMAND_PALETTE } from '../commandPaletteState'
import { readGitSummaryCached } from '../../gitSummaryCache'
import type { Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { formatSessionTitle } from '../../../format'
import { useEffect, useRef, useMemo } from 'react'
import { interruptTuiSessionTurn, searchTuiSessionIndex } from '../../../../lib/tui/service'
import { writeClipboard } from '../clipboard'
import { listProjectFiles } from '../../../../lib/projectFiles'
import { runGitCommand } from '../../../../lib/gitNodeProvider'
import { filterComposerMentionFilesAsync } from '../../composerMentionWorkerClient'
import { resolve } from 'node:path'
import { useDerived, useDerivedData, useSteadyDerivedCell } from '../../cell'
import { attentionItemNeedsInput } from '../../AttentionInboxPopover'
import { tightestPlanLimit } from '../../../../lib/sessionStripStats'
import { peekSessionPr, subscribeSessionPr } from '../../sessionPrStore'
import { useBarItems } from '../../../../lib/plugins/useBarItems'
import { tuiBeads } from '../../shell/beadsService'
import { tuiSchedules } from '../../shell/schedulesService'
import { tuiFocus } from '../../shell/focusService'
import { listPluginCommands } from '../../../../lib/plugins/catalog'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { PluginHost } from './pluginCommands'
import type { Later } from './later'

export type ShellOverview = ReturnType<typeof useShellOverview>

export function useShellOverview({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
  composer,
  views,
  sessionActions,
  creation,
  position,
  presentation,
  pluginCommands,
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
  views: ViewSettings
  sessionActions: SessionActions
  creation: SessionCreation
  position: ReaderPosition
  presentation: Presentation
  pluginCommands: PluginHost
  later: Later
}) {
  const { selectedSessionKey } = props
  const { workspaceContext, workspaceId, workspaceCwd, openSpaces, renderer, viewSpec } = shell
  const { sessions, runningSessionsCell } = selection
  const {
    setFocusedPane,
    setCommandPaletteOpen,
    commandPalette,
    disabledPlugins,
    setAttentionOpen,
    selectedWorktreeTaskCell,
    setComposerActive,
    composerSendState,
    composerSendStartedAt,
    setOpenTabSessions,
  } = interaction
  const { selectedSession } = lifecycle
  const { composerTargetSession, attentionItemsCell, attentionNeedsInputCount } = attention
  const { visibleTranscriptCards, jumpToTranscriptIndex } = transcript
  const { revealInOtherWorkspace, gitRepoCwd } = rail
  const { composerContextUsageCell, composerPlanLimitsCell, sessionCostUsdCell, composerActivityVisible, visibleLiveToolActivitiesCell } = composer
  const { availablePaletteCommands } = views
  const { selectTabSession, cancelComposerSend, openAttentionSession } = sessionActions
  const { openNewSessionModal } = creation
  const { showNotice } = position
  const { insertComposerTextAtCursor, landOnMessage } = presentation
  const { runPluginCommandId, sessionPr, resumeActivity } = pluginCommands

  const jumpToTaskCard = useStableEvent((uuid: string) => {
    const idx = visibleTranscriptCards.findIndex((card) => card.key === uuid)
    if (idx >= 0) jumpToTranscriptIndex(idx)
  })
  // Only a warm Claude session can stop its background tasks (query.stopTask()).
  // What the root offers plugin views. Each surface receives only the services it declares.
  const runShellOverviewAction = useStableEvent((action: ShellOverviewAction) => {
    switch (action) {
      case 'repository':
        runPluginCommandId('git')
        break
      case 'session':
        if (selectedSession) {
          later.focusReaderFromSplit()
          setComposerActive(false)
          setFocusedPane('messages')
        }
        break
      case 'attention':
        setAttentionOpen(true)
        break
      case 'spaces':
        openSpaces(undefined, false, true)
        break
      case 'commands':
        commandPalette.set(EMPTY_COMMAND_PALETTE)
        setCommandPaletteOpen(true)
        break
      case 'new-session':
        openNewSessionModal()
        break
    }
  })
  // Up to 4s old: the Omni bar remounts with every workspace and reads at once (three `git`s).
  const readOverviewGit = useStableEvent((cwd: string) => readGitSummaryCached(cwd, { maxAgeMs: 4_000 }))
  const overviewEntry = (session: Session, seenIn?: string): ShellOverviewSession => ({
    key: sessionKey(session),
    title: formatSessionTitle(session),
    provider: session.provider,
    project: session.cwd?.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? '',
    target: session,
    workspaceId: seenIn,
  })
  const listOverviewSessions = useStableEvent(() => sessions.map((session) => overviewEntry(session)))
  const readOverviewSession = useStableEvent(() => (selectedSession ? overviewEntry(selectedSession, workspaceId) : null))
  const showOverviewSession = useStableEvent((session: Session) => {
    // It may be in no list here: another workspace, project or provider.
    setOpenTabSessions((tabs) => (tabs.some((tab) => sessionKey(tab) === sessionKey(session)) ? tabs : [...tabs, session]))
    selectTabSession(session)
    setFocusedPane('messages')
  })
  const openOverviewSession = useStableEvent((entry: ShellOverviewSession) => {
    const session = entry.target as Session | undefined
    if (!session) return
    const space =
      entry.workspaceId && entry.workspaceId !== workspaceId
        ? workspaceContext?.controller.getSnapshot().spaces.find((candidate) => candidate.workspaces.some((item) => item.id === entry.workspaceId))
        : undefined
    if (space && entry.workspaceId) {
      pendingOverviewOpen.current = { workspaceId: entry.workspaceId, session }
      workspaceContext!.controller.activate(space.id, entry.workspaceId)
    } else if (entry.workspaceId || !revealInOtherWorkspace(session)) showOverviewSession(session)
  })
  useEffect(() => {
    if (!pendingOverviewOpen.current || pendingOverviewOpen.current.workspaceId !== workspaceId) return
    const { session, messageUuid, next } = pendingOverviewOpen.current
    pendingOverviewOpen.current = null
    if (messageUuid) landOnMessage(sessionKey(session), messageUuid)
    showOverviewSession(session)
    if (next) resumeActivity(session, next)
  }, [workspaceId, showOverviewSession])
  const stopOverviewTurn = useStableEvent(() => {
    if (!selectedSession) return
    // A turn this composer owns is cancelled through it, which keeps its queued text.
    if (composerTargetSession && sessionKey(composerTargetSession) === sessionKey(selectedSession) && composerSendState !== 'idle') cancelComposerSend()
    else
      void interruptTuiSessionTurn(selectedSession).catch((error) =>
        showNotice('error', error instanceof Error ? error.message : 'Could not interrupt session'),
      )
  })
  const copyOverviewText = useStableEvent((text: string) => {
    void writeClipboard(text, renderer).then(
      () => showNotice('info', `Copied ${text}`),
      (error) => showNotice('error', String(error)),
    )
  })
  const insertOverviewText = useStableEvent((text: string) => {
    insertComposerTextAtCursor(text)
    setComposerActive(true)
    showNotice('info', 'Added to composer')
  })
  const overviewCwd = gitRepoCwd || workspaceCwd || process.cwd()
  const overviewFiles = useRef<{ cwd: string; at: number; files: ReturnType<typeof listProjectFiles> } | null>(null)
  const searchOverviewFiles = useStableEvent(async (query: string) => {
    // One listing serves the keystrokes of one search.
    const held = overviewFiles.current
    const files = held && held.cwd === overviewCwd && Date.now() - held.at < 10_000 ? held.files : listProjectFiles(overviewCwd, runGitCommand)
    if (files !== held?.files) overviewFiles.current = { cwd: overviewCwd, at: Date.now(), files }
    return (await filterComposerMentionFilesAsync(await files, query, 50, undefined, `omni:${overviewCwd}`)).map((entry) => entry.path)
  })
  const openOverviewFile = useStableEvent((file: string) => later.openEditorAt(resolve(overviewCwd, file), null))
  const searchOverviewHistory = useStableEvent(async (query: string) =>
    (await searchTuiSessionIndex({ query, limit: 50 })).results.map(({ session, matches, nativeSnippet }) => {
      const listed = sessions.find((candidate) => candidate.sessionId === session.sessionId && (candidate.provider ?? 'claude') === session.provider)
      return {
        session: overviewEntry(
          listed ??
            ({
              sessionId: session.sessionId,
              provider: session.provider,
              cwd: session.cwd,
              summary: session.summary || session.title,
              customTitle: session.customTitle,
              firstPrompt: session.firstPrompt,
              lastModified: session.lastModified,
            } as Session),
        ),
        snippet: matches[0]?.snippet ?? nativeSnippet ?? '',
      }
    }),
  )
  const overviewRunning = useDerived([runningSessionsCell], () =>
    Boolean(selectedSessionKey && runningSessionsCell.get().some((session) => sessionKey(session) === selectedSessionKey)),
  )
  const overviewNeedsInput = useDerived([attentionItemsCell], () =>
    attentionItemsCell.get().some((item) => item.sessionKey === selectedSessionKey && attentionItemNeedsInput(item)),
  )
  // The Omni bar's "needs you": one entry per waiting session, in arrival order.
  const overviewWaitingKey = useDerived([attentionItemsCell], () =>
    JSON.stringify(
      attentionItemsCell
        .get()
        .filter((item) => item.sessionId && attentionItemNeedsInput(item))
        .map((item) => [item.sessionKey, item.sessionTitle, item.title]),
    ),
  )
  const overviewRunningCount = useDerived([runningSessionsCell], () => runningSessionsCell.get().length)
  const overviewWaiting = useMemo(() => {
    const entries = JSON.parse(overviewWaitingKey) as [string, string, string][]
    return [...new Map(entries.map(([key, title, detail]) => [key, { key, title, detail }] as const).reverse()).values()].reverse()
  }, [overviewWaitingKey])
  const openOverviewWaiting = useStableEvent((key: string) => {
    const attentionItems = attentionItemsCell.get()
    const item = attentionItems.find((candidate) => candidate.sessionKey === key && attentionItemNeedsInput(candidate))
    if (item) openAttentionSession(item)
  })
  // Usage is what the composer already reads, so only while it is aimed at the selected session.
  const overviewUsageOwned = Boolean(composerTargetSession && selectedSessionKey === sessionKey(composerTargetSession))
  const overviewLimit = useDerivedData([composerPlanLimitsCell], () => (overviewUsageOwned ? tightestPlanLimit(composerPlanLimitsCell.get()) : undefined))
  const overviewLinkedPr = selectedSession?.inbox?.linkedPr
  const overviewPrCwd = overviewLinkedPr?.cwd ?? (typeof selectedSession?.cwd === 'string' ? selectedSession.cwd : '')
  const hasWorktreeTask = useDerived([selectedWorktreeTaskCell], () => Boolean(selectedWorktreeTaskCell.get()))
  const actOnOverviewPr = useStableEvent(() => sessionPr.runNextStep(selectedSession))
  const overviewPullRequest = useMemo(
    () =>
      overviewLinkedPr && overviewPrCwd
        ? {
            id: `${overviewPrCwd} ${overviewLinkedPr.url || `${overviewLinkedPr.repo}#${overviewLinkedPr.number}`}`,
            watch: (listener: (detail: ShellOverviewPr | null) => void) => {
              const emit = () => listener(peekSessionPr(overviewPrCwd, overviewLinkedPr).detail)
              const stop = subscribeSessionPr(overviewPrCwd, overviewLinkedPr, emit)
              emit()
              return stop
            },
            act: actOnOverviewPr,
          }
        : undefined,
    [overviewLinkedPr?.url, overviewLinkedPr?.number, overviewPrCwd, actOnOverviewPr],
  )
  const overviewBarItems = useBarItems(
    'tui',
    gitRepoCwd || workspaceCwd || process.cwd(),
    selectedSessionKey,
    { beads: tuiBeads, schedules: tuiSchedules, 'focus-mode': tuiFocus },
    runPluginCommandId,
  )
  const toolbarIconSet = viewSpec.toolbarIconSet ?? viewSpec.iconSet
  const popupIconSet = viewSpec.popupIconSet ?? viewSpec.iconSet
  const overviewSpace = workspaceContext?.space
  const overviewWorkspaceName = overviewSpace?.workspaces.find((workspace) => workspace.id === workspaceId)?.name
  const listOverviewCommands = useStableEvent(() =>
    availablePaletteCommands.map(({ id, label, key, category }) => ({
      id,
      label,
      detail: [category, key].filter(Boolean).join(' · '),
      run: () => later.executeCommandPalette(id),
    })),
  )
  // Every bar, menu and top-bar plugin draws from this one value, and much of what it is made from changes without
  // changing it (focus, the palette's rows). `listSessions` is read while drawing, so a new session list counts.
  const shellOverviewCell = useSteadyDerivedCell(
    [visibleLiveToolActivitiesCell, composerContextUsageCell, sessionCostUsdCell],
    (): PluginShellOverview => ({
      terminalIconSet: toolbarIconSet,
      snapshot: {
        cwd: gitRepoCwd || workspaceCwd || process.cwd(),
        sessionKey: selectedSessionKey,
        sessionTitle: selectedSession ? formatSessionTitle(selectedSession) : null,
        provider: selectedSession?.provider,
        activity: overviewNeedsInput
          ? 'Needs input'
          : overviewRunning
            ? visibleLiveToolActivitiesCell.get().find((tool) => tool.status === 'running')?.label || 'Working'
            : selectedSession
              ? 'Idle'
              : 'No session selected',
        running: overviewRunning,
        startedAt: overviewRunning && composerActivityVisible && composerSendStartedAt !== null && composerSendStartedAt > 0 ? composerSendStartedAt : null,
        runningCount: overviewRunningCount,
        attentionCount: attentionNeedsInputCount,
        waiting: overviewWaiting,
        usage: {
          contextPercent: overviewUsageOwned && composerContextUsageCell.get()?.maxTokens ? composerContextUsageCell.get()!.percentage : undefined,
          costUsd: overviewUsageOwned ? (sessionCostUsdCell.get() ?? undefined) : undefined,
          limit: overviewLimit,
        },
        spaces: overviewSpace ? { id: overviewSpace.id, name: overviewSpace.name, workspace: overviewWorkspaceName } : undefined,
      },
      readGit: readOverviewGit,
      run: runShellOverviewAction,
      openWaiting: openOverviewWaiting,
      stop: overviewRunning ? stopOverviewTurn : undefined,
      copyText: copyOverviewText,
      insertText: insertOverviewText,
      searchFiles: searchOverviewFiles,
      openFile: openOverviewFile,
      searchHistory: searchOverviewHistory,
      barItems: overviewBarItems,
      pullRequest: overviewPullRequest,
      listSessions: listOverviewSessions,
      currentSession: selectedSession ? readOverviewSession : undefined,
      openSession: openOverviewSession,
      commands: {
        ids: listPluginCommands('tui')
          .filter(
            (command) =>
              !disabledPlugins.has(command.pluginId) &&
              (command.requires !== 'session' || selectedSession) &&
              (command.requires !== 'repository' || gitRepoCwd || workspaceCwd),
          )
          .map((command) => command.id),
        run: runPluginCommandId,
        // The whole palette, host commands included, each run as the palette runs it.
        list: listOverviewCommands,
      },
    }),
    [
      sessions,
      toolbarIconSet,
      gitRepoCwd,
      workspaceCwd,
      selectedSessionKey,
      selectedSession,
      overviewNeedsInput,
      overviewRunning,
      composerActivityVisible,
      composerSendStartedAt,
      overviewRunningCount,
      attentionNeedsInputCount,
      overviewSpace,
      overviewWorkspaceName,
      readOverviewGit,
      runShellOverviewAction,
      runPluginCommandId,
      disabledPlugins,
      overviewWaiting,
      overviewUsageOwned,
      overviewLimit?.label,
      overviewLimit?.percent,
      overviewPullRequest,
      openOverviewWaiting,
      overviewBarItems,
      listOverviewCommands,
    ],
  )

  return {
    jumpToTaskCard,
    hasWorktreeTask,
    popupIconSet,
    shellOverviewCell,
  } as const
}

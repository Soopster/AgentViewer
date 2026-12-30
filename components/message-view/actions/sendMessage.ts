import { claudePermissionModeFromFrame, type ClaudeComposerPermissionMode } from '@/lib/claudePermissionMode'
import { matchPluginComposerSlashCommand, pluginComposerSlashInput } from '../../../lib/plugins/composerSlash'
import { dispatchPluginCommand } from '../../../lib/plugins/commandBus'
import { prepareComposerTurnRequest } from '@/lib/composerSubmission'
import { planComposerRetry } from '@/lib/composerRetry'
import type { ComposerSessions } from '../../../lib/composerSessions'
import type { Session } from '../../../lib/types'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { MutableRefObject } from 'react'
import type { RefObject } from 'react'
import type { ChannelBridge } from '../../useChannelBridge'
import type { IdeBridge } from '../../useIdeBridge'
import type { SessionMessage } from '../../../lib/types'
import { type ContextComposerHandle } from '../../ContextComposer'
import { projectComposerContext, referencedComposerAttachments } from '@/lib/composerContext'
import { type SendState, type ContextUsage, type SessionInfo, type SendAttachment, type ReasoningEffortLevel } from '@/lib/types'
import { type ThreadedMessage } from '@/lib/threading'
import { recordClientPerf } from '@/lib/clientPerf'
import { extractClaudeStreamToolResults } from '@/lib/claudeMapper'
import { createLiveTurnFeed } from '@/lib/liveTurnFeed'
import { normalizeSlashCommandSuggestions, type SlashCommandSuggestion } from '@/lib/slashCommands'
import { extractCopilotPushedAttachments, extractPendingPermission, extractPermissionReply, type PendingPermission } from '@/lib/permissions'
import { parseClaudeCommandLifecycle } from '@/lib/claudeCommandLifecycle'
import { isResumeDropsTurnRefusal, TransientAwareSendError, type UsageLimitKind } from '@/lib/transientError'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { commandResultExpectsTranscript, isNativeComposerCommandText } from '@/lib/composerCommands'
import { deliverComposerSteer } from '@/lib/composerSteering'
import {
  clearComposerQueueTarget,
  createComposerQueueItemId,
  mergeComposerAttachments,
  restoreComposerDraftPayload,
  selectComposerQueueTarget,
} from '@/lib/composerAttachments'
import {
  type QueuedWebSend,
  type PendingMessageBaseline,
  type CopilotContextTier,
  type FailedSend,
  type SteeredSendEntry,
  type LiveToolActivity,
} from '../types'
import { SENT_HISTORY_MAX, writePersistedSentHistory } from '../constants'
import { fetchRunningTurn, readTurnFrames, type JoinedTurn } from '../turnFrames'
import { holdLiveTurnSlot, takeLiveTurnSlot } from '@/lib/web/liveTurnSlot'
import { extractLiveToolStart, extractCompletedToolKey } from '../liveStream'
import { buildJoinedTurnBaseline, buildPendingMessageBaseline, retargetPendingMessageBaseline } from '../threadedCompare'
import { getWebComposerQueueStore } from '../composerStorage'
import { apiRetryStatus, type LiveTurnStatus } from '@/lib/liveTurnStatus'
import { fastModeShortfall, providerHasFastMode } from '@/lib/fastMode'
import { compactionFailureText } from '@/lib/claudeSystemNotices'

export type SendMessageContext = {
  session: Session | null
  setSendError: Dispatch<SetStateAction<string | null>>
  modelsLoading: boolean
  selectedModel: string
  pendingSendOnModelsReadyRef: MutableRefObject<string | null>
  textareaRef: MutableRefObject<ContextComposerHandle | null>
  inputTextRef: MutableRefObject<string>
  attachments: SendAttachment[]
  attachmentReadsRef: RefObject<number>
  channelBridgeRef: RefObject<ChannelBridge>
  canUseChannelBridge: boolean
  setInputText: Dispatch<SetStateAction<string>>
  setAttachments: Dispatch<SetStateAction<SendAttachment[]>>
  ideBridgeRef: RefObject<IdeBridge>
  canUseIdeBridge: boolean
  sendInFlightRef: MutableRefObject<boolean>
  awaitingPersistedTurnRef: MutableRefObject<boolean>
  reattachedRunningRef: MutableRefObject<boolean>
  activeTurnRequestIdRef: MutableRefObject<string | null>
  setSteeredNotice: Dispatch<SetStateAction<string | null>>
  steeredUserTextsRef: MutableRefObject<SteeredSendEntry[]>
  setSteeredUserTexts: Dispatch<SetStateAction<SteeredSendEntry[]>>
  commitQueuedSends: (next: QueuedWebSend[]) => void
  queuedSendsRef: RefObject<QueuedWebSend[]>
  transientRetryCountRef: MutableRefObject<number>
  turnProducedOutputRef: MutableRefObject<boolean>
  setReattachedRunning: Dispatch<SetStateAction<boolean>>
  pushedCopilotAttachmentsRef: MutableRefObject<SendAttachment[]>
  selectedEffort: ReasoningEffortLevel | 'auto'
  sentHistoryRef: RefObject<string[]>
  setSentHistory: Dispatch<SetStateAction<string[]>>
  setHistoryIndex: Dispatch<SetStateAction<number>>
  draftBeforeHistoryRef: RefObject<{ text: string; cursorPos: number }>
  setSendState: Dispatch<SetStateAction<SendState>>
  setFailedSend: Dispatch<SetStateAction<FailedSend | null>>
  setInterrupting: Dispatch<SetStateAction<boolean>>
  setOptimisticUserText: Dispatch<SetStateAction<string | null>>
  setOptimisticContextText: Dispatch<SetStateAction<string | null>>
  clearLiveAssistantText: () => void
  setLiveToolActivities: Dispatch<SetStateAction<LiveToolActivity[]>>
  setLiveThreadedMessages: Dispatch<SetStateAction<ThreadedMessage[]>>
  setLivePromptSuggestion: Dispatch<SetStateAction<string | null>>
  setLiveStatus: Dispatch<SetStateAction<LiveTurnStatus>>
  clearLiveSubagentText: () => void
  setAwaitingPersistedTurn: Dispatch<SetStateAction<boolean>>
  setAutoFollow: Dispatch<SetStateAction<boolean>>
  pendingMessageBaselineRef: MutableRefObject<PendingMessageBaseline | null>
  messages: SessionMessage[]
  abortControllerRef: MutableRefObject<AbortController | null>
  resumeFromMessageId: string | null
  selectedAgent: string
  selectedCopilotMode: string
  selectedCopilotContextTier: CopilotContextTier | null
  selectedPermissionMode: ClaudeComposerPermissionMode
  setSelectedPermissionMode: Dispatch<SetStateAction<ClaudeComposerPermissionMode>>
  taskBudgetTokens: number | null
  enableWorkflow: boolean
  fastMode: boolean
  setFastMode: Dispatch<SetStateAction<boolean>>
  fastAvailable: boolean | null | undefined
  selectedCodexApproval: 'auto' | 'untrusted' | 'on-request' | 'never'
  setContextUsage: Dispatch<SetStateAction<ContextUsage | null>>
  liveTurnSessionHandoffRef: MutableRefObject<string | null>
  composerSessions: ComposerSessions
  composerOwnerKey: string
  onFork: ((newSessionId: string, sourceSession?: Session) => void) | undefined
  setSessionActionNotice: Dispatch<SetStateAction<string | null>>
  setSelectedCopilotMode: Dispatch<SetStateAction<string>>
  setLiveSlashCommands: Dispatch<SetStateAction<SlashCommandSuggestion[]>>
  setSessionInfo: Dispatch<SetStateAction<SessionInfo | null>>
  queueLiveSubagentDelta: (parentId: string, delta: string) => void
  removeLiveSubagentEntry: (parentId: string) => void
  setPendingPermissions: Dispatch<SetStateAction<PendingPermission[]>>
  composerQueueTargetKey: string | null
  queueLiveReply: (reply: ThreadedMessage) => void
  queueLiveReasoningText: (deltaText: string) => void
  setLiveThinkingTokens: Dispatch<SetStateAction<number>>
  flushLiveAssistantTextNow: () => void
  refreshSessionModels: ({ preserveSelection }: { preserveSelection: boolean }) => void
  setResumeFromMessageId: Dispatch<SetStateAction<string | null>>
  transientRetryTimerRef: MutableRefObject<NodeJS.Timeout | null>
  activeWebComposerOwnerRef: RefObject<string>
  composerQueueClaimInFlightRef: RefObject<Set<string>>
  setQueuedSends: Dispatch<SetStateAction<QueuedWebSend[]>>
}

export async function runSendMessage(
  ctx: SendMessageContext,
  retryOverride?: { text: string; attachments: SendAttachment[]; turnRequestId?: string } | undefined,
) {
  const {
    session,
    setSendError,
    modelsLoading,
    selectedModel,
    pendingSendOnModelsReadyRef,
    textareaRef,
    inputTextRef,
    attachments,
    attachmentReadsRef,
    channelBridgeRef,
    canUseChannelBridge,
    setInputText,
    setAttachments,
    ideBridgeRef,
    canUseIdeBridge,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    reattachedRunningRef,
    activeTurnRequestIdRef,
    setSteeredNotice,
    steeredUserTextsRef,
    setSteeredUserTexts,
    commitQueuedSends,
    queuedSendsRef,
    transientRetryCountRef,
    turnProducedOutputRef,
    setReattachedRunning,
    pushedCopilotAttachmentsRef,
    selectedEffort,
    sentHistoryRef,
    setSentHistory,
    setHistoryIndex,
    draftBeforeHistoryRef,
    setSendState,
    setFailedSend,
    setInterrupting,
    setOptimisticUserText,
    setOptimisticContextText,
    clearLiveAssistantText,
    setLiveToolActivities,
    setLiveThreadedMessages,
    setLivePromptSuggestion,
    setLiveStatus,
    clearLiveSubagentText,
    setAwaitingPersistedTurn,
    setAutoFollow,
    pendingMessageBaselineRef,
    messages,
    abortControllerRef,
    resumeFromMessageId,
    selectedAgent,
    selectedCopilotMode,
    selectedCopilotContextTier,
    selectedPermissionMode,
    taskBudgetTokens,
    enableWorkflow,
    fastMode,
    setFastMode,
    fastAvailable,
    selectedCodexApproval,
    composerSessions,
    composerOwnerKey,
    setSessionActionNotice,
  } = ctx
  if (!session) return
  setSendError(null)
  if (!retryOverride) {
    const draft = textareaRef.current?.value ?? inputTextRef.current
    const localCommand = matchPluginComposerSlashCommand(draft, 'web', session.provider ?? 'claude')
    if (localCommand) {
      if (!dispatchPluginCommand(localCommand.id, pluginComposerSlashInput(localCommand, draft), session))
        setSendError(`The composer command /${localCommand.composerSlash!.name} is unavailable.`)
      return
    }
    const fast = providerHasFastMode(session.provider) ? /^\/fast(?:\s+(on|off))?$/i.exec(draft.trim()) : null
    if (fast) {
      const next = fast[1] ? fast[1].toLowerCase() === 'on' : !fastMode
      if (next && fastAvailable === false) {
        setSendError('The selected model has no fast mode. Choose another model first.')
        return
      }
      setFastMode(next)
      setSessionActionNotice(next ? 'Fast mode is on for this chat. It uses more of your plan or costs more per token.' : 'Fast mode is off.')
      setInputText('')
      inputTextRef.current = ''
      if (textareaRef.current) textareaRef.current.value = ''
      return
    }
  }

  // Custom-model providers (LM Studio, opencode/copilot custom endpoints) can
  // take a moment to enumerate their model list on a cold connection. Sending
  // before that resolves means `selectedModel` is still '' and the request
  // falls back to whatever the backend guesses as a default — which may not
  // actually be available yet. Block until the fetch settles (success or
  // failure) rather than gamble on an unresolved model.
  // Claude and Codex are exempt: both explicitly treat an omitted `model` as
  // "use the CLI/thread's own configured default" server-side, exactly like
  // typing into the native CLI never waits on a model list first — gating
  // the very first send on this fetch (which can take a second or two,
  // notably Claude's getContextUsage() round trip) only made the composer
  // feel slower than the CLI for no correctness benefit.
  const modelIsOptionalForProvider = session.provider === 'claude' || session.provider === 'codex'
  if (!retryOverride && !modelIsOptionalForProvider && modelsLoading && !selectedModel) {
    pendingSendOnModelsReadyRef.current = session.sessionId
    setSendError('Waiting for model list to load…')
    return
  }

  // Global Channel Bridge binding: when the user has toggled "route composer
  // through bridge", a normal composer send (never an auto-retry) is diverted
  // to the live `claude` CLI session instead of the active provider. The send
  // is fire-and-forget — replies/permission prompts surface in the bridge
  // panel — so we just push the text, clear the composer, and return before
  // any of the provider streaming machinery runs.
  try {
    projectComposerContext(retryOverride?.text ?? textareaRef.current?.value ?? inputTextRef.current, retryOverride?.attachments ?? attachments)
  } catch (error) {
    setSendError(error instanceof Error ? error.message : 'Context is unavailable')
    return
  }
  if (attachmentReadsRef.current > 0) {
    setSendError('Attachments are still being read. Try sending again in a moment.')
    return
  }
  const bridge = channelBridgeRef.current
  if (!retryOverride && canUseChannelBridge && bridge.routeComposer) {
    const text = (textareaRef.current?.value ?? inputTextRef.current).trim()
    if (!text) return
    if (referencedComposerAttachments(text, attachments).some((a) => a.contextKind === 'image' && a.data && !a.path)) {
      setSendError('Use direct chat to send image data, or attach the image by its local path for the bridge.')
      return
    }
    try {
      await bridge.send(projectComposerContext(text, attachments).text)
      setInputText('')
      inputTextRef.current = ''
      if (textareaRef.current) textareaRef.current.value = ''
      setAttachments([])
    } catch {
      // error surfaced via the bridge panel (bridge.sendError)
    }
    return
  }
  // Global IDE Bridge binding: like the channel bridge above, but pushes the
  // composer line as an @file mention into the `claude` session connected to
  // brumby's IDE host instead of sending a chat turn. Fire-and-forget —
  // tool calls / diffs surface in the IDE panel.
  const ide = ideBridgeRef.current
  if (!retryOverride && canUseIdeBridge && ide.routeComposer) {
    const text = (textareaRef.current?.value ?? inputTextRef.current).trim()
    if (!text) return
    if (referencedComposerAttachments(text, attachments).some((a) => a.contextKind === 'image' && a.data && !a.path)) {
      setSendError('Use direct chat to send image data, or attach the image by its local path for the bridge.')
      return
    }
    try {
      await ide.send(projectComposerContext(text, attachments).text)
      setInputText('')
      inputTextRef.current = ''
      if (textareaRef.current) textareaRef.current.value = ''
      setAttachments([])
    } catch {
      // error surfaced via the IDE bridge panel (ide.sendError)
    }
    return
  }
  // Provider CLIs accept follow-up input while the current turn is still
  // streaming — they steer or queue it. Mirror that: if a send fires
  // while one is in flight, stash the draft and have the post-stream effect
  // flush it once the current turn lands. A transient auto-retry (retryOverride)
  // is never a queue candidate — it only fires after the failed turn settled.
  if (!retryOverride && (sendInFlightRef.current || awaitingPersistedTurnRef.current || reattachedRunningRef.current)) {
    const queueText = (textareaRef.current?.value ?? inputTextRef.current).trim()
    const queueAttachments = referencedComposerAttachments(queueText, attachments)
    if (!queueText && queueAttachments.length === 0) return
    setInputText('')
    inputTextRef.current = ''
    textareaRef.current?.value !== undefined && (textareaRef.current!.value = '')
    setAttachments([])
    // Native steering first: deliver the message INTO the running turn
    // (Claude pushes onto the warm query's input stream, Codex turn/steer,
    // Copilot immediate mode, Pi steer(), opencode queues server-side).
    // Attachments can't ride a
    // steer, and a turn in post-stream reconcile has nothing to steer —
    // those (and delivered:false / errors) fall back to the client queue.
    // Slash commands and `!` shell input never steer: steering would inject
    // them as literal prompt text mid-turn, whereas the native CLIs queue
    // them and execute them natively once the turn ends — the queue below
    // flushes into the send path, which does exactly that.
    if ((sendInFlightRef.current || reattachedRunningRef.current) && queueAttachments.length === 0 && !isNativeComposerCommandText(queueText)) {
      try {
        const result = await deliverComposerSteer(
          async (payload) => {
            const res = await fetch(`/api/sessions/${encodeURIComponent(session.sessionId)}/actions`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...payload, providerInstanceId: session.providerInstanceId }),
            })
            if (!res.ok) throw new Error(`Steer failed with HTTP ${res.status}`)
            const json = (await res.json()) as { result?: { delivered?: unknown; messageUuid?: unknown } }
            if (!json.result) throw new Error('Steer response did not include a result')
            return json.result
          },
          {
            message: queueText,
            provider: session.provider,
            turnRequestId: activeTurnRequestIdRef.current ?? undefined,
          },
        )
        if (result.delivered === true) {
          setSteeredNotice(queueText)
          // Echo it into the live overlay immediately — it's part of the
          // running turn now, like typing in the provider's native CLI.
          const messageUuid = typeof result.messageUuid === 'string' ? result.messageUuid : undefined
          // A joined turn's own stream may have shown it already.
          if (hasSteered(steeredUserTextsRef.current, queueText, messageUuid)) return
          const nextSteeredEntries = [
            ...steeredUserTextsRef.current,
            {
              text: queueText,
              messageUuid,
              // Claude says when it reaches the message. Elsewhere it belongs where the turn stands now.
              afterRows:
                session.provider === 'claude' ? undefined : composerSessions.get<ThreadedMessage[]>(composerOwnerKey, 'liveThreadedMessages', []).length,
            },
          ]
          steeredUserTextsRef.current = nextSteeredEntries
          setSteeredUserTexts(nextSteeredEntries)
          return
        }
      } catch {
        // Steering is best-effort; the queue below is the reliable path.
      }
    }
    const targetKey = sessionIdentityKey(session)
    commitQueuedSends([
      ...queuedSendsRef.current,
      {
        id: createComposerQueueItemId(targetKey),
        targetKey,
        text: queueText,
        attachments: queueAttachments,
      },
    ])
    return
  }

  const text = retryOverride ? retryOverride.text : (textareaRef.current?.value ?? inputTextRef.current).trim()
  const sendAttachments = referencedComposerAttachments(text, retryOverride ? retryOverride.attachments : attachments)
  if (!text && sendAttachments.length === 0) return

  // Reset the retry counter at the start of a fresh (non-retry) send.
  if (!retryOverride) transientRetryCountRef.current = 0
  pendingSendOnModelsReadyRef.current = null
  turnProducedOutputRef.current = false

  sendInFlightRef.current = true
  // We now own a live stream — drop any reattach tracking so the turn renders
  // from the stream, not the /running poll.
  reattachedRunningRef.current = false
  setReattachedRunning(false)
  pushedCopilotAttachmentsRef.current = []
  // A send consumes its attachment chips immediately, just like its text.
  // This lets the user compose the next prompt while the turn runs without
  // accidentally re-queuing the prior turn's files. Retries keep the user's
  // newer draft attachments untouched and reuse the captured payload.
  if (!retryOverride) setAttachments([])
  const effort = selectedEffort === 'auto' ? undefined : selectedEffort
  const historyText = projectComposerContext(text, sendAttachments).text
  const currentSentHistory = sentHistoryRef.current
  if (text && currentSentHistory[currentSentHistory.length - 1] !== historyText) {
    const next = [...currentSentHistory, historyText]
    const capped = next.length > SENT_HISTORY_MAX ? next.slice(next.length - SENT_HISTORY_MAX) : next
    sentHistoryRef.current = capped
    setSentHistory(capped)
    writePersistedSentHistory(capped)
  }
  setHistoryIndex(-1)
  draftBeforeHistoryRef.current = { text: '', cursorPos: 0 }
  setInputText('')
  inputTextRef.current = ''
  setSendState('sending')
  setSteeredNotice(null)
  setFailedSend(null)
  setInterrupting(false)
  setOptimisticUserText(text)
  setOptimisticContextText(historyText)
  setSteeredUserTexts([])
  clearLiveAssistantText()
  setLiveToolActivities([])
  setLiveThreadedMessages([])
  setLivePromptSuggestion(null)
  setLiveStatus(null)
  clearLiveSubagentText()
  awaitingPersistedTurnRef.current = false
  setAwaitingPersistedTurn(false)
  setAutoFollow(true)
  pendingMessageBaselineRef.current = buildPendingMessageBaseline(messages, session.sessionId)

  const controller = new AbortController()
  // Keep the request id stable across an automatic transport retry. Codex's
  // persistent queue uses it as clientUserMessageId, so a response lost after
  // queue/add cannot manufacture a duplicate queued prompt on retry.
  const turnRequestId = retryOverride?.turnRequestId ?? globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  abortControllerRef.current = controller
  activeTurnRequestIdRef.current = turnRequestId

  await followTurn(ctx, {
    controller,
    sent: { text, attachments: sendAttachments, turnRequestId },
    open: () =>
      fetch(`/api/sessions/${session.sessionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...prepareComposerTurnRequest(
            session,
            { message: text, attachments: sendAttachments },
            {
              turnRequestId,
              model: selectedModel,
              effort,
              agent: selectedAgent,
              mode: selectedCopilotMode,
              contextTier: selectedCopilotContextTier ?? undefined,
              permissionMode: session.provider === 'claude' ? selectedPermissionMode : undefined,
              approvalPolicy: selectedCodexApproval,
              taskBudgetTokens,
              enableWorkflow,
              fastMode,
            },
          ),
          resumeSessionAt: resumeFromMessageId ?? undefined,
          // Same message: it's both the fork point and the prompt UUID of the
          // turn being discarded from the UI's perspective (see resumeDropsTurn
          // usage doc). The CLI refuses the fork if that turn's own tool_result
          // or structured_output would be left in the discarded range.
          resumeDropsTurn: resumeFromMessageId ?? undefined,
          forkSession: Boolean(resumeFromMessageId),
          providerInstanceId: session.providerInstanceId,
        }),
        signal: controller.signal,
      }),
  })
}

const hasSteered = (entries: SteeredSendEntry[], text: string, messageUuid?: string) =>
  entries.some((entry) => (messageUuid ? entry.messageUuid === messageUuid : entry.text === text))

/** Why a watcher's stream was aborted, as opposed to the turn being interrupted. */
const LEFT_JOINED_TURN = 'left-joined-turn'

type FollowedTurn = {
  controller: AbortController
  open: () => Promise<Response>
} & (
  | {
      sent: { text: string; attachments: SendAttachment[]; turnRequestId: string }
    }
  | {
      /** Someone else's turn, or this window's from before it was reloaded. */
      sent: null
      messages: () => SessionMessage[]
    }
)

/** Draws a running turn from its frames, then hands over to the saved transcript. */
async function followTurn(ctx: SendMessageContext, turn: FollowedTurn) {
  const {
    session,
    setSendError,
    textareaRef,
    inputTextRef,
    attachments,
    setInputText,
    setAttachments,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    reattachedRunningRef,
    activeTurnRequestIdRef,
    steeredUserTextsRef,
    setSteeredUserTexts,
    commitQueuedSends,
    queuedSendsRef,
    transientRetryCountRef,
    turnProducedOutputRef,
    setReattachedRunning,
    pushedCopilotAttachmentsRef,
    setSendState,
    setFailedSend,
    setOptimisticUserText,
    clearLiveAssistantText,
    setLiveToolActivities,
    setLiveThreadedMessages,
    setLivePromptSuggestion,
    setLiveStatus,
    clearLiveSubagentText,
    setAwaitingPersistedTurn,
    pendingMessageBaselineRef,
    messages,
    abortControllerRef,
    resumeFromMessageId,
    selectedPermissionMode,
    setSelectedPermissionMode,
    fastMode,
    setContextUsage,
    liveTurnSessionHandoffRef,
    composerSessions,
    composerOwnerKey,
    onFork,
    setSessionActionNotice,
    setSelectedCopilotMode,
    setLiveSlashCommands,
    setSessionInfo,
    queueLiveSubagentDelta,
    removeLiveSubagentEntry,
    setPendingPermissions,
    composerQueueTargetKey,
    queueLiveReply,
    queueLiveReasoningText,
    setLiveThinkingTokens,
    flushLiveAssistantTextNow,
    refreshSessionModels,
    setResumeFromMessageId,
    transientRetryTimerRef,
    activeWebComposerOwnerRef,
    composerQueueClaimInFlightRef,
    setQueuedSends,
  } = ctx
  if (!session) return
  const { controller, sent } = turn
  let lastReportedPermissionMode = selectedPermissionMode
  const sendPerfStartedAt = performance.now()
  const releaseSlot = sent ? holdLiveTurnSlot() : () => {}
  const clearTurn = () => {
    setOptimisticUserText(null)
    setSteeredUserTexts([])
    clearLiveAssistantText()
    setLiveToolActivities([])
    setLiveThreadedMessages([])
    clearLiveSubagentText()
    awaitingPersistedTurnRef.current = false
    setAwaitingPersistedTurn(false)
    pendingMessageBaselineRef.current = null
    setLiveStatus(null)
  }

  try {
    const res = await turn.open()
    if (sent) {
      recordClientPerf(`composer.${session.provider ?? 'claude'}.send-to-ack`, performance.now() - sendPerfStartedAt)
    }

    if (!res.ok) {
      const json = await res.json().catch(() => ({}))
      throw new Error(json.error ?? `HTTP ${res.status}`)
    }

    if (!res.body) throw new Error('No response stream returned')

    /** The session as live rows name it: a new one gets its real id during its first turn. */
    let liveSession = session
    let feed = createLiveTurnFeed(() => liveSession)
    let rowsShownAt = 0
    const showLiveRows = () => {
      rowsShownAt = Date.now()
      setLiveThreadedMessages(feed.rows)
    }
    let firstOutputRecorded = !sent
    const noteFirstOutput = () => {
      if (firstOutputRecorded) return
      firstOutputRecorded = true
      recordClientPerf(`composer.${session.provider ?? 'claude'}.first-output`, performance.now() - sendPerfStartedAt)
    }
    const stream = readTurnFrames(res, {
      expectsHeartbeat: session.provider === 'claude',
      signal: controller.signal,
      rejoin: () => fetchRunningTurn(liveSession, controller.signal),
    })
    let ended = false
    /** The session this turn moved to. A replay names it again. */
    let forkedTo: string | null = null
    while (true) {
      const next = await stream.next().catch((error: unknown) => {
        // The server has the prompt. Sending it again could run it twice.
        turnProducedOutputRef.current = true
        throw error
      })
      if (next.done) {
        ended = next.value
        break
      }
      const { frames, replay } = next.value
      if (replay) {
        // The turn from its start, after joining it or losing the connection to it. Approvals and
        // notices in it may be long answered: the running registry says which are still open.
        feed = createLiveTurnFeed(() => liveSession)
        if (!turn.sent && !pendingMessageBaselineRef.current) showJoinedTurn(ctx, replay, turn.messages())
        clearLiveAssistantText()
        clearLiveSubagentText()
        setLiveToolActivities([])
      }

      for (const frame of frames) {
        // Transport-only receipt consumed by cross-session senders. The
        // normal composer already owns this stream, so it has nothing to do.
        if (frame.event === 'turn-accepted') continue

        // A message someone added while the turn runs, perhaps this window.
        if (frame.event === 'turn-steer') {
          const { text, messageUuid } = JSON.parse(frame.data) as { text: string; messageUuid?: string }
          if (!sent && !hasSteered(steeredUserTextsRef.current, text, messageUuid)) {
            const entries = [...steeredUserTextsRef.current, { text, messageUuid, afterRows: session.provider === 'claude' ? undefined : feed.rows.length }]
            steeredUserTextsRef.current = entries
            setSteeredUserTexts(entries)
          }
          continue
        }

        if (frame.event === 'context-usage') {
          try {
            setContextUsage(JSON.parse(frame.data))
          } catch {
            /* ignore */
          }
          continue
        }

        if (frame.event === 'session') {
          try {
            const parsed = JSON.parse(frame.data)
            if (typeof parsed.sessionId === 'string' && parsed.sessionId) liveSession = { ...liveSession, sessionId: parsed.sessionId }
            if (parsed.sessionId === forkedTo) continue
            if (sent && resumeFromMessageId && parsed.sessionId && parsed.sessionId !== session.sessionId) {
              forkedTo = parsed.sessionId
              liveTurnSessionHandoffRef.current = parsed.sessionId
              composerSessions.rekey(composerOwnerKey, sessionIdentityKey({ ...session, sessionId: parsed.sessionId }))
              if (pendingMessageBaselineRef.current) {
                pendingMessageBaselineRef.current = retargetPendingMessageBaseline(pendingMessageBaselineRef.current, parsed.sessionId)
              }
              onFork?.(parsed.sessionId, session)
              setSessionActionNotice('Forked a continuation from the selected point.')
            } else if (sent && session.isPending && parsed.sessionId) {
              // Swap to the real SDK session id silently. Real CLI shows no
              // "new session created" banner — the streaming reply itself
              // signals that the session is live.
              forkedTo = parsed.sessionId
              liveTurnSessionHandoffRef.current = parsed.sessionId
              composerSessions.rekey(composerOwnerKey, sessionIdentityKey({ ...session, sessionId: parsed.sessionId }))
              if (pendingMessageBaselineRef.current) {
                pendingMessageBaselineRef.current = retargetPendingMessageBaseline(pendingMessageBaselineRef.current, parsed.sessionId, true)
              }
              onFork?.(parsed.sessionId, session)
            }
          } catch {
            /* ignore */
          }
          continue
        }

        if (frame.event === 'error') {
          try {
            const parsed = JSON.parse(frame.data)
            throw new TransientAwareSendError(parsed.error ?? 'Unknown agent error', parsed.apiErrorStatus, parsed.usageLimit as UsageLimitKind | undefined)
          } catch (e) {
            throw e
          }
        }

        // OpenCode session.status frames mirror opencode-web's busy
        // indicator. Maps to our own live-status state.
        if (frame.event === 'opencode-status') {
          try {
            const parsed = JSON.parse(frame.data) as { type?: string }
            if (parsed.type === 'busy') setLiveStatus('requesting')
            else if (parsed.type === 'retry') setLiveStatus('retrying')
            else if (parsed.type === 'idle') setLiveStatus(null)
          } catch {
            /* ignore */
          }
          continue
        }

        if (frame.event === 'turn-retry') {
          setLiveStatus('retrying')
          continue
        }

        if (frame.event === 'opencode-todos') {
          // Todos are surfaced through the polling refresh today, but
          // catching the frame here drops it cleanly rather than letting
          // the generic JSON.parse below fail on a non-data frame.
          continue
        }

        // The user's own `!command`: its output belongs to the row that asked for it.
        if (frame.event === 'bash-output') {
          try {
            const parsed = JSON.parse(frame.data) as { command?: string; stdout?: string; stderr?: string }
            noteFirstOutput()
            turnProducedOutputRef.current = true
            feed.showBash(parsed.command ?? '', parsed.stdout ?? '', parsed.stderr ?? '')
            showLiveRows()
          } catch {
            /* ignore malformed output */
          }
          continue
        }

        // Non-fatal turn notice (e.g. an MCP elicitation prompt). Unlike
        // command-result, this must NOT clear the live turn state — the turn
        // is still running; we just surface a transient banner.
        if (frame.event === 'turn-notice') {
          try {
            const parsed = JSON.parse(frame.data) as { message?: unknown }
            if (typeof parsed.message === 'string' && parsed.message.trim()) {
              noteFirstOutput()
              if (!replay) setSessionActionNotice(parsed.message.trim())
            }
          } catch {
            /* ignore malformed notice */
          }
          continue
        }

        if (frame.event === 'command-result') {
          try {
            const parsed = JSON.parse(frame.data) as { message?: unknown; mode?: unknown; transcriptExpected?: unknown }
            noteFirstOutput()
            if (!replay && typeof parsed.message === 'string' && parsed.message.trim()) {
              setSessionActionNotice(parsed.message.trim())
            }
            if (typeof parsed.mode === 'string') {
              setSelectedCopilotMode(parsed.mode)
            }
            if (!commandResultExpectsTranscript(parsed)) {
              pendingMessageBaselineRef.current = null
              setOptimisticUserText(null)
              setSteeredUserTexts([])
              clearLiveAssistantText()
              setLiveToolActivities([])
              setLiveThreadedMessages([])
              clearLiveSubagentText()
            }
          } catch {
            /* ignore malformed command result */
          }
          continue
        }

        try {
          const parsed = JSON.parse(frame.data)
          if (parsed?.type === 'prompt_suggestion' && typeof parsed.suggestion === 'string') {
            setLivePromptSuggestion(parsed.suggestion)
          }
          if (parsed?.type === 'system' && parsed.subtype === 'commands_changed') {
            const commands = normalizeSlashCommandSuggestions(parsed.commands)
            if (commands) setLiveSlashCommands(commands)
          }
          const effectivePermissionMode = session.provider === 'claude' && parsed && claudePermissionModeFromFrame(parsed)
          if (effectivePermissionMode) {
            const previous = lastReportedPermissionMode
            lastReportedPermissionMode = effectivePermissionMode
            setSelectedPermissionMode((current) => (current === previous ? effectivePermissionMode : current))
          }
          if (parsed?.type === 'system' && parsed.subtype === 'status') {
            const next = parsed.status === 'requesting' || parsed.status === 'compacting' ? parsed.status : null
            setLiveStatus(next)
            if (!replay && parsed.compact_result === 'failed') setSessionActionNotice(compactionFailureText(parsed))
          }
          const shortfall = fastMode ? fastModeShortfall(parsed) : null
          if (shortfall && !replay) setSessionActionNotice(shortfall)
          // The Claude SDK auto-retries transient API errors (overload/network)
          // and emits an api_retry system message per attempt. Surface it as the
          // live "Retrying…" status — same UX Pi gets natively — so a multi-second
          // SDK retry reads as recovery instead of a hang. It clears when the next
          // assistant delta / result arrives (those setLiveStatus(null) below).
          if (parsed?.type === 'system' && parsed.subtype === 'api_retry') {
            setLiveStatus(apiRetryStatus(parsed))
          }
          // Pi surfaces auto-retry / auto-compaction as non-fatal progress so the
          // turn doesn't look hung while it recovers (mirrors native Pi).
          if (parsed?.type === 'pi_status') {
            if (parsed.status === 'retry_start') setLiveStatus('retrying')
            else if (parsed.status === 'compaction_start' || parsed.status === 'summarization_retry_start') setLiveStatus('compacting')
            else if (parsed.status === 'retry_end' || parsed.status === 'compaction_end' || parsed.status === 'summarization_retry_end') setLiveStatus(null)
            else if (parsed.status === 'title_changed' && typeof parsed.name === 'string') {
              setSessionInfo((prev) => (prev ? { ...prev, customTitle: parsed.name } : prev))
            }
          }
          // command_lifecycle frames: the CLI's authoritative per-message
          // queue state, correlated to steered echoes by uuid stamp.
          // cancelled/discarded means the message will never run — drop the
          // echo instead of leaving a ghost the transcript never reconciles.
          const commandLifecycle = parseClaudeCommandLifecycle(parsed)
          if (commandLifecycle) {
            const { commandUuid, state: lifecycleState } = commandLifecycle
            const currentSteeredEntries = steeredUserTextsRef.current
            if (currentSteeredEntries.some((entry) => entry.messageUuid === commandUuid)) {
              const nextSteeredEntries =
                lifecycleState === 'cancelled' || lifecycleState === 'discarded'
                  ? currentSteeredEntries.filter((entry) => entry.messageUuid !== commandUuid)
                  : currentSteeredEntries.map((entry) =>
                      entry.messageUuid === commandUuid
                        ? { ...entry, state: lifecycleState, afterRows: entry.afterRows ?? (lifecycleState === 'queued' ? undefined : feed.rows.length) }
                        : entry,
                    )
              steeredUserTextsRef.current = nextSteeredEntries
              setSteeredUserTexts(nextSteeredEntries)
            }
          }
          if (parsed?.type === 'stream_event' && typeof parsed.parent_tool_use_id === 'string' && parsed.parent_tool_use_id) {
            const event = parsed.event
            if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
              const parentId = parsed.parent_tool_use_id
              const delta = event.delta.text
              queueLiveSubagentDelta(parentId, delta)
            }
          }
          if (parsed?.type === 'user' && typeof parsed.parent_tool_use_id === 'string' && parsed.parent_tool_use_id) {
            // Route the clear through the same ref buffer so a buffered delta
            // flushing after this removal can't resurrect the deleted text.
            removeLiveSubagentEntry(parsed.parent_tool_use_id)
          }
          const pendingPermission = replay ? null : extractPendingPermission(parsed)
          if (pendingPermission) {
            noteFirstOutput()
            setPendingPermissions((prev) => [...prev.filter((permission) => permission.id !== pendingPermission.id), pendingPermission])
          }
          const repliedPermissionId = extractPermissionReply(parsed)
          if (repliedPermissionId) {
            setPendingPermissions((prev) => prev.filter((permission) => permission.id !== repliedPermissionId))
          }
          const pushedAttachments = replay || !sent ? [] : extractCopilotPushedAttachments(parsed)
          if (pushedAttachments.length > 0) {
            pushedCopilotAttachmentsRef.current = mergeComposerAttachments(pushedCopilotAttachmentsRef.current, pushedAttachments)
            setAttachments((prev) => mergeComposerAttachments(prev, pushedAttachments))
            const nextQueuedSends = (() => {
              const current = queuedSendsRef.current
              let newestTargetIndex = -1
              for (let index = current.length - 1; index >= 0; index -= 1) {
                if (current[index]!.targetKey === composerQueueTargetKey) {
                  newestTargetIndex = index
                  break
                }
              }
              if (newestTargetIndex < 0) return current
              return current.map((queued, index) =>
                index === newestTargetIndex ? { ...queued, attachments: mergeComposerAttachments(queued.attachments, pushedAttachments) } : queued,
              )
            })()
            if (nextQueuedSends !== queuedSendsRef.current) commitQueuedSends(nextQueuedSends)
          }
          // Which tools are running, for the status line; their cards are rows of the feed.
          const toolStart = extractLiveToolStart(parsed)
          if (toolStart) {
            setLiveToolActivities((prev) => [
              ...prev.filter((activity) => activity.key !== toolStart.key),
              { key: toolStart.key, label: toolStart.label, detail: toolStart.detail, status: 'running', toolUse: toolStart.toolUse },
            ])
          }
          const doneTools = new Set(extractClaudeStreamToolResults(parsed).map((result) => result.tool_use_id))
          const completedToolKey = extractCompletedToolKey(parsed)
          if (completedToolKey) doneTools.add(completedToolKey)
          if (doneTools.size > 0) {
            setLiveToolActivities((prev) => prev.map((activity) => (doneTools.has(activity.key) ? { ...activity, status: 'done' } : activity)))
          }

          const change = feed.apply(parsed)
          if (change) {
            // A notice ("retrying", say) is a row too, but not the reply starting.
            if (parsed.type !== 'system') {
              noteFirstOutput()
              setLiveStatus(null)
            }
            queueLiveReasoningText(feed.thought)
            if (change !== 'thinking') {
              // A reply or a tool call: this turn must never be silently retried past this point.
              if (feed.rows.some((row) => row.role === 'assistant')) turnProducedOutputRef.current = true
              // The row being written reads its own text; the view needs a new list only when a row
              // comes or changes, and now and then for search and the overview.
              if (feed.reply?.role === 'assistant') queueLiveReply(feed.reply)
              if (change === 'rows' || Date.now() - rowsShownAt >= 1000) {
                // Together, or a thought that has just become a row is drawn twice, there and as the current one.
                flushLiveAssistantTextNow()
                showLiveRows()
              }
            }
          }

          if (parsed?.type === 'system' && parsed.subtype === 'thinking_tokens') {
            const estimate = typeof parsed.estimated_tokens === 'number' ? parsed.estimated_tokens : null
            if (estimate != null) setLiveThinkingTokens(estimate)
          }

          // A model refusal triggered a fallback to another model. Evict the
          // refused partial from the live overlay so it doesn't linger; the
          // banner itself arrives through the normal threaded path.
          if (parsed?.type === 'system' && parsed.subtype === 'model_refusal_fallback') {
            feed.retract(new Set(Array.isArray(parsed.retracted_message_uuids) ? parsed.retracted_message_uuids : []))
            clearLiveAssistantText()
            showLiveRows()
          }
        } catch {
          /* ignore malformed stream payloads */
        }
      }
      if (replay) {
        // Everything so far in one step, the reply being written included.
        flushLiveAssistantTextNow()
        showLiveRows()
      }
    }

    if (!ended) {
      // The connection was lost and the turn could not be picked up again. If it still runs, it does so
      // on the server, so don't interrupt it: keep the partial output visible and let the saved
      // transcript and the /running poll show the rest.
      flushLiveAssistantTextNow()
      setSendState('idle')
      setLiveStatus(null)
      setSessionActionNotice('Lost the live reply. Following the saved transcript.')
      // We know a turn is in flight; mark reattached so the composer reflects it
      // immediately. The /running poll reconciles and clears it when it ends.
      reattachedRunningRef.current = true
      setReattachedRunning(true)
      // Reconcile the partial overlay against the persisted timeline as it
      // streams in over the always-on events SSE.
      if (pendingMessageBaselineRef.current) {
        awaitingPersistedTurnRef.current = true
        setAwaitingPersistedTurn(true)
      }
      return
    }

    showLiveRows()
    flushLiveAssistantTextNow()
    setSendState('idle')
    setLiveStatus(null)
    const pushedAttachments = pushedCopilotAttachmentsRef.current
    pushedCopilotAttachmentsRef.current = []
    // Copilot may push fresh context attachments during the turn. Merge them
    // into whatever the user attached to their next draft while this send was
    // running; never overwrite that newer draft state on completion.
    setAttachments((current) => mergeComposerAttachments(current, pushedAttachments))
    // Pick up any model/effort the user invoked via a slash command (e.g.
    // `/model claude-sonnet-4-6`) so the composer chip mirrors the SDK.
    refreshSessionModels({ preserveSelection: true })
    if (pendingMessageBaselineRef.current) {
      awaitingPersistedTurnRef.current = true
      setAwaitingPersistedTurn(true)
    } else {
      awaitingPersistedTurnRef.current = false
      setAwaitingPersistedTurn(false)
    }
    if (!sent) return
    setResumeFromMessageId(null)
    textareaRef.current?.focus()
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      // The user cancelled, and cancelSend() has reset everything; or a watcher left.
      if (controller.signal.reason === LEFT_JOINED_TURN) {
        clearTurn()
        setSendState('idle')
      }
      return
    }
    const errorMessage = err instanceof Error ? err.message : 'Failed to send message'
    // The fork point straddled the discarded turn's own payload (a
    // tool_result carrier or structured_output attachment) — the CLI
    // refuses deterministically, so retrying the same fork target would
    // fail forever. Drop it now so the restored draft resends as a plain
    // follow-up instead of repeating the same refused truncation.
    if (isResumeDropsTurnRefusal(errorMessage) && resumeFromMessageId) {
      setResumeFromMessageId(null)
      setSessionActionNotice('Could not edit cleanly from that point — resend below as a normal message instead.')
    }
    // Visible auto-retry: native CLIs quietly ride out transient API/network
    // blips. Mirror that — but only when the error is transient AND the turn
    // streamed no output (so a retry can't duplicate a tool call or partial
    // reply) AND we're under the retry budget. Show a "Retrying…" badge so a
    // multi-second wait reads as recovery, not a hang.
    const retry = sent && planComposerRetry(err, { producedOutput: turnProducedOutputRef.current, attempts: transientRetryCountRef.current })
    if (retry) {
      transientRetryCountRef.current = retry.attempt
      // Keep the turn visually "sending" with a retry status; clear only the
      // (empty) live overlay. sendState stays 'sending' across the backoff.
      setLiveStatus('retrying')
      clearLiveAssistantText()
      setLiveToolActivities([])
      setLiveThreadedMessages([])
      clearLiveSubagentText()
      if (transientRetryTimerRef.current) clearTimeout(transientRetryTimerRef.current)
      transientRetryTimerRef.current = setTimeout(() => {
        transientRetryTimerRef.current = null
        void runSendMessage(ctx, { text: sent.text, attachments: sent.attachments, turnRequestId: sent.turnRequestId })
      }, retry.delayMs)
      return
    }
    setSendState('error')
    setSendError(errorMessage)
    setLiveStatus(null)
    if (!sent) {
      clearTurn()
      return
    }
    const { text, attachments: sendAttachments } = sent
    setFailedSend({ text, attachments: sendAttachments })
    // Restore the failed draft, queued follow-ups, and anything the user was
    // already composing, including every attachment from all three sources.
    // A failed turn must be fully reversible, never merely text-recoverable.
    const failedQueue = selectComposerQueueTarget(queuedSendsRef.current, composerQueueTargetKey)
    commitQueuedSends(clearComposerQueueTarget(queuedSendsRef.current, composerQueueTargetKey))
    const restored = restoreComposerDraftPayload({ text: inputTextRef.current, attachments: [] }, failedQueue, { text, attachments: sendAttachments }).text
    inputTextRef.current = restored
    if (textareaRef.current) textareaRef.current.value = restored
    setInputText(restored)
    setAttachments(
      (current) => restoreComposerDraftPayload({ text: '', attachments: current }, failedQueue, { text: '', attachments: sendAttachments }).attachments,
    )
    clearTurn()
    textareaRef.current?.focus()
  } finally {
    releaseSlot()
    abortControllerRef.current = null
    activeTurnRequestIdRef.current = null
    sendInFlightRef.current = false
    // The inactive session's queue must advance without borrowing the active composer.
    if (
      composerQueueTargetKey &&
      !composerSessions.same(activeWebComposerOwnerRef.current, composerOwnerKey) &&
      !controller.signal.aborted &&
      transientRetryTimerRef.current == null &&
      composerSessions.get<SendState>(composerOwnerKey, 'sendState', 'idle') === 'idle' &&
      !reattachedRunningRef.current
    ) {
      const next = queuedSendsRef.current.find((entry) => entry.targetKey === composerQueueTargetKey)
      if (next && !composerQueueClaimInFlightRef.current.has(next.id)) {
        composerQueueClaimInFlightRef.current.add(next.id)
        void getWebComposerQueueStore()
          .claim(composerQueueTargetKey, next.id)
          .then((claim) => {
            queuedSendsRef.current = claim.entries
            setQueuedSends(claim.entries)
            if (!claim.claimed) return
            if (sendInFlightRef.current) {
              commitQueuedSends([next, ...claim.entries])
              return
            }
            void runSendMessage(ctx, { text: next.text, attachments: next.attachments })
          })
          .catch((error) => {
            setSendError(error instanceof Error ? error.message : 'Could not claim the queued prompt')
          })
          .finally(() => composerQueueClaimInFlightRef.current.delete(next.id))
      }
    }
  }
}

/** Shows a turn that was already running as if this window had sent it, down to its place in the transcript. */
function showJoinedTurn(ctx: SendMessageContext, turn: JoinedTurn, messages: SessionMessage[]) {
  const session = ctx.session!
  ctx.sendInFlightRef.current = true
  ctx.reattachedRunningRef.current = false
  ctx.setReattachedRunning(false)
  ctx.activeTurnRequestIdRef.current = turn.turnRequestId
  ctx.pendingMessageBaselineRef.current = buildJoinedTurnBaseline(messages, session.sessionId, turn)
  ctx.setSendState('sending')
  ctx.setSendError(null)
  ctx.setFailedSend(null)
  ctx.setInterrupting(false)
  ctx.setOptimisticUserText(turn.message)
  ctx.setOptimisticContextText(turn.message)
  ctx.steeredUserTextsRef.current = []
  ctx.setSteeredUserTexts([])
  ctx.setLivePromptSuggestion(null)
  ctx.setLiveStatus(null)
}

/** Follows the turn this session is running. False when there is none to join, or a send got here first. */
export async function runJoinTurn(ctx: SendMessageContext, controller: AbortController, messages: () => SessionMessage[]): Promise<boolean> {
  const { session, sendInFlightRef, awaitingPersistedTurnRef, abortControllerRef } = ctx
  if (!session || sendInFlightRef.current || awaitingPersistedTurnRef.current) return false
  const releaseSlot = await takeLiveTurnSlot()
  if (!releaseSlot) return false
  try {
    const response = await fetchRunningTurn(session, controller.signal).catch(() => null)
    if (!response?.ok || !response.body || controller.signal.aborted || sendInFlightRef.current || awaitingPersistedTurnRef.current) {
      void response?.body?.cancel().catch(() => {})
      return false
    }
    // Claimed now, so a prompt typed before the first frame is steered into the turn or queued.
    sendInFlightRef.current = true
    abortControllerRef.current = controller
    await followTurn(ctx, { controller, sent: null, open: async () => response, messages })
    return true
  } finally {
    releaseSlot()
  }
}

export function leaveJoinedTurn(controller: AbortController): void {
  controller.abort(LEFT_JOINED_TURN)
}

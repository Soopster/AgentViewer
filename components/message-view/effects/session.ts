import { subscribeGitSummary } from '@/lib/web/gitSummary'
import type { Session } from '../../../lib/types'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { MutableRefObject } from 'react'
import { extractPendingPermissions, type PendingPermission } from '@/lib/permissions'
import { knownSessionsRunning, subscribeSessionsRunning } from '@/lib/web/sessionsRunning'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { type ThreadedMessage } from '@/lib/threading'
import { type PendingMessageBaseline, type SteeredSendEntry, type LiveToolActivity } from '../types'
import { AWAITING_PERSISTED_TURN_TIMEOUT_MS } from '../constants'
import { type SessionMessage } from '../../../lib/types'
import { isDurableSessionMessage, sessionMessageFingerprint, messagesChangedSinceBaseline } from '../threadedCompare'
import { type RefObject } from 'react'
import { type SendState, type ContextUsage, type SessionComposerOptions, type SendAttachment, type ReasoningEffortLevel } from '@/lib/types'
import { type IncrementalThreadingCache } from '@/lib/threading'
import { type TimelineScrollAnchor } from '@/lib/timelineVirtualizer'
import {
  type TimelineEstimateBucket,
  type TimelineEstimateCalibration,
  type FailedSend,
  type RewindPreview,
  type RollbackPreview,
  type TimelineEstimateSample,
} from '../types'
import { readJsonResponse } from '@/lib/httpResponse'
import { type GitSummary } from '@/lib/gitProvider'
import { gitSummariesMatch } from '../composerUi'
import { type MessageDensity, type WebViewMode } from '../../MessageItem'
import { type PierreDiffStyle } from '../../PierreDiffView'
import { DEFAULT_DIFF_OPTIONS, type DiffOptions } from '../../messageItemShared'
import { readLocalStorageValue } from '../constants'

export type ReattachRunningEffectContext = {
  session: Session | null
  projectView: { key: string; sessionCount: number; providerMode: 'current' | 'all' } | undefined
  setReattachedRunning: Dispatch<SetStateAction<boolean>>
  setRunningProbeReadyKey: Dispatch<SetStateAction<string | null>>
  sendInFlightRef: MutableRefObject<boolean>
  awaitingPersistedTurnRef: MutableRefObject<boolean>
  reattachedRunningRef: MutableRefObject<boolean>
  setPendingPermissions: Dispatch<SetStateAction<PendingPermission[]>>
  pendingMessageBaselineRef: MutableRefObject<PendingMessageBaseline | null>
}

export function runReattachRunningEffect(ctx: ReattachRunningEffectContext) {
  const {
    session,
    projectView,
    setReattachedRunning,
    setRunningProbeReadyKey,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    reattachedRunningRef,
    setPendingPermissions,
    pendingMessageBaselineRef,
  } = ctx
  if (!session || projectView) {
    setReattachedRunning(false)
    setRunningProbeReadyKey(null)
    return
  }
  const sessionId = session.sessionId
  const sessionProvider = session.provider ?? 'claude'
  const probeKey = sessionIdentityKey(session)
  setRunningProbeReadyKey(null)
  const runningIn = (body: ReturnType<typeof knownSessionsRunning>) => body?.running.find((candidate) => sessionIdentityKey(candidate) === probeKey)
  // Opening a session whose turn runs shows it at once. A queued send still waits for a fresh answer.
  if (!sendInFlightRef.current && !awaitingPersistedTurnRef.current && runningIn(knownSessionsRunning())) setReattachedRunning(true)
  return subscribeSessionsRunning((body) => {
    // Our own live stream supplies activity and approvals until it settles.
    if (sendInFlightRef.current || awaitingPersistedTurnRef.current) {
      if (reattachedRunningRef.current) setReattachedRunning(false)
      // Except in a turn joined midway, whose approvals another window may answer.
      if (!pendingMessageBaselineRef.current?.joined) return
    } else {
      setReattachedRunning(Boolean(runningIn(body)))
      setRunningProbeReadyKey(probeKey)
    }
    const entry = runningIn(body)
    // The original SSE may be gone after navigating away, but pending
    // approvals and questions in the live registry remain answerable by id.
    const payloads =
      entry?.pendingPermissions ??
      entry?.pendingPrompts?.map((data) => ({
        type: 'claude_permission',
        event: { type: 'permission.requested', data },
      })) ??
      []
    const reattached = extractPendingPermissions(payloads, { sessionId, provider: sessionProvider })
    setPendingPermissions((previous) => {
      const others = previous.filter((p) => p.provider !== sessionProvider || p.sessionId !== sessionId)
      const next = [...others, ...reattached]
      return next.map((p) => p.id).join('|') === previous.map((p) => p.id).join('|') ? previous : next
    })
    // A queued send needs a fresh activity probe for its selected target.
  }, false)
}

export type OptimisticTextTimeoutEffectContext = {
  replyUnsaved: () => boolean
  awaitingPersistedTurn: boolean
  setOptimisticUserText: Dispatch<SetStateAction<string | null>>
  setSteeredUserTexts: Dispatch<SetStateAction<SteeredSendEntry[]>>
  clearLiveAssistantText: () => void
  setLiveToolActivities: Dispatch<SetStateAction<LiveToolActivity[]>>
  setLiveThreadedMessages: Dispatch<SetStateAction<ThreadedMessage[]>>
  clearLiveSubagentText: () => void
  awaitingPersistedTurnRef: MutableRefObject<boolean>
  setAwaitingPersistedTurn: Dispatch<SetStateAction<boolean>>
  pendingMessageBaselineRef: MutableRefObject<PendingMessageBaseline | null>
}

export function runOptimisticTextTimeoutEffect(ctx: OptimisticTextTimeoutEffectContext) {
  const {
    replyUnsaved,
    awaitingPersistedTurn,
    setOptimisticUserText,
    setSteeredUserTexts,
    clearLiveAssistantText,
    setLiveToolActivities,
    setLiveThreadedMessages,
    clearLiveSubagentText,
    awaitingPersistedTurnRef,
    setAwaitingPersistedTurn,
    pendingMessageBaselineRef,
  } = ctx
  if (!awaitingPersistedTurn) return
  const timer = window.setTimeout(() => {
    // Nothing of the reply is saved yet: let the composer go, but keep the reply on screen until it is.
    if (replyUnsaved()) {
      awaitingPersistedTurnRef.current = false
      setAwaitingPersistedTurn(false)
      return
    }
    setOptimisticUserText(null)
    setSteeredUserTexts([])
    clearLiveAssistantText()
    setLiveToolActivities([])
    setLiveThreadedMessages([])
    clearLiveSubagentText()
    awaitingPersistedTurnRef.current = false
    setAwaitingPersistedTurn(false)
    pendingMessageBaselineRef.current = null
  }, AWAITING_PERSISTED_TURN_TIMEOUT_MS)
  return () => window.clearTimeout(timer)
}

export type OptimisticTextEffectContext = {
  awaitingPersistedTurn: boolean
  session: Session | null
  pendingMessageBaselineRef: MutableRefObject<PendingMessageBaseline | null>
  messages: SessionMessage[]
  interrupting: boolean
  liveThreadedMessages: ThreadedMessage[]
  sendInFlightRef: MutableRefObject<boolean>
  setOptimisticUserText: Dispatch<SetStateAction<string | null>>
  setSteeredUserTexts: Dispatch<SetStateAction<SteeredSendEntry[]>>
  clearLiveAssistantText: () => void
  setLiveToolActivities: Dispatch<SetStateAction<LiveToolActivity[]>>
  setLiveThreadedMessages: Dispatch<SetStateAction<ThreadedMessage[]>>
  clearLiveSubagentText: () => void
  awaitingPersistedTurnRef: MutableRefObject<boolean>
  setAwaitingPersistedTurn: Dispatch<SetStateAction<boolean>>
  autoFollow: boolean
  scrollTimelineToBottom: (behavior?: ScrollBehavior) => void
}

export function runOptimisticTextEffect(ctx: OptimisticTextEffectContext) {
  const {
    awaitingPersistedTurn,
    session,
    pendingMessageBaselineRef,
    messages,
    interrupting,
    liveThreadedMessages,
    sendInFlightRef,
    setOptimisticUserText,
    setSteeredUserTexts,
    clearLiveAssistantText,
    setLiveToolActivities,
    setLiveThreadedMessages,
    clearLiveSubagentText,
    awaitingPersistedTurnRef,
    setAwaitingPersistedTurn,
    autoFollow,
    scrollTimelineToBottom,
  } = ctx
  // After the wait for a saved reply is given up, the live one stays until a read has it (runOptimisticTextTimeoutEffect).
  if (!session || (!awaitingPersistedTurn && sendInFlightRef.current)) return

  const baseline = pendingMessageBaselineRef.current
  if (!baseline || baseline.sessionId !== session.sessionId) return

  const durableMessages = messages.filter(isDurableSessionMessage)
  const currentLastMessage = durableMessages.at(-1)
  const currentLastUuid = currentLastMessage?.uuid ?? null
  const currentLastFingerprint = sessionMessageFingerprint(currentLastMessage)
  const changedMessages = messagesChangedSinceBaseline(durableMessages, baseline)
  const persistedTurnArrived =
    changedMessages.length > 0 ||
    durableMessages.length !== baseline.count ||
    currentLastUuid !== baseline.lastUuid ||
    currentLastFingerprint !== baseline.lastFingerprint
  const persistedAssistantArrived = changedMessages.some((message) => message.type === 'assistant')
  const liveAssistantVisible = liveThreadedMessages.length > 0
  // A provider saves a turn's first rows well before its last. Swapping the live rows for those took
  // the end of the reply off the screen until the next read.
  const lastLive = liveThreadedMessages.findLast((message) => message.role === 'assistant')
  const replySaved =
    !awaitingPersistedTurn ||
    interrupting ||
    !lastLive ||
    lastLive.uuid.startsWith('live-') ||
    lastLive.uuid.includes('-live-') ||
    changedMessages.some((message) => message.uuid === lastLive.uuid)

  if (persistedTurnArrived && ((persistedAssistantArrived && replySaved) || !liveAssistantVisible)) {
    setOptimisticUserText(null)
    setSteeredUserTexts([])
    clearLiveAssistantText()
    setLiveToolActivities([])
    setLiveThreadedMessages([])
    clearLiveSubagentText()
    awaitingPersistedTurnRef.current = false
    setAwaitingPersistedTurn(false)
    pendingMessageBaselineRef.current = null
    if (autoFollow) {
      window.requestAnimationFrame(() => scrollTimelineToBottom())
    }
  }
}

export type SessionResetEffectContext = {
  liveTurnSessionHandoffRef: MutableRefObject<string | null>
  session: Session | null
  sendInFlightRef: MutableRefObject<boolean>
  awaitingPersistedTurnRef: MutableRefObject<boolean>
  setContextUsage: Dispatch<SetStateAction<ContextUsage | null>>
  setSessionActionError: Dispatch<SetStateAction<string | null>>
  setSessionActionNotice: Dispatch<SetStateAction<string | null>>
  setResumeFromMessageId: Dispatch<SetStateAction<string | null>>
  setRewindPreview: Dispatch<SetStateAction<RewindPreview | null>>
  setRollbackPreview: Dispatch<SetStateAction<RollbackPreview | null>>
  setAttachments: Dispatch<SetStateAction<SendAttachment[]>>
  setAttachmentPath: Dispatch<SetStateAction<string>>
  setSelectedEffort: Dispatch<SetStateAction<ReasoningEffortLevel | 'auto'>>
  setSelectedAgent: Dispatch<SetStateAction<string>>
  setSelectedCopilotMode: Dispatch<SetStateAction<string>>
  setComposerOptions: Dispatch<SetStateAction<SessionComposerOptions>>
  setPendingPermissions: Dispatch<SetStateAction<PendingPermission[]>>
  setOptimisticUserText: Dispatch<SetStateAction<string | null>>
  setSteeredUserTexts: Dispatch<SetStateAction<SteeredSendEntry[]>>
  clearLiveAssistantText: () => void
  setLiveToolActivities: Dispatch<SetStateAction<LiveToolActivity[]>>
  setLiveThreadedMessages: Dispatch<SetStateAction<ThreadedMessage[]>>
  clearLiveSubagentText: () => void
  setAwaitingPersistedTurn: Dispatch<SetStateAction<boolean>>
  setSendState: Dispatch<SetStateAction<SendState>>
  setSendError: Dispatch<SetStateAction<string | null>>
  setFailedSend: Dispatch<SetStateAction<FailedSend | null>>
  setAutoFollow: Dispatch<SetStateAction<boolean>>
  commitTimelineScrollTop: (value: number) => void
  setTimelineViewportHeight: Dispatch<SetStateAction<number>>
  rowHeightsRef: { current: Map<string, number> }
  timelineEstimateCalibrationRef: { current: Map<TimelineEstimateBucket | 'all', TimelineEstimateCalibration> }
  timelineEstimateSamplesRef: { current: Map<string, TimelineEstimateSample> }
  timelineEstimateCalibrationFrozenRef: RefObject<boolean>
  threadedCacheRef: { current: Map<string, ThreadedMessage> }
  prevThreadingRef: RefObject<IncrementalThreadingCache | null>
  pendingRowMeasurementsRef: { current: Map<string, number> }
  pendingTimelineScrollCompensationRef: RefObject<number>
  measurementFrameRef: RefObject<number | null>
  timelineHeightOverrideRef: RefObject<number | null>
  wheelScrollCompensationUntilRef: RefObject<number>
  activeTimelineScrollAnchorRef: RefObject<TimelineScrollAnchor | null>
  pendingTimelineAnchorRestoreRef: RefObject<boolean>
  setTimelineHeightOverride: Dispatch<SetStateAction<number | null>>
  setRowMeasurementVersion: Dispatch<SetStateAction<number>>
  setPersistedMeasurementVersion: Dispatch<SetStateAction<number>>
  pendingMessageBaselineRef: MutableRefObject<PendingMessageBaseline | null>
  initialScrollDoneRef: RefObject<boolean>
  followBaselineRef: RefObject<{ top: number; height: number } | null>
}

export function runSessionResetEffect(ctx: SessionResetEffectContext) {
  const {
    liveTurnSessionHandoffRef,
    session,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    setContextUsage,
    setSessionActionError,
    setSessionActionNotice,
    setResumeFromMessageId,
    setRewindPreview,
    setRollbackPreview,
    setAttachments,
    setAttachmentPath,
    setSelectedEffort,
    setSelectedAgent,
    setSelectedCopilotMode,
    setComposerOptions,
    setPendingPermissions,
    setOptimisticUserText,
    setSteeredUserTexts,
    clearLiveAssistantText,
    setLiveToolActivities,
    setLiveThreadedMessages,
    clearLiveSubagentText,
    setAwaitingPersistedTurn,
    setSendState,
    setSendError,
    setFailedSend,
    setAutoFollow,
    commitTimelineScrollTop,
    setTimelineViewportHeight,
    rowHeightsRef,
    timelineEstimateCalibrationRef,
    timelineEstimateSamplesRef,
    timelineEstimateCalibrationFrozenRef,
    threadedCacheRef,
    prevThreadingRef,
    pendingRowMeasurementsRef,
    pendingTimelineScrollCompensationRef,
    measurementFrameRef,
    timelineHeightOverrideRef,
    wheelScrollCompensationUntilRef,
    activeTimelineScrollAnchorRef,
    pendingTimelineAnchorRestoreRef,
    setTimelineHeightOverride,
    setRowMeasurementVersion,
    setPersistedMeasurementVersion,
    pendingMessageBaselineRef,
    initialScrollDoneRef,
    followBaselineRef,
  } = ctx
  const handoffSessionId = liveTurnSessionHandoffRef.current
  if (handoffSessionId && session?.sessionId === handoffSessionId && (sendInFlightRef.current || awaitingPersistedTurnRef.current)) {
    liveTurnSessionHandoffRef.current = null
    return
  }
  liveTurnSessionHandoffRef.current = null
  if (!sendInFlightRef.current && !awaitingPersistedTurnRef.current) {
    setContextUsage(null)
    setSessionActionError(null)
    setSessionActionNotice(null)
    setResumeFromMessageId(null)
    setRewindPreview(null)
    setRollbackPreview(null)
    setAttachments([])
    setAttachmentPath('')
    setSelectedEffort('auto')
    setSelectedAgent('')
    setSelectedCopilotMode('interactive')
    setComposerOptions({})
    setPendingPermissions([])
    setOptimisticUserText(null)
    setSteeredUserTexts([])
    clearLiveAssistantText()
    setLiveToolActivities([])
    setLiveThreadedMessages([])
    clearLiveSubagentText()
    setAwaitingPersistedTurn(false)
    setSendState('idle')
    setSendError(null)
    setFailedSend(null)
  }
  setAutoFollow(false)
  // A session opens at its end; the first screen of it is never on the way there.
  commitTimelineScrollTop(Infinity)
  setTimelineViewportHeight(0)
  rowHeightsRef.current.clear()
  timelineEstimateCalibrationRef.current.clear()
  timelineEstimateSamplesRef.current.clear()
  timelineEstimateCalibrationFrozenRef.current = false
  threadedCacheRef.current.clear()
  prevThreadingRef.current = null
  pendingRowMeasurementsRef.current.clear()
  pendingTimelineScrollCompensationRef.current = 0
  if (measurementFrameRef.current != null) {
    window.cancelAnimationFrame(measurementFrameRef.current)
    measurementFrameRef.current = null
  }
  timelineHeightOverrideRef.current = null
  wheelScrollCompensationUntilRef.current = 0
  activeTimelineScrollAnchorRef.current = null
  pendingTimelineAnchorRestoreRef.current = false
  setTimelineHeightOverride(null)
  setRowMeasurementVersion(0)
  setPersistedMeasurementVersion(0)
  if (!sendInFlightRef.current && !awaitingPersistedTurnRef.current) {
    pendingMessageBaselineRef.current = null
  }
  initialScrollDoneRef.current = false
  followBaselineRef.current = null
}

export type GitSummaryEffectContext = {
  composerWorkingDirectory: string | null
  setComposerGitSummary: Dispatch<SetStateAction<GitSummary | null>>
}

export function runGitSummaryEffect(ctx: GitSummaryEffectContext) {
  const { composerWorkingDirectory, setComposerGitSummary } = ctx
  if (!composerWorkingDirectory) {
    setComposerGitSummary(null)
    return
  }

  setComposerGitSummary(null)
  return subscribeGitSummary(composerWorkingDirectory, (next) => {
    setComposerGitSummary((current) => (gitSummariesMatch(current, next) ? current : next))
  })
}

export type PanelPreferencesEffectContext = {
  setShowVisualizer: Dispatch<SetStateAction<boolean>>
  setShowReviewMode: Dispatch<SetStateAction<boolean>>
  setViewMode: Dispatch<SetStateAction<WebViewMode>>
  setDensity: Dispatch<SetStateAction<MessageDensity>>
  setTimelineWidth: Dispatch<SetStateAction<'full' | 'centered'>>
  setStickyHeaders: Dispatch<SetStateAction<boolean>>
  setDiffStyle: Dispatch<SetStateAction<PierreDiffStyle>>
  setDiffOptions: Dispatch<SetStateAction<DiffOptions>>
  setComposerCollapsed: Dispatch<SetStateAction<boolean>>
  setPreferencesHydrated: Dispatch<SetStateAction<boolean>>
}

export function runPanelPreferencesEffect(ctx: PanelPreferencesEffectContext) {
  const {
    setShowVisualizer,
    setShowReviewMode,
    setViewMode,
    setDensity,
    setTimelineWidth,
    setStickyHeaders,
    setDiffStyle,
    setDiffOptions,
    setComposerCollapsed,
    setPreferencesHydrated,
  } = ctx
  const storedViewMode = readLocalStorageValue('brumby:viewMode')
  setShowVisualizer(readLocalStorageValue('brumby:messageVisualizer') === 'true')
  setShowReviewMode(readLocalStorageValue('brumby:diffReviewMode') === 'true')
  if (
    storedViewMode === 'quiet' ||
    storedViewMode === 'conversation' ||
    storedViewMode === 'full' ||
    storedViewMode === 'continue' ||
    storedViewMode === 'stream' ||
    storedViewMode === 'agents'
  ) {
    setViewMode(storedViewMode === 'quiet' ? 'conversation' : storedViewMode)
  } else if (readLocalStorageValue('brumby:showTools') === 'false') {
    setViewMode('continue')
  }
  const storedDensity = readLocalStorageValue('brumby:density')
  if (storedDensity === 'comfortable' || storedDensity === 'dense') setDensity(storedDensity)
  setTimelineWidth(readLocalStorageValue('brumby:timelineWidth') === 'full' ? 'full' : 'centered')
  setStickyHeaders(readLocalStorageValue('brumby:stickyHeaders') === 'true')
  setDiffStyle(readLocalStorageValue('brumby:diffStyle') === 'split' ? 'split' : 'stacked')
  const changeStyle = readLocalStorageValue('brumby:diffChangeStyle')
  const inlineDiffStyle = readLocalStorageValue('brumby:diffInlineStyle')
  const showBackgrounds = readLocalStorageValue('brumby:diffShowBackgrounds')
  const wrap = readLocalStorageValue('brumby:diffWrap')
  const showLineNumbers = readLocalStorageValue('brumby:diffShowLineNumbers')
  const showHunkHeaders = readLocalStorageValue('brumby:diffShowHunkHeaders')
  setDiffOptions({
    changeStyle: changeStyle === 'bars' || changeStyle === 'classic' || changeStyle === 'none' ? changeStyle : DEFAULT_DIFF_OPTIONS.changeStyle,
    inlineDiffStyle:
      inlineDiffStyle === 'word-alt' || inlineDiffStyle === 'word' || inlineDiffStyle === 'char' || inlineDiffStyle === 'none'
        ? inlineDiffStyle
        : DEFAULT_DIFF_OPTIONS.inlineDiffStyle,
    showBackgrounds: showBackgrounds === null ? DEFAULT_DIFF_OPTIONS.showBackgrounds : showBackgrounds === 'true',
    wrap: wrap === null ? DEFAULT_DIFF_OPTIONS.wrap : wrap === 'true',
    showLineNumbers: showLineNumbers === null ? DEFAULT_DIFF_OPTIONS.showLineNumbers : showLineNumbers === 'true',
    showHunkHeaders: showHunkHeaders === null ? DEFAULT_DIFF_OPTIONS.showHunkHeaders : showHunkHeaders === 'true',
  })
  setComposerCollapsed(readLocalStorageValue('brumby:composerCollapsed') === 'true')
  setPreferencesHydrated(true)
}

/** @jsxImportSource @opentui/react */
// The selected transcript as cards: persisted, live and bridge messages together, and the cursor over them.
import { indexComposerMessages } from '../../../../lib/composerTranscript'
import { useRef, useMemo, useLayoutEffect, useEffect, useCallback } from 'react'
import type { ThreadedMessage } from '../../../../lib/threading'
import { sessionKey } from '../sessionList'
import { liveMessageSessionKey } from '../../liveTranscriptState'
import { openReasoning } from '../overlays/LiveTurnPreviews'
import { getComposerHistoryIndex } from '../../composerHistoryIndex'
import { visibleComposerMessages } from '../../../../lib/composerTranscript'
import { useTaskPanelMessagesGroup } from '../slices/taskPanelMessages'
import { usePublishObservedTranscript } from '../../../../lib/plugins/observedTranscripts'
import { runLiveTranscriptOverlayEffect, runLiveOverlayTimeoutEffect, runTranscriptCardsSyncEffect } from '../effects/liveTranscript'
import { createLazyTranscriptIndexLookup } from '../transcriptIndex'
import type { SplitPaneHandle } from '../SplitTranscriptPane'
import { useStableEvent } from '../../useStableEvent'
import { clamp } from '../util'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'

const EMPTY_COMPOSER_INDEX = indexComposerMessages([])

export type TranscriptModel = ReturnType<typeof useTranscriptModel>

export function useTranscriptModel({
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
}: {
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
}) {
  const { density, transcriptView, isChatLikeView, viewSpec } = shell
  const { showToolCalls, sessionDetail, sessionDetailRef } = selection
  const {
    setError,
    bridgeTranscriptEntries,
    ownsComposerStream,
    awaitingPersistedTurn,
    setAwaitingPersistedTurn,
    setTranscriptCursorKey,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    composerActivitySessionKey,
    composerSendStartedAt,
    hasLiveText,
    setComposerLiveText,
    liveTranscriptMessages,
    setLiveTranscriptMessages,
    localCommandOutputs,
    scrollbackSyncedCursorKeyRef,
    liveToolIndexesRef,
    liveTranscriptBaselineRef,
  } = interaction
  const { selectedSessionIdentity } = lifecycle
  const { selectedSessionTarget, transcriptSession } = attention

  const liveTranscriptMessagesCacheRef = useRef<ThreadedMessage[] | null>(null)
  const codexThinking = useMemo(() => {
    if (selectedSessionTarget?.provider !== 'codex') return undefined
    const key = sessionKey(selectedSessionTarget)
    for (let index = liveTranscriptMessages.length - 1; index >= 0; index--) {
      const message = liveTranscriptMessages[index]
      if (liveMessageSessionKey(message) !== key) continue
      if (openReasoning(message)) return message
    }
    return undefined
  }, [liveTranscriptMessages, selectedSessionTarget])
  const sessionOverlay = useMemo(() => {
    if (!selectedSessionTarget) return []
    const key = sessionKey(selectedSessionTarget)
    return [
      ...liveTranscriptMessages.filter((message) => liveMessageSessionKey(message) === key),
      ...localCommandOutputs.filter((message) => liveMessageSessionKey(message) === key),
    ]
  }, [liveTranscriptMessages, localCommandOutputs, selectedSessionIdentity])
  // Only live rows need reconciliation. Keep the index stable across token deltas.
  const needsComposerIndex = sessionOverlay.length > 0
  const persistedComposerMessages = useMemo(() => {
    if (!needsComposerIndex || !sessionDetail || !selectedSessionTarget) return EMPTY_COMPOSER_INDEX
    const baseline = liveTranscriptBaselineRef.current.get(sessionKey(selectedSessionTarget))
    return getComposerHistoryIndex(sessionDetail, baseline?.count)
  }, [needsComposerIndex, sessionDetail, selectedSessionIdentity, composerSendStartedAt])
  const liveTranscriptMessagesForSession = useMemo(() => {
    const filtered = visibleComposerMessages(sessionOverlay, persistedComposerMessages)
    const prev = liveTranscriptMessagesCacheRef.current
    if (prev && prev.length === filtered.length && prev.every((m, i) => m === filtered[i])) {
      return prev
    }
    return filtered
  }, [sessionOverlay, persistedComposerMessages])
  useLayoutEffect(() => {
    liveTranscriptMessagesCacheRef.current = liveTranscriptMessagesForSession
  }, [liveTranscriptMessagesForSession])
  const taskPanelMessagesGroup = useTaskPanelMessagesGroup({
    sessionDetail,
    liveTranscriptMessagesForSession,
    liveOverlay: sessionOverlay,
    transcriptSession,
    density,
    showToolCalls,
    bridgeTranscriptEntries,
    selectedSessionTarget,
    liveTranscriptBaselineRef,
    transcriptView,
    viewSpec,
    isChatLikeView,
  })
  const { readPanelMessages, taskSnapshot, setWorkerCardCacheVersion, baseAndBridgeTranscriptCards, transcriptCards, visibleTranscriptCards } =
    taskPanelMessagesGroup

  const observesSelected = selectedSessionTarget && sessionDetail?.info && sessionKey(sessionDetail.info) === sessionKey(selectedSessionTarget)
  usePublishObservedTranscript(
    'tui',
    selectedSessionTarget
      ? {
          provider: selectedSessionTarget.provider ?? 'claude',
          providerInstanceId: selectedSessionTarget.providerInstanceId,
          sessionId: selectedSessionTarget.sessionId,
        }
      : null,
    observesSelected ? readPanelMessages : liveTranscriptMessagesForSession,
    { messages: liveTranscriptMessagesForSession },
    observesSelected ? taskSnapshot : undefined,
  )

  useLayoutEffect(
    () =>
      runLiveTranscriptOverlayEffect({
        selectedSessionTarget,
        sessionDetail,
        liveTranscriptBaselineRef,
        hasLiveText,
        liveTranscriptMessages,
        liveTranscriptMessagesForSession,
        awaitingPersistedTurn,
        ownsComposerStream,
        setLiveTranscriptMessages,
        persistedComposerMessages,
        liveToolIndexesRef,
        setComposerLiveText,
        setAwaitingPersistedTurn,
      }),
    [
      awaitingPersistedTurn,
      hasLiveText,
      liveTranscriptMessages,
      liveTranscriptMessagesForSession,
      selectedSessionIdentity,
      selectedSessionTarget,
      sessionDetail,
    ],
  )

  // Escape hatch mirroring the web composer: if the persisted rows for a
  // completed turn never arrive, force-reveal the polled transcript after a
  // bounded wait so the live overlay / "Syncing…" state can't stick forever.
  useEffect(
    () =>
      runLiveOverlayTimeoutEffect({
        sessionDetailRef,
        awaitingPersistedTurn,
        composerActivitySessionKey,
        liveTranscriptBaselineRef,
        setLiveTranscriptMessages,
        liveToolIndexesRef,
        setComposerLiveText,
        setAwaitingPersistedTurn,
      }),
    [awaitingPersistedTurn, composerActivitySessionKey],
  )

  // (Auto-open of the composer on a pending session was removed: with
  // composerActive=true, the global key handler's `N` / `c` / `q` shortcuts
  // were intercepted by the composer-active branch. The welcome banner +
  // explicit `c` keypress is the native model here.)

  // Warm the worker + client caches when the user toggles density/showToolCalls
  // to a variant that isn't yet cached. The synchronous fallback above keeps the
  // UI responsive in the meantime; this effect just ensures subsequent toggles
  // hit the cache instead of running a main-thread format every time.
  useEffect(
    () =>
      runTranscriptCardsSyncEffect({
        sessionDetail,
        transcriptSession,
        density,
        showToolCalls,
        setError,
        setWorkerCardCacheVersion,
      }),
    [density, sessionDetail, transcriptSession, showToolCalls],
  )
  const baseTranscriptIndexByKey = useMemo(() => createLazyTranscriptIndexLookup(baseAndBridgeTranscriptCards), [baseAndBridgeTranscriptCards])
  const stableVisiblePrefixLength =
    visibleTranscriptCards === transcriptCards &&
    baseAndBridgeTranscriptCards.length <= visibleTranscriptCards.length &&
    (baseAndBridgeTranscriptCards.length === 0 ||
      (visibleTranscriptCards[0] === baseAndBridgeTranscriptCards[0] &&
        visibleTranscriptCards[baseAndBridgeTranscriptCards.length - 1] === baseAndBridgeTranscriptCards[baseAndBridgeTranscriptCards.length - 1]))
      ? baseAndBridgeTranscriptCards.length
      : null
  const transcriptIndexByKey = useMemo(
    () =>
      createLazyTranscriptIndexLookup(
        visibleTranscriptCards,
        stableVisiblePrefixLength == null ? undefined : { length: stableVisiblePrefixLength, lookup: baseTranscriptIndexByKey },
      ),
    [baseTranscriptIndexByKey, stableVisiblePrefixLength, visibleTranscriptCards],
  )

  const selectedWindowHandleRef = useRef<(() => SplitPaneHandle | undefined) | null>(null)
  // The selected transcript's window reports its cursor here; a null one
  // (following, nothing chosen) leaves the reader's as it is.
  const reportSelectedWindowCursor = useCallback((cardKey: string | null) => {
    if (cardKey) setTranscriptCursorKey((current) => (current === cardKey ? current : cardKey))
  }, [])
  const jumpToTranscriptIndex = useStableEvent((index: number) => {
    if (visibleTranscriptCards.length === 0) return
    const nextIndex = clamp(index, 0, visibleTranscriptCards.length - 1)
    const nextCard = visibleTranscriptCards[nextIndex]
    if (!nextCard) return
    // An explicit jump must be revealed, even to the card scrolling left the
    // cursor on.
    scrollbackSyncedCursorKeyRef.current = null
    setTranscriptCursorKey(nextCard.key)
    const atTail = nextIndex === visibleTranscriptCards.length - 1
    setFollowTail(atTail)
    // A window drawing the selected transcript takes the jump.
    selectedWindowHandleRef.current?.()?.jumpToKey(nextCard.key, atTail)
    if (atTail) {
      setPendingNewCount(0)
      setUnreadBoundaryKey(null)
    }
  })

  return {
    ...taskPanelMessagesGroup,
    codexThinking,
    liveTranscriptMessagesForSession,
    transcriptIndexByKey,
    selectedWindowHandleRef,
    reportSelectedWindowCursor,
    jumpToTranscriptIndex,
  } as const
}

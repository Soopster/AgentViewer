/** @jsxImportSource @opentui/react */
import type { LiveTurnBaseline } from '../types'
import { useDistinctState } from '../../useDistinctState'
import { threadDocument } from '../../threadDocument'
import type { ViewSpec } from '../../../viewSpec'
import type { RefObject } from 'react'
import React, { useMemo } from 'react'
import { buildTaskActiveForms, formatTranscriptCard, type TuiTranscriptCard } from '../../../format'
import { stripToolCallBlocks, type ThreadedMessage } from '../../../../lib/threading'
import { buildTaskRegistry } from '../../../../lib/taskRegistry'
import { type TuiDensity, type TuiTranscriptView } from '../../../theme'
import { type TuiSessionDetail } from '../../../../lib/tui/service'
import { type Session } from '../../../../lib/types'
import { isLiveAssistantTextMessage } from '../liveStream'
import { sessionKey } from '../sessionList'
import { visibleCardsForTranscriptView } from '../transcriptRows'
import { runTranscriptCards, runBaseTranscriptCards } from '../derived/transcriptCards'

export type UseTaskPanelMessagesGroupContext = {
  sessionDetail: TuiSessionDetail | null
  liveTranscriptMessagesForSession: ThreadedMessage[]
  liveOverlay: ThreadedMessage[]
  transcriptSession: Session | null
  density: TuiDensity
  showToolCalls: boolean
  bridgeTranscriptEntries: { kind: 'sent' | 'reply'; text: string; timestamp: string }[]
  selectedSessionTarget: Session | null
  liveTranscriptBaselineRef: React.RefObject<Map<string, LiveTurnBaseline>>
  transcriptView: TuiTranscriptView
  viewSpec: ViewSpec
  isChatLikeView: boolean
}

// Streaming replaces message objects on every token, but the set of IDs
// shadowing persisted rows normally changes only at a message boundary.
export function createTaskMessageMerge(persisted: ThreadedMessage[]) {
  let ids: string[] = []
  let remaining = persisted
  return (live: ThreadedMessage[]) => {
    if (!live.length) {
      ids = []
      remaining = persisted
      return persisted
    }
    if (!persisted.length) return live
    if (ids.length !== live.length || live.some((message, i) => message.uuid !== ids[i])) {
      ids = live.map((message) => message.uuid)
      const seen = new Set(ids)
      const filtered = persisted.filter((message) => !seen.has(message.uuid))
      remaining = filtered.length === persisted.length ? persisted : filtered
    }
    return live.concat(remaining)
  }
}

export function useTaskPanelMessagesGroup(ctx: UseTaskPanelMessagesGroupContext) {
  const {
    sessionDetail,
    liveTranscriptMessagesForSession,
    liveOverlay,
    transcriptSession,
    density,
    showToolCalls,
    bridgeTranscriptEntries,
    selectedSessionTarget,
    liveTranscriptBaselineRef,
    viewSpec,
  } = ctx

  const source = sessionDetail && threadDocument(sessionDetail)
  // Merge live replacements first, including those whose persisted rows
  // have no task blocks. Keep the original ordering for the task worker.
  const mergeTasks = useMemo(() => createTaskMessageMerge(source?.taskRows() ?? []), [source])
  const taskSnapshot = useMemo(() => mergeTasks(liveTranscriptMessagesForSession), [mergeTasks, liveTranscriptMessagesForSession])
  const readPanelMessages = useMemo(() => {
    let merged: WeakRef<ThreadedMessage[]> | undefined
    return () => {
      const held = merged?.deref()
      if (held) return held
      const rows = createTaskMessageMerge(source?.array() ?? [])(liveTranscriptMessagesForSession)
      merged = new WeakRef(rows)
      return rows
    }
  }, [source, liveTranscriptMessagesForSession])
  const liveAssistantTextCardVisible = useMemo(() => liveTranscriptMessagesForSession.some(isLiveAssistantTextMessage), [liveTranscriptMessagesForSession])

  // Card formatting runs in the threading worker. The worker client keeps only
  // the most recent card variant; if it has been evicted, this render path can
  // still format synchronously from the already-threaded messages.
  // ── Base card computation — NOT dependent on live messages ────────────────
  // Separating base from the live overlay is the key perf fix: streaming deltas
  // change only liveTranscriptMessagesForSession, so this memo is stable for
  // the entire duration of a streaming turn. Before the split, every delta
  // triggered a full O(N_base) rebuild: buildTaskActiveForms/buildTaskRegistry
  // over all base messages + formatTranscriptCard × N_base on the main thread
  // (60–800ms per delta for a 63–136 card session). Now that work runs only
  // when sessionDetail/density/showToolCalls actually change.
  // Bumped when the warm-cache effect finishes an off-thread format, so the
  // memo below re-runs its (now-hitting) sync cache lookup. Only relevant for
  // sessions above SYNC_FORMAT_CARD_LIMIT, where the main-thread fallback is
  // skipped.
  const [workerCardCacheVersion, setWorkerCardCacheVersion] = useDistinctState(0)
  const baseTranscriptCards = useMemo(
    () =>
      runBaseTranscriptCards({
        transcriptSession,
        sessionDetail,
        density,
        showToolCalls,
      }),
    [density, sessionDetail, transcriptSession, showToolCalls, workerCardCacheVersion],
  )

  // ── Task context for live cards — stable across streaming deltas ───────────
  // The worker already projected task blocks from cold history.
  const hasTranscriptOverlay = liveTranscriptMessagesForSession.length > 0 || bridgeTranscriptEntries.length > 0
  const baseTaskContext = useMemo(() => {
    if (!source || !hasTranscriptOverlay)
      return { activeForms: new Map() as ReturnType<typeof buildTaskActiveForms>, taskRegistry: new Map() as ReturnType<typeof buildTaskRegistry> }
    const filtered = showToolCalls ? source.taskRows() : stripToolCallBlocks(source.taskRows())
    return {
      activeForms: buildTaskActiveForms(filtered),
      taskRegistry: buildTaskRegistry(filtered),
    }
  }, [source, hasTranscriptOverlay, showToolCalls])
  const liveTurnStartedAt = selectedSessionTarget ? liveTranscriptBaselineRef.current.get(sessionKey(selectedSessionTarget))?.startedAt : undefined

  // Bridge entries change rarely compared with streamed assistant deltas.
  // Format and interleave them with the persisted transcript separately so a
  // token update does not rebuild bridge cards or sort all N persisted cards.
  const baseAndBridgeTranscriptCards = useMemo<TuiTranscriptCard[]>(() => {
    if (bridgeTranscriptEntries.length === 0) return baseTranscriptCards
    const bridgeCards: TuiTranscriptCard[] = bridgeTranscriptEntries.map((entry, i) => {
      const bridgeMessage: ThreadedMessage = {
        role: entry.kind === 'sent' ? 'user' : 'assistant',
        uuid: `bridge-${i}`,
        timestamp: entry.timestamp,
        origin: { kind: 'bridge' },
        blocks: [{ type: 'text', text: entry.text }],
      }
      return {
        ...formatTranscriptCard(bridgeMessage, density, baseTaskContext.activeForms, baseTaskContext.taskRegistry),
        key: `bridge:${i}`,
      }
    })
    return [...baseTranscriptCards, ...bridgeCards].sort((a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0))
  }, [baseTaskContext, baseTranscriptCards, bridgeTranscriptEntries, density])

  const hasLiveRows = liveTranscriptMessagesForSession.length > 0
  const latestBaseAndBridgeTimestamp = useMemo(
    () => (!hasLiveRows ? 0 : baseAndBridgeTranscriptCards.reduce((latest, card) => Math.max(latest, card.timestampMs ?? 0), 0)),
    [hasLiveRows, baseAndBridgeTranscriptCards],
  )

  // ── Live overlay — O(N_live) per delta, base cards always cache-hit ────────
  const transcriptCards = useMemo(
    () =>
      runTranscriptCards({
        liveTranscriptMessagesForSession,
        liveOverlay,
        baseAndBridgeTranscriptCards,
        showToolCalls,
        liveTurnStartedAt,
        latestBaseAndBridgeTimestamp,
        density,
        baseTaskContext,
      }),
    [
      baseAndBridgeTranscriptCards,
      baseTaskContext,
      density,
      latestBaseAndBridgeTimestamp,
      liveOverlay,
      liveTranscriptMessagesForSession,
      liveTurnStartedAt,
      showToolCalls,
    ],
  )

  // Continue is prose-only. Stream mirrors native agent CLIs: conversation plus
  // compact operational rows, while low-level system bookkeeping stays hidden.
  const groupedToolView = viewSpec.toolGrouping !== 'none'
  const visibleTranscriptCards = useMemo(() => visibleCardsForTranscriptView(transcriptCards, viewSpec), [transcriptCards, viewSpec])

  return {
    readPanelMessages,
    taskSnapshot,
    liveAssistantTextCardVisible,
    setWorkerCardCacheVersion,
    baseAndBridgeTranscriptCards,
    transcriptCards,
    groupedToolView,
    visibleTranscriptCards,
  }
}

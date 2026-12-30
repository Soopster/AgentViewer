import type { ComposerSessions } from '../../../lib/composerSessions'
import { useState, useRef } from 'react'
import { type ThreadedMessage } from '@/lib/threading'
import { type PendingPermission } from '@/lib/permissions'
import { useComposerSessionSelect, useComposerSessionSetter, useComposerSessionState } from '@/lib/composerSessions'
import { liveSettlePace, liveToolPace } from '../liveContent'
import { type LiveToolActivity } from '../types'
import { TIMELINE_SCROLL_COMMIT_PX, readPersistedSentHistory } from '../constants'

const hasContent = (text: string) => text.trim().length > 0
const writesText = (reply: ThreadedMessage | null) => Boolean(reply?.blocks.some((block) => block.type === 'text'))

export type UseLiveAssistantTextGroupContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
}

export function useLiveAssistantTextGroup(ctx: UseLiveAssistantTextGroupContext) {
  const { composerSessions, composerOwnerKey } = ctx

  const [hasLiveText, setLiveReply] = useComposerSessionSelect<ThreadedMessage | null, boolean>(
    composerSessions,
    composerOwnerKey,
    'liveReply',
    null,
    writesText,
  )
  // Reasoning/thinking streams on its own channel so it renders as a distinct
  // dim block above the answer (like the native CLIs) instead of being folded
  // into the reply text.
  const [liveReasoningText, setLiveReasoningText] = useComposerSessionState(composerSessions, composerOwnerKey, 'liveReasoningText', '', liveSettlePace)
  const [hasLiveReasoning] = useComposerSessionSelect(composerSessions, composerOwnerKey, 'liveReasoningText', '', hasContent)
  // Live estimate of thinking tokens for the current turn, streamed by the SDK
  // as `thinking_tokens` system messages. Surfaced on the THINKING preview only.
  const setLiveThinkingTokens = useComposerSessionSetter(composerSessions, composerOwnerKey, 'liveThinkingTokens', 0)
  const [liveToolActivities, setLiveToolActivities] = useComposerSessionState<LiveToolActivity[]>(
    composerSessions,
    composerOwnerKey,
    'liveToolActivities',
    [],
    liveToolPace,
  )
  const [liveThreadedMessages, setLiveThreadedMessages] = useComposerSessionState<ThreadedMessage[]>(
    composerSessions,
    composerOwnerKey,
    'liveThreadedMessages',
    [],
    liveToolPace,
  )
  const [pendingPermissions, setPendingPermissions] = useState<PendingPermission[]>([])
  const [awaitingPersistedTurn, setAwaitingPersistedTurn] = useComposerSessionState(composerSessions, composerOwnerKey, 'awaitingPersistedTurn', false)
  const [autoFollow, setAutoFollow] = useState(false)
  // Only the timeline subscribes. Keep scroll commits out of MessageView
  // so moving the window doesn't also reconcile the composer and toolbars.
  const [scrollPosition] = useState(() => {
    let top = Infinity
    const listeners = new Set<() => void>()
    const commit = (value: number) => {
      if (top === value) return
      top = value
      for (const notify of listeners) notify()
    }
    return {
      getSnapshot: () => top,
      subscribe(notify: () => void) {
        listeners.add(notify)
        return () => {
          listeners.delete(notify)
        }
      },
      commit,
      commitIfDrifted(value: number) {
        if (!Number.isFinite(top) || Math.abs(value - top) >= TIMELINE_SCROLL_COMMIT_PX) commit(value)
      },
    }
  })
  const { commit: commitTimelineScrollTop, commitIfDrifted: commitTimelineScrollTopIfDrifted } = scrollPosition
  const [timelineViewportHeight, setTimelineViewportHeight] = useState(0)
  const [timelineHeightOverride, setTimelineHeightOverride] = useState<number | null>(null)
  const [rowMeasurementVersion, setRowMeasurementVersion] = useState(0)
  // Bumps only when a PERSISTED row's measured height changes (or rows reset),
  // never on live-row height growth. Keys the persisted base layout so a
  // streaming turn doesn't rebuild the whole transcript layout each frame.
  const [persistedMeasurementVersion, setPersistedMeasurementVersion] = useState(0)
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null)
  const [sentHistory, setSentHistory] = useState<string[]>(readPersistedSentHistory)
  const sentHistoryRef = useRef(sentHistory)

  return {
    setLiveReply,
    liveReasoningText,
    setLiveReasoningText,
    hasLiveText,
    hasLiveReasoning,
    setLiveThinkingTokens,
    liveToolActivities,
    setLiveToolActivities,
    liveThreadedMessages,
    setLiveThreadedMessages,
    pendingPermissions,
    setPendingPermissions,
    awaitingPersistedTurn,
    setAwaitingPersistedTurn,
    autoFollow,
    setAutoFollow,
    scrollPosition,
    commitTimelineScrollTop,
    commitTimelineScrollTopIfDrifted,
    timelineViewportHeight,
    setTimelineViewportHeight,
    timelineHeightOverride,
    setTimelineHeightOverride,
    rowMeasurementVersion,
    setRowMeasurementVersion,
    persistedMeasurementVersion,
    setPersistedMeasurementVersion,
    highlightedMessageId,
    setHighlightedMessageId,
    sentHistory,
    setSentHistory,
    sentHistoryRef,
  }
}

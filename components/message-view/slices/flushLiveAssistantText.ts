import type { MutableRefObject } from 'react'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import { useCallback } from 'react'
import type { ThreadedMessage } from '../../../lib/threading'
import { LIVE_TEXT_FLUSH_MS } from '../liveContent'

/** The next frame at least LIVE_TEXT_FLUSH_MS after the last flush. The ref always holds the frame to cancel. */
let lastFlush = 0
function requestLiveFlush(flush: () => void, frame: MutableRefObject<number | null>): number {
  return window.requestAnimationFrame((now) => {
    if (now - lastFlush < LIVE_TEXT_FLUSH_MS) {
      frame.current = requestLiveFlush(flush, frame)
      return
    }
    lastFlush = now
    flush()
  })
}

export type UseFlushLiveAssistantTextGroupContext = {
  liveAssistantFlushFrameRef: MutableRefObject<number | null>
  pendingLiveReplyRef: MutableRefObject<ThreadedMessage | null>
  setLiveReply: Dispatch<SetStateAction<ThreadedMessage | null>>
  pendingLiveReasoningTextRef: MutableRefObject<string | null>
  setLiveReasoningText: Dispatch<SetStateAction<string>>
  setLiveThinkingTokens: Dispatch<SetStateAction<number>>
  liveSubagentFlushFrameRef: MutableRefObject<number | null>
  setLiveSubagentText: Dispatch<SetStateAction<Record<string, string>>>
  liveSubagentTextRef: MutableRefObject<Record<string, string>>
}

export function useFlushLiveAssistantTextGroup(ctx: UseFlushLiveAssistantTextGroupContext) {
  const {
    liveAssistantFlushFrameRef,
    pendingLiveReplyRef,
    setLiveReply,
    pendingLiveReasoningTextRef,
    setLiveReasoningText,
    setLiveThinkingTokens,
    liveSubagentFlushFrameRef,
    setLiveSubagentText,
    liveSubagentTextRef,
  } = ctx

  const flushLiveAssistantText = useCallback(() => {
    liveAssistantFlushFrameRef.current = null
    const reply = pendingLiveReplyRef.current
    if (reply) {
      pendingLiveReplyRef.current = null
      setLiveReply(reply)
    }
    const nextReasoning = pendingLiveReasoningTextRef.current
    if (nextReasoning != null) {
      pendingLiveReasoningTextRef.current = null
      setLiveReasoningText(nextReasoning)
    }
  }, [pendingLiveReplyRef, liveAssistantFlushFrameRef, pendingLiveReasoningTextRef, setLiveReply, setLiveReasoningText])

  const flushLiveAssistantTextNow = useCallback(() => {
    if (liveAssistantFlushFrameRef.current != null) {
      window.cancelAnimationFrame(liveAssistantFlushFrameRef.current)
      liveAssistantFlushFrameRef.current = null
    }
    flushLiveAssistantText()
  }, [flushLiveAssistantText, liveAssistantFlushFrameRef])

  const clearLiveAssistantText = useCallback(() => {
    if (liveAssistantFlushFrameRef.current != null) {
      window.cancelAnimationFrame(liveAssistantFlushFrameRef.current)
      liveAssistantFlushFrameRef.current = null
    }
    pendingLiveReplyRef.current = null
    setLiveReply(null)
    pendingLiveReasoningTextRef.current = null
    setLiveReasoningText('')
    setLiveThinkingTokens(0)
  }, [pendingLiveReplyRef, liveAssistantFlushFrameRef, pendingLiveReasoningTextRef, setLiveReply, setLiveReasoningText, setLiveThinkingTokens])

  const requestReplyFlush = useCallback(() => {
    if (liveAssistantFlushFrameRef.current == null) {
      liveAssistantFlushFrameRef.current = requestLiveFlush(flushLiveAssistantText, liveAssistantFlushFrameRef)
    }
  }, [flushLiveAssistantText, liveAssistantFlushFrameRef])

  /** The row being written, whole. */
  const queueLiveReply = useCallback(
    (reply: ThreadedMessage) => {
      pendingLiveReplyRef.current = reply
      requestReplyFlush()
    },
    [requestReplyFlush, pendingLiveReplyRef],
  )

  /** The current thought so far; empty once something has followed it. Shares the reply's flush frame. */
  const queueLiveReasoningText = useCallback(
    (thought: string) => {
      pendingLiveReasoningTextRef.current = thought
      requestReplyFlush()
    },
    [requestReplyFlush, pendingLiveReasoningTextRef],
  )

  const flushLiveSubagentText = useCallback(() => {
    liveSubagentFlushFrameRef.current = null
    // Snapshot the ref into a fresh object so context consumers see one new
    // identity per frame; the ref keeps mutating in place between flushes.
    setLiveSubagentText({ ...liveSubagentTextRef.current })
  }, [liveSubagentTextRef, liveSubagentFlushFrameRef, setLiveSubagentText])

  const scheduleLiveSubagentFlush = useCallback(() => {
    if (liveSubagentFlushFrameRef.current == null) {
      liveSubagentFlushFrameRef.current = requestLiveFlush(flushLiveSubagentText, liveSubagentFlushFrameRef)
    }
  }, [flushLiveSubagentText, liveSubagentFlushFrameRef])

  const queueLiveSubagentDelta = useCallback(
    (parentId: string, delta: string) => {
      const map = liveSubagentTextRef.current
      map[parentId] = (map[parentId] ?? '') + delta
      scheduleLiveSubagentFlush()
    },
    [scheduleLiveSubagentFlush, liveSubagentTextRef],
  )

  const removeLiveSubagentEntry = useCallback(
    (parentId: string) => {
      const map = liveSubagentTextRef.current
      if (!(parentId in map)) return
      delete map[parentId]
      scheduleLiveSubagentFlush()
    },
    [scheduleLiveSubagentFlush, liveSubagentTextRef],
  )

  const clearLiveSubagentText = useCallback(() => {
    if (liveSubagentFlushFrameRef.current != null) {
      window.cancelAnimationFrame(liveSubagentFlushFrameRef.current)
      liveSubagentFlushFrameRef.current = null
    }
    liveSubagentTextRef.current = {}
    setLiveSubagentText({})
  }, [liveSubagentTextRef, liveSubagentFlushFrameRef, setLiveSubagentText])

  return {
    flushLiveAssistantTextNow,
    clearLiveAssistantText,
    queueLiveReply,
    queueLiveReasoningText,
    queueLiveSubagentDelta,
    removeLiveSubagentEntry,
    clearLiveSubagentText,
  }
}

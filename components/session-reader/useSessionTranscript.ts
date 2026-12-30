import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import type { Session, SessionMessage } from '@/lib/types'
import { MESSAGE_POLL_BACKFILL, openMessageStreamEarly, type MessageStreamPayload } from './messageStream'
import { fetchEarlierTranscript, fetchSessionTranscript, pollSessionTranscript } from './transcriptApi'
import {
  compactionSummary,
  followCompaction,
  hasEarlier,
  learnHistory,
  moveHistory,
  withHistory,
  type EarlierHistoryControl,
  type HistoryDirection,
  type HistoryView,
} from '@/lib/earlierHistory'

type History = { key: string; view?: HistoryView; parts: Record<string, SessionMessage[]>; loading?: HistoryDirection; error?: string }
import { applySessionTranscriptWindow, emptySessionTranscript, type SessionTranscriptWindow } from './sessionTranscriptWindow'
import { useSessionMessageStream } from './useSessionMessageStream'

const NO_MESSAGES: SessionMessage[] = []
const RECENT_TRANSCRIPTS = 12
const RECENT_MESSAGES = 8_000

function rememberTranscript(recent: Map<string, SessionTranscriptWindow>, key: string, window: SessionTranscriptWindow) {
  recent.delete(key)
  recent.set(key, window)
  let held = 0
  for (const entry of recent.values()) held += entry.messages.length
  for (const [oldest, entry] of recent) {
    if (recent.size <= 1 || (recent.size <= RECENT_TRANSCRIPTS && held <= RECENT_MESSAGES)) break
    recent.delete(oldest)
    held -= entry.messages.length
  }
}

export function useSessionTranscript({ session, visible }: { session: Session | null; visible: boolean }) {
  // The transcript and whose it is, in one value: a render never pairs one
  // session with another's messages, and a switch commits both together.
  const [{ owner, window }, setShown] = useState(() => ({ owner: null as string | null, window: emptySessionTranscript() }))
  const [loading, setLoading] = useState(false)
  const [failedLoad, setFailedLoad] = useState<{ message: string; targetMessageId?: string } | null>(null)
  const windowRef = useRef(window)
  const messageCountRef = useRef(0)
  const needsTailRef = useRef(false)
  // Opened by the reader, who is told when it cannot be read; a restored selection keeps trying.
  const openedRef = useRef(false)
  const needsInitialTail = useCallback(() => needsTailRef.current, [])
  const ownerRef = useRef<string | null>(null)
  const loadAbortRef = useRef<AbortController | null>(null)

  const publish = useCallback((next: SessionTranscriptWindow) => {
    windowRef.current = next
    messageCountRef.current = next.count
    setShown({ owner: ownerRef.current, window: next })
  }, [])
  // Transcripts left behind, so going back shows one at once while the stream
  // fetches the current tail over it.
  const recentRef = useRef(new Map<string, SessionTranscriptWindow>())
  // The stream asks for a tail only as it connects, and the same session
  // selected again would not otherwise reconnect it.
  const [tailRequest, setTailRequest] = useState(0)
  const showRecent = useCallback(
    (key: string) => {
      setTailRequest((request) => request + 1)
      const recent = recentRef.current.get(key)
      needsTailRef.current = true
      ownerRef.current = key
      publish(recent ?? emptySessionTranscript())
      setLoading(!recent)
    },
    [publish],
  )
  const clear = useCallback(() => {
    const leaving = ownerRef.current
    if (leaving && windowRef.current.messages.length && !windowRef.current.fullTranscript) {
      rememberTranscript(recentRef.current, leaving, windowRef.current)
    }
    loadAbortRef.current?.abort()
    loadAbortRef.current = null
    ownerRef.current = null
    needsTailRef.current = false
    openedRef.current = false
    publish(emptySessionTranscript())
    setLoading(false)
    setFailedLoad(null)
  }, [publish])
  useEffect(
    () => () => {
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      ownerRef.current = null
    },
    [],
  )

  const load = useCallback(
    async (target: Session, targetMessageId?: string) => {
      clear()
      const key = sessionIdentityKey(target)
      if (target.isPending && !target.conversationId) return
      // The stream begins with the tail, so asking for it here as well would read and send it twice.
      if (!targetMessageId && !target.isPending) {
        openMessageStreamEarly(target)
        showRecent(key)
        openedRef.current = true
        return
      }
      ownerRef.current = key
      publish(emptySessionTranscript())
      const abort = new AbortController()
      loadAbortRef.current = abort
      setLoading(true)
      try {
        const loaded = await fetchSessionTranscript(target, targetMessageId, abort.signal)
        if (abort.signal.aborted || ownerRef.current !== key) return
        publish({
          messages: loaded.messages,
          count: loaded.offset + loaded.messages.length,
          fullTranscript: Boolean(targetMessageId),
          externalWriter: target.provider === 'codex' && loaded.externalWriter,
        })
      } catch (error) {
        if (!abort.signal.aborted && ownerRef.current === key) {
          setFailedLoad({ message: error instanceof Error ? error.message : String(error), targetMessageId })
        }
      } finally {
        if (loadAbortRef.current === abort) {
          loadAbortRef.current = null
          // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- inside finally; the ownership guard prevents an old request from clearing a newer load
          setLoading(false)
        }
      }
    },
    [clear, publish, showRecent],
  )

  const sessionId = session?.sessionId
  const selectedKey = session && (!session.isPending || session.conversationId) ? sessionIdentityKey(session) : null
  useEffect(() => {
    // Workspace restore commits a selection without invoking the click handler.
    // An explicit open (including a deep link) already owns its initial read.
    if (!sessionId || !selectedKey || ownerRef.current === selectedKey) return
    clear()
    showRecent(selectedKey)
  }, [sessionId, selectedKey, clear, showRecent])

  const apply = useCallback(
    (payload: MessageStreamPayload, expected: Session) => {
      if (loadAbortRef.current || ownerRef.current !== sessionIdentityKey(expected)) return
      if (needsTailRef.current) {
        if (
          !payload.initialTail ||
          !payload.replace ||
          !Array.isArray(payload.messages) ||
          (payload.sessionId && payload.sessionId !== expected.sessionId) ||
          (payload.provider && payload.provider !== (expected.provider ?? 'claude'))
        )
          return
        needsTailRef.current = false
        setLoading(false)
      }
      const previous = windowRef.current
      const next = applySessionTranscriptWindow(previous, payload, expected)
      if (next === previous) return false
      publish(next)
      return true
    },
    [publish],
  )
  const poll = useCallback(
    async (target: Session, signal: AbortSignal) => {
      if (ownerRef.current !== sessionIdentityKey(target)) return
      if (needsTailRef.current) {
        let result
        try {
          result = await fetchSessionTranscript(target, undefined, signal)
        } catch (error) {
          if (!signal.aborted && openedRef.current && needsTailRef.current && !windowRef.current.messages.length) {
            setFailedLoad({ message: error instanceof Error ? error.message : String(error) })
            setLoading(false)
          }
          throw error
        }
        if (!signal.aborted && needsTailRef.current) return apply({ ...result, replace: true, initialTail: true }, target)
        return
      }
      const current = windowRef.current
      const payload = await pollSessionTranscript(target, Math.max(0, current.count - MESSAGE_POLL_BACKFILL), current.cursorUuid, signal)
      if (!signal.aborted) return apply(payload, target)
    },
    [apply],
  )
  const ownsSelection = selectedKey !== null && owner === selectedKey
  const { todos, plan } = useSessionMessageStream({
    session,
    enabled: visible && ownsSelection && !failedLoad && (!loading || needsTailRef.current),
    messageCountRef,
    needsInitialTail,
    tailRequest,
    onMessages: apply,
    poll,
  })
  const retry = useCallback(() => {
    if (session && failedLoad && ownerRef.current === sessionIdentityKey(session)) {
      void load(session, failedLoad.targetMessageId)
    }
  }, [session, failedLoad, load])

  // Kept apart from the live window, whose offsets count from the last compaction, and a few stretches at a
  // time (lib/earlierHistory.ts), so that going back through a session of any length holds no more.
  const [history, setHistory] = useState<History | null>(null)
  const claude = (session?.provider ?? 'claude') === 'claude'
  const summary = useMemo(() => (ownsSelection && claude ? compactionSummary(window.messages)?.uuid : undefined), [ownsSelection, claude, window.messages])
  const held = history && summary && history.key === selectedKey ? history : null
  const view = useMemo(() => (held?.view && summary ? followCompaction(held.view, summary) : undefined), [held?.view, summary])
  const messages = useMemo(
    () => (!ownsSelection ? NO_MESSAGES : view && held ? withHistory(view, (cursor) => held.parts[cursor], window.messages) : window.messages),
    [ownsSelection, view, held?.parts, window.messages],
  )
  const move = useCallback(
    async (direction: HistoryDirection) => {
      if (!session || !selectedKey || !summary || held?.loading) return
      const next = moveHistory(view, summary, direction)
      if (!next) return
      const key = selectedKey,
        index = direction === 'later' ? next.from : next.to,
        cursor = next.cursors[index]!
      setHistory({ key, parts: held?.parts ?? {}, view, loading: direction })
      const settle = (change: Partial<History>) => setHistory((entry) => (entry?.key === key ? { ...entry, ...change, loading: undefined } : entry))
      try {
        const { messages, before } = await fetchEarlierTranscript(session, cursor)
        const parts: History['parts'] = { [cursor]: messages }
        for (const shown of next.cursors.slice(next.from, next.to + 1)) parts[shown] ??= held?.parts[shown] ?? []
        settle({ parts, view: learnHistory(next, index, before), error: undefined })
      } catch (error) {
        settle({ error: error instanceof Error ? error.message : String(error) })
      }
    },
    [session, selectedKey, summary, held, view],
  )
  const earlierHistory = useMemo<EarlierHistoryControl | undefined>(
    () =>
      !summary
        ? undefined
        : {
            earlier: view ? hasEarlier(view) : true,
            later: Boolean(view?.from),
            loading: held?.loading,
            error: held?.error,
            move,
          },
    [summary, view, held?.loading, held?.error, move],
  )

  return {
    earlierHistory,
    messages,
    loading: Boolean(selectedKey) && (!ownsSelection || loading),
    error: ownsSelection ? failedLoad?.message : undefined,
    retry,
    externalWriter: ownsSelection && window.externalWriter,
    todos,
    plan,
    load,
    clear,
  }
}

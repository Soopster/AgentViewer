import { useCallback, useEffect, useRef, useState } from 'react'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import type { Session, SessionMessage } from '@/lib/types'
import { MESSAGE_POLL_BACKFILL, type MessageStreamPayload } from './messageStream'
import { fetchSessionTranscript, pollSessionTranscript } from './transcriptApi'
import { applySessionTranscriptWindow, emptySessionTranscript, type SessionTranscriptWindow } from './sessionTranscriptWindow'
import { useSessionMessageStream } from './useSessionMessageStream'

const NO_MESSAGES: SessionMessage[] = []

export function useSessionTranscript({ session, visible }: { session: Session | null; visible: boolean }) {
  const [window, setWindow] = useState(emptySessionTranscript)
  const [loading, setLoading] = useState(false)
  const [failedLoad, setFailedLoad] = useState<{ message: string; targetMessageId?: string } | null>(null)
  const windowRef = useRef(window)
  const messageCountRef = useRef(0)
  const needsTailRef = useRef(false)
  const needsInitialTail = useCallback(() => needsTailRef.current, [])
  const ownerRef = useRef<string | null>(null)
  const loadAbortRef = useRef<AbortController | null>(null)

  const publish = useCallback((next: SessionTranscriptWindow) => {
    windowRef.current = next
    messageCountRef.current = next.count
    setWindow(next)
  }, [])
  const clear = useCallback(() => {
    loadAbortRef.current?.abort()
    loadAbortRef.current = null
    ownerRef.current = null
    needsTailRef.current = false
    publish(emptySessionTranscript())
    setLoading(false)
    setFailedLoad(null)
  }, [publish])
  useEffect(() => () => {
    loadAbortRef.current?.abort()
    loadAbortRef.current = null
    ownerRef.current = null
  }, [])

  const load = useCallback(async (target: Session, targetMessageId?: string) => {
    clear()
    const key = sessionIdentityKey(target)
    if (target.isPending) return
    ownerRef.current = key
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
  }, [clear, publish])

  const sessionId = session?.sessionId
  const selectedKey = session && !session.isPending ? sessionIdentityKey(session) : null
  useEffect(() => {
    // Workspace restore commits a selection without invoking the click handler.
    // An explicit open (including a deep link) already owns its initial read.
    if (!sessionId || !selectedKey || ownerRef.current === selectedKey) return
    clear()
    ownerRef.current = selectedKey
    needsTailRef.current = true
    setLoading(true)
  }, [sessionId, selectedKey, clear])

  const apply = useCallback((payload: MessageStreamPayload, expected: Session) => {
    if (loadAbortRef.current || ownerRef.current !== sessionIdentityKey(expected)) return
    if (needsTailRef.current) {
      if (!payload.initialTail || !payload.replace || !Array.isArray(payload.messages)
        || (payload.sessionId && payload.sessionId !== expected.sessionId)
        || (payload.provider && payload.provider !== (expected.provider ?? 'claude'))) return
      needsTailRef.current = false
      setLoading(false)
    }
    const previous = windowRef.current
    const next = applySessionTranscriptWindow(previous, payload, expected)
    if (next === previous) return false
    publish(next)
    return true
  }, [publish])
  const poll = useCallback(async (target: Session, signal: AbortSignal) => {
    if (ownerRef.current !== sessionIdentityKey(target)) return
    if (needsTailRef.current) {
      const result = await fetchSessionTranscript(target, undefined, signal)
      if (!signal.aborted && needsTailRef.current) return apply({ ...result, replace: true, initialTail: true }, target)
      return
    }
    const current = windowRef.current
    const payload = await pollSessionTranscript(target,
      Math.max(0, current.count - MESSAGE_POLL_BACKFILL), current.cursorUuid, signal)
    if (!signal.aborted) return apply(payload, target)
  }, [apply])
  const ownsSelection = selectedKey !== null && ownerRef.current === selectedKey
  const { todos, plan } = useSessionMessageStream({
    session, enabled: visible && ownsSelection && !failedLoad && (!loading || needsTailRef.current), messageCountRef, needsInitialTail, onMessages: apply, poll,
  })
  const retry = useCallback(() => {
    if (session && failedLoad && ownerRef.current === sessionIdentityKey(session)) {
      void load(session, failedLoad.targetMessageId)
    }
  }, [session, failedLoad, load])

  return {
    messages: ownsSelection ? window.messages : NO_MESSAGES,
    loading: Boolean(selectedKey) && (!ownsSelection || loading),
    error: ownsSelection ? failedLoad?.message : undefined,
    retry,
    externalWriter: ownsSelection && window.externalWriter,
    todos, plan, load, clear,
  }
}

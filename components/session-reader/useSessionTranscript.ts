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
  const windowRef = useRef(window)
  const messageCountRef = useRef(0)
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
    publish(emptySessionTranscript())
    setLoading(false)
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
      if (!abort.signal.aborted) console.error('Failed to load messages:', error)
    } finally {
      if (loadAbortRef.current === abort) {
        loadAbortRef.current = null
        // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- inside finally; the ownership guard prevents an old request from clearing a newer load
        setLoading(false)
      }
    }
  }, [clear, publish])

  const sessionId = session?.sessionId
  const provider = session?.provider
  const providerInstanceId = session?.providerInstanceId
  const selectedKey = session && !session.isPending ? sessionIdentityKey(session) : null
  useEffect(() => {
    // Workspace restore commits a selection without invoking the click handler.
    // An explicit open (including a deep link) already owns its initial read.
    if (!sessionId || !selectedKey || ownerRef.current === selectedKey) return
    void load({ sessionId, provider, providerInstanceId })
  }, [sessionId, provider, providerInstanceId, selectedKey, load])

  const apply = useCallback((payload: MessageStreamPayload, expected: Session) => {
    if (loadAbortRef.current || ownerRef.current !== sessionIdentityKey(expected)) return
    publish(applySessionTranscriptWindow(windowRef.current, payload, expected))
  }, [publish])
  const poll = useCallback(async (target: Session, signal: AbortSignal) => {
    const current = windowRef.current
    const payload = await pollSessionTranscript(target,
      Math.max(0, current.count - MESSAGE_POLL_BACKFILL), current.cursorUuid, signal)
    if (!signal.aborted) apply(payload, target)
  }, [apply])
  const ownsSelection = selectedKey !== null && ownerRef.current === selectedKey
  const { todos, plan } = useSessionMessageStream({
    session, enabled: visible && ownsSelection && !loading, messageCountRef, onMessages: apply, poll,
  })

  return {
    messages: ownsSelection ? window.messages : NO_MESSAGES,
    loading: Boolean(selectedKey) && (!ownsSelection || loading),
    externalWriter: ownsSelection && window.externalWriter,
    todos, plan, load, clear,
  }
}

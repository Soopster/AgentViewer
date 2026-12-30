import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProjectFeed, ProjectFeedCursor } from '@/lib/projectFeedLimits'
import type { ProviderSelection, Session, SessionMessage } from '@/lib/types'
import { mergeMessages, messageTimestampMs, trimProjectMessagesForMemory } from './messageMerge'
import { fetchProjectFeed, type ProjectTranscriptQuery } from './transcriptApi'

type ProjectTranscriptOptions = {
  dir: string | null
  provider: ProviderSelection
  providerInstanceId: string
  includeWorktrees: boolean
  visible: boolean
  onSessions: (dir: string, sessions: Session[]) => void
}

type Known = { cursors: Record<string, ProjectFeedCursor>; sessionsKey?: string }
const afterFeed = (known: Known, feed: ProjectFeed): Known => ({ cursors: { ...known.cursors, ...feed.cursors }, sessionsKey: feed.sessionsKey })

export function useProjectTranscript({ dir, provider, providerInstanceId, includeWorktrees, visible, onSessions }: ProjectTranscriptOptions) {
  const [messages, setMessages] = useState<SessionMessage[]>([])
  const [loading, setLoading] = useState(false)
  const knownRef = useRef<Known>({ cursors: {} })
  const generationRef = useRef(0)
  const loadAbortRef = useRef<AbortController | null>(null)
  const pollAbortRef = useRef<AbortController | null>(null)

  const clear = useCallback(() => {
    generationRef.current++
    loadAbortRef.current?.abort()
    loadAbortRef.current = null
    pollAbortRef.current?.abort()
    pollAbortRef.current = null
    knownRef.current = { cursors: {} }
    setMessages([])
    setLoading(false)
  }, [])
  useEffect(
    () => () => {
      generationRef.current++
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      pollAbortRef.current?.abort()
      pollAbortRef.current = null
    },
    [],
  )

  const load = useCallback(
    async (projectDir: string): Promise<Session[] | null> => {
      clear()
      const generation = generationRef.current
      const abort = new AbortController()
      loadAbortRef.current = abort
      setLoading(true)
      try {
        const result = await fetchProjectFeed({ dir: projectDir, provider, providerInstanceId, includeWorktrees }, { cursors: {} }, abort.signal)
        if (abort.signal.aborted || generation !== generationRef.current) return null
        knownRef.current = afterFeed(knownRef.current, result)
        const all = result.messages
        all.sort((a, b) => messageTimestampMs(a) - messageTimestampMs(b))
        setMessages(trimProjectMessagesForMemory(all))
        return result.sessions ?? []
      } catch (error) {
        if (!abort.signal.aborted) console.error('Failed to load project messages:', error)
        return null
      } finally {
        if (loadAbortRef.current === abort) {
          loadAbortRef.current = null
          // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- inside finally; the ownership guard prevents an old request from clearing a newer load
          setLoading(false)
        }
      }
    },
    [clear, provider, providerInstanceId, includeWorktrees],
  )

  useEffect(() => {
    if (!dir || !visible || loading) return
    const generation = generationRef.current
    const query: ProjectTranscriptQuery = { dir, provider, providerInstanceId, includeWorktrees }
    const abort = new AbortController()
    pollAbortRef.current = abort
    let inFlight = false
    const timer = window.setInterval(async () => {
      if (inFlight || abort.signal.aborted || generation !== generationRef.current) return
      inFlight = true
      try {
        const result = await fetchProjectFeed(query, knownRef.current, abort.signal)
        if (abort.signal.aborted || generation !== generationRef.current) return
        knownRef.current = afterFeed(knownRef.current, result)
        const incoming = result.messages
        if (incoming.length) setMessages((previous) => trimProjectMessagesForMemory(mergeMessages(previous, incoming)))
        if (result.sessions) onSessions(dir, result.sessions)
      } catch {
        /* ignore transient polling errors */
      } finally {
        inFlight = false
      }
    }, 2000)
    return () => {
      abort.abort()
      if (pollAbortRef.current === abort) pollAbortRef.current = null
      window.clearInterval(timer)
    }
  }, [dir, provider, providerInstanceId, includeWorktrees, visible, loading, onSessions])

  return { messages, loading, load, clear }
}

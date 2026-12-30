import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '../../../lib/types'
import type { Client } from '../api/client'
import { keepStream, type Connection } from '../api/liveStream'
import { sessionPath } from '../api/session'
import { isWindow, mergeWindow, OVERLAP, prependPage, type MessageWindow, type Transcript } from '../api/transcript'

const PAGE = 150

/** One session's transcript, kept current while its screen is open. */
export function useConversation(client: Client, session: Session) {
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const held = useRef<Transcript | null>(null)
  const { sessionId, provider, providerInstanceId } = session
  const pending = session.isPending === true

  useEffect(() => {
    // Nothing is recorded for a new session until its first message.
    if (pending) return
    const target = { sessionId, ...(provider ? { provider } : {}), ...(providerInstanceId ? { providerInstanceId } : {}) } as Session
    const show = (next: Transcript | null) => {
      held.current = next
      setTranscript(next)
    }
    show(null)
    let resuming = true
    let restart: (() => void) | undefined
    const start = () =>
      keepStream({
        client,
        // A stream from the end sends 2,000 rows; reading a page first keeps a phone's first paint small.
        path: async () => {
          resuming = true
          let from = held.current
          if (!from) {
            const page = await client.json<MessageWindow>(sessionPath(target, 'messages', { tail: 1, limit: PAGE, media: 'ref' }))
            from = mergeWindow(null, page)!
            show(from)
          }
          const offset = Math.max(from.offset, from.offset + from.messages.length - OVERLAP)
          return sessionPath(target, 'messages/events', { offset, backfill: OVERLAP, media: 'ref' })
        },
        stallMs: 45_000,
        onConnection: (state, message) => {
          setConnection(state)
          setError(state === 'live' || state === 'connecting' ? null : (message ?? null))
        },
        onFrame: ({ event, data }) => {
          if (event === 'error') {
            const message = (data as { error?: unknown } | null)?.error
            setError(typeof message === 'string' ? message : 'The transcript could not be read.')
            return
          }
          if (event !== 'messages' || !isWindow(data)) return
          const next = mergeWindow(held.current, data, resuming)
          resuming = false
          show(next)
          // Rewritten beneath us: read it again from its end.
          if (!next) restart?.()
        },
      })
    let stop = start()
    restart = () => {
      stop()
      stop = start()
    }
    return () => {
      stop()
    }
  }, [client, sessionId, provider, providerInstanceId, pending])

  const loadEarlier = useCallback(() => {
    const from = held.current
    if (!from || from.offset === 0 || loadingEarlier) return
    const offset = Math.max(0, from.offset - PAGE)
    setLoadingEarlier(true)
    client
      .json<MessageWindow>(sessionPath(session, 'messages', { offset, limit: from.offset - offset, media: 'ref' }))
      .then((page) => {
        const next = held.current && prependPage(held.current, page)
        if (next) {
          held.current = next
          setTranscript(next)
        }
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setLoadingEarlier(false))
  }, [client, session, loadingEarlier])

  return { transcript, connection, error, loadEarlier, loadingEarlier }
}

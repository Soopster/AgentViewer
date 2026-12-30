import { whileVisible } from '@/lib/web/whileVisible'
import type { Todo as OpenCodeTodo } from '@opencode-ai/sdk'
import type { CodexPlanStep } from '@/lib/taskRegistry'
import type { AgentProvider, Session, SessionMessage } from '@/lib/types'

export const MESSAGE_POLL_BACKFILL = 20
export const MESSAGE_STREAM_LIMIT = 200 + MESSAGE_POLL_BACKFILL
const POLL_FALLBACK_MS = 2000
const POLL_FALLBACK_MAX_MS = 15_000
const INITIAL_TAIL_FALLBACK_MS = 8000
// The server sends a heartbeat every 20s. A suspended or half-open
// connection may never dispatch an error, so recover after two missed beats.
const STREAM_SILENCE_MS = 45_000
const RETRY_INITIAL_MS = 2000
const RETRY_MAX_MS = 30000

export type SessionPlan = {
  plan: CodexPlanStep[]
  explanation: string | null
}

export type MessageStreamPayload = {
  sessionId?: string
  provider?: AgentProvider
  offset?: number
  total?: number
  messages?: SessionMessage[]
  replace?: boolean
  initialTail?: boolean
  externalWriter?: boolean
}

function messageEventsPath(session: Session, offset: number | null): string {
  const params = new URLSearchParams()
  if (offset === null) params.set('tail', '1')
  else params.set('offset', String(offset))
  params.set('limit', String(MESSAGE_STREAM_LIMIT))
  params.set('backfill', String(MESSAGE_POLL_BACKFILL))
  params.set('media', 'ref')
  if (session.provider) params.set('provider', session.provider)
  if (session.providerInstanceId) params.set('providerInstanceId', session.providerInstanceId)
  return `/api/sessions/${encodeURIComponent(session.sessionId)}/messages/events?${params.toString()}`
}

const EARLY_STREAM_MS = 2000
const STREAM_EVENTS = ['messages', 'todos', 'plan'] as const
type EarlyStream = { path: string; source: EventSource; events: MessageEvent<string>[]; release: () => void }
let early: EarlyStream | null = null

function dropEarlyStream() {
  early?.release()
  early?.source.close()
  early = null
}

/**
 * Asks for a session's transcript as its row is pressed. The connection is made by an effect, which
 * runs only once the page has been drawn for the new selection: the server can be reading meanwhile.
 * `openSessionMessageStream` takes it over; one nobody takes is closed.
 */
export function openMessageStreamEarly(session: Session): void {
  if (typeof EventSource === 'undefined' || document.hidden || session.isPending) return
  const path = messageEventsPath(session, null)
  if (early?.path === path) return
  dropEarlyStream()
  const source = new EventSource(path)
  const events: MessageEvent<string>[] = []
  const keep = (event: Event) => {
    events.push(event as MessageEvent<string>)
  }
  for (const type of STREAM_EVENTS) source.addEventListener(type, keep)
  source.onerror = () => {
    if (early?.source === source) dropEarlyStream()
  }
  const timer = window.setTimeout(() => {
    if (early?.source === source) dropEarlyStream()
  }, EARLY_STREAM_MS)
  early = {
    path,
    source,
    events,
    release: () => {
      window.clearTimeout(timer)
      source.onerror = null
      for (const type of STREAM_EVENTS) source.removeEventListener(type, keep)
    },
  }
}

function takeEarlyStream(path: string): EarlyStream | null {
  const taken = early?.path === path ? early : null
  if (!taken) dropEarlyStream()
  taken?.release()
  early = null
  return taken
}

type MessageStreamOptions = {
  session: Session
  getOffset: () => number | null
  onMessages: (payload: MessageStreamPayload, session: Session) => void
  onTodos: (todos: OpenCodeTodo[]) => void
  onPlan: (plan: SessionPlan) => void
  poll: (session: Session, signal: AbortSignal) => Promise<boolean | void>
}

/** The stream for a transcript on screen; a hidden tab lets go of it and catches up on return. */
export function connectSessionMessageStream(options: MessageStreamOptions): () => void {
  if (typeof document === 'undefined') return openSessionMessageStream(options)
  return whileVisible(() => openSessionMessageStream(options))
}

/** Owns one connection and its fallback/retry timers. Disposal also fences
 * queued events from a closed source so they cannot update a replacement tab. */
function openSessionMessageStream({ session, getOffset, onMessages, onTodos, onPlan, poll }: MessageStreamOptions): () => void {
  let disposed = false
  let source: EventSource | null = null
  let fallback: AbortController | null = null
  let fallbackTimer: number | undefined
  let initialTailTimer: number | undefined
  let silenceTimer: number | undefined
  let retryTimeout: number | null = null
  let retryDelay = RETRY_INITIAL_MS

  const stopFallback = () => {
    fallback?.abort()
    fallback = null
    window.clearTimeout(fallbackTimer)
  }
  const pollOnce = async (controller: AbortController, delay: number) => {
    const wasLoadingTail = getOffset() === null
    let next = POLL_FALLBACK_MS
    try {
      if ((await poll(session, controller.signal)) === false) next = Math.min(POLL_FALLBACK_MAX_MS, delay * 2)
    } catch {
      next = Math.min(POLL_FALLBACK_MAX_MS, delay * 2)
    }
    if (!controller.signal.aborted && wasLoadingTail && getOffset() !== null && source) {
      source.close()
      source = null
      connect()
    }
    if (!controller.signal.aborted)
      fallbackTimer = window.setTimeout(() => {
        void pollOnce(controller, next)
      }, next)
  }
  const startFallback = () => {
    if (fallback) return
    fallback = new AbortController()
    void pollOnce(fallback, POLL_FALLBACK_MS)
  }
  const connect = () => {
    if (disposed) return
    if (typeof EventSource === 'undefined') {
      startFallback()
      return
    }
    const offset = getOffset()
    const path = messageEventsPath(session, offset)
    const taken = takeEarlyStream(path)
    const current = taken?.source ?? new EventSource(path)
    source = current
    const active = () => !disposed && source === current
    if (offset === null) initialTailTimer = window.setTimeout(startFallback, INITIAL_TAIL_FALLBACK_MS)
    const reconnect = () => {
      if (!active()) return
      window.clearTimeout(initialTailTimer)
      window.clearTimeout(silenceTimer)
      current.close()
      source = null
      startFallback()
      if (retryTimeout !== null) return
      retryTimeout = window.setTimeout(() => {
        retryTimeout = null
        connect()
      }, retryDelay)
      retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS)
    }
    current.onerror = reconnect
    const received = () => {
      if (!active()) return
      window.clearTimeout(silenceTimer)
      silenceTimer = window.setTimeout(reconnect, STREAM_SILENCE_MS)
    }
    received()
    current.addEventListener('heartbeat', received)
    current.onopen = () => {
      received()
      if (!active()) return
      retryDelay = RETRY_INITIAL_MS
      if (offset !== null) stopFallback()
    }
    current.addEventListener('messages', (event) => {
      received()
      if (!active()) return
      try {
        onMessages(JSON.parse((event as MessageEvent<string>).data) as MessageStreamPayload, session)
        if (offset === null && getOffset() !== null) {
          window.clearTimeout(initialTailTimer)
          stopFallback()
        }
      } catch {
        /* ignore malformed stream payloads */
      }
    })
    current.addEventListener('todos', (event) => {
      if (!active()) return
      try {
        const payload = JSON.parse((event as MessageEvent<string>).data) as { sessionId?: string; todos?: OpenCodeTodo[] }
        if (payload.sessionId !== session.sessionId) return
        onTodos(Array.isArray(payload.todos) ? payload.todos : [])
      } catch {
        /* ignore malformed stream payloads */
      }
    })
    current.addEventListener('plan', (event) => {
      if (!active()) return
      try {
        const payload = JSON.parse((event as MessageEvent<string>).data) as Partial<SessionPlan> & { sessionId?: string }
        if (payload.sessionId !== session.sessionId) return
        onPlan({
          plan: Array.isArray(payload.plan) ? payload.plan : [],
          explanation: typeof payload.explanation === 'string' ? payload.explanation : null,
        })
      } catch {
        /* ignore malformed stream payloads */
      }
    })
    // What arrived before anyone was listening, in the order it came.
    for (const event of taken?.events ?? []) current.dispatchEvent(new MessageEvent(event.type, { data: event.data }))
  }
  connect()
  return () => {
    disposed = true
    source?.close()
    source = null
    stopFallback()
    window.clearTimeout(initialTailTimer)
    window.clearTimeout(silenceTimer)
    if (retryTimeout !== null) window.clearTimeout(retryTimeout)
  }
}

import { SESSION_INITIAL_TAIL_LIMIT } from '@/lib/sessionMessageWindow'
import { NextRequest } from 'next/server'
import { refetchDelay } from '@/lib/web/refetchDelay'
import { gzipEventStream } from '@/lib/web/gzipStream'
import { slimForWire, wireMedia } from '@/lib/web/wireMessages'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { listViewSessionMessageWindow, readViewSessionInfo } from '@/lib/sessionBackend'
import { subscribeToOpenCodeEvents } from '@/lib/opencodeHarness'
import { subscribeToCodexEvents } from '@/lib/codexHarness'
import { subscribeToClaudeEvents } from '@/lib/claudeHarness'
import { subscribeToLiveSessionEvents } from '@/lib/liveSessionHarness'
import type { AgentProvider, SessionMessage } from '@/lib/types'
import type { ErrorNotification, TurnPlanUpdatedNotification } from '@/lib/codex-schema/v2'

// Vercel-only knob (no-op on the self-hosted Node server) — generous so a
// long-running turn's live event stream isn't truncated on that platform.
export const maxDuration = 3600

const DEFAULT_STREAM_LIMIT = 220
const MAX_STREAM_LIMIT = 500
const DEFAULT_BACKFILL = 20
const MAX_BACKFILL = 100
const MESSAGE_STREAM_POLL_MS = 1500
const HEARTBEAT_MS = 20_000
const GENERIC_REFETCH_DEBOUNCE_MS = 80

// OpenCode opens a persistent event subscription via the harness, so we
// drive message refreshes off the live event stream instead of timed
// polling. The fallback ms backstop catches anything the SDK might miss.
const OPENCODE_FALLBACK_POLL_MS = 2_000
// Coalesce bursts of message.part.updated into one refetch per ~80ms so a
// fast-streaming reply doesn't trigger one DB read per token. This matches
// the cadence at which opencode-web batches its store updates.
const OPENCODE_REFETCH_DEBOUNCE_MS = 80
// Streaming chunk events are noisy — the send stream already forwards the
// raw OpenCode part updates/deltas for live text. Refetch the persisted log
// at most once a second as a safety net so missed stream events still surface,
// without flooding the SDK.
const OPENCODE_STREAMING_REFETCH_DEBOUNCE_MS = 1000

function parsePositiveInt(value: string | null, fallback: number, max: number): number {
  const parsed = parseInt(value ?? '', 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.min(parsed, max)
}

function parseOffset(value: string | null): number {
  const parsed = parseInt(value ?? '', 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

function hashString(value: string): string {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

// SessionMessage objects are immutable across reads: the mapped-message LRU
// cache returns the same array (same object refs) on an unchanged transcript,
// and any change rebuilds a fresh array of fresh objects. So a given reference
// always yields the same signature — cache by identity to avoid re-serializing
// every unchanged window message on idle/heartbeat refetch ticks. The WeakMap
// self-collects when an evicted cache array drops its objects.
const messageSigCache = new WeakMap<SessionMessage, string>()
function messageSignature(message: SessionMessage): string {
  const cached = messageSigCache.get(message)
  if (cached !== undefined) return cached
  let payload = ''
  try {
    payload = JSON.stringify(message.message)
  } catch {
    payload = String(message.message)
  }
  const signature = [
    message.uuid,
    message.type,
    message.timestamp ?? '',
    message.turnId ?? '',
    message.origin?.kind ?? '',
    message.parent_tool_use_id ?? '',
    hashString(payload),
  ].join(':')
  messageSigCache.set(message, signature)
  return signature
}

function messageWindowSignature(offset: number, messages: SessionMessage[]): string {
  if (messages.length === 0) return `${offset}:0:`
  return `${offset}:${messages.length}:${messages.map(messageSignature).join('|')}`
}

function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

function messageWindowPayload(
  sessionId: string,
  provider: AgentProvider | undefined,
  window: Awaited<ReturnType<typeof listViewSessionMessageWindow>>,
  media: ReturnType<typeof wireMedia>,
  replace = false,
) {
  return {
    sessionId,
    provider,
    ...window,
    messages: window.messages.map(message => slimForWire(message, media)),
    ...(replace ? { replace: true } : {}),
  }
}

async function readReplacementWindow(sessionId: string, provider: AgentProvider | undefined, limit: number, media: ReturnType<typeof wireMedia>) {
  const window = await listViewSessionMessageWindow(sessionId, { offset: 0, limit, tail: true }, provider)
  return messageWindowPayload(sessionId, provider, window, media, true)
}

// How far behind a cursor may fall before we stop walking it forward.
//
// Catching up incrementally means one `listViewSessionMessageWindow` call per
// `limit` messages, and *each* of those re-reads and re-maps the session's
// entire transcript (see listViewSessionMessageWindowImpl → readAllMessages).
// So closing a large gap costs O(gap / limit) full-transcript reads, which a
// client only has to fall behind on a long session — a closed laptop lid, a
// dropped connection during a big turn — to trigger. Past this bound we send
// one replace-tail instead, which costs exactly one read and leaves the client
// correct rather than complete.
const MESSAGE_CATCHUP_MAX_MESSAGES = 2000

type WindowPumpOptions = {
  sessionId: string
  provider: AgentProvider | undefined
  limit: number
  backfill: number
  offset: number | null
  media: ReturnType<typeof wireMedia>
  enqueue: (event: string, data: unknown) => void
  close: () => void
  signal: AbortSignal
  refetchDebounceMs: number
  fallbackPollMs: number
}

type WindowPump = {
  refetch: () => Promise<void>
  scheduleRefetch: (debounceMs?: number) => void
  scheduleFallback: () => void
  scheduleHeartbeat: () => void
  clearTimers: () => void
}

/** The persisted-window half of every provider pump: fetch the canonical
 *  window, decide whether it changed, emit it, and keep a cursor.
 *
 *  All four providers ran a byte-identical copy of this; the only real
 *  differences were their debounce and fallback intervals (and Codex's
 *  `externalWriter` flag, which is simply always absent for the others, so
 *  tracking it here is free). The provider-specific part — which harness to
 *  subscribe to and which of its events warrant a refetch — stays in the pump.
 *
 *  Callers must keep subscribing to their harness *before* the first
 *  `refetch()`: an event that lands while that first read is in flight sets
 *  `pending` and is picked up when it finishes, so nothing published during
 *  the catch-up window is lost. That ordering is load-bearing. */
function createWindowPump(options: WindowPumpOptions): WindowPump {
  const {
    sessionId, provider, limit, backfill, offset, media,
    enqueue, close, signal, refetchDebounceMs, fallbackPollMs,
  } = options

  let lastSignature = ''
  // Tracked separately from lastSignature (Codex only in practice): another
  // Codex client grabbing or releasing the rollout writer lock can flip this
  // while the (stale-cached) transcript signature stays byte-identical, so the
  // signature check alone would silently drop the flag flip and the client's
  // sync banner would never appear or clear.
  let lastExternalWriter = false
  let cursorOffset = offset
  // The uuid we expect to find at `cursorOffset` on the next read. Offsets are
  // positional indexes into a transcript re-derived from the provider each
  // time, so a compaction or rollback can leave the cursor pointing at a
  // different message than it did last read; comparing the uuid is what turns
  // that from a silent mis-splice into a detected reset.
  let cursorUuid: string | undefined
  let lastHeartbeat = Date.now()
  let inFlight = false
  let pending = false
  let lastReadMs = 0
  let lastReadEnd = 0
  let refetchTimer: ReturnType<typeof setTimeout> | undefined
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined

  const adoptCursor = (windowOffset: number, messages: SessionMessage[]) => {
    cursorOffset = Math.max(0, windowOffset + messages.length - backfill)
    cursorUuid = messages[cursorOffset - windowOffset]?.uuid
  }

  const emitReplacement = async (replacementLimit: number, initialTail = false) => {
    const replacement = await readReplacementWindow(sessionId, provider, replacementLimit, media)
    enqueue('messages', initialTail ? { ...replacement, initialTail: true } : replacement)
    // The next read starts at the retained overlap, so an unchanged tail
    // should neither hash the full history nor send it back a second time.
    const overlapStart = Math.max(0, replacement.messages.length - backfill)
    lastSignature = messageWindowSignature(replacement.offset + overlapStart, replacement.messages.slice(overlapStart))
    lastExternalWriter = replacement.externalWriter === true
    adoptCursor(replacement.offset, replacement.messages)
  }

  const readWindow = async () => {
    if (cursorOffset === null) {
      await emitReplacement(SESSION_INITIAL_TAIL_LIMIT, true)
      return
    }
    const window = await listViewSessionMessageWindow(
      sessionId,
      { offset: cursorOffset, limit, tail: false },
      provider,
    )

    // The transcript shrank past where we were reading.
    if (window.messages.length === 0 && window.total < cursorOffset) {
      await emitReplacement(SESSION_INITIAL_TAIL_LIMIT)
      return
    }
    // Our cursor no longer names the message it named last read.
    if (cursorUuid && window.messages.length > 0 && window.messages[0]?.uuid !== cursorUuid) {
      await emitReplacement(SESSION_INITIAL_TAIL_LIMIT)
      return
    }
    // Too far behind to walk forward — see MESSAGE_CATCHUP_MAX_MESSAGES.
    const remaining = window.total - (window.offset + window.messages.length)
    if (remaining > MESSAGE_CATCHUP_MAX_MESSAGES) {
      await emitReplacement(SESSION_INITIAL_TAIL_LIMIT)
      return
    }

    const signature = messageWindowSignature(window.offset, window.messages)
    const externalWriter = window.externalWriter === true
    const externalWriterChanged = externalWriter !== lastExternalWriter
    if (window.messages.length > 0 && (signature !== lastSignature || externalWriterChanged)) {
      enqueue('messages', messageWindowPayload(sessionId, provider, window, media))
      lastSignature = signature
      lastExternalWriter = externalWriter
      adoptCursor(window.offset, window.messages)
      if (remaining > 0) pending = true
    }
  }

  const refetch = async () => {
    if (inFlight) {
      pending = true
      return
    }
    inFlight = true
    const started = performance.now()
    try {
      await readWindow()
    } catch (err) {
      enqueue('error', { error: err instanceof Error ? err.message : 'Unknown error' })
      close()
      return
    } finally {
      inFlight = false
      lastReadEnd = performance.now()
      lastReadMs = lastReadEnd - started
    }
    if (pending && !signal.aborted) {
      pending = false
      scheduleRefetch(0)
    }
  }

  const scheduleRefetch = (debounceMs: number = refetchDebounceMs) => {
    if (signal.aborted) return
    if (refetchTimer) return
    refetchTimer = setTimeout(() => {
      refetchTimer = undefined
      void refetch()
    }, refetchDelay(debounceMs, lastReadMs, performance.now() - lastReadEnd))
  }

  const scheduleFallback = () => {
    if (fallbackTimer) clearTimeout(fallbackTimer)
    fallbackTimer = setTimeout(() => {
      if (signal.aborted) return
      void refetch()
      scheduleFallback()
    }, fallbackPollMs)
  }

  const scheduleHeartbeat = () => {
    if (heartbeatTimer) clearTimeout(heartbeatTimer)
    heartbeatTimer = setTimeout(() => {
      if (signal.aborted) return
      const now = Date.now()
      if (now - lastHeartbeat >= HEARTBEAT_MS) {
        enqueue('heartbeat', { ts: now })
        lastHeartbeat = now
      }
      scheduleHeartbeat()
    }, HEARTBEAT_MS)
  }

  const clearTimers = () => {
    if (refetchTimer) clearTimeout(refetchTimer)
    if (fallbackTimer) clearTimeout(fallbackTimer)
    if (heartbeatTimer) clearTimeout(heartbeatTimer)
  }

  return { refetch, scheduleRefetch, scheduleFallback, scheduleHeartbeat, clearTimers }
}

async function getEventsResponse(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const { searchParams } = new URL(request.url)
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  const limit = parsePositiveInt(searchParams.get('limit'), DEFAULT_STREAM_LIMIT, MAX_STREAM_LIMIT)
  const backfill = parsePositiveInt(searchParams.get('backfill'), DEFAULT_BACKFILL, MAX_BACKFILL)
  const offset = searchParams.get('tail') === '1' ? null : parseOffset(searchParams.get('offset'))

  const media = wireMedia(sessionId, searchParams)

  const encoder = new TextEncoder()
  let closed = false

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const enqueue = (event: string, data: unknown) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(sseFrame(event, data)))
        } catch {
          closed = true
        }
      }

      const close = () => {
        if (closed) return
        closed = true
        try {
          controller.close()
        } catch {
          /* stream was already closed by the runtime */
        }
      }

      if (provider === 'opencode') {
        void pumpOpenCode({
          sessionId,
          provider,
          limit,
          backfill,
          offset,
          media,
          enqueue,
          close,
          signal: request.signal,
        })
        return
      }

      if (provider === 'codex') {
        void pumpCodex({
          sessionId,
          provider,
          limit,
          backfill,
          offset,
          media,
          enqueue,
          close,
          signal: request.signal,
        })
        return
      }

      if (provider === 'claude') {
        void pumpClaude({
          sessionId,
          provider,
          limit,
          backfill,
          offset,
          media,
          enqueue,
          close,
          signal: request.signal,
        })
        return
      }

      void pumpGenericLiveSession({
        sessionId,
        provider,
        limit,
        backfill,
        offset,
        media,
        enqueue,
        close,
        signal: request.signal,
      })
    },
    cancel() {
      closed = true
    },
  })

  const gzip = request.headers.get('accept-encoding')?.includes('gzip') ?? false
  return new Response(gzip ? gzipEventStream(stream) : stream, {
    headers: {
      ...(gzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}),
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}

export async function GET(request: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  const rawProvider = new URL(request.url).searchParams.get('provider')
  const provider = isAgentProvider(rawProvider) ? rawProvider : undefined
  return withProviderRequest(request, provider, undefined, () => getEventsResponse(request, context))
}

type OpenCodePumpInput = {
  sessionId: string
  provider: AgentProvider
  limit: number
  backfill: number
  offset: number | null
  media: ReturnType<typeof wireMedia>
  enqueue: (event: string, data: unknown) => void
  close: () => void
  signal: AbortSignal
}

type GenericPumpInput = Omit<OpenCodePumpInput, 'provider'> & {
  provider: AgentProvider | undefined
}

async function pumpGenericLiveSession({ sessionId, provider, limit, backfill, offset, media, enqueue, close, signal }: GenericPumpInput): Promise<void> {
  const { refetch, scheduleRefetch, scheduleFallback, scheduleHeartbeat, clearTimers } = createWindowPump({
    sessionId, provider, limit, backfill, offset, media, enqueue, close, signal,
    refetchDebounceMs: GENERIC_REFETCH_DEBOUNCE_MS,
    fallbackPollMs: MESSAGE_STREAM_POLL_MS,
  })

  const subscription = subscribeToLiveSessionEvents({ sessionId, provider })
  let consumeAborted = false
  const consume = (async () => {
    for await (const event of subscription.events) {
      if (consumeAborted) break
      switch (event.type) {
        case 'activity':
        case 'turn-start':
        case 'turn-end':
        case 'recycled':
          scheduleRefetch()
          break
        case 'connected':
        default:
          break
      }
    }
  })()

  const onAbort = () => {
    consumeAborted = true
    subscription.close()
    clearTimers()
    close()
  }
  if (signal.aborted) {
    onAbort()
    return
  }
  signal.addEventListener('abort', onAbort, { once: true })

  await refetch()
  scheduleFallback()
  scheduleHeartbeat()

  await consume.catch(() => {})
  if (!signal.aborted) {
    onAbort()
  }
}

async function pumpOpenCode({ sessionId, provider, limit, backfill, offset, media, enqueue, close, signal }: OpenCodePumpInput): Promise<void> {
  // Drive message refreshes off the live event stream. The opencode SDK
  // emits message.updated / message.part.updated / message.removed
  // whenever the persisted log changes — we just need to refetch and
  // re-emit the canonical window.
  const { refetch, scheduleRefetch, scheduleFallback, scheduleHeartbeat, clearTimers } = createWindowPump({
    sessionId, provider, limit, backfill, offset, media, enqueue, close, signal,
    refetchDebounceMs: OPENCODE_REFETCH_DEBOUNCE_MS,
    fallbackPollMs: OPENCODE_FALLBACK_POLL_MS,
  })

  // opencode ≥1.17 delivers session events only on the directory-scoped bus,
  // so the subscription needs the session's working directory.
  const sessionDirectory = await readViewSessionInfo(sessionId, provider)
    .then((info) => info?.cwd ?? undefined)
    .catch(() => undefined)
  const subscription = subscribeToOpenCodeEvents({ sessionId, directory: sessionDirectory })
  const cached = subscription.snapshot
  if (cached?.todos) {
    enqueue('todos', { sessionId, todos: cached.todos })
  }

  let consumeAborted = false
  const consume = (async () => {
    for await (const item of subscription.events) {
      if (consumeAborted) break
      if (item.type !== 'event') continue
      const event = item.event
      switch (event.type) {
        // Lifecycle events — refetch quickly so message boundaries
        // settle into the persisted timeline.
        case 'message.updated':
        case 'message.removed':
        case 'message.part.removed':
        case 'session.compacted':
        case 'session.idle':
          scheduleRefetch()
          break
        // Streaming chunk — the live text in MessageView is driven by the
        // send-stream's raw OpenCode part updates/deltas, but we also want a
        // periodic safety-net refresh of the persisted timeline so any missed
        // stream event still surfaces. Throttle aggressively so a fast reply
        // doesn't trigger dozens of SDK reads.
        case 'message.part.updated':
          scheduleRefetch(OPENCODE_STREAMING_REFETCH_DEBOUNCE_MS)
          break
        case 'todo.updated':
          enqueue('todos', { sessionId, todos: event.properties.todos })
          break
        case 'session.error':
          enqueue('error', { error: errorMessage(event.properties.error) })
          close()
          return
        case 'session.deleted':
          if (event.properties.info.id === sessionId) {
            close()
            return
          }
          break
        default:
          break
      }
    }
  })()

  const onAbort = () => {
    consumeAborted = true
    subscription.close()
    clearTimers()
    close()
  }
  if (signal.aborted) {
    onAbort()
    return
  }
  signal.addEventListener('abort', onAbort, { once: true })

  // Prime the connection with the current message window and start the
  // periodic fallback tick.
  await refetch()
  scheduleFallback()
  scheduleHeartbeat()

  await consume.catch(() => {})
  if (!signal.aborted) {
    onAbort()
  }
}

// Claude shares the harness/refetch pattern with codex/opencode. The claudePool
// fans every message of a session's live Query out through the Claude harness,
// so we refetch the canonical persisted window on each broadcast instead of the
// fixed 1500ms poll the generic pump used. This makes the transcript update in
// real time for *any* observer (a second tab, a page reloaded mid-turn), not
// just the tab that started the turn over the POST send stream.
const CLAUDE_REFETCH_DEBOUNCE_MS = 80
// Slower than codex/opencode's 30s: the pool isn't the only writer to a Claude
// session — the user can run the `claude` CLI against the same session id out
// of band — so a moderate safety-net poll still surfaces external writes
// promptly without the chattiness of the old 1500ms loop.
const CLAUDE_FALLBACK_POLL_MS = 4000

async function pumpClaude({ sessionId, provider, limit, backfill, offset, media, enqueue, close, signal }: OpenCodePumpInput): Promise<void> {
  const { refetch, scheduleRefetch, scheduleFallback, scheduleHeartbeat, clearTimers } = createWindowPump({
    sessionId, provider, limit, backfill, offset, media, enqueue, close, signal,
    refetchDebounceMs: CLAUDE_REFETCH_DEBOUNCE_MS,
    fallbackPollMs: CLAUDE_FALLBACK_POLL_MS,
  })

  const subscription = subscribeToClaudeEvents({ sessionId })

  let consumeAborted = false
  const consume = (async () => {
    for await (const event of subscription.events) {
      if (consumeAborted) break
      switch (event.type) {
        case 'message':
          // Raw text/thinking deltas are delivered by the send stream. The
          // persisted reader refreshes at message boundaries and on fallback.
          if (event.messageType !== 'stream_event') scheduleRefetch()
          break
        case 'turn-start':
        case 'turn-end':
        case 'recycled':
          scheduleRefetch()
          break
        case 'connected':
        default:
          break
      }
    }
  })()

  const onAbort = () => {
    consumeAborted = true
    subscription.close()
    clearTimers()
    close()
  }
  if (signal.aborted) {
    onAbort()
    return
  }
  signal.addEventListener('abort', onAbort, { once: true })

  await refetch()
  scheduleFallback()
  scheduleHeartbeat()

  await consume.catch(() => {})
  if (!signal.aborted) {
    onAbort()
  }
}

function errorMessage(error: unknown): string {
  if (!error) return 'Unknown OpenCode session error'
  if (typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: unknown }).data
    if (data && typeof data === 'object' && 'message' in data) {
      const message = (data as { message?: unknown }).message
      if (typeof message === 'string') return message
    }
  }
  return 'Unknown OpenCode session error'
}

// Codex shares the harness/refetch pattern with opencode. Mirrors
// pumpOpenCode but consumes codex JSON-RPC notifications.
const CODEX_FALLBACK_POLL_MS = 30_000
const CODEX_REFETCH_DEBOUNCE_MS = 80

async function pumpCodex({ sessionId, provider, limit, backfill, offset, media, enqueue, close, signal }: OpenCodePumpInput): Promise<void> {
  const { refetch, scheduleRefetch, scheduleFallback, scheduleHeartbeat, clearTimers } = createWindowPump({
    sessionId, provider, limit, backfill, offset, media, enqueue, close, signal,
    refetchDebounceMs: CODEX_REFETCH_DEBOUNCE_MS,
    fallbackPollMs: CODEX_FALLBACK_POLL_MS,
  })

  const subscription = subscribeToCodexEvents({ threadId: sessionId })
  // Replay the cached structured plan so a late subscriber sees the panel
  // populated without having to wait for the next update_plan call.
  const cached = subscription.snapshot
  if (cached?.plan && cached.plan.plan.length > 0) {
    enqueue('plan', { sessionId, plan: cached.plan.plan, explanation: cached.plan.explanation })
  }
  let consumeAborted = false
  const consume = (async () => {
    for await (const event of subscription.events) {
      if (consumeAborted) break
      if (event.type !== 'notification') continue
      const method = event.notification.method
      // Refetch on lifecycle events that mutate the persisted thread log.
      if (
        method === 'item/started'
        || method === 'item/completed'
        || method === 'turn/started'
        || method === 'turn/completed'
        || method === 'thread/closed'
        || method === 'thread/archived'
        || method === 'thread/name/updated'
        || method === 'thread/goal/updated'
      ) {
        scheduleRefetch()
        continue
      }
      if (method === 'turn/plan/updated') {
        const params = event.notification.params as TurnPlanUpdatedNotification
        // params.plan is Array<TurnPlanStep> with step:string, status enum;
        // still guard the field shape because the wire payload is untyped.
        const steps = params.plan
          .map((entry) => ({
            step: entry.step,
            status: entry.status,
          }))
          .filter((s) => s.step.length > 0)
        enqueue('plan', {
          sessionId,
          plan: steps,
          explanation: params.explanation,
        })
        continue
      }
      if (method === 'error') {
        // ErrorNotification carries a TurnError on `.error`, not a flat message.
        const params = event.notification.params as ErrorNotification
        enqueue('error', { error: params.error?.message ?? 'Codex error' })
        close()
        return
      }
    }
  })()

  const onAbort = () => {
    consumeAborted = true
    subscription.close()
    clearTimers()
    close()
  }
  if (signal.aborted) {
    onAbort()
    return
  }
  signal.addEventListener('abort', onAbort, { once: true })

  await refetch()
  scheduleFallback()
  scheduleHeartbeat()

  await consume.catch(() => {})
  if (!signal.aborted) {
    onAbort()
  }
}

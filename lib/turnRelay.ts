import type { AgentProvider } from './types'
import { byteBacklog, readerStalled } from './streamBacklog'

/**
 * Lets anyone watch a running turn as closely as the window that started it.
 *
 * A turn's frames went only to the request that sent the prompt. A page reloaded mid-reply, a second
 * tab or a phone had to wait for each message to be saved, and a dropped connection could not be
 * picked up again. The server now reads the turn itself, keeps its frames while it runs, and hands
 * whoever joins everything so far and then the rest.
 */
export type TurnTarget = { provider: AgentProvider; providerInstanceId?: string; sessionId: string }

/** Beyond this a turn can no longer be joined, and its watchers follow the saved transcript as before. */
export const TURN_RELAY_MAX_BYTES = 8 * 1024 * 1024

type Reader = { push(chunk: Uint8Array): void; end(error?: unknown): void }
type Relay = {
  turnRequestId: string
  startedAt: number
  message: string
  chunks: Uint8Array[]
  bytes: number
  joinable: boolean
  readers: Set<Reader>
  key: string
}

declare global {
  // Route handlers and development reloads each get their own copy of this module.
  // eslint-disable-next-line no-var
  var __brumbyTurnRelays: Map<string, Relay> | undefined
}
const turns = (globalThis.__brumbyTurnRelays ??= new Map<string, Relay>())

/** Only the web server has watchers to serve. The terminal app's own turns are not kept. */
export const turnRelayEnabled = () => process.env.NEXT_RUNTIME === 'nodejs'

const keyOf = (target: TurnTarget) => JSON.stringify([target.provider, target.providerInstanceId ?? target.provider, target.sessionId])
const encoder = new TextEncoder()
const frame = (event: string, data: unknown) => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
const SESSION_FRAME = 'event: session\n'

/** Reads `response` to its end whoever is listening. The returned one is the sender's view of it. */
export function relayTurn(response: Response, target: TurnTarget, turn: { turnRequestId: string; message: string; startedAt: number }): Response {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) return response
  const relay: Relay = { ...turn, chunks: [], bytes: 0, joinable: true, readers: new Set(), key: '' }
  const forget = () => {
    if (turns.get(relay.key) === relay) turns.delete(relay.key)
  }
  const listen = (sessionId: string) => {
    forget()
    relay.key = keyOf({ ...target, sessionId })
    turns.set(relay.key, relay)
  }
  listen(target.sessionId)
  const source = response.body.getReader()
  const sender = readerStream(relay, [])
  void (async () => {
    let failure: unknown
    try {
      while (true) {
        const { done, value } = await source.read()
        if (done) break
        add(relay, value)
        // A new or forked session gets its real id during its first turn.
        if (value.length < 4096 && value[0] === 101) {
          const text = new TextDecoder().decode(value)
          if (text.startsWith(SESSION_FRAME))
            try {
              const { sessionId } = JSON.parse(text.slice(text.indexOf('data: ') + 6)) as { sessionId?: unknown }
              if (typeof sessionId === 'string' && sessionId) listen(sessionId)
            } catch {
              /* not ours to judge */
            }
        }
      }
    } catch (error) {
      failure = error
    }
    forget()
    relay.joinable = false
    relay.chunks = []
    for (const reader of [...relay.readers]) reader.end(failure)
  })()
  return new Response(sender, { status: response.status, headers: response.headers })
}

function add(relay: Relay, chunk: Uint8Array): void {
  if (relay.joinable) {
    relay.chunks.push(chunk)
    relay.bytes += chunk.length
    if (relay.bytes > TURN_RELAY_MAX_BYTES) {
      relay.joinable = false
      relay.chunks = []
    }
  }
  for (const reader of relay.readers) reader.push(chunk)
}

/** What a person added to the turn while it ran. The provider's own frames do not repeat it. */
export function relaySteer(target: TurnTarget, text: string, messageUuid?: string): void {
  const relay = turns.get(keyOf(target))
  if (relay) add(relay, frame('turn-steer', { text, messageUuid }))
}

function readerStream(relay: Relay, first: Uint8Array[]): ReadableStream<Uint8Array> {
  let reader: Reader
  return new ReadableStream(
    {
      start(controller) {
        for (const chunk of first) controller.enqueue(chunk)
        reader = {
          push: (chunk) => {
            if (readerStalled(controller)) reader.end(new Error('The reader stopped reading'))
            else controller.enqueue(chunk)
          },
          end: (error) => {
            relay.readers.delete(reader)
            if (error) controller.error(error)
            else controller.close()
          },
        }
        relay.readers.add(reader)
      },
      cancel() {
        relay.readers.delete(reader)
      },
    },
    byteBacklog(),
  )
}

/** The running turn from its start: `turn-joined`, every frame so far, `turn-live`, then the rest as it comes. */
export function joinTurn(target: TurnTarget): Response | null {
  const relay = turns.get(keyOf(target))
  if (!relay?.joinable) return null
  const { turnRequestId, startedAt, message } = relay
  const replay = Buffer.concat(relay.chunks)
  return new Response(
    readerStream(relay, [frame('turn-joined', { turnRequestId, startedAt, message }), ...(replay.length ? [replay] : []), frame('turn-live', {})]),
    {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
    },
  )
}

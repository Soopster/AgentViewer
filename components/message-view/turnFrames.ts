import { createSseFrameReader } from '@/lib/composerStream'
import { STREAM_STALL_MS } from './constants'

type Frame = ReturnType<ReturnType<typeof createSseFrameReader>['push']>[number]
export type JoinedTurn = { turnRequestId: string; startedAt: number; message: string }
/** `replay` holds a joined turn's frames from its start: whatever was shown of it before is superseded. */
export type TurnFrames = { frames: Frame[]; replay?: JoinedTurn }

const REJOIN_DELAYS_MS = [0, 1000, 2000, 4000, 8000]

export function fetchRunningTurn(session: { sessionId: string; provider?: string; providerInstanceId?: string }, signal: AbortSignal): Promise<Response> {
  const query = new URLSearchParams({
    provider: session.provider ?? 'claude',
    ...(session.providerInstanceId ? { providerInstanceId: session.providerInstanceId } : {}),
  })
  return fetch(`/api/sessions/${encodeURIComponent(session.sessionId)}/turn?${query}`, { signal, cache: 'no-store' })
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done)
  })
}

/**
 * A turn's frames until it ends. The turn runs on the server whether or not this connection lives, so
 * one that breaks or goes silent is picked up again. Returns false when the turn could not be found
 * again, and throws when the server could not be reached or the caller aborted.
 */
export async function* readTurnFrames(
  first: Response,
  options: { expectsHeartbeat: boolean; signal: AbortSignal; rejoin: () => Promise<Response> },
): AsyncGenerator<TurnFrames, boolean> {
  const { signal, rejoin } = options
  let response = first
  // A server that sends heartbeats is never quiet for long, so once one has been heard, silence means
  // a dead connection, not a slow turn. An older one sends them for Claude alone.
  let stallGuard = options.expectsHeartbeat
  while (true) {
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    const sse = createSseFrameReader()
    let replay: JoinedTurn | undefined
    let replayed: Frame[] = []
    let failure: unknown
    try {
      while (true) {
        const { done, value } = await readWithin(reader, stallGuard ? STREAM_STALL_MS : undefined)
        // The end of the stream can hold a last frame without its closing blank line.
        let frames = done ? sse.end(decoder.decode()) : sse.push(decoder.decode(value, { stream: true }))
        if (frames.some((frame) => frame.event === 'heartbeat')) {
          stallGuard = true
          frames = frames.filter((frame) => frame.event !== 'heartbeat')
        }
        const joined = frames.findIndex((frame) => frame.event === 'turn-joined')
        if (joined >= 0) {
          replay = JSON.parse(frames[joined]!.data) as JoinedTurn
          frames = frames.slice(joined + 1)
        }
        // What came before is shown at once, not replayed on screen.
        if (replay) {
          const live = frames.findIndex((frame) => frame.event === 'turn-live')
          if (live < 0 && !done) {
            replayed.push(...frames)
            continue
          }
          yield { replay, frames: [...replayed, ...(live < 0 ? frames : frames.slice(0, live))] }
          replay = undefined
          replayed = []
          frames = live < 0 ? [] : frames.slice(live + 1)
        }
        if (frames.length) yield { frames }
        if (done) return true
      }
    } catch (error) {
      failure = error
    } finally {
      // Also when the caller stops reading.
      void reader.cancel().catch(() => {})
    }
    let next: Response | undefined
    for (const delay of REJOIN_DELAYS_MS) {
      if (delay) await pause(delay, signal)
      if (signal.aborted) throw failure
      const answer = await rejoin().catch(() => null)
      if (answer?.ok && answer.body) {
        next = answer
        break
      }
      // It answered, and has no such turn: over, or started by something that cannot be joined.
      if (answer?.status === 404) return false
    }
    if (!next) throw failure
    response = next
  }
}

async function readWithin(reader: ReadableStreamDefaultReader<Uint8Array>, ms: number | undefined) {
  const read = reader.read()
  if (ms === undefined) return read
  read.catch(() => {}) // abandoned on a stall
  let timer: ReturnType<typeof setTimeout> | undefined
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The live reply went silent')), ms)
  })
  try {
    return await Promise.race([read, stalled])
  } finally {
    clearTimeout(timer)
  }
}

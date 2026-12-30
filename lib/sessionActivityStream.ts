import { getPiActivitySnapshot, subscribeToPiActivity } from './piActivity'
import { readViewRuntimeActivity } from './sessionActivity'
import { onRunningSessionsChanged } from './sessionRuntime'

type Frame = { runtime: Uint8Array; pi: Uint8Array; piRevision: number }
const encoder = new TextEncoder()
const subscribers = new Set<(frame: Frame) => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let unsubscribePi: (() => void) | undefined
let unsubscribeRunning: (() => void) | undefined
let lastPi: Pick<Frame, 'pi' | 'piRevision'> | undefined

function encode(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

function sample() {
  const runtime = readViewRuntimeActivity()
  const pi = getPiActivitySnapshot()
  if (lastPi?.piRevision !== pi.revision) lastPi = { pi: encode('activity', pi), piRevision: pi.revision }
  return {
    active: runtime.running.length > 0 || Boolean(runtime.subagents?.length),
    frame: { runtime: encode('runtime', runtime), ...lastPi },
  }
}

function broadcast() {
  let active = false
  try {
    const snapshot = sample()
    active = snapshot.active
    for (const subscriber of subscribers) subscriber(snapshot.frame)
  } catch {
    /* A provider payload can fail to serialize. Retry on the next sample. */
  }
  if (!subscribers.size) return
  clearTimeout(timer)
  // The in-process registry includes approvals from SDKs without change notifications.
  timer = setTimeout(broadcast, active ? 2500 : 5000)
  timer.unref?.()
}

/** A turn starting or ending is news at once, and one that is only being replaced is one piece of news. */
function broadcastSoon() {
  clearTimeout(timer)
  timer = setTimeout(broadcast, 50)
}

export function sessionActivityStream(signal: AbortSignal): Response {
  let close = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let stalledAt: number | undefined
      let piRevision: number | undefined
      let closed = false
      const send = (frame: Frame) => {
        if (closed) return
        if ((controller.desiredSize ?? 0) <= 0) {
          stalledAt ??= Date.now()
          if (Date.now() - stalledAt >= 30_000) close()
          return
        }
        stalledAt = undefined
        // Enqueue both initial frames together to keep the queue bounded by one sample.
        if (piRevision === frame.piRevision) {
          controller.enqueue(frame.runtime)
        } else {
          const data = new Uint8Array(frame.runtime.length + frame.pi.length)
          data.set(frame.runtime)
          data.set(frame.pi, frame.runtime.length)
          controller.enqueue(data)
          piRevision = frame.piRevision
        }
      }
      close = () => {
        if (closed) return
        closed = true
        signal.removeEventListener('abort', close)
        subscribers.delete(send)
        if (!subscribers.size) {
          clearTimeout(timer)
          unsubscribePi?.()
          unsubscribePi = undefined
          unsubscribeRunning?.()
          unsubscribeRunning = undefined
          lastPi = undefined
        }
        try {
          controller.close()
        } catch {
          /* already cancelled */
        }
      }
      if (signal.aborted) {
        close()
        return
      }
      signal.addEventListener('abort', close, { once: true })
      subscribers.add(send)
      if (subscribers.size === 1) {
        unsubscribePi = subscribeToPiActivity(broadcast)
        unsubscribeRunning = onRunningSessionsChanged(broadcastSoon)
        broadcast()
      } else {
        try {
          send(sample().frame)
        } catch {
          /* wait for the next shared sample */
        }
      }
    },
    cancel() {
      close()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

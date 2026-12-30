import type { PiActivitySnapshot } from '../piActivity'
import type { readViewRuntimeActivity } from '../sessionActivity'
import { sharedJson, startPoll } from './poll'

type RuntimeActivity = ReturnType<typeof readViewRuntimeActivity>
const runtimeListeners = new Set<(value: RuntimeActivity) => void>()
const piListeners = new Set<(value: PiActivitySnapshot) => void>()
let runtime: RuntimeActivity | undefined
let pi: PiActivitySnapshot | undefined
let stop: (() => void) | undefined

function publishRuntime(body: unknown): boolean {
  const value = body as RuntimeActivity | null
  if (!Array.isArray(value?.running)) throw new Error('Could not read running sessions')
  runtime = value
  for (const listener of runtimeListeners) listener(value)
  return value.running.length > 0
}

function publishPi(body: unknown): void {
  if (!body || typeof (body as PiActivitySnapshot).revision !== 'number') return
  pi = body as PiActivitySnapshot
  for (const listener of piListeners) listener(pi)
}

function connectActivity(): () => void {
  let stopped = false
  let source: EventSource | undefined
  let legacyPi: EventSource | undefined
  let stopPoll: (() => void) | undefined
  let opening: ReturnType<typeof setTimeout> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 2000

  function stopFallback() {
    stopPoll?.()
    stopPoll = undefined
    legacyPi?.close()
    legacyPi = undefined
  }

  function fallback() {
    if (!stopPoll) {
      let live = true
      const cancel = startPoll(
        async () => {
          if (!runtimeListeners.size) return false
          const response = await sharedJson('/api/sessions/running')
          if (live && response.ok) return publishRuntime(response.body)
        },
        2500,
        { maxMs: 5000, hiddenMs: 10_000 },
      )
      stopPoll = () => {
        live = false
        cancel()
      }
    }
    if (piListeners.size && !legacyPi && typeof EventSource !== 'undefined') {
      const current = new EventSource('/api/pi/activity')
      legacyPi = current
      current.addEventListener(
        'activity',
        receivePi(current, () => legacyPi),
      )
    }
  }

  function receivePi(current: EventSource, owner: () => EventSource | undefined) {
    return (event: Event) => {
      if (current !== owner()) return
      try {
        publishPi(JSON.parse((event as MessageEvent<string>).data))
      } catch {
        /* malformed frame */
      }
    }
  }

  function connect() {
    if (typeof EventSource === 'undefined') {
      fallback()
      return
    }
    const current = new EventSource('/api/sessions/running?stream=1')
    source = current
    const fail = () => {
      if (stopped || source !== current) return
      clearTimeout(opening)
      source = undefined
      current.close()
      fallback()
      retry = setTimeout(connect, retryDelay)
      retryDelay = Math.min(30_000, retryDelay * 2)
    }
    // A server/proxy may open the socket before delivering a usable frame.
    opening = setTimeout(fail, 5000)
    current.onerror = fail
    current.addEventListener('runtime', (event) => {
      if (source !== current) return
      try {
        publishRuntime(JSON.parse((event as MessageEvent<string>).data))
        clearTimeout(opening)
        retryDelay = 2000
        stopFallback()
        // An open socket with no frames also needs to recover.
        opening = setTimeout(fail, 20_000)
      } catch {
        /* keep the fallback until a valid frame arrives */
      }
    })
    current.addEventListener(
      'activity',
      receivePi(current, () => source),
    )
  }

  connect()
  return () => {
    stopped = true
    clearTimeout(opening)
    clearTimeout(retry)
    source?.close()
    source = undefined
    stopFallback()
  }
}

function releaseIfUnused(): void {
  // StrictMode can remount consumers within the same commit.
  queueMicrotask(() => {
    if (runtimeListeners.size || piListeners.size) return
    stop?.()
    stop = undefined
    runtime = undefined
    pi = undefined
  })
}

/** The last answer, up to a few seconds old. Good for showing a turn, not for deciding that none runs. */
export const knownSessionsRunning = () => runtime

/** Sidebar, Spaces, plugin observers and transcript reattach share one stream. */
export function subscribeSessionsRunning(listener: (value: RuntimeActivity) => void, replay = true): () => void {
  runtimeListeners.add(listener)
  if (replay && runtime) listener(runtime)
  stop ??= connectActivity()
  return () => {
    runtimeListeners.delete(listener)
    releaseIfUnused()
  }
}

export function subscribeWebPiActivity(listener: (value: PiActivitySnapshot) => void): () => void {
  piListeners.add(listener)
  if (pi) listener(pi)
  stop ??= connectActivity()
  return () => {
    piListeners.delete(listener)
    releaseIfUnused()
  }
}

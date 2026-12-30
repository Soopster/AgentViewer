import { ApiError, type Client } from './client'
import type { SseFrame } from './sse'

export type Connection = 'connecting' | 'live' | 'offline' | 'refused'

const RETRY_MS = [1000, 2000, 4000, 8000, 15_000]

/**
 * Keeps an event stream open until stopped. The phone suspends the app and drops connections without
 * saying so: a stream quiet for longer than `stallMs` is taken as dead and opened again, which also
 * covers coming back to the app.
 */
export function keepStream(options: {
  client: Client
  /** Asked again on every connection, so a caller can resume from where it is. */
  path: () => string | Promise<string>
  stallMs: number
  onFrame: (frame: SseFrame) => void
  onConnection: (state: Connection, error?: string) => void
}): () => void {
  let stopped = false
  let failures = 0
  let current: AbortController | undefined
  let wake: (() => void) | undefined

  const run = async () => {
    while (!stopped) {
      const abort = new AbortController()
      current = abort
      let heard = Date.now()
      const watchdog = setInterval(() => {
        if (Date.now() - heard > options.stallMs) abort.abort()
      }, 2000)
      let message = 'The connection closed.'
      try {
        const path = await options.path()
        if (stopped) return
        heard = Date.now()
        await options.client.stream(path, { signal: abort.signal }, (frame) => {
          if (stopped || abort.signal.aborted) return
          heard = Date.now()
          failures = 0
          options.onConnection('live')
          options.onFrame(frame)
        })
      } catch (error) {
        if (stopped) return
        // Asking again cannot make a refused phone welcome.
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          options.onConnection('refused', error.message)
          return
        }
        message = error instanceof Error ? error.message : String(error)
      } finally {
        clearInterval(watchdog)
      }
      if (stopped) return
      // One dropped connection is normal on a phone, so it is not reported until the retry fails too.
      if (failures > 0) options.onConnection('offline', message)
      const delay = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]!
      failures += 1
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay)
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    }
  }
  options.onConnection('connecting')
  void run()
  return () => {
    stopped = true
    current?.abort()
    wake?.()
  }
}

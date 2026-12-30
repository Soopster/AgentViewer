// The servers this app starts to talk to a provider: how long they live.
import { spawn, type ChildProcess } from 'node:child_process'

// The guard waits on the pipe from the owner, which the system closes when the owner is gone.
// (A background job of a shell reads /dev/null, so it is handed the pipe as 3.)
const GUARD = `exec 3<&0 </dev/null
"$@" 3<&- & server=$!
{ read -r _ <&3; kill $server; } 2>/dev/null & guard=$!
exec 3<&-
trap 'kill $server' TERM INT HUP
wait $server; code=$?
kill $guard 2>/dev/null
exit $code`

/**
 * Starts a server that ends when whatever started it does. An `exit` handler is not enough: it does
 * not run when the app is killed, nor for a Worker that is terminated, and either left a server of
 * ~100MB running for days. A POSIX child is its own group, so stop it with `killProcessTree`.
 */
export function spawnOwnedServer(command: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  if (process.platform === 'win32') return spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  return spawn('/bin/sh', ['-c', GUARD, 'brumby-server', command, ...args], {
    env,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

/** How long a server that was only read from is kept after its last answer. */
export const PROVIDER_SERVER_IDLE_MS = 3 * 60_000

/**
 * Calls `stop` when nothing has been asked of a server for `idleMs`. One that has been given work is
 * kept: it may be running an agent nobody is watching.
 */
export function createServerIdle(stop: () => void, idleMs = PROVIDER_SERVER_IDLE_MS) {
  let open = 0
  let kept = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    cancel,
    /** Marks one request as under way; call what it returns once it is answered. */
    begin(work: boolean): () => void {
      cancel()
      open++
      if (work) kept = true
      let done = false
      return () => {
        if (done) return
        done = true
        if (--open || kept) return
        timer = setTimeout(stop, idleMs)
        timer.unref?.()
      }
    },
  }
}

/** `fetch` that tells `idle` what is under way. An event stream is under way until it closes. */
export function watchedFetch(idle: ReturnType<typeof createServerIdle>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const end = idle.begin(method !== 'GET' && method !== 'HEAD')
    try {
      const response = await fetch(input, init)
      if (!response.body || !(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
        end()
        return response
      }
      const reader = response.body.getReader()
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read()
            if (done) {
              end()
              controller.close()
            } else controller.enqueue(value)
          } catch (error) {
            end()
            controller.error(error)
          }
        },
        cancel(reason) {
          end()
          return reader.cancel(reason)
        },
      })
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
    } catch (error) {
      end()
      throw error
    }
  }) as typeof fetch
}

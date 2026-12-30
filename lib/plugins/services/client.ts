// The app's side: `pluginService('lineCost').readLineCostReport(cwd)` runs in a worker (host.ts).
import { createIdleStop } from '../../idleWorker'
import type { ServiceReply, ServiceRequest } from './host'
import type { PluginServices } from './table'

type Name = keyof PluginServices
type Job = { request: Extract<ServiceRequest, { service: Name }>; finish: (reply: ServiceReply) => void; cancelled: boolean }
type Remote<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => unknown ? K : never]: T[K] extends (...args: infer A) => infer R
    ? (...args: [...A, signal?: AbortSignal]) => Promise<Awaited<R>>
    : never
}

/** What a service remembers between two reads goes with its worker. */
const IDLE_MS = 15_000

/** The part of a worker this uses. `TuiWorker` is one, and web.ts makes one of a Node process. */
export type ServiceWorker = {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: unknown): void
  terminate(): void
  ref(): void
  unref(): void
}

export function createPluginServices(start: () => ServiceWorker, idleMs = IDLE_MS) {
  let worker: ServiceWorker | undefined
  let counter = 0
  const active = new Map<string, Job>()
  const queues = new Map<string, Job[]>()

  const stop = () => {
    worker?.terminate()
    worker = undefined
  }
  const idleStop = createIdleStop(stop, idleMs)

  function fail(message: string) {
    stop()
    for (const [name, job] of [...active]) {
      active.delete(name)
      job.finish({ id: job.request.id, error: { name: 'Error', message } })
    }
    for (const name of [...queues.keys()]) dispatch(name)
  }

  function ensureWorker(): ServiceWorker {
    if (worker) return worker
    const current = start()
    worker = current
    current.onmessage = ({ data }: MessageEvent<ServiceReply>) => {
      if (current !== worker) return
      const [name, job] = [...active].find(([, each]) => each.request.id === data.id) ?? []
      if (!name || !job) return
      active.delete(name)
      job.finish(data)
      dispatch(name)
    }
    current.onerror = (event) => {
      if (current === worker) {
        event.preventDefault()
        fail(event.message)
      }
    }
    return current
  }

  // A call that can be cancelled waits for the one before it to the same method, and is dropped if nobody wants it by
  // then: sessions scrolled past while a repository was being read. Any other runs at once, however long another takes.
  function dispatch(name: string) {
    const queue = queues.get(name)
    while (queue?.length && !active.has(name)) {
      const job = queue.shift()!
      if (job.cancelled) continue
      idleStop.busy()
      active.set(name, job)
      try {
        const current = ensureWorker()
        current.ref()
        current.postMessage(job.request)
      } catch (error) {
        fail(String(error))
      }
    }
    if (!queue?.length) queues.delete(name)
    if (!active.size) {
      idleStop.idle()
      worker?.unref()
    }
  }

  function call(service: Name, method: string, args: unknown[]): Promise<unknown> {
    const signal = args.find((arg): arg is AbortSignal => arg instanceof AbortSignal)
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason)
        return
      }
      const id = ++counter,
        name = signal ? `${service}.${method}` : `${id}`
      const abort = () => {
        job.cancelled = true
        if (active.get(name) === job) worker?.postMessage({ id, abort: true } satisfies ServiceRequest)
        reject(signal?.reason)
      }
      const job: Job = {
        request: { id, service, method, args: args.map((arg) => (arg instanceof AbortSignal ? { $abortSignal: true } : arg)) },
        cancelled: false,
        finish(reply) {
          signal?.removeEventListener('abort', abort)
          if (job.cancelled) return
          if ('error' in reply)
            reject(
              Object.assign(new Error(reply.error.message), { name: reply.error.name, ...(reply.error.code === undefined ? {} : { code: reply.error.code }) }),
            )
          else resolve(reply.value)
        },
      }
      signal?.addEventListener('abort', abort, { once: true })
      const queue = queues.get(name) ?? []
      queues.set(name, queue)
      queue.push(job)
      dispatch(name)
    })
  }

  /** A plugin's service, run out of the app. Arguments and answers are copied, so neither may hold a function other than an AbortSignal. */
  return function pluginService<K extends Name>(name: K): Remote<PluginServices[K]> {
    return new Proxy(
      {},
      {
        // Not a promise, though it is often returned from an async function.
        get: (_, method) => (method === 'then' || typeof method !== 'string' ? undefined : (...args: unknown[]) => call(name, method, args)),
      },
    ) as Remote<PluginServices[K]>
  }
}

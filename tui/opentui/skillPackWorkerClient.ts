import { tuiWorkerUrl } from './workerUrl'
import type { PackReply, PackRequest, Readers } from './skillPackWorker'

type Job = {
  request: PackRequest
  finish: (result: PackReply) => void
  cancelled: boolean
}
let worker: Worker | undefined
let active: Job | undefined
let idle: ReturnType<typeof setTimeout> | undefined
const queue: Job[] = []

function stop() {
  worker?.terminate()
  worker = undefined
}

// Only one scan crosses into the worker at a time. Sessions scrolled past
// while it was busy lose their queued reads before touching the filesystem.
function dispatch() {
  if (active) return
  clearTimeout(idle)
  while (queue.length) {
    const job = queue.shift()!
    if (job.cancelled) continue
    try {
      if (!worker) {
        const current = new Worker(tuiWorkerUrl('tui/opentui/skillPackWorker'), { type: 'module' })
        worker = current
        current.onmessage = ({ data }: MessageEvent<PackReply>) => {
          if (current !== worker) return
          active?.finish(data)
          active = undefined
          dispatch()
        }
        current.onerror = event => {
          if (current !== worker) return
          event.preventDefault()
          stop()
          active?.finish({ error: event.message })
          active = undefined
          dispatch()
        }
      }
      ;(worker as unknown as { ref(): void }).ref()
      active = job
      worker.postMessage(job.request)
      return
    } catch (error) {
      active = undefined
      stop()
      job.finish({ error: String(error) })
    }
  }
  if (worker) {
    idle = setTimeout(stop, 30_000)
    idle.unref?.()
    ;(worker as unknown as { unref(): void }).unref()
  }
}

export async function readPack<K extends keyof Readers>(
  kind: K, args: Parameters<Readers[K]>, signal?: AbortSignal,
): Promise<Awaited<ReturnType<Readers[K]>>> {
  signal?.throwIfAborted()
  return new Promise<Awaited<ReturnType<Readers[K]>>>((resolve, reject) => {
    const abort = () => {
      job.cancelled = true
      reject(signal?.reason)
    }
    const job: Job = {
      request: { kind, args } as PackRequest,
      cancelled: false,
      finish(result) {
        signal?.removeEventListener('abort', abort)
        if (job.cancelled) return
        if ('error' in result) reject(new Error(result.error))
        else resolve(result.value as Awaited<ReturnType<Readers[K]>>)
      },
    }
    signal?.addEventListener('abort', abort, { once: true })
    queue.push(job)
    dispatch()
  })
}

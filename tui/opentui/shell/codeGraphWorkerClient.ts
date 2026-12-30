import type { CodeGraphSyncSummary } from '../../../lib/plugins/codeGraph'
import { startWorker } from '../workerProcess'

type Response = { id: number; ok: true; parsed: number; removed: number; durationMs: number } | { id: number; ok: false; error: string }
let counter = 0

/** One sync in its own isolate. The worker is terminated when it answers: its parse memory goes back to the system. */
export function syncCodeGraphInWorker(cwd: string, force: boolean, signal?: AbortSignal): Promise<CodeGraphSyncSummary> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const id = ++counter
    const worker = startWorker('lib/codeGraph/indexWorker')
    const finish = () => {
      signal?.removeEventListener('abort', onAbort)
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
    }
    const onAbort = () => {
      finish()
      reject(new DOMException('Code graph sync cancelled', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (event: MessageEvent<Response>) => {
      if (event.data.id !== id) return
      finish()
      if (event.data.ok) resolve({ parsed: event.data.parsed, removed: event.data.removed, durationMs: event.data.durationMs })
      else reject(new Error(event.data.error))
    }
    worker.onerror = (event) => {
      finish()
      reject(new Error(typeof event === 'object' && event && 'message' in event ? String((event as { message?: unknown }).message) : 'code graph worker error'))
    }
    worker.postMessage({ id, cwd, force })
  })
}

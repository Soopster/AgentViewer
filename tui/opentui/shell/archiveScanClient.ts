// One scan worker at a time, terminated when it finishes so its memory returns.
import type { ArchiveScanStatus } from '../../../lib/archive/types'
import { tuiWorkerUrl } from '../workerUrl'

let worker: Worker | null = null
let progress: ArchiveScanStatus | null = null

export function requestArchiveScan(full: boolean): void {
  if (worker) return
  const next = new Worker(tuiWorkerUrl('lib/archive/scanWorker'), { type: 'module' })
  worker = next
  progress = { running: true, done: 0, total: 0, finishedAt: null, errors: 0 }
  const finish = (status: ArchiveScanStatus) => { progress = status; worker = null; next.terminate() }
  next.onmessage = (event: MessageEvent<ArchiveScanStatus>) => {
    if (event.data.running) progress = event.data
    else finish(event.data)
  }
  next.onerror = () => finish({ running: false, done: 0, total: 0, finishedAt: Date.now(), errors: 1 })
  next.postMessage({ full })
}

/** The worker's progress over what this thread knows. */
export function archiveScanStatus(local: ArchiveScanStatus): ArchiveScanStatus {
  if (!progress) return local
  return { ...progress, finishedAt: progress.finishedAt ?? local.finishedAt }
}

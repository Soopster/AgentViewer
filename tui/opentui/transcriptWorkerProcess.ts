// The transcript worker, started before the app is loaded.
//
// The worker and the app both take ~100ms to load, on different threads. Started by the first
// read, the worker began only once the app had loaded and mounted, and the session list waited
// for the one after the other.
import { tuiWorkerUrl } from './workerUrl'

let early: Worker | undefined

function create(): Worker {
  const worker = new Worker(tuiWorkerUrl('tui/opentui/threadingWorker'), { type: 'module' })
  // The renderer keeps the TUI alive; the worker on its own must not, or a
  // process that is done (a smoke, a harness) waits on it forever.
  ;(worker as unknown as { unref(): void }).unref()
  return worker
}

export function startTranscriptWorkerEarly(): void { early ??= create() }

/** The worker started early, once; after that a new one. */
export function takeTranscriptWorker(): Worker {
  const worker = early ?? create()
  early = undefined
  return worker
}

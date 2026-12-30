// The transcript worker, started before the app is loaded.
//
// The worker and the app both take ~100ms to load, on different threads. Started by the first
// read, the worker began only once the app had loaded and mounted, and the session list waited
// for the one after the other.
//
// In a bundle it is a process of its own: this program again (main.tsx).
import { killProcessTree } from '../../lib/processTree.mjs'
import { openPartsFile } from './deliveryFile'
import { tuiWorkerUrl } from './workerUrl'

export const TRANSCRIPT_PROCESS = 'BRUMBY_TUI_TRANSCRIPT_PROCESS'

type Child = { send(value: unknown): void; kill(signal?: string): void; unref(): void; pid: number }
const runtime = globalThis as unknown as { Bun: { main: string; spawn(command: string[], options: object): Child } }
/** This is that process. */
export const IS_TRANSCRIPT_PROCESS = process.env[TRANSCRIPT_PROCESS] === '1'
/** The transcript worker is a process: its memory is not this one's. */
export const TRANSCRIPT_WORKER_IS_PROCESS = /\$bunfs|~BUN/.test(runtime.Bun?.main ?? '') && process.env.BRUMBY_TUI_TRANSCRIPT_WORKER !== 'thread'

export type TranscriptWorker = {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: unknown): void
  terminate(): void
}

function createProcess(): TranscriptWorker {
  let ended = false
  const child = runtime.Bun.spawn([String(Reflect.get(process, 'execPath'))], {
    env: { ...process.env, [TRANSCRIPT_PROCESS]: '1' },
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    serialization: 'advanced',
    ipc: (data: unknown) => {
      worker.onmessage?.({ data: openPartsFile(data) } as MessageEvent)
    },
    onExit: () => {
      if (!ended) {
        ended = true
        worker.onerror?.({ message: 'The transcript process ended' } as ErrorEvent)
      }
    },
  })
  child.unref()
  const worker: TranscriptWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => child.send(message),
    terminate() {
      if (!ended) {
        ended = true
        killProcessTree(child, 'SIGTERM')
      }
    },
  }
  return worker
}

function create(): TranscriptWorker {
  if (TRANSCRIPT_WORKER_IS_PROCESS) return createProcess()
  const worker = new Worker(tuiWorkerUrl('tui/opentui/threadingWorker'), { type: 'module' })
  // The renderer keeps the TUI alive; the worker on its own must not, or a
  // process that is done (a smoke, a harness) waits on it forever.
  ;(worker as unknown as { unref(): void }).unref()
  return worker
}

let early: TranscriptWorker | undefined
export function startTranscriptWorkerEarly(): void {
  early ??= create()
}

/** The worker started early, once; after that a new one. */
export function takeTranscriptWorker(): TranscriptWorker {
  const worker = early ?? create()
  early = undefined
  return worker
}

/** In that process: gives threadingWorker.ts the `self` a worker thread has. */
export async function runTranscriptProcess(): Promise<void> {
  // Not for the programs it runs.
  delete process.env[TRANSCRIPT_PROCESS]
  const scope = globalThis as unknown as { onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: unknown): void }
  scope.postMessage = (message) => {
    process.send!(message)
  }
  const early: unknown[] = []
  let loaded = false
  process.on('message', (data) => {
    if (loaded) scope.onmessage?.({ data })
    else early.push(data)
  })
  process.on('disconnect', () => process.exit(0))
  await import('./threadingWorker')
  loaded = true
  for (const data of early) scope.onmessage?.({ data })
}

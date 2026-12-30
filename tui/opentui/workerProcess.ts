// Every worker but the transcript's, plugins' included, is started here (docs/notes/tui-memory.md, "The worker process").
//
// A worker thread is a JavaScript engine with its own heap, and all of it counts as the app's: one for
// a skill pack and one for the activity island were 4-5MB of a 50MB ceiling. In a compiled program they run in one
// other process instead, this program again (main.tsx). From source they are threads.
import { killProcessTree } from '../../lib/processTree.mjs'
import { tuiWorkerUrl } from './workerUrl'

export const WORKER_PROCESS = 'BRUMBY_TUI_WORKER_PROCESS'
/** Its workers each waited out a pause of their own first (lib/idleWorker.ts). The process holds ~20MB with none in it. */
const IDLE_MS = 2_000

/** The part of `Worker` that a client uses. */
export type TuiWorker = {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: unknown): void
  terminate(): void
  ref(): void
  unref(): void
}
type ToProcess = { id: number; start: string } | { id: number; data: unknown } | { id: number; end: true }
type FromProcess = { id: number; data: unknown } | { id: number; error: string }
type Child = { pid: number; send(value: ToProcess): void; kill(signal?: string): void; ref(): void; unref(): void }
const runtime = globalThis as unknown as { Bun?: { main: string; spawn(command: string[], options: object): Child } }

const compiled = /\$bunfs|~BUN/.test(runtime.Bun?.main ?? '')
/** A helper is out of the app already: what it starts are its own threads. */
const isHelper = [WORKER_PROCESS, 'BRUMBY_TUI_TRANSCRIPT_PROCESS', 'BRUMBY_TUI_BULK_READ_HELPER'].some((name) => process.env[name] === '1')
export const WORKERS_ARE_PROCESS = compiled && !isHelper && process.env.BRUMBY_TUI_WORKERS !== 'thread'

const errorEvent = (message: string) => Object.assign(new Event('error', { cancelable: true }), { message }) as ErrorEvent

let child: Child | undefined
let idle: ReturnType<typeof setTimeout> | undefined
let counter = 0
const workers = new Map<number, { worker: TuiWorker; held: boolean }>()

/** The app stays alive for the process only while a worker asks it to. */
function hold() {
  if (!child) return
  if ([...workers.values()].some((each) => each.held)) child.ref()
  else child.unref()
}

function spawnProcess(): Child {
  const current = runtime.Bun!.spawn([String(Reflect.get(process, 'execPath'))], {
    env: { ...process.env, [WORKER_PROCESS]: '1' },
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    serialization: 'advanced',
    ipc: (message: FromProcess) => {
      if (current !== child) return
      const worker = workers.get(message.id)?.worker
      if ('error' in message) worker?.onerror?.(errorEvent(message.error))
      else worker?.onmessage?.({ data: message.data } as MessageEvent)
    },
    onExit: () => {
      if (current !== child) return
      child = undefined
      const lost = [...workers.values()]
      workers.clear()
      for (const { worker } of lost) worker.onerror?.(errorEvent('The worker process ended'))
    },
  })
  return current
}

function startInProcess(path: string): TuiWorker {
  clearTimeout(idle)
  child ??= spawnProcess()
  const id = ++counter
  const own = child
  const hasProcess = () => workers.has(id) && own === child
  const worker: TuiWorker = {
    onmessage: null,
    onerror: null,
    postMessage(data) {
      if (hasProcess()) own.send({ id, data })
    },
    terminate() {
      if (!hasProcess()) return
      workers.delete(id)
      own.send({ id, end: true })
      hold()
      if (workers.size) return
      idle = setTimeout(() => {
        child = undefined
        killProcessTree(own, 'SIGTERM')
      }, IDLE_MS)
      idle.unref?.()
    },
    ref() {
      const entry = workers.get(id)
      if (entry) {
        entry.held = true
        hold()
      }
    },
    unref() {
      const entry = workers.get(id)
      if (entry) {
        entry.held = false
        hold()
      }
    },
  }
  workers.set(id, { worker, held: true })
  hold()
  own.send({ id, start: path })
  return worker
}

/** Starts the worker at this path from the repository root, without an extension. The builds find workers by this call. */
export function startWorker(path: string): TuiWorker {
  return WORKERS_ARE_PROCESS ? startInProcess(path) : (new Worker(tuiWorkerUrl(path), { type: 'module' }) as unknown as TuiWorker)
}

/** In that process: a thread for each worker the app has. */
export function runWorkerProcess(): void {
  // Not for the programs a worker runs.
  delete process.env[WORKER_PROCESS]
  const threads = new Map<number, Worker>()
  const send = (message: FromProcess) => {
    process.send!(message)
  }
  process.on('message', (message: ToProcess) => {
    const { id } = message
    if ('start' in message) {
      try {
        const thread = new Worker(tuiWorkerUrl(message.start), { type: 'module' })
        threads.set(id, thread)
        thread.onmessage = ({ data }) => send({ id, data })
        thread.onerror = (event) => {
          event.preventDefault()
          send({ id, error: event.message })
        }
      } catch (error) {
        send({ id, error: String(error) })
      }
    } else if ('end' in message) {
      threads.get(id)?.terminate()
      threads.delete(id)
    } else threads.get(id)?.postMessage(message.data)
  })
  process.on('disconnect', () => process.exit(0))
}

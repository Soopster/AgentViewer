// What scripts/buildTuiBundle.ts asks of a build before anything is launched from it: that the
// renderer's native library loads, and that each worker does. It draws nothing.
import { tuiWorkerUrl } from './workerUrl'

const WORKER_MS = 20_000

export async function selfTest(workers: string[]): Promise<void> {
  const { resolveRenderLib } = await import('@opentui/core')
  resolveRenderLib()
  await import('./App')
  await Promise.all(
    workers.map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(tuiWorkerUrl(name), { type: 'module' })
          const late = setTimeout(() => reject(new Error(`${name} never started`)), WORKER_MS)
          worker.onerror = (event) => reject(new Error(`${name}: ${event.message}`))
          // A module that throws while loading reports it just after opening.
          worker.addEventListener('open', () =>
            setTimeout(() => {
              clearTimeout(late)
              worker.terminate()
              resolve()
            }, 300),
          )
        }),
    ),
  )
  // What the app starts its scripts with.
  console.log(process.execPath)
}

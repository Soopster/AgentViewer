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
  // The parsers are files beside the desktop app's program. Without them code is plain, and nothing says so.
  if (process.env.BRUMBY_TUI_SELF_TEST_COLOURS === '1') {
    const { getTreeSitterClient } = await import('@opentui/core')
    const { registerExtraTreeSitterParsers } = await import('./treeSitterParsers')
    registerExtraTreeSitterParsers()
    for (const [code, language] of [
      ['select id from users where id = 1', 'sql'],
      ['fun main() { val a = 1 }', 'kotlin'],
    ] as const) {
      const { highlights, error } = await getTreeSitterClient().highlightOnce(code, language)
      if (!highlights?.length) throw new Error(`${language} is not coloured: ${error ?? 'nothing found'}`)
    }
  }
  // What the app starts its scripts with.
  console.log(process.execPath)
}

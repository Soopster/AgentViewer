// Starts a second program from the server's own code. The bundler knows a second entry file only as a worker, and gives
// it a name of its own, so the file is first started as a thread that says what it is called.
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parentPort, type Worker } from 'node:worker_threads'

/** For the entry itself: true in the thread that only had to say its name. `url` is its `import.meta.url`. In a Bun thread argv[1] is the main program, which would be started all over again. */
export function sayEntryName(url: string): boolean {
  parentPort?.postMessage(process.versions.bun ? fileURLToPath(url) : process.argv[1])
  return parentPort !== null
}

/** `thread` holds the `new Worker(new URL('./entry.ts', import.meta.url))` the bundler looks for. */
export function createProcessEntry(thread: () => Worker, execArgv?: string[]): () => Promise<ChildProcess> {
  let entry: string | undefined
  const find = (): Promise<string> => {
    if (entry && process.env.NODE_ENV === 'production' && existsSync(/* turbopackIgnore: true */ entry)) return Promise.resolve(entry)
    return new Promise((resolve, reject) => {
      const worker = thread()
      worker.once('message', (file: string) => {
        entry = file
        resolve(file)
        void worker.terminate()
      })
      worker.once('error', reject)
    })
  }
  return async () => {
    const child = fork(/* turbopackIgnore: true */ await find(), [], {
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      windowsHide: true,
      ...(execArgv ? { execArgv } : {}),
    })
    child.unref()
    // Bun's has none.
    child.channel?.unref?.()
    return child
  }
}

// Plugin services in the web server: in a process that ends when nothing has asked for 15 seconds, and
// takes everything it parsed and cached with it. A thread does not do: Node keeps what one used, and
// the server settled 75MB higher than when it did the work itself.
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { killProcessTree } from '../../processTree.mjs'
import { createPluginServices, type ServiceWorker } from './client'

/** The bundler knows a second entry file only as a worker, and gives it a name of its own. */
let entry: string | undefined
function findEntry(): Promise<string> {
  if (entry && process.env.NODE_ENV === 'production' && existsSync(/* turbopackIgnore: true */ entry)) return Promise.resolve(entry)
  return new Promise((resolve, reject) => {
    const thread = new Worker(new URL('./nodeWorker.ts', import.meta.url))
    thread.once('message', (file: string) => { entry = file; resolve(file); void thread.terminate() })
    thread.once('error', reject)
  })
}

function start(): ServiceWorker {
  let child: ChildProcess | undefined
  let ended = false
  const early: unknown[] = []
  const worker: ServiceWorker = {
    onmessage: null, onerror: null,
    postMessage(message) { if (child) child.send(message as object); else early.push(message) },
    terminate() { ended = true; if (child) killProcessTree(child, 'SIGTERM') },
    // The server outlives it either way.
    ref() {}, unref() {},
  }
  const fail = (message: string) => {
    if (ended) return
    ended = true
    worker.onerror?.({ message, preventDefault() {} } as ErrorEvent)
  }
  void findEntry().then(file => {
    if (ended) return
    child = fork(/* turbopackIgnore: true */ file, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true })
    child.unref()
    // Bun's has none.
    child.channel?.unref?.()
    child.on('message', data => worker.onmessage?.({ data } as MessageEvent))
    child.once('error', error => fail(error.message))
    child.once('exit', () => fail('The plugin process ended'))
    for (const message of early.splice(0)) child.send(message as object)
  }).catch(error => fail(String(error)))
  return worker
}

declare global {
  // One for the server, not one for each route's copy of this module.
  // eslint-disable-next-line no-var
  var __brumbyPluginServices: ReturnType<typeof createPluginServices> | undefined
}
export const pluginService: ReturnType<typeof createPluginServices> = name => (globalThis.__brumbyPluginServices ??= createPluginServices(start))(name)

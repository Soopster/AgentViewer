// Plugin services in the web server: in a process that ends when nothing has asked for 15 seconds, and
// takes everything it parsed and cached with it. A thread does not do: Node keeps what one used, and
// the server settled 75MB higher than when it did the work itself.
import type { ChildProcess } from 'node:child_process'
import { Worker } from 'node:worker_threads'
import { killProcessTree } from '../../processTree.mjs'
import { createProcessEntry } from '../../web/processEntry'
import { createPluginServices, type ServiceWorker } from './client'

const startProcess = createProcessEntry(() => new Worker(new URL('./nodeWorker.ts', import.meta.url)))

function start(): ServiceWorker {
  let child: ChildProcess | undefined
  let ended = false
  const early: unknown[] = []
  const worker: ServiceWorker = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      if (child) child.send(message as object)
      else early.push(message)
    },
    terminate() {
      ended = true
      if (child) killProcessTree(child, 'SIGTERM')
    },
    // The server outlives it either way.
    ref() {},
    unref() {},
  }
  const fail = (message: string) => {
    if (ended) return
    ended = true
    worker.onerror?.({ message, preventDefault() {} } as ErrorEvent)
  }
  void startProcess()
    .then((started) => {
      child = started
      if (ended) {
        killProcessTree(child, 'SIGTERM')
        return
      }
      child.on('message', (data) => worker.onmessage?.({ data } as MessageEvent))
      child.once('error', (error) => fail(error.message))
      child.once('exit', () => fail('The plugin process ended'))
      for (const message of early.splice(0)) child.send(message as object)
    })
    .catch((error) => fail(String(error)))
  return worker
}

declare global {
  // One for the server, not one for each route's copy of this module.
  // eslint-disable-next-line no-var
  var __brumbyPluginServices: ReturnType<typeof createPluginServices> | undefined
}
export const pluginService: ReturnType<typeof createPluginServices> = (name) => (globalThis.__brumbyPluginServices ??= createPluginServices(start))(name)

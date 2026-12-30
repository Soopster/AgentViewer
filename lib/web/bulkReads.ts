// Reads the longest Claude transcripts for the web server in a process that then ends: a server grew by up to 800MB
// for one session of 270MB, however little of it was sent, and gave it back only once it was quiet.
import { Worker } from 'node:worker_threads'
import type { ChildProcess } from 'node:child_process'
import { createBulkReadQueue } from '../bulkReadQueue'
import type { BulkReadReply, BulkReadRequest } from '../bulkReadServer'
import { installClaudeBulkRunner } from '../claudeBulkRunner'
import { killProcessTree } from '../processTree.mjs'
import { withTuiAllocatorEnv } from '../tuiAllocatorEnv.mjs'
import { createProcessEntry } from './processEntry'

/** Starting the process takes ~150ms, which a shorter transcript does not need. */
const FROM_BYTES = 12_000_000

// Not the server's engine settings: somebody waits for this one read, which they made four times as long.
const startProcess = createProcessEntry(
  () => new Worker(new URL('./bulkReadWorker.ts', import.meta.url)),
  () => withTuiAllocatorEnv({}) as Record<string, string>,
)
const queue = createBulkReadQueue<{ name: string; input: unknown }>(
  ({ reply, exit }) => {
    const early: BulkReadRequest[] = []
    let child: ChildProcess | undefined,
      stopped = false
    void startProcess()
      .then((started) => {
        child = started
        if (stopped) {
          killProcessTree(child, 'SIGTERM')
          return
        }
        child.on('message', (message) => reply(message as BulkReadReply))
        child.once('error', exit)
        child.once('exit', exit)
        for (const request of early.splice(0)) child.send(request)
      })
      .catch(exit)
    return {
      send(request) {
        if (child) child.send(request)
        else early.push(request)
      },
      stop() {
        stopped = true
        if (child) killProcessTree(child, 'SIGTERM')
      },
    }
  },
  ({ input }) => (input as { sessionId?: string }).sessionId,
)

/** Sessions whose transcript was long when it was read: the other reads of one do not know its size. */
const long = new Set<string>()
export function installWebBulkReads(): void {
  installClaudeBulkRunner(async (name, input, bytes) => {
    const { sessionId } = input as { sessionId: string }
    if (Number.isFinite(bytes)) {
      if (long.size > 500) long.clear()
      long.add(sessionId)
    }
    // Everything before a compaction is asked for only where there is one, so only for a session of some length.
    return name === 'earlier' || long.has(sessionId) ? queue({ name, input }) : undefined
  }, FROM_BYTES)
}

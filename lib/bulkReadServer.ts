// The child's side of bulkReadQueue.ts: answers one job at a time, and gives up on a read that would hold a whole long transcript.
import { streamEveryRead, watchWholeFileReads } from './claudeBulkReads'

/** `streamed`: read transcripts row by row. */
export type BulkReadRequest<Job = { name: string; input: unknown }> = { id: number; job: Job; streamed?: boolean; env: Record<string, string | undefined> }
/** `heavy`: it was about to hold a whole long file, and stopped. This process is of no more use. */
export type BulkReadReply = { id: number; value?: unknown; error?: string; heavy?: true }

const HEAVY_BYTES = 48 * 1024 * 1024

export function serveBulkReads<Job>(run: (job: Job) => Promise<unknown>, afterwards: () => void): void {
  let current = 0
  // The SDK's read cannot be cancelled, so the process ends instead; bulkReadQueue.ts asks another one, streamed.
  watchWholeFileReads(() => {
    const start = process.memoryUsage.rss()
    const timer = setInterval(() => {
      if (process.memoryUsage.rss() - start < HEAVY_BYTES) return
      clearInterval(timer)
      process.send!({ id: current, heavy: true } satisfies BulkReadReply)
      setTimeout(() => process.exit(0), 20)
    }, 2)
    return () => clearInterval(timer)
  })
  process.on('disconnect', () => process.exit(0))
  process.on('message', async ({ id, env, streamed, job }: BulkReadRequest<Job>) => {
    for (const [key, value] of Object.entries(env))
      if (value === undefined || value === null) delete process.env[key]
      else process.env[key] = value
    current = id
    streamEveryRead(streamed === true)
    const reply: BulkReadReply = await run(job).then(
      (value) => ({ id, value }),
      (error) => ({ id, error: error instanceof Error ? error.message : String(error) }),
    )
    process.send!(reply)
    // The next job starts from a small heap: these are the app's largest reads, one after another.
    afterwards()
  })
}

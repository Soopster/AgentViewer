// The helper that reads whole transcripts for the terminal app and then ends (lib/claudeBulkReads.ts).
// It can also make one ready to show, with the transcript worker's own code, and leave it on disk,
// and shrink the pictures in it.
import { CLAUDE_BULK_READS, streamEveryRead, watchWholeFileReads, type BulkReadName } from '../../lib/claudeBulkReads'
import { forgetMappedMessages } from '../../lib/mappedMessagesCache'
import { applyPluginSettings, type PluginSettings } from '../../lib/plugins/enablement'
import type { PrepareRequest } from './threadingWorker'
import type { ThumbnailRequest } from './thumbnail'

export type HelperJob = { name: BulkReadName; input: unknown } | { name: 'prepare'; input: PrepareRequest; settings: PluginSettings }
  | { name: 'thumbnail'; input: ThumbnailRequest }
/** `streamed`: read transcripts row by row. */
export type BulkReadRequest = HelperJob & { id: number; streamed?: boolean; env: Record<string, string | undefined> }
/** `heavy`: it was about to hold a whole long file, and stopped. This process is of no more use. */
export type BulkReadReply = { id: number; value?: unknown; error?: string; heavy?: true }

const HEAVY_BYTES = 48 * 1024 * 1024
let current = 0
// The SDK's read cannot be cancelled, so the process ends instead; bulkReadClient.ts asks another one, streamed.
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

async function run(job: HelperJob): Promise<unknown> {
  if (job.name === 'thumbnail') return (await import('./thumbnail')).makeThumbnail(job.input)
  if (job.name !== 'prepare') return CLAUDE_BULK_READS[job.name](job.input as never)
  const { prepareTranscript } = await import('./threadingWorker')
  applyPluginSettings(job.settings)
  return prepareTranscript(job.input)
}

process.on('disconnect', () => process.exit(0))
process.on('message', async ({ id, env, streamed, ...job }: BulkReadRequest) => {
  for (const [key, value] of Object.entries(env)) if (value === undefined || value === null) delete process.env[key]; else process.env[key] = value
  current = id
  streamEveryRead(streamed === true)
  const reply: BulkReadReply = await run(job as HelperJob)
    .then(value => ({ id, value }), error => ({ id, error: error instanceof Error ? error.message : String(error) }))
  process.send!(reply)
  forgetMappedMessages()
  // The next job starts from a small heap: these are the app's largest reads, one after another.
  ;(globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun.gc(true)
})

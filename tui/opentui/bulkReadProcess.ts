// The helper that reads whole transcripts for the terminal app and then ends (lib/claudeBulkReads.ts).
// It can also make one ready to show, with the transcript worker's own code, and leave it on disk,
// and shrink the pictures in it.
import { CLAUDE_BULK_READS, type BulkReadName } from '../../lib/claudeBulkReads'
import { forgetMappedMessages } from '../../lib/mappedMessagesCache'
import { applyPluginSettings, type PluginSettings } from '../../lib/plugins/enablement'
import type { PrepareRequest } from './threadingWorker'
import type { ThumbnailRequest } from './thumbnail'

export type HelperJob = { name: BulkReadName; input: unknown } | { name: 'prepare'; input: PrepareRequest; settings: PluginSettings }
  | { name: 'thumbnail'; input: ThumbnailRequest }
export type BulkReadRequest = HelperJob & { id: number; env: Record<string, string | undefined> }
export type BulkReadReply = { id: number; value?: unknown; error?: string }

async function run(job: HelperJob): Promise<unknown> {
  if (job.name === 'thumbnail') return (await import('./thumbnail')).makeThumbnail(job.input)
  if (job.name !== 'prepare') return CLAUDE_BULK_READS[job.name](job.input as never)
  const { prepareTranscript } = await import('./threadingWorker')
  applyPluginSettings(job.settings)
  return prepareTranscript(job.input)
}

process.on('disconnect', () => process.exit(0))
process.on('message', async ({ id, env, ...job }: BulkReadRequest) => {
  for (const [key, value] of Object.entries(env)) if (value === undefined || value === null) delete process.env[key]; else process.env[key] = value
  const reply: BulkReadReply = await run(job as HelperJob)
    .then(value => ({ id, value }), error => ({ id, error: error instanceof Error ? error.message : String(error) }))
  process.send!(reply)
  forgetMappedMessages()
  // The next job starts from a small heap: these are the app's largest reads, one after another.
  ;(globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun.gc(true)
})

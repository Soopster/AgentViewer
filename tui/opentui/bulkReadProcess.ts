// The helper that reads whole transcripts for the terminal app and then ends (lib/claudeBulkReads.ts).
// It can also make one ready to show, with the transcript worker's own code, and leave it on disk,
// shrink the pictures in it, and read one from the clipboard.
import { serveBulkReads } from '../../lib/bulkReadServer'
import { CLAUDE_BULK_READS, type BulkReadName } from '../../lib/claudeBulkReads'
import { forgetMappedMessages } from '../../lib/mappedMessagesCache'
import { applyPluginSettings, type PluginSettings } from '../../lib/plugins/enablement'
import type { PrepareRequest } from './threadingWorker'
import type { ThumbnailRequest } from './thumbnail'

export type HelperJob =
  | { name: BulkReadName; input: unknown }
  | { name: 'prepare'; input: PrepareRequest; settings: PluginSettings }
  | { name: 'thumbnail'; input: ThumbnailRequest }
  | { name: 'clipboard'; input: null }

async function run(job: HelperJob): Promise<unknown> {
  if (job.name === 'thumbnail') return (await import('./thumbnail')).makeThumbnail(job.input)
  if (job.name === 'clipboard') return (await import('./clipboardPicture')).takeClipboardPicture()
  if (job.name !== 'prepare') return CLAUDE_BULK_READS[job.name](job.input as never)
  const { prepareTranscript } = await import('./threadingWorker')
  applyPluginSettings(job.settings)
  return prepareTranscript(job.input)
}

serveBulkReads(run, () => {
  forgetMappedMessages()
  ;(globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun.gc(true)
})

import type { ThreadedMessage } from '../../lib/threading'
import { readPluginSettings } from '../../lib/plugins/enablement'
import { formatTranscriptExpandedText } from '../format'
import { tuiToolFormattersVersion } from '../format/registry'
import type { TextBatch, TextReply } from './transcriptTextWorker'
import { tuiWorkerUrl } from './workerUrl'

// Full exports can be much larger than the visible transcript. Use a short-lived
// worker so formatting cannot delay the session loader. Acknowledge each batch
// before cloning another, giving keyboard and frame callbacks a chance to run.
export async function transcriptText(messages: ThreadedMessage[]): Promise<string> {
  // In-process plugin callbacks cannot be cloned into a worker.
  if (tuiToolFormattersVersion() !== 0) return formatTranscriptExpandedText(messages)
  const worker = new Worker(tuiWorkerUrl('tui/opentui/transcriptTextWorker'), { type: 'module' })
  try {
    return await new Promise<string>((resolve, reject) => {
      let index = 0
      const send = () => {
        try {
          const batch = messages.slice(index, index + 256)
          const settings = index === 0 ? readPluginSettings() : undefined
          index += batch.length
          worker.postMessage({ messages: batch, settings, last: index === messages.length } satisfies TextBatch)
        } catch (error) { reject(error) }
      }
      worker.onmessage = ({ data }: MessageEvent<TextReply>) => {
        if ('next' in data) send()
        else if ('error' in data) reject(new Error(data.error))
        else resolve(data.text)
      }
      worker.onerror = event => reject(new Error(event.message))
      send()
    })
  } finally {
    worker.terminate()
  }
}

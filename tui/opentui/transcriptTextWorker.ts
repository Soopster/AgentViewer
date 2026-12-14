import type { ThreadedMessage } from '../../lib/threading'
import { formatTranscriptExpandedText } from '../format'
import { applyPluginSettings, type PluginSettings } from '../../lib/plugins/enablement'

export type TextBatch = { messages: ThreadedMessage[]; settings?: PluginSettings; last: boolean }
export type TextReply = { next: true } | { text: string } | { error: string }
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<TextBatch>) => void
  postMessage: (reply: TextReply) => void
}

// Format once with the entire task registry, including references across batches.
const messages: ThreadedMessage[] = []
scope.onmessage = ({ data }) => {
  try {
    if (data.settings) applyPluginSettings(data.settings)
    messages.push(...data.messages)
    if (!data.last) scope.postMessage({ next: true })
    else scope.postMessage({ text: formatTranscriptExpandedText(messages) })
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}

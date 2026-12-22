import type { ThreadedMessage } from '../../../lib/threading'
import { deferTranscriptCardSearchText, formatTranscriptCard, type TuiTranscriptCard } from '../../format'
import type { TuiDensity } from '../../theme'
import { isLiveAssistantTextMessage } from './liveStream'

type FormatArguments = Parameters<typeof formatTranscriptCard>
type Entry = { density: TuiDensity; timestamp: string | undefined; activeForms: FormatArguments[2]; taskRegistry: FormatArguments[3]; card: TuiTranscriptCard }

/**
 * Cards for a running turn's messages: the saved transcript's own cards, each formatted once.
 *
 * A turn keeps every message it has produced until it is persisted, and a long one holds hundreds of
 * finished tool calls. Formatting the list for each piece of streamed text cost more the longer the
 * turn ran, and handed every card on screen a new object to render. A message is replaced when
 * anything in it changes, so its identity says whether its card still stands. Output and search text
 * stay unbuilt until something reads them, as in a saved transcript.
 */
export function createLiveCardFormatter(keyOf: (message: ThreadedMessage) => string = (message) => message.uuid) {
  const formatted = new WeakMap<ThreadedMessage, Entry>()
  return (message: ThreadedMessage, density: TuiDensity, options: { timestamp?: string; activeForms?: FormatArguments[2]; taskRegistry?: FormatArguments[3] } = {}): TuiTranscriptCard => {
    const { activeForms, taskRegistry } = options
    const timestamp = message.timestamp || options.timestamp
    const held = formatted.get(message)
    if (held && held.density === density && held.timestamp === timestamp && held.activeForms === activeForms && held.taskRegistry === taskRegistry) return held.card
    const card = formatTranscriptCard(message.timestamp === timestamp ? message : { ...message, timestamp }, density, activeForms, taskRegistry, undefined, true)
    card.key = keyOf(message)
    // Live prose changes every few milliseconds. Its already formatted lines are drawn while it
    // grows; the durable card that replaces it brings the markdown renderer back, which would
    // otherwise blank for a frame at each new block.
    if (isLiveAssistantTextMessage(message)) card.markdownContent = undefined
    deferTranscriptCardSearchText(card, message.blocks)
    formatted.set(message, { density, timestamp, activeForms, taskRegistry, card })
    return card
  }
}

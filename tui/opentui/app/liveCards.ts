import { withLiveSuffix } from './liveProjection'
import { firstCardIndex } from './transcriptIndex'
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
    // A growing reply is drawn by the saved reply's own view, told that more is coming.
    if (isLiveAssistantTextMessage(message)) card.streaming = true
    deferTranscriptCardSearchText(card, message.blocks)
    formatted.set(message, { density, timestamp, activeForms, taskRegistry, card })
    return card
  }
}

/** Live cards after the saved ones, except that a live card whose row is
 * already saved is drawn in that row's place. `savedKey` is the key its saved
 * card has, for a caller whose live cards are keyed apart. */
export function mergeLiveCards(base: TuiTranscriptCard[], live: TuiTranscriptCard[],
  savedKey: (card: TuiTranscriptCard, index: number) => string = card => card.key): TuiTranscriptCard[] {
  const overrides = new Map<string, TuiTranscriptCard>()
  let prefix = base.length
  const added: TuiTranscriptCard[] = []
  for (const [at, card] of live.entries()) {
    const key = savedKey(card, at)
    const index = firstCardIndex(base, key)
    if (index < 0) { added.push(card); continue }
    overrides.set(key, card)
    prefix = Math.min(prefix, index)
  }
  if (!overrides.size) return withLiveSuffix(base, prefix, live)
  const suffix: TuiTranscriptCard[] = []
  for (let i = prefix; i < base.length; i++) suffix.push(overrides.get(base[i]!.key) ?? base[i]!)
  return withLiveSuffix(base, prefix, suffix.concat(added))
}

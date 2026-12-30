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
  return (
    message: ThreadedMessage,
    density: TuiDensity,
    options: { timestamp?: string; activeForms?: FormatArguments[2]; taskRegistry?: FormatArguments[3] } = {},
  ): TuiTranscriptCard => {
    const { activeForms, taskRegistry } = options
    const timestamp = message.timestamp || options.timestamp
    const held = formatted.get(message)
    if (held && held.density === density && held.timestamp === timestamp && held.activeForms === activeForms && held.taskRegistry === taskRegistry)
      return held.card
    const card = formatTranscriptCard(
      message.timestamp === timestamp ? message : { ...message, timestamp },
      density,
      activeForms,
      taskRegistry,
      undefined,
      true,
    )
    card.key = keyOf(message)
    // A growing reply is drawn by the saved reply's own view, told that more is coming.
    if (isLiveAssistantTextMessage(message)) card.streaming = true
    deferTranscriptCardSearchText(card, message.blocks)
    formatted.set(message, { density, timestamp, activeForms, taskRegistry, card })
    return card
  }
}

/**
 * Live cards after the saved ones, with two exceptions. One whose row is already saved is drawn in
 * that row's place. One that is not saved, but came before a live row that is, goes above that row:
 * compacting drops what the turn did before it from the saved transcript, and those rows were
 * otherwise drawn below everything newer. `order` is every live row's uuid as streamed, those hidden
 * because they are saved included. `savedKey` is the key a live card's saved card has.
 */
export function mergeLiveCards(
  base: TuiTranscriptCard[],
  live: TuiTranscriptCard[],
  order: readonly string[],
  savedKey: (card: TuiTranscriptCard, index: number) => string = (card) => card.key,
): TuiTranscriptCard[] {
  const above = new Map<string, number>()
  let next = -1
  for (let at = order.length - 1; at >= 0; at--) {
    const index = firstCardIndex(base, order[at]!)
    if (index >= 0) next = index
    else if (next >= 0) above.set(order[at]!, next)
  }
  const overrides = new Map<string, TuiTranscriptCard>()
  const inserted = new Map<number, TuiTranscriptCard[]>()
  const added: TuiTranscriptCard[] = []
  let prefix = base.length
  for (const [at, card] of live.entries()) {
    const key = savedKey(card, at)
    const saved = firstCardIndex(base, key)
    const index = saved >= 0 ? saved : above.get(key)
    if (index === undefined) {
      added.push(card)
      continue
    }
    if (saved >= 0) overrides.set(key, card)
    else if (inserted.has(index)) inserted.get(index)!.push(card)
    else inserted.set(index, [card])
    prefix = Math.min(prefix, index)
  }
  if (prefix === base.length) return withLiveSuffix(base, prefix, live)
  const suffix: TuiTranscriptCard[] = []
  for (let i = prefix; i < base.length; i++) {
    const before = inserted.get(i)
    if (before) suffix.push(...before)
    suffix.push(overrides.get(base[i]!.key) ?? base[i]!)
  }
  return withLiveSuffix(base, prefix, suffix.concat(added))
}

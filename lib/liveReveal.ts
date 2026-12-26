import type { ThreadedMessage } from './threading'

/** How a streaming reply appears: as it arrives, by whole line, by whole paragraph, or once it is finished. */
export type StreamReveal = 'live' | 'lines' | 'paragraphs' | 'steps'

/** How much of a text still being written is shown. */
export function revealedText(text: string, mode: StreamReveal): string {
  if (mode === 'live') return text
  if (mode === 'steps') return ''
  const cut = text.lastIndexOf(mode === 'lines' ? '\n' : '\n\n')
  return cut < 0 ? '' : text.slice(0, cut)
}

/** A message being written, as much as is shown. Only its last block is unfinished; one with nothing to show yet is left out. */
export function revealedMessage(message: ThreadedMessage, mode: StreamReveal): ThreadedMessage {
  const last = message.blocks.at(-1)
  if (mode === 'live' || last?.type !== 'text') return message
  const text = revealedText(last.text, mode)
  return { ...message, blocks: text.trim() ? [...message.blocks.slice(0, -1), { ...last, text }] : message.blocks.slice(0, -1) }
}

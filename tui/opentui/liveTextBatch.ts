import type { ThreadedMessage } from '../../lib/threading'
import { revealedText } from './app/timing'
import { liveMessageSessionKey, upsertThreadedMessage } from './liveTranscriptState'

type Publish = (update: (previous: ThreadedMessage[]) => ThreadedMessage[]) => void

/** Coalesce cumulative text snapshots, retaining the first-seen order of blocks.
 * Structural events must flush first so text cannot move across a tool/result.
 * Each send owns its queue and must cancel it in finally.
 */
export function createLiveTextBatch(publish: Publish, intervalMs: number) {
  const pending = new Map<string, ThreadedMessage>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    pending.clear()
  }
  // A timed flush shows what the view's reveal setting allows; a structural or final flush shows everything.
  const reveal = (message: ThreadedMessage): ThreadedMessage => ({
    ...message,
    blocks: message.blocks.map(block => block.type === 'text' ? { ...block, text: revealedText(block.text) } : block),
  })
  const flushWith = (partial: boolean) => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    if (!pending.size) return
    const messages = [...pending.values()]
    if (partial) {
      const shown = messages.map(reveal)
      if (shown.every(message => message.blocks.every(block => block.type !== 'text' || !block.text))) return
      publish(previous => shown.reduce(upsertThreadedMessage, previous))
      return
    }
    pending.clear()
    publish(previous => messages.reduce(upsertThreadedMessage, previous))
  }
  const flush = () => flushWith(false)
  return {
    push(message: ThreadedMessage) {
      pending.set(JSON.stringify([liveMessageSessionKey(message), message.uuid]), message)
      if (timer === undefined) timer = setTimeout(() => flushWith(true), intervalMs)
    },
    flush,
    cancel,
  }
}

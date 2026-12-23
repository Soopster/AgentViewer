import type { ThreadedMessage } from './threading'

export type TranscriptVisibility = {
  showClaudeSummaries?: boolean
  showBackgroundNotifications?: boolean
}

// Claude Code records its summary rows as standalone thinking text. The SDK
// supplies no summary flag. Leave structured reasoning and mixed messages alone.
export function transcriptContentKind(message: ThreadedMessage) {
  if (message.blocks.length !== 1) return
  const block = message.blocks[0]
  if (block.type === 'task_notification' || (block.type === 'claude_system' && block.subtype === 'task_notification')) return 'notification'
  if (message.provider === 'claude' && block.type === 'thinking' && !block.reasoning && !block.reasoningText && block.thinking.trim()) return 'summary'
  if (block.type === 'thinking') return 'thinking'
}

const summaries = new WeakMap<ThreadedMessage, ThreadedMessage>()

export function summaryForDisplay(message: ThreadedMessage): ThreadedMessage {
  const block = message.blocks[0]
  if (block.type !== 'thinking') return message
  const cached = summaries.get(message)
  if (cached) return cached
  const row: ThreadedMessage = { ...message, blocks: [{ type: 'text', text: block.thinking + ' · summary' }] }
  summaries.set(message, row)
  return row
}

export function visibleTranscriptMessages(messages: ThreadedMessage[], view: TranscriptVisibility & { showThinking?: boolean }) {
  let rows: ThreadedMessage[] | undefined
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]
    const kind = transcriptContentKind(message)
    if (kind === 'summary' || (kind === 'notification' && view.showBackgroundNotifications === false)
      || (kind === 'thinking' && view.showThinking === false)) {
      rows ??= messages.slice(0, i)
      if (kind === 'summary' && view.showClaudeSummaries !== false) rows.push(summaryForDisplay(message))
    } else {
      rows?.push(message)
    }
  }
  return rows ?? messages
}

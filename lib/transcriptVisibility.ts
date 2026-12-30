import type { ThreadedMessage } from './threading'

export type TranscriptVisibility = {
  cardFilter?: import('../tui/viewSpec').ViewCardFilter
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

export function backgroundNotice(message: ThreadedMessage) {
  if (transcriptContentKind(message) !== 'notification') return
  const block = message.blocks[0]
  const task = block.type === 'task_notification' ? block : block.type === 'claude_system' ? block.payload : null
  if (!task) return
  const status = String(task.status ?? '').toLowerCase()
  const tone = /^(failed|error|cancelled|canceled|stopped)$/.test(status)
    ? ('red' as const)
    : /^(completed|success|succeeded)$/.test(status)
      ? ('green' as const)
      : ('dim' as const)
  const summary = 'description' in task ? task.summary || task.description : task.summary
  return { tone, text: typeof summary === 'string' && summary.trim() ? summary : `Background task ${status || 'update'}` }
}

const summaries = new WeakMap<ThreadedMessage, ThreadedMessage>()

export function summaryForDisplay(message: ThreadedMessage): ThreadedMessage {
  const block = message.blocks[0]
  if (block.type !== 'thinking') return message
  const cached = summaries.get(message)
  if (cached) return cached
  const row: ThreadedMessage = { ...message, blocks: [{ type: 'text', text: block.thinking.trimEnd() + ' · summary' }] }
  summaries.set(message, row)
  return row
}

// Transferred history has no command or output. Match only its generated
// notices, keeping the final timestamp and leaving native messages untouched.
export function groupImportedTools<T>(rows: T[], read: (row: T) => string | undefined, summarize: (last: T, text: string) => T): T[] {
  let result: T[] | undefined
  for (let i = 0; i < rows.length; i++) {
    const text = read(rows[i])
    const tool = text && /^\[([\w.-]+) completed\]$/.exec(text)?.[1]
    if (!tool) {
      result?.push(rows[i])
      continue
    }
    result ??= rows.slice(0, i)
    const start = i
    while (i + 1 < rows.length && read(rows[i + 1]) === text) i++
    const count = i - start + 1
    result.push(
      summarize(rows[i], tool === 'Bash' ? `Ran ${count} shell command${count === 1 ? '' : 's'}` : `${tool} completed${count > 1 ? ' × ' + count : ''}`),
    )
  }
  return result ?? rows
}

export function visibleTranscriptMessages(messages: ThreadedMessage[], view: TranscriptVisibility & { showThinking?: boolean; groupImportedTools?: boolean }) {
  let rows: ThreadedMessage[] | undefined
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]
    if (
      (view.cardFilter === 'no-system' && message.role === 'system') ||
      (view.cardFilter === 'prompts' && (message.role !== 'user' || transcriptContentKind(message) === 'notification'))
    ) {
      rows ??= messages.slice(0, i)
      continue
    }
    const kind = transcriptContentKind(message)
    if (kind === 'summary' || (kind === 'notification' && view.showBackgroundNotifications === false) || (kind === 'thinking' && view.showThinking === false)) {
      rows ??= messages.slice(0, i)
      if (kind === 'summary' && view.showClaudeSummaries !== false) rows.push(summaryForDisplay(message))
    } else if (view.showThinking === false && message.blocks.some((block) => block.type === 'thinking')) {
      rows ??= messages.slice(0, i)
      const blocks = message.blocks.filter((block) => block.type !== 'thinking')
      if (blocks.length) rows.push({ ...message, blocks })
    } else {
      rows?.push(message)
    }
  }
  if (!view.groupImportedTools) return rows ?? messages
  return groupImportedTools(
    rows ?? messages,
    (row) =>
      row.uuid.startsWith('history:') && row.role === 'assistant' && row.blocks.length === 1 && row.blocks[0].type === 'text' ? row.blocks[0].text : undefined,
    (row, text) => ({ ...row, blocks: [{ type: 'text' as const, text }] }),
  )
}

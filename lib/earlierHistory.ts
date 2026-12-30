import type { SessionMessage } from './types'

/** What came before the newest compaction, as far back as was asked for. `more`: an older compaction was left out. */
export type EarlierHistory = { messages: SessionMessage[]; more: boolean }

const COMPACTION_SUMMARY = 'This session is being continued from a previous conversation'

/** The summary Claude writes at a compaction: what came before it is not loaded. */
export function compactionSummary(messages: SessionMessage[]): SessionMessage | undefined {
  // Asked on every open of a transcript, whose array is never changed in place; most have no
  // summary, so the answer took a scan of all of it each time.
  const known = summaries.get(messages)
  if (known) return known.found
  const found = findCompactionSummary(messages)
  summaries.set(messages, { found })
  return found
}

const summaries = new WeakMap<SessionMessage[], { found: SessionMessage | undefined }>()

function findCompactionSummary(messages: SessionMessage[]): SessionMessage | undefined {
  return messages.find(isCompactionSummary)
}

export function isCompactionSummary(message: SessionMessage): boolean {
  if (message.type !== 'user' || message.origin?.kind?.startsWith('subagent')) return false
  const content = (message.message as { content?: unknown } | undefined)?.content
  const text = typeof content === 'string' ? content
    : Array.isArray(content) ? (content[0] as { text?: unknown } | undefined)?.text : undefined
  return typeof text === 'string' && text.startsWith(COMPACTION_SUMMARY)
}

export function withEarlierHistory(earlier: SessionMessage[], shown: SessionMessage[]): SessionMessage[] {
  const present = new Set(shown.map(message => message.uuid))
  return [...earlier.filter(message => !present.has(message.uuid)), ...shown]
}

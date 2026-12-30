import type { SessionMessage } from './types'

/** One stretch of a conversation, between two compactions. `before` asks for the stretch before it; absent at the conversation's start. */
export type EarlierHistory = { messages: SessionMessage[]; before?: string }

/**
 * The stretches shown in front of the newest one, which is always there. `cursors[n]` asks for the n-th one
 * back; `from` to `to` are shown. A long session has dozens, and holding all of them grows with every step.
 */
export type HistoryView = { cursors: string[]; from: number; to: number }
export type HistoryDirection = 'earlier' | 'later'
const STRETCHES_SHOWN = 3

export const hasEarlier = (view: HistoryView) => view.cursors.length > view.to + 1

/** The view one stretch further, with the far end put away; undefined where there is nothing that way. */
export function moveHistory(view: HistoryView | undefined, summary: string, direction: HistoryDirection): HistoryView | undefined {
  if (!view) return direction === 'earlier' ? { cursors: [summary], from: 0, to: 0 } : undefined
  const { cursors, from, to } = view
  if (direction === 'later') return from > 0 ? { cursors, from: from - 1, to: Math.min(to, from + STRETCHES_SHOWN - 2) } : undefined
  return hasEarlier(view) ? { cursors, from: Math.max(from, to + 2 - STRETCHES_SHOWN), to: to + 1 } : undefined
}

/** The view once the stretch at `index` has been read, which is what tells whether there is one before it. */
export function learnHistory(view: HistoryView, index: number, before: string | undefined): HistoryView {
  return before && view.cursors.length === index + 1 ? { ...view, cursors: [...view.cursors, before] } : view
}

/** The same stretches after another compaction, which puts one more between them and the newest. */
export function followCompaction(view: HistoryView, summary: string): HistoryView {
  const at = view.cursors.indexOf(summary)
  if (at === 0) return view
  if (at < 0) return { cursors: [summary, ...view.cursors], from: view.from + 1, to: view.to + 1 }
  // Rewound to before a compaction.
  const from = Math.max(0, view.from - at)
  return { cursors: view.cursors.slice(at), from, to: Math.max(from, view.to - at) }
}

/** `part` answers with a stretch by its cursor. What was put away between them and the newest is one row. */
export function withHistory(view: HistoryView, part: (cursor: string) => SessionMessage[] | undefined, newest: SessionMessage[]): SessionMessage[] {
  const present = new Set(newest.map((message) => message.uuid))
  const shown: SessionMessage[] = []
  for (let index = view.to; index >= view.from; index--) {
    for (const message of part(view.cursors[index]!) ?? []) {
      if (present.has(message.uuid)) continue
      present.add(message.uuid)
      shown.push(message)
    }
  }
  return view.from > 0 ? [...shown, putAwayRow(view, newest[0]), ...newest] : [...shown, ...newest]
}

/** What a reader draws to move the view: `earlier` and `later` say whether there is anything that way. */
export type EarlierHistoryControl = {
  earlier: boolean
  later: boolean
  loading?: HistoryDirection
  error?: string
  move: (direction: HistoryDirection) => void
}

export const HISTORY_GAP = 'history_gap'
function putAwayRow({ from, cursors }: HistoryView, next: SessionMessage | undefined): SessionMessage {
  return {
    type: 'system',
    uuid: `${HISTORY_GAP}:${cursors[0]}:${from}`,
    session_id: next?.session_id ?? '',
    parent_tool_use_id: null,
    provider: next?.provider,
    providerInstanceId: next?.providerInstanceId,
    timestamp: next?.timestamp,
    message: {
      type: 'system',
      subtype: HISTORY_GAP,
      content: `${from} later part${from === 1 ? '' : 's'} of this conversation ${from === 1 ? 'is' : 'are'} not loaded`,
    },
  } as SessionMessage
}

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
  const text = typeof content === 'string' ? content : Array.isArray(content) ? (content[0] as { text?: unknown } | undefined)?.text : undefined
  return typeof text === 'string' && text.startsWith(COMPACTION_SUMMARY)
}

import { threadDocument, type ThreadDocument } from './threadDocument'
import { indexComposerMessages, type ComposerHistory } from '../../lib/composerTranscript'
import type { ThreadedMessage } from '../../lib/threading'
import type { SessionMessage } from '../../lib/types'
import { rawDocument, type RawDocument } from './rawTranscript'

// Root and split readers reconcile the same live turn. Let the lookup go
// when the last live overlay settles, even if the transcript stays open.
const indexes = new WeakMap<
  ThreadDocument,
  {
    raw: WeakRef<RawDocument>
    baseline?: number | null
    index: WeakRef<ComposerHistory>
  }
>()

export function getComposerHistoryIndex(detail: { rawMessages: SessionMessage[]; threadedMessages: ThreadedMessage[] }, baseline?: number | null) {
  const thread = threadDocument(detail)
  const source = rawDocument(detail)
  const cached = indexes.get(thread)
  if (cached && cached.baseline === baseline && cached.raw.deref() === source) {
    const index = cached.index.deref()
    if (index) return index
  }
  const recent = baseline == null ? new Set<string>() : source.recentUserIds(baseline)
  const index = thread.paged ? pagedHistory(thread, recent) : indexComposerMessages(thread.array(), recent)
  indexes.set(thread, { raw: new WeakRef(source), baseline, index: new WeakRef(index) })
  return index
}

// A streamed message usually misses all cold pages. Keep the exact answers,
// including misses, across successive token deltas: every live row of the turn
// is asked for at each one, and a long turn has hundreds.
function pagedHistory(thread: ThreadDocument, recent: Set<string>): ComposerHistory {
  const answers = new Map<string, { found: boolean; reasoning?: ThreadedMessage }>()
  function lookup(key: string, uuid: string) {
    const cached = answers.get(key)
    if (cached) return cached
    const matches = indexComposerMessages(Array.from(thread.matchingRows(new Set([uuid]))))
    const answer = { found: matches.ids.has(key), reasoning: matches.reasoning.get(key) }
    if (answers.size >= 2048) answers.delete(answers.keys().next().value!)
    answers.set(key, answer)
    return answer
  }
  return {
    lookup,
    recentUsers: Array.from(thread.matchingRows(recent)).filter((row) => row.role === 'user' && recent.has(row.uuid)),
  }
}

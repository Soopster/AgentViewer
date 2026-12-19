import { indexComposerMessages } from '../../lib/composerTranscript'
import type { ThreadedMessage } from '../../lib/threading'
import type { SessionMessage } from '../../lib/types'
import { durableTailStart } from './messageFingerprint'

// Root and split readers reconcile the same live turn. Let the lookup go
// when the last live overlay settles, even if the transcript stays open.
const indexes = new WeakMap<ThreadedMessage[], {
  raw: WeakRef<SessionMessage[]>
  baseline?: number | null
  index: WeakRef<ReturnType<typeof indexComposerMessages>>
}>()

export function getComposerHistoryIndex(
  { rawMessages, threadedMessages }: { rawMessages: SessionMessage[]; threadedMessages: ThreadedMessage[] },
  baseline?: number | null,
) {
  const cached = indexes.get(threadedMessages)
  if (cached && cached.baseline === baseline && cached.raw.deref() === rawMessages) {
    const index = cached.index.deref()
    if (index) return index
  }
  const recent = new Set<string>()
  if (baseline != null) {
    for (let i = durableTailStart(rawMessages, baseline); i < rawMessages.length; i++) {
      const row = rawMessages[i]!
      if (row.ephemeral !== true && row.type === 'user') recent.add(row.uuid)
    }
  }
  const index = indexComposerMessages(threadedMessages, recent)
  indexes.set(threadedMessages, { raw: new WeakRef(rawMessages), baseline, index: new WeakRef(index) })
  return index
}

import { taskRegistryMessage } from '../../../lib/taskRegistry'
import type { ObservedTranscript } from '../../../lib/plugins/observedTranscripts'
import type { ThreadedMessage } from '../../../lib/threading'

type IncomingTranscript = Pick<ObservedTranscript, 'owner' | 'target'> & {
  persisted: ThreadedMessage[]
  live: Omit<ObservedTranscript['live'], 'messages'> & { messages: ThreadedMessage[] }
}

export type TaskTransfer =
  | { kind: 'begin'; entries: { transcript: IncomingTranscript; reuse: number }[] }
  | { kind: 'batch'; index: number; live: boolean; messages: ThreadedMessage[] }
  | { kind: 'finish' }

// postMessage serializes on the caller. Reuse the worker's last acknowledged
// immutable history during streaming, and yield between chunks on a cold read.
export async function sendTaskSnapshot(
  current: readonly ObservedTranscript[], previous: readonly ObservedTranscript[],
  post: (message: TaskTransfer) => void, stopped: () => boolean,
) {
  const entries = current.map(({ owner, target, persisted, live }) => ({
    transcript: { owner, target, persisted: [], live: { ...live, messages: [] } },
    reuse: previous.findIndex(entry => entry.persisted === persisted),
  }))
  post({ kind: 'begin', entries })
  for (const [index, transcript] of current.entries()) {
    for (const live of [false, true]) {
      if (!live && entries[index]!.reuse >= 0) continue
      const messages = live ? transcript.live.messages : transcript.persisted
      for (let start = 0; start < messages.length; start += 256) {
        post({ kind: 'batch', index, live, messages: messages.slice(start, start + 256).map(taskRegistryMessage) })
        if (start + 256 < messages.length) {
          await new Promise<void>(resolve => setImmediate(resolve))
          if (stopped()) return
        }
      }
    }
  }
  post({ kind: 'finish' })
}

import { taskActivities } from '../taskActivities'
import type { TaskTransfer } from './taskTransfer'
import type { ThreadedMessage } from '../../../lib/threading'

declare const self: { onmessage: ((event: MessageEvent<TaskTransfer>) => void) | null; postMessage: (value: unknown) => void }
let previous: ThreadedMessage[][] = []
let pending: Extract<TaskTransfer, { kind: 'begin' }>['entries'] = []
self.onmessage = ({ data }) => {
  if (data.kind === 'begin') {
    pending = data.entries
    return
  }
  if (data.kind === 'batch') {
    const { transcript } = pending[data.index]!
    const messages = data.live ? transcript.live.messages : transcript.persisted
    messages.push(...data.messages)
    return
  }
  try {
    const transcripts = pending.map(({ transcript, reuse }) => ({
      ...transcript, persisted: reuse < 0 ? transcript.persisted : previous[reuse]!,
    }))
    const items = taskActivities(transcripts)
    previous = transcripts.map(entry => entry.persisted)
    self.postMessage({ items })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  } finally {
    pending = []
  }
}

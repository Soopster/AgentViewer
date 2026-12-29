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

// The TUI can supply a task-only projection after merging live messages.
// Other publishers keep the full transcript and its original UUID slots.
function taskSource(entry: ObservedTranscript) { return entry.taskSnapshot ?? entry.persisted }

/** Rows seen without background work, so that a long transcript is looked through once. */
const quiet = new WeakSet<ThreadedMessage>()
function showsBackgroundWork(message: ThreadedMessage): boolean {
  if (quiet.has(message)) return false
  const shows = taskRegistryMessage(message).blocks.some(block => block.type === 'claude_system' || block.type === 'task_notification'
    || (block.type === 'tool_thread' && block.toolUse.name === 'Bash' && block.result !== null))
  if (!shows) quiet.add(message)
  return shows
}
/** Without a report of background work the summary is empty (taskActivities.ts), whatever else is in the transcripts. */
export const hasBackgroundWork = (transcripts: readonly ObservedTranscript[]) =>
  transcripts.some(entry => entry.live.messages.some(showsBackgroundWork) || taskSource(entry).some(showsBackgroundWork))

// postMessage serializes on the caller. Reuse the worker's last acknowledged
// immutable history during streaming, and yield between chunks on a cold read.
export async function sendTaskSnapshot(
  current: readonly ObservedTranscript[], previous: readonly ObservedTranscript[],
  post: (message: TaskTransfer) => void, stopped: () => boolean,
) {
  const entries = current.map(entry => ({
    transcript: { owner: entry.owner, target: entry.target, persisted: [], live: { ...entry.live, messages: [] } },
    reuse: previous.findIndex(old => taskSource(old) === taskSource(entry)),
  }))
  post({ kind: 'begin', entries })
  for (const [index, transcript] of current.entries()) {
    for (const live of [false, true]) {
      if (!live && entries[index]!.reuse >= 0) continue
      const messages = live ? transcript.live.messages : taskSource(transcript)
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

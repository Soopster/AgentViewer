// One pass over a Claude session for both the transcript and what its shell commands changed.
//
// getSessionMessages() drops the reports of what a command changed, so they used to cost a second
// pass over the same file. The SDK also reads a transcript from a session store, so its entries are
// read once and handed back to it: the same messages, for about half the CPU of two passes.
import { getSessionMessages, importSessionToStore, type SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import { claudeSessionOptions } from './claudeSessionFolder'
import { claudeBulkRead } from './claudeBulkReads'
import { claudeBulkReadsHandedOver } from './claudeBulkRunner'
import { readClaudeEntries, type ReadEntries } from './claudeShellEdits'

const LONG_BYTES = 32_000_000
/** The SDK's own cheap read of the end works again once about this much follows a compaction. */
const COSTLY_FOR_BYTES = 2_000_000
/** Sessions the SDK last had to hold whole, and how long each was then. */
const costly = new Map<string, number>()

/**
 * For a long session just after a compaction the SDK holds the whole file (400MB for one of 270MB),
 * at every read until enough follows it. One read finds that out; the next ones go row by row.
 * Where a helper process reads, it stops such a read itself (tui/opentui/bulkReadProcess.ts).
 */
async function readLongTranscript(sessionId: string, bytes: number) {
  const since = costly.get(sessionId)
  if (since !== undefined && bytes >= since && bytes < since + COSTLY_FOR_BYTES) return claudeBulkRead('messages', { sessionId, streamed: true }, bytes)
  costly.delete(sessionId)
  const { messages, wholeFile } = await claudeBulkRead('messagesCosted', { sessionId, bytes }, bytes)
  if (wholeFile) {
    costly.set(sessionId, bytes)
    if (costly.size > 50) costly.delete(costly.keys().next().value!)
  }
  return messages
}

type Pass = { messages: Awaited<ReturnType<typeof getSessionMessages>>; readReports?: ReadEntries }

/**
 * `whole`: small enough to hold every entry at once. Without it the SDK reads the file its own way,
 * which leaves out what came before a compaction, and `readReports` is left to a pass of its own.
 */
export async function readClaudeTranscript(sessionId: string, whole: boolean, bytes?: number): Promise<Pass> {
  const configured = claudeSessionOptions(sessionId)
  const entries: SessionStoreEntry[] = []
  if (whole && !configured.sessionStore) {
    await importSessionToStore(
      sessionId,
      {
        append: async (key, batch) => {
          if (!key.subpath) for (const entry of batch) entries.push(entry)
        },
        load: async () => null,
      },
      { includeSubagents: false, dir: configured.dir },
    ).catch(() => {
      entries.length = 0
    })
  }
  if (!entries.length && !configured.sessionStore) {
    return {
      messages:
        bytes && bytes >= LONG_BYTES && !claudeBulkReadsHandedOver(bytes)
          ? await readLongTranscript(sessionId, bytes)
          : await claudeBulkRead('messages', { sessionId }, bytes),
    }
  }
  if (!entries.length) return { messages: await getSessionMessages(sessionId, { includeSystemMessages: true, ...configured }) }

  const messages = await getSessionMessages(sessionId, {
    includeSystemMessages: true,
    sessionStore: { append: async () => {}, load: async (key) => (key.subpath ? null : entries) },
  })
  const reports = entries.filter((entry) => (entry.toolUseResult as { bashEditDiff?: unknown } | undefined)?.bashEditDiff)
  return {
    messages,
    readReports: async (id, includeSubagents, visit) => {
      if (includeSubagents) await readClaudeEntries(id, true, visit)
      else reports.forEach(visit)
    },
  }
}

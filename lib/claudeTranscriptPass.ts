// One pass over a Claude session for both the transcript and what its shell commands changed.
//
// getSessionMessages() drops the reports of what a command changed, so they used to cost a second
// pass over the same file. The SDK also reads a transcript from a session store, so its entries are
// read once and handed back to it: the same messages, for about half the CPU of two passes.
import { getSessionMessages, importSessionToStore, type SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import { claudeSessionOptions } from './claudeSessionFolder'
import { claudeBulkRead } from './claudeBulkReads'
import { readClaudeEntries, type ReadEntries } from './claudeShellEdits'

type Pass = { messages: Awaited<ReturnType<typeof getSessionMessages>>; readReports?: ReadEntries }

/**
 * `whole`: small enough to hold every entry at once. Without it the SDK reads the file its own way,
 * which leaves out what came before a compaction, and `readReports` is left to a pass of its own.
 */
export async function readClaudeTranscript(sessionId: string, whole: boolean, bytes?: number): Promise<Pass> {
  const configured = claudeSessionOptions(sessionId)
  const entries: SessionStoreEntry[] = []
  if (whole && !configured.sessionStore) {
    await importSessionToStore(sessionId, {
      append: async (key, batch) => { if (!key.subpath) for (const entry of batch) entries.push(entry) },
      load: async () => null,
    }, { includeSubagents: false, dir: configured.dir }).catch(() => { entries.length = 0 })
  }
  if (!entries.length && !configured.sessionStore) return { messages: await claudeBulkRead('messages', { sessionId }, bytes) }
  if (!entries.length) return { messages: await getSessionMessages(sessionId, { includeSystemMessages: true, ...configured }) }

  const messages = await getSessionMessages(sessionId, {
    includeSystemMessages: true,
    sessionStore: { append: async () => {}, load: async key => key.subpath ? null : entries },
  })
  const reports = entries.filter(entry => (entry.toolUseResult as { bashEditDiff?: unknown } | undefined)?.bashEditDiff)
  return {
    messages,
    readReports: async (id, includeSubagents, visit) => {
      if (includeSubagents) await readClaudeEntries(id, true, visit)
      else reports.forEach(visit)
    },
  }
}

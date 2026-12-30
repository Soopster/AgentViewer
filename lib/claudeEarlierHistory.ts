// The conversation from before Claude's compactions. `getSessionMessages` follows
// parent links, and a compact boundary has none, so it returns only what came
// after the newest one. The boundary does name its logical parent: handed to the
// SDK through a session store with that link restored, the same entries read
// back as one conversation. SessionStore is an alpha SDK API.
import { claudeArtifactStore } from './claudeArtifactStore'
import { claudeBulkRead, earlierStretch, stretchBefore } from './claudeBulkReads'
import { hydrateClaudeShellEdits } from './claudeShellEdits'
import { normalizeClaudeHistoryMessages } from './claudeMapper'
import { claudeSessionStoreOptions } from './claudeSessionStore'
import { sortMessagesChronologically } from './adapters/shared'
import type { EarlierHistory } from './earlierHistory'

type Entry = Record<string, unknown>

/** The stretch before the row `before`: a compaction's summary, or what the stretch after it answered with. */
export async function readClaudeEarlierHistory(sessionId: string, before: string): Promise<EarlierHistory> {
  const { messages: raw, before: next, reports } = await readStretch(sessionId, before)
  const messages = await hydrateClaudeShellEdits(
    sessionId,
    sortMessagesChronologically(await claudeArtifactStore.hydrate(sessionId, normalizeClaudeHistoryMessages(raw as unknown[]))),
    async (_sessionId, _includeSubagents, visit) => reports.forEach(visit),
  )
  return { messages, before: next }
}

async function readStretch(sessionId: string, before: string) {
  const configured = claudeSessionStoreOptions().sessionStore
  if (!configured) return claudeBulkRead('earlier', { sessionId, before })
  const kept = stretchBefore(before)
  return earlierStretch(sessionId, kept, async (key) => {
    for (const entry of ((await configured.load(key)) as Entry[] | null) ?? []) kept.add(entry)
  })
}

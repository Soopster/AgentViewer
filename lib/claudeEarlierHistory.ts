// The conversation from before Claude's compactions. `getSessionMessages` follows
// parent links, and a compact boundary has none, so it returns only what came
// after the newest one. The boundary does name its logical parent: handed to the
// SDK through a session store with that link restored, the same entries read
// back as one conversation. SessionStore is an alpha SDK API.
import { getSessionMessages, type SessionStore } from '@anthropic-ai/claude-agent-sdk'
import { claudeArtifactStore } from './claudeArtifactStore'
import { claudeBulkRead, compactionsBack } from './claudeBulkReads'
import { hydrateClaudeShellEdits } from './claudeShellEdits'
import { normalizeClaudeHistoryMessages } from './claudeMapper'
import { claudeSessionStoreOptions } from './claudeSessionStore'
import { sortMessagesChronologically } from './adapters/shared'
import type { EarlierHistory } from './earlierHistory'

type Entry = Record<string, unknown>

export async function readClaudeEarlierHistory(sessionId: string, back: number): Promise<EarlierHistory> {
  const configured = claudeSessionStoreOptions().sessionStore
  const kept = compactionsBack(back)
  const store: SessionStore | undefined = configured && {
    append: async () => {},
    load: async key => {
      const entries = await configured.load(key) as Entry[] | null
      entries?.forEach(kept.add)
      return entries && kept.rows() as never
    },
  }
  const { messages: raw, more } = store ? { messages: await getSessionMessages(sessionId, { sessionStore: store }), more: kept.more() } : await claudeBulkRead('earlier', { sessionId, back })
  const messages = await hydrateClaudeShellEdits(sessionId, sortMessagesChronologically(
    await claudeArtifactStore.hydrate(sessionId, normalizeClaudeHistoryMessages(raw as unknown[])),
  ))
  return { messages, more }
}

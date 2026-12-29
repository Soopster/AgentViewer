// The conversation from before Claude's compactions. `getSessionMessages` follows
// parent links, and a compact boundary has none, so it returns only what came
// after the newest one. The boundary does name its logical parent: handed to the
// SDK through a session store with that link restored, the same entries read
// back as one conversation. SessionStore is an alpha SDK API.
import { getSessionMessages, type SessionStore } from '@anthropic-ai/claude-agent-sdk'
import { claudeArtifactStore } from './claudeArtifactStore'
import { claudeBulkRead, joinCompactions } from './claudeBulkReads'
import { hydrateClaudeShellEdits } from './claudeShellEdits'
import { normalizeClaudeHistoryMessages } from './claudeMapper'
import { claudeSessionStoreOptions } from './claudeSessionStore'
import { sortMessagesChronologically } from './adapters/shared'
import type { SessionMessage } from './types'

type Entry = Record<string, unknown>

export async function readClaudeEarlierHistory(sessionId: string): Promise<SessionMessage[]> {
  const configured = claudeSessionStoreOptions().sessionStore
  const store: SessionStore | undefined = configured && {
    append: async () => {},
    load: async key => {
      const entries = await configured.load(key) as Entry[] | null
      return entries && joinCompactions(entries) as never
    },
  }
  const raw = store ? await getSessionMessages(sessionId, { sessionStore: store }) : await claudeBulkRead('earlier', { sessionId })
  return hydrateClaudeShellEdits(sessionId, sortMessagesChronologically(
    await claudeArtifactStore.hydrate(sessionId, normalizeClaudeHistoryMessages(raw as unknown[])),
  ))
}

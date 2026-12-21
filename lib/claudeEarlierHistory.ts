// The conversation from before Claude's compactions. `getSessionMessages` follows
// parent links, and a compact boundary has none, so it returns only what came
// after the newest one. The boundary does name its logical parent: handed to the
// SDK through a session store with that link restored, the same entries read
// back as one conversation. SessionStore is an alpha SDK API.
import { getSessionMessages, importSessionToStore, type SessionStore } from '@anthropic-ai/claude-agent-sdk'
import { claudeArtifactStore } from './claudeArtifactStore'
import { hydrateClaudeShellEdits } from './claudeShellEdits'
import { normalizeClaudeHistoryMessages } from './claudeMapper'
import { claudeSessionStoreOptions } from './claudeSessionStore'
import { sortMessagesChronologically } from './adapters/shared'
import type { SessionMessage } from './types'

type Entry = Record<string, unknown>

// The SDK cuts the chain on the subtype, so restoring the parent is not enough.
export function joinCompactions<T extends Entry>(entries: T[]): T[] {
  return entries.map(entry => entry.subtype === 'compact_boundary' && entry.logicalParentUuid
    ? { ...entry, subtype: 'earlier_compaction', parentUuid: entry.logicalParentUuid }
    : entry)
}

async function localEntries(sessionId: string): Promise<Entry[]> {
  const entries: Entry[] = []
  await importSessionToStore(sessionId, {
    append: async (key, batch) => { if (!key.subpath) for (const entry of batch) entries.push(entry as unknown as Entry) },
    load: async () => null,
  }, { includeSubagents: false })
  return entries
}

export async function readClaudeEarlierHistory(sessionId: string): Promise<SessionMessage[]> {
  const configured = claudeSessionStoreOptions().sessionStore
  const store: SessionStore = {
    append: async () => {},
    load: async key => {
      const entries = configured ? await configured.load(key) as Entry[] | null : await localEntries(sessionId)
      return entries && joinCompactions(entries) as never
    },
  }
  const raw = await getSessionMessages(sessionId, { sessionStore: store })
  return hydrateClaudeShellEdits(sessionId, sortMessagesChronologically(
    await claudeArtifactStore.hydrate(sessionId, normalizeClaudeHistoryMessages(raw as unknown[])),
  ))
}

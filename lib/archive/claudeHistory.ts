// A Claude session's whole history. The SDK's transcript read returns only the
// conversation as it stands, so everything before a compaction is missing from
// it, and with it most of a long session's tokens. Its store import hands over
// every entry, which is what the reports count.
import path from 'node:path'
import { sortMessagesChronologically, withOriginKind } from '../adapters/shared'
import { normalizeClaudeHistoryMessages } from '../claudeMapper'
import type { SessionMessage } from '../types'
import { readRawSession } from './rawSession'

type Entry = Record<string, unknown>

export async function readClaudeHistory(
  sessionId: string,
  load?: Parameters<typeof readRawSession>[1] extends { load?: infer L } | undefined ? L : never,
): Promise<SessionMessage[]> {
  const raw = await readRawSession(sessionId, { reveal: true, load })
  const seen = new Set<string>()
  const messages: SessionMessage[] = []
  for (const { subpath, entries } of raw.files) {
    const kept = (entries as Entry[]).filter((entry) => {
      const wanted = entry.type === 'user' || entry.type === 'assistant' || (entry.type === 'system' && entry.subtype === 'compact_boundary')
      // A compaction summary and harness notes are not something anyone said.
      if (!wanted || typeof entry.uuid !== 'string' || entry.isMeta || entry.isCompactSummary || seen.has(entry.uuid)) return false
      seen.add(entry.uuid)
      return true
    })
    const mapped = normalizeClaudeHistoryMessages(
      kept.map((entry) => ({
        ...entry,
        session_id: sessionId,
        tool_use_result: entry.toolUseResult,
        message: entry.type === 'system' ? entry : entry.message,
      })),
    )
    messages.push(...(subpath ? withOriginKind(mapped, `subagent:${path.basename(subpath).replace(/^agent-/, '')}`) : mapped))
  }
  return sortMessagesChronologically(messages)
}

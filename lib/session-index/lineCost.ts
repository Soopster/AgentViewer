// Index reads behind "Cost of code" (lib/lineCost): every session's usage rows in
// transcript order, and every edit those sessions recorded. Pure SQL over the
// reader; the cost model itself lives in lib/lineCost/model.ts.

import { isAgentProvider } from '../provider'
import { rowToFileEditRecord } from './provenance'
import { optionalString, toFiniteNumber } from './rows'
import type { IndexReader, PersistedFileEditRecord } from './types'
import type { AgentProvider } from '../types'

const CHUNK = 400

export type IndexedSessionCwd = { key: string; provider: AgentProvider; sessionId: string; cwd: string; title: string | null }

export type UsageRow = {
  sessionKey: string
  uuid: string
  isPrompt: boolean
  model: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK))
  return out
}

export async function querySessionCwds(readRows: IndexReader): Promise<IndexedSessionCwd[]> {
  const rows = await readRows("SELECT key, provider, session_id, cwd, title, custom_title FROM sessions WHERE cwd IS NOT NULL AND cwd != ''", [])
  const sessions: IndexedSessionCwd[] = []
  for (const row of rows) {
    const provider = optionalString(row.provider)
    const key = optionalString(row.key)
    const cwd = optionalString(row.cwd)
    if (!provider || !isAgentProvider(provider) || !key || !cwd) continue
    sessions.push({
      key,
      provider,
      sessionId: optionalString(row.session_id) ?? '',
      cwd,
      title: optionalString(row.custom_title) || optionalString(row.title) || null,
    })
  }
  return sessions
}

/** Usage rows per session in transcript order: timestamp, then insertion order (rowid). */
export async function queryUsageRowsForSessions(readRows: IndexReader, sessionKeys: string[]): Promise<UsageRow[]> {
  const out: UsageRow[] = []
  for (const chunk of chunks(sessionKeys)) {
    const rows = await readRows(
      `
      SELECT session_key, uuid, is_prompt, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens
      FROM messages
      WHERE session_key IN (${chunk.map(() => '?').join(', ')})
      ORDER BY session_key, COALESCE(timestamp_ms, 0), rowid
    `,
      chunk,
    )
    for (const row of rows) {
      const sessionKey = optionalString(row.session_key)
      const uuid = optionalString(row.uuid)
      if (!sessionKey || !uuid) continue
      out.push({
        sessionKey,
        uuid,
        isPrompt: toFiniteNumber(row.is_prompt) === 1,
        model: optionalString(row.model) ?? null,
        inputTokens: toFiniteNumber(row.input_tokens),
        outputTokens: toFiniteNumber(row.output_tokens),
        cacheReadTokens: toFiniteNumber(row.cache_read_tokens),
        cacheWriteTokens: toFiniteNumber(row.cache_write_tokens),
      })
    }
  }
  return out
}

export async function queryFileEditsForSessions(readRows: IndexReader, sessionKeys: string[]): Promise<PersistedFileEditRecord[]> {
  const out: PersistedFileEditRecord[] = []
  for (const chunk of chunks(sessionKeys)) {
    const rows = await readRows(
      `
      SELECT fe.*, s.title AS session_title, s.custom_title AS session_custom_title, s.cwd AS session_cwd
      FROM file_edits fe LEFT JOIN sessions s ON s.key = fe.session_key
      WHERE fe.session_key IN (${chunk.map(() => '?').join(', ')})
      ORDER BY COALESCE(fe.timestamp_ms, 0) ASC, fe.id ASC
    `,
      chunk,
    )
    for (const row of rows) {
      const record = rowToFileEditRecord(row)
      if (record) out.push(record)
    }
  }
  return out.sort((a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0) || a.id - b.id)
}

/** Changes whenever an edit or a message is indexed: the report cache's key. */
export async function queryLineCostSignature(readRows: IndexReader): Promise<string> {
  const [edits] = await readRows('SELECT MAX(id) AS id, COUNT(*) AS n FROM file_edits', [])
  const [messages] = await readRows('SELECT MAX(rowid) AS id, COUNT(*) AS n FROM messages', [])
  return `${toFiniteNumber(edits?.id)}:${toFiniteNumber(edits?.n)}:${toFiniteNumber(messages?.id)}:${toFiniteNumber(messages?.n)}`
}

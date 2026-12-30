import { optionalString, toNullableTimestamp } from './rows'
import type { IndexReader } from './types'

/** A typed prompt with the reply it answered: what Correction Memory scores for pushback. */
export type IndexedPromptExchange = {
  /** The row's position in the index. Rows are scanned by it, not by timestamp: a session indexed late carries old timestamps. */
  rowId: number
  sessionKey: string
  provider: string
  sessionId: string
  uuid: string
  cwd: string | null
  prompt: string
  timestampMs: number
  /** The end of the newest assistant text before the prompt, or '' for a session's first prompt. */
  prior: string
  priorAt: number | null
  /** The prompt row just before this one, which is an interrupt marker when the person stopped the turn. */
  previousPrompt: string
  previousPromptAt: number | null
}

const PROMPT_CHARS = 1500
const PRIOR_CHARS = 1500

/** Prompt rows inserted after row `afterRowId`, in insertion order. */
export async function queryPromptExchanges(readRows: IndexReader, afterRowId: number, limit: number): Promise<IndexedPromptExchange[]> {
  const rows = await readRows(
    `
    SELECT m.rowid AS row_id, m.session_key, m.provider, m.session_id, m.uuid, m.timestamp_ms, substr(m.text, 1, ${PROMPT_CHARS}) AS text, s.cwd,
      (SELECT substr(a.text, -${PRIOR_CHARS}) FROM messages a WHERE a.session_key = m.session_key AND a.type = 'assistant' AND a.timestamp_ms <= m.timestamp_ms AND length(trim(a.text)) > 0 ORDER BY a.timestamp_ms DESC LIMIT 1) AS prior,
      (SELECT a.timestamp_ms FROM messages a WHERE a.session_key = m.session_key AND a.type = 'assistant' AND a.timestamp_ms <= m.timestamp_ms AND length(trim(a.text)) > 0 ORDER BY a.timestamp_ms DESC LIMIT 1) AS prior_at,
      (SELECT substr(p.text, 1, 80) FROM messages p WHERE p.session_key = m.session_key AND p.is_prompt = 1 AND p.timestamp_ms < m.timestamp_ms ORDER BY p.timestamp_ms DESC LIMIT 1) AS previous_prompt,
      (SELECT p.timestamp_ms FROM messages p WHERE p.session_key = m.session_key AND p.is_prompt = 1 AND p.timestamp_ms < m.timestamp_ms ORDER BY p.timestamp_ms DESC LIMIT 1) AS previous_prompt_at
    FROM messages m LEFT JOIN sessions s ON s.key = m.session_key
    WHERE m.is_prompt = 1 AND m.rowid > ? AND m.timestamp_ms IS NOT NULL
    ORDER BY m.rowid ASC
    LIMIT ?
  `,
    [afterRowId, limit],
  )
  return rows.flatMap((row) => {
    const sessionKey = optionalString(row.session_key),
      provider = optionalString(row.provider),
      sessionId = optionalString(row.session_id)
    const uuid = optionalString(row.uuid),
      timestampMs = toNullableTimestamp(row.timestamp_ms),
      prompt = optionalString(row.text)
    const rowId = Number(row.row_id)
    if (!Number.isFinite(rowId) || !sessionKey || !provider || !sessionId || !uuid || timestampMs === null || !prompt) return []
    return [
      {
        rowId,
        sessionKey,
        provider,
        sessionId,
        uuid,
        timestampMs,
        prompt,
        cwd: optionalString(row.cwd) ?? null,
        prior: optionalString(row.prior) ?? '',
        priorAt: toNullableTimestamp(row.prior_at),
        previousPrompt: optionalString(row.previous_prompt) ?? '',
        previousPromptAt: toNullableTimestamp(row.previous_prompt_at),
      },
    ]
  })
}

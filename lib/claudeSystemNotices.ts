// The wording of Claude system messages that both transcripts and the live notices show.
// No Node imports.

const DISK_REASONS: Record<string, string> = { ENOSPC: 'the disk was full', EDQUOT: 'the disk quota was used up' }

export function lostWritesText(payload: Record<string, unknown>): string {
  const lost = Array.isArray(payload.lost) ? payload.lost : []
  const code = typeof payload.error_code === 'string' ? payload.error_code : ''
  const what =
    [lost.includes('transcript') ? 'part of this conversation' : '', lost.includes('global_config') ? 'changes to ~/.claude.json' : '']
      .filter(Boolean)
      .join(' and ') || 'some of its files'
  const reason = DISK_REASONS[code] ?? (code ? `writing failed (${code})` : 'writing failed')
  return `Claude could not save ${what} because ${reason}.${lost.includes('transcript') ? ' Resuming may miss the latest messages. Free some space before you continue.' : ''}`
}

// The date is an estimate and the real end can be up to 3 days earlier, so the warning starts well before it.
const LOGIN_WARNING_MS = 5 * 24 * 60 * 60 * 1000

/** What to say about a Claude login that is about to end (a result's `credential_expires_at`), or null while it is not. */
export function loginEndingText(result: Record<string, unknown>, now = Date.now()): string | null {
  const at = typeof result.credential_expires_at === 'string' ? Date.parse(result.credential_expires_at) : NaN
  if (!Number.isFinite(at) || at - now > LOGIN_WARNING_MS) return null
  const day = new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  return `${at <= now ? `The login was due to end on ${day}.` : `The login ends around ${day}, possibly up to 3 days sooner.`} Run \`claude auth login\` in a terminal so running and scheduled work does not stop.`
}

function tokens(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k` : String(value)
}

export function compactionText(payload: Record<string, unknown>): string {
  const meta = payload.compact_metadata && typeof payload.compact_metadata === 'object' ? (payload.compact_metadata as Record<string, unknown>) : {}
  const before = typeof meta.pre_tokens === 'number' ? tokens(meta.pre_tokens) : null
  const after = typeof meta.post_tokens === 'number' ? tokens(meta.post_tokens) : null
  return [
    'Conversation compacted',
    before && after ? `${before} → ${after} tokens` : before ? `from ${before} tokens` : '',
    typeof meta.duration_ms === 'number' ? `${(meta.duration_ms / 1000).toFixed(1)}s` : '',
    typeof meta.trigger === 'string' ? meta.trigger : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function compactionFailureText(payload: Record<string, unknown>): string {
  const error = typeof payload.compact_error === 'string' ? payload.compact_error.replace(/\s+/g, ' ').trim() : ''
  return `Compaction failed, so the conversation keeps its full context${error ? `: ${error}` : ''}`
}

/** What a file rewind left alone, or null when it covered everything. */
export function rewindSkippedText(result: Record<string, unknown>): string | null {
  const failed = typeof result.skippedForFailedBackup === 'number' ? result.skippedForFailedBackup : 0
  // A real rewind counts the failed backups in skippedLinks too.
  const links = Math.max(0, (typeof result.skippedLinks === 'number' ? result.skippedLinks : 0) - failed)
  const files = (count: number) => `${count} file${count === 1 ? '' : 's'}`
  const parts = [
    links > 0 ? `${files(links)} could not be restored safely (links or unreadable backups)` : '',
    failed > 0 ? `${files(failed)} had no usable backup` : '',
  ].filter(Boolean)
  return parts.length > 0 ? `Left as they are: ${parts.join('; ')}.` : null
}

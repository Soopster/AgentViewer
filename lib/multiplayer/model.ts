// Multiplayer sessions: who else is looking at a session right now, and the
// comments people leave on it. Pure and browser-safe; lib/multiplayer/store.ts
// keeps the files, and every client (TUI, browser, paired phone) heartbeats.

export const PRESENCE_TTL_MS = 30_000
export const PRESENCE_HEARTBEAT_MS = 10_000
export const MAX_COMMENT_CHARS = 4_000

export type PresenceKind = 'web' | 'tui'

export type Presence = {
  /** Stable per window or process; a client replaces its own entry. */
  clientId: string
  name: string
  kind: PresenceKind
  /** The paired device it came from (set by the daemon), or null on this machine. */
  device: string | null
  /** The session it has open, or null. */
  sessionKey: string | null
  at: number
}

export type SessionComment = {
  id: string
  sessionKey: string
  /** The message it is about, or null for the session as a whole. */
  messageUuid: string | null
  author: string
  clientId: string
  device: string | null
  text: string
  at: number
}

export function livePresence(entries: readonly Presence[], now = Date.now()): Presence[] {
  return entries.filter((entry) => now - entry.at <= PRESENCE_TTL_MS).sort((a, b) => a.name.localeCompare(b.name) || a.clientId.localeCompare(b.clientId))
}

/** Everyone else with this session open. */
export function othersOn(entries: readonly Presence[], sessionKey: string | null, selfId: string, now = Date.now()): Presence[] {
  if (!sessionKey) return []
  return livePresence(entries, now).filter((entry) => entry.sessionKey === sessionKey && entry.clientId !== selfId)
}

export function presenceLabel(entry: Presence): string {
  const where = entry.device ? ` on ${entry.device}` : entry.kind === 'tui' ? ' in the terminal' : ' in a browser'
  return `${entry.name}${where}`
}

/** A comment as one line for a notice. */
export function commentNotice(comment: SessionComment): string {
  const text = comment.text.replace(/\s+/g, ' ').trim()
  return `${comment.author}: ${text.length > 120 ? `${text.slice(0, 119)}…` : text}`
}

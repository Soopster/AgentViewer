// The Claude session list, kept current from the SDK's own newest entries.
//
// Listing sessions is not a metadata lookup: the SDK derives each entry's summary, first prompt and
// branch from the transcript, so a full page is ~105ms and ~250ms of CPU here, and tens of MB of
// garbage per call. Asking for the newest few is ~15ms and ~75ms, and it answers "what changed?":
// the list is ordered by last write, and everything a listed field comes from (a turn, a rename, a
// tag, a resume) is a write. So a refresh reads the head of the list and keeps the cached page from
// the first entry both agree on.
//
// Only the SDK is asked. Nothing here opens, stats or watches Claude's files.
//
// What a head cannot show is a session that left the list from below it: deleted by another process,
// or a transcript copied in with an old date. A full listing answers those: on an explicit refresh
// (`full`), after this process's own delete, and every LIST_TTL_MS.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ListFreshness } from './adapters/types'

/** More sessions than this written between two refreshes, and the full list is read. */
export const CLAUDE_LIST_HEAD = 20
const LIST_TTL_MS = 5 * 60_000
/** A page from an earlier process is shown at once, and replaced by a full listing this soon. */
const RESTORED_TTL_MS = 30_000
/** After this many polls that found nothing new, a poll asks the SDK only this often. */
const QUIET_POLLS = 3
const QUIET_INTERVAL_MS = 14_000
const LIST_CACHE_MAX = 8
const SNAPSHOT_WRITE_INTERVAL_MS = 60_000
const SNAPSHOT_FILE = join(/* turbopackIgnore: true */ process.cwd(), '.agent-viewer-data', 'claude-session-list.json')
const SNAPSHOT_VERSION = 2

/** What a list entry is made of, as far as this cache needs to know. */
export type ClaudeListEntry = { sessionId: string; lastModified: number; fileSize?: number }

type Page = {
  /** The SDK's own entries, before any caller decoration. */
  entries: ClaudeListEntry[]
  expiresAt: number
  askedAt: number
  quietPolls: number
  savedAt: number
  /** From an earlier process, and not yet checked by this one. */
  restored: boolean
}

// On globalThis: the route that deletes a session and the one that lists them can be separate module instances.
const state = ((globalThis as { __agentViewerClaudeList?: { pages: Map<string, Page>; loaded: boolean } }).__agentViewerClaudeList
  ??= { pages: new Map(), loaded: false })

export function claudeListCacheKey(params: { limit?: number; offset?: number; dir?: string; includeWorktrees?: boolean }): string {
  return [process.env.CLAUDE_CONFIG_DIR ?? '', params.limit ?? '', params.offset ?? '', params.dir ?? '', params.includeWorktrees ?? ''].join('|')
}

/** The next read of every page is a full listing. */
export function forgetClaudeListPages(): void {
  state.pages.clear()
  state.loaded = true
}

const sameEntry = (left: ClaudeListEntry, right: ClaudeListEntry) => left.sessionId === right.sessionId
  && left.lastModified === right.lastModified && left.fileSize === right.fileSize

/**
 * The page a full listing would return, from its first `headLimit` entries and the previous page.
 * Null when it cannot be told: the head does not reach an entry the previous page has unchanged; it
 * holds a session the page did not (one continued from another takes the other off the list, wherever
 * it was); or the page would come up short of sessions it was cut off before.
 */
export function mergeClaudeListHead<T extends ClaudeListEntry>(previous: T[], head: T[], headLimit: number, limit = Infinity): T[] | null {
  if (head.length < headLimit || headLimit >= limit) return head
  const last = head[head.length - 1]
  const meets = previous.findIndex((entry) => sameEntry(entry, last))
  if (meets < 0) return null
  const known = new Set(previous.map((entry) => entry.sessionId))
  if (head.some((entry) => !known.has(entry.sessionId))) return null
  const inHead = new Set(head.map((entry) => entry.sessionId))
  const merged = [...head, ...previous.slice(meets + 1).filter((entry) => !inHead.has(entry.sessionId))]
  if (merged.length < limit && previous.length >= limit) return null
  return merged.slice(0, limit)
}

/** Copies are handed out: callers decorate entries in place, and shared objects would keep their edits. */
export async function readClaudeListPage<T extends ClaudeListEntry>(options: {
  key: string
  limit?: number
  /** False for a page past the first, or when another store is the authority. */
  mergeable: boolean
  freshness?: ListFreshness
  /** The SDK's list for this shape, cut to `limit`. */
  read: (limit?: number) => Promise<T[]>
  now?: () => number
}): Promise<T[]> {
  const { key, limit, freshness, read, now = Date.now } = options
  if (!options.mergeable) return read(limit)
  loadSnapshot(now())
  const page = state.pages.get(key)
  let entries: T[] | null = null
  let expiresAt = now() + LIST_TTL_MS
  let quietPolls = 0
  if (page && now() < page.expiresAt && (freshness !== 'full' || page.restored)) {
    const previous = page.entries as T[]
    if (freshness === 'poll' && page.quietPolls >= QUIET_POLLS && now() - page.askedAt < QUIET_INTERVAL_MS) return previous.map((entry) => ({ ...entry }))
    const headLimit = Math.min(CLAUDE_LIST_HEAD, limit ?? Infinity)
    const head = await read(headLimit)
    entries = mergeClaudeListHead(previous, head, headLimit, limit)
    if (entries) {
      expiresAt = page.expiresAt
      if (head.every((entry, index) => previous[index] && sameEntry(entry, previous[index]))) quietPolls = page.quietPolls + 1
    }
  }
  const full = !entries
  entries ??= await read(limit)
  const savedAt = page?.savedAt ?? 0
  const next: Page = { entries, expiresAt, askedAt: now(), quietPolls, savedAt, restored: false }
  state.pages.delete(key)
  state.pages.set(key, next)
  while (state.pages.size > LIST_CACHE_MAX) state.pages.delete(state.pages.keys().next().value!)
  if (full || (!quietPolls && now() - savedAt >= SNAPSHOT_WRITE_INTERVAL_MS)) {
    next.savedAt = now()
    saveSnapshot()
  }
  return entries.map((entry) => ({ ...entry }))
}

// The last pages, beside the app's other state, so a new process opens on a list it only has to bring up to date.
function loadSnapshot(now: number): void {
  if (state.loaded) return
  state.loaded = true
  try {
    const parsed = JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as { version?: number; pages?: Record<string, ClaudeListEntry[]> }
    if (parsed.version !== SNAPSHOT_VERSION || !parsed.pages) return
    for (const [key, entries] of Object.entries(parsed.pages)) {
      if (Array.isArray(entries)) state.pages.set(key, { entries, expiresAt: now + RESTORED_TTL_MS, askedAt: 0, quietPolls: 0, savedAt: now, restored: true })
    }
  } catch {
    // No snapshot, or a torn one: the first list is a full one.
  }
}

function saveSnapshot(): void {
  try {
    mkdirSync(join(/* turbopackIgnore: true */ SNAPSHOT_FILE, '..'), { recursive: true })
    const temporary = `${SNAPSHOT_FILE}.${process.pid}.${Date.now()}.tmp`
    const pages = Object.fromEntries([...state.pages].map(([key, page]) => [key, page.entries]))
    writeFileSync(temporary, JSON.stringify({ version: SNAPSHOT_VERSION, pages }))
    renameSync(temporary, SNAPSHOT_FILE)
  } catch {
    // Best-effort: without a snapshot the next process reads the full list once.
  }
}

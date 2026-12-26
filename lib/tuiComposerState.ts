import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

import { readFile } from 'node:fs/promises'
import path from 'node:path'

const DATA_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), '.agent-viewer-data', 'composer-drafts')
const FILE = path.join(DATA_DIR, 'drafts.json')
const QUEUE_FILE = path.join(DATA_DIR, 'queue-v1.json')
const STASH_FILE = path.join(DATA_DIR, 'stash-v1.json')

// `parts` is the content behind placeholders in `text` (a collapsed paste, an
// attached file). Saving the text without it restored "[Pasted ~200 lines]"
// with nothing behind it, and sending that sent the placeholder literally.
type DraftStore = Record<string, { text: string; parts?: unknown[] }>

function ensureDir(): void {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
}

// OpenTUI now saves drafts in Spaces. Read the pre-Spaces migration
// fallback once alongside app startup, instead of opening drafts.json up
// to four times on the first visit to each session.
let legacyDrafts: DraftStore | undefined
export async function preloadLegacyDrafts(): Promise<void> {
  try {
    const data = JSON.parse(await readFile(FILE, 'utf8')) as DraftStore
    legacyDrafts = data && typeof data === 'object' ? data : {}
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') legacyDrafts = {}
  }
}

function readStoreSync(): DraftStore {
  try {
    if (!existsSync(FILE)) return {}
    const raw = readFileSync(FILE, 'utf-8')
    return JSON.parse(raw) as DraftStore
  } catch {
    return {}
  }
}

const writeQueue = new Set<string>()
let writeTimer: ReturnType<typeof setTimeout> | null = null

function flushWrites(): void {
  writeTimer = null
  if (writeQueue.size === 0) return
  const keys = [...writeQueue]
  writeQueue.clear()
  const store = readStoreSync()
  for (const key of keys) {
    const entry = pendingDrafts.get(key)
    if (!entry) continue
    pendingDrafts.delete(key)
    if (entry.text.trim()) {
      store[key] = entry.parts?.length ? { text: entry.text, parts: entry.parts } : { text: entry.text }
    } else {
      delete store[key]
    }
  }
  ensureDir()
  writeFileSync(FILE, JSON.stringify(store), 'utf-8')
  if (legacyDrafts) legacyDrafts = store
}

const pendingDrafts = new Map<string, { text: string; parts?: unknown[] }>()

function scheduleFlush(storageKey: string): void {
  writeQueue.add(storageKey)
  if (!writeTimer) writeTimer = setTimeout(flushWrites, 300)
}

/** Saves the draft text, keeping whatever parts it already has. */
export function scheduleWriteComposerDraft(storageKey: string, text: string): void {
  pendingDrafts.set(storageKey, { text, parts: readComposerDraftParts(storageKey) })
  scheduleFlush(storageKey)
}

/** Saves the content behind the draft's placeholders, keeping its text. */
export function scheduleWriteComposerDraftParts(storageKey: string, parts: unknown[]): void {
  pendingDrafts.set(storageKey, { text: readComposerDraft(storageKey), parts })
  scheduleFlush(storageKey)
}

export function readComposerDraft(storageKey: string): string {
  const pending = pendingDrafts.get(storageKey)
  if (pending) return pending.text
  const store = legacyDrafts ?? readStoreSync()
  return store[storageKey]?.text ?? ''
}

export function readComposerDraftParts(storageKey: string): unknown[] {
  const pending = pendingDrafts.get(storageKey)
  if (pending) return pending.parts ?? []
  const store = legacyDrafts ?? readStoreSync()
  const parts = store[storageKey]?.parts
  return Array.isArray(parts) ? parts : []
}

/**
 * A debounced, atomically-written JSON list file. Both the follow-up queue and
 * the composer stash hold durable arrays of composer entries whose only
 * difference is the file and the cap, so they share one implementation: a torn
 * write of either reads back as unparseable JSON, which is indistinguishable
 * from "nothing queued" and would silently drop work the user believed was kept.
 */
function createJsonListStore(file: string, options: { delayMs: number; max?: number }) {
  let state: unknown[] | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function readSync(): unknown[] {
    try {
      if (!existsSync(file)) return []
      const parsed = JSON.parse(readFileSync(file, 'utf-8')) as { version?: unknown; entries?: unknown }
      return parsed.version === 1 && Array.isArray(parsed.entries) ? parsed.entries : []
    } catch {
      return []
    }
  }

  function flush(): boolean {
    timer = null
    if (!state) return true
    try {
      ensureDir()
      const temporaryFile = `${file}.${process.pid}.tmp`
      writeFileSync(temporaryFile, JSON.stringify({ version: 1, entries: state }), 'utf-8')
      renameSync(temporaryFile, file)
      return true
    } catch {
      // best-effort; the in-memory list remains authoritative for this process
      return false
    }
  }

  return {
    read<T>(isEntry: (value: unknown) => value is T): T[] {
      if (!state) state = readSync()
      return state.filter(isEntry)
    },
    write<T>(entries: T[]): void {
      // The cap keeps the newest, which is the end of the list for both callers.
      state = options.max !== undefined && entries.length > options.max
        ? entries.slice(entries.length - options.max)
        : entries
      if (!timer) timer = setTimeout(flush, options.delayMs)
    },
    flushWrites(): boolean {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      return flush()
    },
  }
}

const queueStore = createJsonListStore(QUEUE_FILE, { delayMs: 100 })

export function readComposerQueue<T>(isEntry: (value: unknown) => value is T): T[] {
  return queueStore.read(isEntry)
}

export function scheduleWriteComposerQueue<T>(entries: T[]): void {
  queueStore.write(entries)
}

export function flushComposerQueueWrites(): boolean {
  return queueStore.flushWrites()
}

// --- Composer stash (durable shelved drafts, newest last) ---

/**
 * Deep enough that shelving is never a decision about what to discard, bounded
 * so a stash nobody prunes cannot grow without limit. Matches opencode's
 * `MAX_STASH_ENTRIES`.
 */
export const COMPOSER_STASH_MAX = 50

const stashStore = createJsonListStore(STASH_FILE, { delayMs: 100, max: COMPOSER_STASH_MAX })

export function readComposerStash<T>(isEntry: (value: unknown) => value is T): T[] {
  return stashStore.read(isEntry)
}

export function scheduleWriteComposerStash<T>(entries: T[]): void {
  stashStore.write(entries)
}

export function flushComposerStashWrites(): boolean {
  return stashStore.flushWrites()
}

// --- Sent history (text-only, persisted across restarts) ---
//
// Every entry records the session it was sent to, so the history panel can
// show either this session's prompts or every prompt. Entries written before
// that (plain strings) have no session and appear only under "all sessions".

const SENT_HISTORY_FILE = path.join(DATA_DIR, 'sent-history.json')
const SENT_HISTORY_MAX = 200

export type ComposerSentHistoryEntry = { text: string; session: string | null }
export type ComposerHistoryScope = 'session' | 'all'

type SentHistoryStore = {
  entries: Array<string | { text?: unknown; session?: unknown }>
  scope?: unknown
}

function readSentHistoryStoreSync(): { entries: ComposerSentHistoryEntry[]; scope: ComposerHistoryScope } {
  try {
    if (!existsSync(SENT_HISTORY_FILE)) return { entries: [], scope: 'all' }
    const parsed = JSON.parse(readFileSync(SENT_HISTORY_FILE, 'utf-8')) as SentHistoryStore
    const entries: ComposerSentHistoryEntry[] = []
    for (const entry of Array.isArray(parsed.entries) ? parsed.entries : []) {
      if (typeof entry === 'string') entries.push({ text: entry, session: null })
      else if (entry && typeof entry.text === 'string') {
        entries.push({ text: entry.text, session: typeof entry.session === 'string' ? entry.session : null })
      }
    }
    return { entries, scope: parsed.scope === 'session' ? 'session' : 'all' }
  } catch {
    return { entries: [], scope: 'all' }
  }
}

let sentHistoryCache: { entries: ComposerSentHistoryEntry[]; scope: ComposerHistoryScope } | null = null
let sentHistoryWriteTimer: ReturnType<typeof setTimeout> | null = null

function sentHistoryState() {
  if (!sentHistoryCache) sentHistoryCache = readSentHistoryStoreSync()
  return sentHistoryCache
}

function flushSentHistory(): void {
  sentHistoryWriteTimer = null
  if (!sentHistoryCache) return
  try {
    ensureDir()
    writeFileSync(SENT_HISTORY_FILE, JSON.stringify(sentHistoryCache), 'utf-8')
  } catch {
    // best-effort; history is non-critical
  }
}

function scheduleSentHistoryWrite(): void {
  if (!sentHistoryWriteTimer) sentHistoryWriteTimer = setTimeout(flushSentHistory, 300)
}

/** Returns persisted sent messages, oldest first. */
export function readComposerSentHistory(): ComposerSentHistoryEntry[] {
  return sentHistoryState().entries.map((entry) => ({ ...entry }))
}

/**
 * Appends a sent message (text-only) for the session it was sent to,
 * de-duping consecutive repeats to the same session, capped.
 */
export function appendComposerSentHistory(text: string, session: string | null): void {
  const trimmed = text.trim()
  if (!trimmed) return
  const state = sentHistoryState()
  const last = state.entries[state.entries.length - 1]
  if (last && last.text === trimmed && last.session === session) return
  state.entries.push({ text: trimmed, session })
  if (state.entries.length > SENT_HISTORY_MAX) {
    state.entries = state.entries.slice(state.entries.length - SENT_HISTORY_MAX)
  }
  scheduleSentHistoryWrite()
}

/** Whether the history panel lists this session's prompts or every prompt. */
export function readComposerHistoryScope(): ComposerHistoryScope {
  return sentHistoryState().scope
}

export function writeComposerHistoryScope(scope: ComposerHistoryScope): void {
  const state = sentHistoryState()
  if (state.scope === scope) return
  state.scope = scope
  scheduleSentHistoryWrite()
}

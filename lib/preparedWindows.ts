// The end of each transcript the web server has read, kept so that opening it again reads no history.
//
// A window request needs the last messages and the total, but only a read of the whole transcript
// can give them. What such a read ended with is kept here under the transcript's revision, in memory
// for the sessions in use and on disk for the rest. Off unless startup names the build that maps the
// messages (instrumentation.ts), because code that is being edited would make the kept rows wrong.
import { appRoot } from './appRoot'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { readPreparedTranscript, writePreparedTranscript } from './preparedTranscripts'
import type { SessionMessage } from './types'

/** Covers the first window a reader asks for (SESSION_INITIAL_TAIL_LIMIT). */
export const KEPT_TAIL_MESSAGES = 2000
const IN_MEMORY = 4
/** Longer than the search index waits (lib/sessionReads.ts), so what is on disk here has been indexed. */
const WRITE_AFTER_MS = 6000

/** `diffsFollow`: kept without the diffs that take a second pass, for a caller that asks again. */
export type KeptTail = { revision: string; total: number; messages: SessionMessage[]; diffsFollow?: boolean }

type State = { build: string | null; tails: Map<string, KeptTail>; writes: Map<string, { timer: ReturnType<typeof setTimeout>; tail: KeptTail }> }
// Next gives the startup hook and each route their own copy of this module.
const state = ((globalThis as { __brumbyPreparedWindows?: State }).__brumbyPreparedWindows ??= {
  build: null,
  tails: new Map(),
  writes: new Map(),
})

export function enablePreparedWindows(build: string | null): void {
  state.build = build
}
/** Production only: a build's id stands for the code that mapped the rows. */
export async function startPreparedWindows(): Promise<void> {
  if (process.env.NODE_ENV !== 'production' || process.env.BRUMBY_PREPARED_TRANSCRIPTS === '0') return
  enablePreparedWindows((await readFile(path.join(/* turbopackIgnore: true */ appRoot(), '.next/BUILD_ID'), 'utf8')).trim() || null)
}
export const preparedWindowsEnabled = () => state.build !== null

const variant = () => `window:${state.build}`

function remember(sessionId: string, tail: KeptTail) {
  state.tails.delete(sessionId)
  state.tails.set(sessionId, tail)
  for (const oldest of state.tails.keys()) {
    if (state.tails.size <= IN_MEMORY) break
    state.tails.delete(oldest)
  }
}

export async function readKeptTail(sessionId: string, revision: string): Promise<KeptTail | null> {
  // One waiting to be written is not on disk yet, and going round a few sessions pushes it out of `tails`.
  const held = state.tails.get(sessionId) ?? state.writes.get(sessionId)?.tail
  if (held) {
    if (held.revision !== revision) return null
    remember(sessionId, held)
    return held
  }
  const bytes = await readPreparedTranscript({ sessionId, variant: variant() })
  if (!bytes) return null
  try {
    // The revision is on its own line, so a changed transcript costs no parse.
    const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const end = text.indexOf(10)
    if (end < 0 || text.toString('utf8', 0, end) !== JSON.stringify(revision)) return null
    const tail = { revision, ...JSON.parse(text.toString('utf8', end + 1)) } as KeptTail
    if (!Array.isArray(tail.messages) || tail.messages.length > tail.total) return null
    remember(sessionId, tail)
    return tail
  } catch {
    return null
  }
}

/** `all` is what a whole read returned under `revision`. */
export function keepTail(sessionId: string, revision: string, all: SessionMessage[], diffsFollow = false): void {
  const tail: KeptTail = { revision, total: all.length, messages: all.slice(-KEPT_TAIL_MESSAGES), ...(diffsFollow ? { diffsFollow } : {}) }
  remember(sessionId, tail)
  const waiting = state.writes.get(sessionId)
  // Reads of an unchanged transcript must not put its write off.
  if (waiting?.tail.revision === revision && !waiting.tail.diffsFollow === !diffsFollow) return
  clearTimeout(waiting?.timer)
  // A running turn changes its transcript on every read: only where it comes to rest is written.
  const timer = setTimeout(() => {
    state.writes.delete(sessionId)
    const { revision: _, ...kept } = tail
    void writePreparedTranscript({ sessionId, variant: variant() }, Buffer.from(`${JSON.stringify(revision)}\n${JSON.stringify(kept)}`))
  }, WRITE_AFTER_MS)
  timer.unref?.()
  state.writes.set(sessionId, { timer, tail })
}

export function forgetKeptTail(sessionId: string): void {
  clearTimeout(state.writes.get(sessionId)?.timer)
  state.writes.delete(sessionId)
  state.tails.delete(sessionId)
}

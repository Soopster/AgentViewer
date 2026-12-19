import { sessionIdentityKey } from './sessionIdentity'
import type { Session } from '../../lib/types'
import type { ThreadedMessage } from '../../lib/threading'
import type { TuiDensity } from '../theme'
import { deferTranscriptCardSearchText, type TuiTranscriptCard } from '../format'
import { compactStableFingerprint } from '../../lib/compactFingerprint'
import { isStreamGhostCard } from './app/streamGhost'
import { mergeSubagentRun } from './app/subagentCards'

export type PageQuery = {
  session: Session
  revision: number
  generation: number
  density: TuiDensity
  showToolCalls: boolean
  count: number
  skip?: number // projected rows after the requested range
}
export type PageRow = { card: TuiTranscriptCard; blocks?: ThreadedMessage['blocks'] }
export type PageRange = {
  rows: PageRow[]
  start: number
  total: number
  cardCount: number
  errorVersion: string | null
  version: string
}

function hydrated(row: PageRow) {
  return deferTranscriptCardSearchText({ ...row.card }, row.blocks)
}

// Map lightweight display positions to wire offsets. Preserve the complete
// source run for every visible group, even when a page starts with a group.
// No OpenTUI native imports and no formatted group objects in the directory.
function rowStarts(rows: PageRow[]) {
  const positions: number[] = []
  for (let i = 0; i < rows.length; i++) if (rows[i].card.category !== 'system') positions.push(i)
  const starts: number[] = []
  let technical = -1
  let runLength = 0
  let firstVisible = false
  function flush() {
    if (runLength > 1 || (runLength === 1 && firstVisible)) starts.push(technical)
    runLength = 0
  }
  for (let i = 0; i < positions.length;) {
    const start = positions[i]
    let end = i + 1
    if (rows[start].card.subagents) while (end < positions.length && rows[positions[end]].card.subagents) end++
    const card = end > i + 1
      ? mergeSubagentRun(positions.slice(i, end).map(index => hydrated(rows[index])))
      : rows[start].blocks ? hydrated(rows[start]) : rows[start].card
    if (card.category === 'technical') {
      if (!runLength) {
        technical = start
        firstVisible = !isStreamGhostCard(card)
      }
      runLength++
    } else {
      flush()
      if (!isStreamGhostCard(card)) starts.push(start)
    }
    i = end
  }
  flush()
  return starts
}

const width = 64
type Sheet = { owner: string; pages: Uint8Array[]; bytes: number; summary: Omit<PageRange, 'rows' | 'start'> }
type Codec = {
  zstdCompressSync(input: ArrayBuffer, options: { level: number }): Uint8Array
  zstdDecompressSync(input: Uint8Array): Uint8Array
}
const codec = (globalThis as unknown as { Bun: Codec }).Bun

/** Worker-local, disposable display projections. Never hold SDK objects,
 * decoded bodies or pins after the request completes. */
export class TranscriptPages {
  private documents = new Map<string, Sheet>()
  private bytes = 0
  private epoch = 0
  private building?: string
  private queue = Promise.resolve()
  constructor(private limit = 32 * 1024 * 1024) {}

  invalidate(owner: string) {
    if (this.building === owner) this.epoch++
    for (const [key, sheet] of this.documents) {
      if (sheet.owner !== owner) continue
      this.documents.delete(key)
      this.bytes -= sheet.bytes
    }
  }

  clear() {
    this.epoch++
    this.documents.clear()
    this.bytes = 0
  }

  read(key: string, query: PageQuery, build: () => Promise<PageRow[]>, signal?: AbortSignal) {
    // Serialize cold reads so opening a workspace can't build N SDK graphs at once.
    const job = this.queue.then(() => this.range(key, query, build, signal))
    const done = () => { this.building = undefined }
    this.queue = job.then(done, done)
    return job
  }

  private async range(key: string, query: PageQuery, build: () => Promise<PageRow[]>, signal?: AbortSignal): Promise<PageRange> {
    signal?.throwIfAborted()
    if (!Number.isSafeInteger(query.count) || query.count < 1 || !Number.isSafeInteger(query.skip ?? 0) || (query.skip ?? 0) < 0) {
      throw new RangeError('Invalid transcript range')
    }
    // @ts-ignore Bun-only process-local snapshots, never persisted or accepted from outside
    const { serialize, deserialize } = await import('bun:jsc')
    if (!codec?.zstdCompressSync || !codec.zstdDecompressSync) throw new Error('Transcript codec unavailable')
    let sheet = this.documents.get(key)
    if (!sheet) {
      const epoch = this.epoch
      this.building = sessionIdentityKey(query.session)
      const rows = await build()
      signal?.throwIfAborted()
      const starts = rowStarts(rows)
      const error = rows.findLast(row => row.card.lines.some(line => line.tone === 'result_error'))
      const errorVersion = error ? compactStableFingerprint([error.card.key, hydrated(error).searchText]) : null
      const last = rows.at(-1)
      const version = compactStableFingerprint([rows.length, last?.card.key, last && hydrated(last).searchText, null])
      sheet = { owner: this.building, pages: [], bytes: 0, summary: { total: starts.length, cardCount: rows.length, errorVersion, version } }
      for (let i = 0; i < starts.length; i += width) {
        const groups = starts.slice(i, i + width).map((offset, j) => rows.slice(offset, starts[i + j + 1] ?? rows.length))
        const page = codec.zstdCompressSync(serialize(groups), { level: 1 })
        sheet.pages.push(page)
        sheet.bytes += page.byteLength + 64
        if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
        if (sheet.bytes > this.limit) {
          // An oversized document is served directly, never admitted or
          // allowed to evict every other session from the cache.
          const end = Math.max(0, starts.length - (query.skip ?? 0))
          const start = Math.max(0, end - query.count)
          return { ...sheet.summary, start, rows: rows.slice(starts[start] ?? rows.length, starts[end] ?? rows.length) }
        }
        if (i % (width * 8) === width * 7) await new Promise<void>(resolve => setImmediate(resolve))
        signal?.throwIfAborted()
      }
      if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
      this.bytes += sheet.bytes
    }
    this.documents.delete(key)
    this.documents.set(key, sheet)
    while (this.bytes > this.limit || this.documents.size > 32) {
      const oldest = this.documents.keys().next().value!
      this.bytes -= this.documents.get(oldest)!.bytes
      this.documents.delete(oldest)
    }
    const end = Math.max(0, sheet.summary.total - (query.skip ?? 0))
    const start = Math.max(0, end - query.count)
    const rows: PageRow[] = []
    for (let i = Math.floor(start / width) * width; i < end; i += width) {
      const groups: PageRow[][] = deserialize(codec.zstdDecompressSync(sheet.pages[i / width]))
      for (let j = Math.max(i, start); j < Math.min(end, i + width); j++) {
        for (const row of groups[j - i]) rows.push(row)
      }
    }
    return { ...sheet.summary, start, rows }
  }
}

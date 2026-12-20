import { TranscriptPageStore } from './transcriptPageStore'
import { indexScrollback, scrollbackEntries, type ScrollbackIndex, type ScrollbackView } from './scrollbackDocument'
import { sessionIdentityKey } from './sessionIdentity'
import type { Session } from '../../lib/types'
import type { ThreadedMessage } from '../../lib/threading'
import type { TuiDensity } from '../theme'
import type { PackedBody } from './transcriptBodies'
import { summarizeToolLines, deferTranscriptCardSearchText, type TuiTranscriptCard } from '../format'
import { compactStableFingerprint } from '../../lib/compactFingerprint'
import { isStreamGhostCard } from './app/streamGhost'
import { mergeSubagentRun } from './app/subagentCards'

export type PageQuery = {
  session: Session
  revision: number
  generation: number
  density: TuiDensity
  showToolCalls: boolean
  /** 'all' preserves the unprojected card list for renderer-owned navigation. */
  count: number | 'all'
  scrollback?: ScrollbackView
  knownDirectory?: string
  offset?: number // absolute display row for a parked Scrollback window
  skip?: number // projected rows after the requested range
}
export type PageRow = { packed?: PackedBody; card: TuiTranscriptCard; blocks?: ThreadedMessage['blocks'] }
export type PageRange = {
  directory?: ScrollbackIndex
  directoryId?: string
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

function activity(rows: PageRow[]) {
  const error = rows.findLast(row => row.card.lines.some(line => line.tone === 'result_error'))
  const errorVersion = error ? compactStableFingerprint([error.card.key, hydrated(error).searchText]) : null
  const last = rows.at(-1)
  const version = compactStableFingerprint([rows.length, last?.card.key, last && hydrated(last).searchText, null])
  return { cardCount: rows.length, errorVersion, version }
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
type Page = { start: number; end: number }
type Sheet = { id: number; owner: string; pages: Page[]; bytes: number; summary: Omit<PageRange, 'rows' | 'start' | 'directory'> }
export type CompiledDisplay = {
  sheet: Sheet
  parts: Map<number, Uint8Array>
}
type Build = () => Promise<PageRow[] | CompiledDisplay>
type Codec = {
  zstdCompressSync(input: ArrayBuffer, options: { level: number }): Uint8Array
  zstdDecompressSync(input: Uint8Array): Uint8Array
}
const codec = (globalThis as unknown as { Bun: Codec }).Bun

// Keep a ready-to-render tail. Compress only substantial older bodies,
// leaving labels, previews, navigation and marker data directly accessible.
async function packColdBodies(rows: PageRow[], signal?: AbortSignal) {
  if (!codec?.zstdCompressSync || !codec.zstdDecompressSync || rows.length <= 80) return
  // @ts-ignore Bun-only worker codec
  const { serialize } = await import('bun:jsc')
  for (let i = 0; i < rows.length - 80; i++) {
    if (i && i % 256 === 0) {
      await new Promise<void>(resolve => setImmediate(resolve))
      signal?.throwIfAborted()
    }
    const row = rows[i]
    const card = row.card
    if (!row.blocks && !card.codeBlocks && card.expandedLines.length < 8) continue
    const source = row.blocks ? hydrated(row) : card
    const { expandedLines, codeBlocks } = source
    if (expandedLines[0]?.text.startsWith('tool TodoWrite')) continue
    const raw = serialize({ expandedLines, codeBlocks })
    if (raw.byteLength < 1024 || raw.byteLength > 256 * 1024) continue
    const bytes = codec.zstdCompressSync(raw, { level: 1 })
    if (bytes.byteLength > raw.byteLength * 0.8) continue
    const summary = row.blocks ? summarizeToolLines(expandedLines) : undefined
    row.packed = { bytes, lines: expandedLines.length, summary }
    delete row.blocks
    if ('deferredTool' in card) delete card.deferredTool
    card.expandedLines = []
    card.codeBlocks = undefined
  }
}

/** Worker-local, disposable display projections. Never hold SDK objects,
 * decoded bodies or pins after the request completes. */
export class TranscriptPages {
  private store?: TranscriptPageStore
  private nextId = 0
  private documents = new Map<string, Sheet>()
  private bytes = 0
  private epoch = 0
  private building?: string
  private queue = Promise.resolve()
  constructor(private limit = 32 * 1024 * 1024, private pageLimit = 1024 * 1024) {}

  invalidate(owner: string) {
    if (this.building === owner) this.epoch++
    for (const [key, sheet] of this.documents) {
      if (sheet.owner !== owner) continue
      this.store?.release(sheet.id)
      this.documents.delete(key)
      this.bytes -= sheet.bytes
    }
  }

  clear() {
    this.epoch++
    this.store?.close()
    this.store = undefined
    this.documents.clear()
    this.bytes = 0
  }

  read(key: string, query: PageQuery, build: Build, signal?: AbortSignal) {
    // Serialize cold reads so opening a workspace can't build N SDK graphs at once.
    const job = this.queue.then(() => this.range(key, query, build, signal))
    const done = () => { this.building = undefined }
    this.queue = job.then(done, done)
    return job
  }

  private async range(key: string, query: PageQuery, build: Build, signal?: AbortSignal): Promise<PageRange> {
    signal?.throwIfAborted()
    // Views without a worker projection still need all their display cards.
    if (query.count === 'all') {
      if (query.skip || query.offset !== undefined) throw new RangeError('Complete display reads cannot skip rows')
      const rows = await build()
      signal?.throwIfAborted()
      if (!Array.isArray(rows)) throw new Error('Expected complete display')
      const summary = activity(rows)
      await packColdBodies(rows, signal)
      return { rows, total: rows.length, start: 0, ...summary }
    }
    if (!Number.isSafeInteger(query.count) || query.count < 1 || !Number.isSafeInteger(query.skip ?? 0) || (query.skip ?? 0) < 0) {
      throw new RangeError('Invalid transcript range')
    }
    // @ts-ignore Bun-only process-local snapshots, never persisted or accepted from outside
    const { serialize, deserialize } = await import('bun:jsc')
    if (!codec?.zstdCompressSync || !codec.zstdDecompressSync) throw new Error('Transcript codec unavailable')
    if (query.offset !== undefined && (!Number.isSafeInteger(query.offset) || query.offset < 0 || query.skip)) {
      throw new RangeError('Invalid transcript offset')
    }
    const bounds = (total: number, count: number) => {
      const end = Math.min(total - (query.skip ?? 0), query.offset === undefined ? total : query.offset + count)
      return { start: Math.max(0, end - count), end: Math.max(0, end) }
    }
    const cacheKey = JSON.stringify([key, query.scrollback?.showThinking, query.scrollback?.showSubagents])
    let transient: CompiledDisplay['parts'] | undefined
    let direct: PageRange | undefined
    let sheet = this.documents.get(cacheKey)
    if (!sheet) {
      const epoch = this.epoch
      this.building = sessionIdentityKey(query.session)
      const source = await build()
      signal?.throwIfAborted()
      if (!Array.isArray(source)) {
        // A disposable compiler sends compressed pages over private IPC.
        // Only the requested range is ever decoded by the long-lived worker.
        if (this.epoch !== epoch) throw new Error('Transcript changed during compilation')
        signal?.throwIfAborted()
        sheet = { ...source.sheet, id: ++this.nextId, owner: this.building }
        try {
          this.store ??= TranscriptPageStore.open()
          for (const [part, bytes] of source.parts) this.store.write(sheet.id, part, bytes)
          this.bytes += sheet.bytes
        } catch {
          // Still serve this range if the temporary volume is unavailable.
          try { this.store?.release(sheet.id) } catch { /* Best effort after I/O failure. */ }
          transient = source.parts
        }
      } else {
        const projection = query.scrollback && indexScrollback(source, query.scrollback, hydrated)
        const rows = projection?.rows ?? source
        const starts = projection?.starts ?? rowStarts(rows)
        sheet = { id: ++this.nextId, owner: this.building, pages: [], bytes: 0, summary: { total: starts.length, directoryId: projection?.index.id, ...activity(source) } }
        const { start, end } = bounds(starts.length, query.count)
        direct = { ...sheet.summary, directory: projection?.index, start, rows: rows.slice(starts[start] ?? rows.length, starts[end] ?? rows.length) }
        if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
        if (starts.length) {
          const stored = await this.persist(sheet, starts, rows, projection?.index, serialize, epoch, signal)
          if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
          if (!stored) return direct
          this.bytes += sheet.bytes
        }
      }
    }
    if (!transient) {
      this.documents.delete(cacheKey)
      this.documents.set(cacheKey, sheet)
    }
    while (this.bytes > this.limit || this.documents.size > 32) {
      const oldest = this.documents.keys().next().value!
      this.store?.release(this.documents.get(oldest)!.id)
      this.bytes -= this.documents.get(oldest)!.bytes
      this.documents.delete(oldest)
    }
    if (direct) return direct
    const { start, end } = bounds(sheet.summary.total, query.count)
    if (!sheet.summary.total) {
      const id = sheet.summary.directoryId
      return { ...sheet.summary, start, rows: [], directory: id ? { id, entries: scrollbackEntries(0), task: null } : undefined }
    }
    const read = (part: number) => transient ? transient.get(part)! : this.store!.read(sheet.id, part)
    // A pane moving within this exact snapshot only needs the new page.
    const directory = query.scrollback && query.knownDirectory !== sheet.summary.directoryId
      ? deserialize(codec.zstdDecompressSync(read(-1))) as ScrollbackIndex : undefined
    const rows: PageRow[] = []
    let lo = 0, hi = sheet.pages.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (sheet.pages[mid]!.end <= start) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < sheet.pages.length; i++) {
      const page = sheet.pages[i]!
      if (page.start >= end) break
      const groups: PageRow[][] = deserialize(codec.zstdDecompressSync(read(page.start)))
      for (let j = Math.max(page.start, start); j < Math.min(end, page.end); j++) {
        for (const row of groups[j - page.start]) rows.push(row)
      }
    }
    return { ...sheet.summary, directory, start, rows }
  }

  // Used only in the disposable process. No SQLite connection crosses IPC.
  async compile(source: PageRow[], query: PageQuery): Promise<CompiledDisplay | undefined> {
    // @ts-ignore Bun-only private IPC
    const { serialize } = await import('bun:jsc')
    const projection = query.scrollback && indexScrollback(source, query.scrollback, hydrated)
    const rows = projection?.rows ?? source
    const starts = projection?.starts ?? rowStarts(rows)
    const sheet: Sheet = { id: 0, owner: '', pages: [], bytes: 0,
      summary: { total: starts.length, directoryId: projection?.index.id, ...activity(source) } }
    const parts = new Map<number, Uint8Array>()
    const ok = await this.encodePages(sheet, starts, rows, projection?.index, serialize,
      (part, bytes) => { parts.set(part, bytes) }, this.epoch)
    return ok ? { sheet, parts } : undefined
  }

  // Publish the directory only after the last write. Failed admission,
  // cancellation and concurrent invalidation must release every written part.
  private async persist(sheet: Sheet, starts: number[], rows: PageRow[], directory: ScrollbackIndex | undefined,
    serialize: (value: unknown) => ArrayBuffer, epoch: number, signal?: AbortSignal): Promise<boolean> {
    if (!this.store) {
      try { this.store = TranscriptPageStore.open() }
      catch { return false }
    }
    const store = this.store
    let committed = false
    try {
      committed = await this.encodePages(sheet, starts, rows, directory, serialize,
        (part, bytes) => store.write(sheet.id, part, bytes), epoch, signal)
      return committed
    } finally {
      if (!committed && store === this.store) store.release(sheet.id)
    }
  }

  private async encodePages(sheet: Sheet, starts: number[], rows: PageRow[], directory: ScrollbackIndex | undefined,
    serialize: (value: unknown) => ArrayBuffer, write: (part: number, bytes: Uint8Array) => void,
    epoch: number, signal?: AbortSignal): Promise<boolean> {
    signal?.throwIfAborted()
    if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
    if (directory) {
      const bytes = codec.zstdCompressSync(serialize(directory), { level: 1 })
      sheet.bytes += bytes.byteLength
      if (sheet.bytes > this.limit) return false
      write(-1, bytes)
    }
    const encode = (first: number, groups: PageRow[][]): boolean => {
      const raw = serialize(groups)
      // Compressed size says little about the cost of decoding repeated
      // tool output. Split on group boundaries, never inside a tool run.
      if (raw.byteLength > this.pageLimit) {
        if (groups.length === 1) return false
        const mid = groups.length >>> 1
        return encode(first, groups.slice(0, mid)) && encode(first + mid, groups.slice(mid))
      }
      const bytes = codec.zstdCompressSync(raw, { level: 1 })
      sheet.bytes += bytes.byteLength + 128
      if (sheet.bytes > this.limit) return false
      write(first, bytes)
      sheet.pages.push({ start: first, end: first + groups.length })
      return true
    }
    for (let i = 0; i < starts.length; i += width) {
      if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
      const groups = starts.slice(i, i + width).map((offset, j) => rows.slice(offset, starts[i + j + 1] ?? rows.length))
      if (!encode(i, groups)) return false
      if (i % (width * 8) === width * 7) await new Promise<void>(resolve => setImmediate(resolve))
      signal?.throwIfAborted()
    }
    if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
    return true
  }
}

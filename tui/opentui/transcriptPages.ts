import { TranscriptPageStore } from './transcriptPageStore'
import { indexScrollback, scrollbackGroups, scrollbackEntries, type ScrollbackIndex, type ScrollbackView } from './scrollbackDocument'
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
/** `earlierHidden`: a compaction dropped what came before, and it has not been loaded. */
export type DisplayRows = Iterable<PageRow> & { length: number; earlierHidden?: boolean }
export type PageRange = {
  directory?: ScrollbackIndex
  directoryId?: string
  rows: PageRow[]
  start: number
  total: number
  cardCount: number
  earlierHidden?: boolean
  errorVersion: string | null
  version: string
}

function hydrated(row: PageRow) {
  return deferTranscriptCardSearchText({ ...row.card }, row.blocks)
}

function hasError(row: PageRow) {
  return row.card.lines.some((line) => line.tone === 'result_error')
}

function activity(cardCount: number, last?: PageRow, error?: PageRow) {
  const errorVersion = error ? compactStableFingerprint([error.card.key, hydrated(error).searchText]) : null
  const version = compactStableFingerprint([cardCount, last?.card.key, last && hydrated(last).searchText, null])
  return { cardCount, errorVersion, version }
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
    const card =
      end > i + 1
        ? mergeSubagentRun(positions.slice(i, end).map((index) => hydrated(rows[index])))
        : rows[start].blocks
          ? hydrated(rows[start])
          : rows[start].card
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
type Build = () => Promise<DisplayRows | CompiledDisplay>
type Write = (part: number, bytes: Uint8Array) => void

function* lightweightGroups(rows: PageRow[]) {
  const starts = rowStarts(rows)
  for (let i = 0; i < starts.length; i++) yield rows.slice(starts[i], starts[i + 1])
}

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
      await new Promise<void>((resolve) => setImmediate(resolve))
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
  constructor(
    private limit = 32 * 1024 * 1024,
    private pageLimit = 1024 * 1024,
  ) {}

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
    const done = () => {
      this.building = undefined
    }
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
      const summary = activity(rows.length, rows.at(-1), rows.findLast(hasError))
      await packColdBodies(rows, signal)
      return { rows, total: rows.length, start: 0, earlierHidden: (rows as DisplayRows).earlierHidden, ...summary }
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
    const cacheKey = JSON.stringify([key, query.scrollback])
    let transient: CompiledDisplay['parts'] | undefined
    let direct: PageRange | undefined
    let sheet = this.documents.get(cacheKey)
    if (!sheet) {
      const epoch = this.epoch
      this.building = sessionIdentityKey(query.session)
      const source = await build()
      signal?.throwIfAborted()
      if ('sheet' in source) {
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
          try {
            this.store?.release(sheet.id)
          } catch {
            /* Best effort after I/O failure. */
          }
          transient = source.parts
        }
      } else {
        if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
        const id = ++this.nextId
        try {
          this.store ??= TranscriptPageStore.open()
        } catch {
          /* Direct delivery still works. */
        }
        const store = this.store
        let committed = false
        try {
          const result = await this.encodePages(source, query, serialize, store && ((part, bytes) => store.write(id, part, bytes)), epoch, signal)
          sheet = { ...result.sheet, id, owner: this.building }
          const { start, end } = bounds(sheet.summary.total, query.count)
          direct = { ...sheet.summary, directory: result.directory, start, rows: result.range(start, end) }
          if (!result.stored) return direct
          this.bytes += sheet.bytes
          committed = true
        } finally {
          if (!committed && store && store === this.store) {
            try {
              store.release(id)
            } catch {
              /* Best effort after I/O failure. */
            }
          }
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
    const read = (part: number) => (transient ? transient.get(part)! : this.store!.read(sheet.id, part))
    // A pane moving within this exact snapshot only needs the new page.
    const directory =
      query.scrollback && query.knownDirectory !== sheet.summary.directoryId ? (deserialize(codec.zstdDecompressSync(read(-1))) as ScrollbackIndex) : undefined
    const rows: PageRow[] = []
    let lo = 0,
      hi = sheet.pages.length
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
  async compile(source: DisplayRows, query: PageQuery): Promise<CompiledDisplay | undefined> {
    // @ts-ignore Bun-only private IPC
    const { serialize } = await import('bun:jsc')
    const parts = new Map<number, Uint8Array>()
    const { sheet, stored } = await this.encodePages(
      source,
      query,
      serialize,
      (part, bytes) => {
        parts.set(part, bytes)
      },
      this.epoch,
      undefined,
      false,
    )
    return stored ? { sheet, parts } : undefined
  }

  // One pass for both the compiler and the worker. Keep a batch, the
  // requested window and scalar activity state. Failed admission must
  // still deliver that window without another provider read.
  private async encodePages(
    source: DisplayRows,
    query: PageQuery,
    serialize: (value: unknown) => ArrayBuffer,
    write: Write | undefined,
    epoch: number,
    signal?: AbortSignal,
    direct = true,
  ) {
    const check = () => {
      signal?.throwIfAborted()
      if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
    }
    check()
    const pages: Page[] = []
    let bytesWritten = 0
    const store = (part: number, raw: ArrayBuffer) => {
      const bytes = codec.zstdCompressSync(raw, { level: 1 })
      bytesWritten += bytes.byteLength + (part < 0 ? 0 : 128)
      if (!write || bytesWritten > this.limit) return false
      try {
        write(part, bytes)
      } catch {
        return false
      } // The caller drops every partial write.
      return true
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
      if (!store(first, raw)) return false
      pages.push({ start: first, end: first + groups.length })
      return true
    }

    let last: PageRow | undefined
    let error: PageRow | undefined
    function* tracked() {
      for (const row of source) {
        last = row
        if (hasError(row)) error = row
        yield row
      }
    }
    const index = query.scrollback && indexScrollback(source.length, hydrated)
    const count = query.count === 'all' ? source.length : query.count
    // The final length is unknown until filtering and grouping finish.
    // Retain a circular tail ending at the requested offset or EOF.
    const capacity = count + (query.skip ?? 0)
    const stop = query.offset === undefined ? Infinity : query.offset + count
    const window: PageRow[][] = []
    let stored = !!write
    let batch: PageRow[][] = []
    let total = 0
    const groups = query.scrollback
      ? scrollbackGroups(tracked(), query.scrollback, hydrated)
      : lightweightGroups(Array.isArray(source) ? source : Array.from(tracked()))
    if (!query.scrollback && Array.isArray(source)) {
      last = source.at(-1)
      error = source.findLast(hasError)
    }
    for (const group of groups) {
      index?.append(group)
      if (direct && total < stop) window[total % capacity] = group
      total++
      if (stored) {
        batch.push(group)
        if (batch.length === width) {
          stored = encode(total - width, batch)
          batch = []
        }
      }
      if (total % (width * 8) === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve))
        check()
      }
    }
    check()
    if (stored && batch.length) stored = encode(total - batch.length, batch)
    const directory = index?.finish()
    if (stored && directory) stored = store(-1, serialize(directory))
    const sheet: Sheet = {
      id: 0,
      owner: '',
      pages,
      bytes: bytesWritten,
      summary: { total, directoryId: directory?.id, earlierHidden: source.earlierHidden, ...activity(source.length, last, error) },
    }
    function range(start: number, end: number) {
      const rows: PageRow[] = []
      for (let i = start; i < end; i++) for (const row of window[i % capacity]!) rows.push(row)
      return rows
    }
    return { sheet, directory, stored, range }
  }
}

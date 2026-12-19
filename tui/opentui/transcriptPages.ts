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
  skip?: number // projected rows after the requested range
}
export type PageRow = { packed?: PackedBody; card: TuiTranscriptCard; blocks?: ThreadedMessage['blocks'] }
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
type Page = { start: number; end: number; bytes: Uint8Array }
type Sheet = { owner: string; pages: Page[]; bytes: number; summary: Omit<PageRange, 'rows' | 'start'> }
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
    // Ordinary panes still navigate and annotate all cards. They do not
    // consume the source graph, nor need a second compressed display copy.
    if (query.count === 'all') {
      if (query.skip) throw new RangeError('Complete display reads cannot skip rows')
      const rows = await build()
      signal?.throwIfAborted()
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
    let direct: PageRange | undefined
    let sheet = this.documents.get(key)
    if (!sheet) {
      const epoch = this.epoch
      this.building = sessionIdentityKey(query.session)
      const rows = await build()
      signal?.throwIfAborted()
      const starts = rowStarts(rows)
      sheet = { owner: this.building, pages: [], bytes: 0, summary: { total: starts.length, ...activity(rows) } }
      // The requested rows already exist. Don't decompress our own reply.
      const end = Math.max(0, starts.length - (query.skip ?? 0))
      const start = Math.max(0, end - query.count)
      direct = { ...sheet.summary, start, rows: rows.slice(starts[start] ?? rows.length, starts[end] ?? rows.length) }
      const target = sheet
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
        target.bytes += bytes.byteLength + 128
        if (target.bytes > this.limit) return false
        target.pages.push({ start: first, end: first + groups.length, bytes })
        return true
      }
      for (let i = 0; i < starts.length; i += width) {
        if (this.epoch !== epoch) throw new Error('Transcript changed during page construction')
        const groups = starts.slice(i, i + width).map((offset, j) => rows.slice(offset, starts[i + j + 1] ?? rows.length))
        if (!encode(i, groups)) return direct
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
    if (direct) return direct
    const end = Math.max(0, sheet.summary.total - (query.skip ?? 0))
    const start = Math.max(0, end - query.count)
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
      const groups: PageRow[][] = deserialize(codec.zstdDecompressSync(page.bytes))
      for (let j = Math.max(page.start, start); j < Math.min(end, page.end); j++) {
        for (const row of groups[j - page.start]) rows.push(row)
      }
    }
    return { ...sheet.summary, start, rows }
  }
}

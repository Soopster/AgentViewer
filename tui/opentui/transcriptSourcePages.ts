import { sourcePagePool } from './transcriptSourceStore'
import { summarizeDeferredToolSource, type TuiTranscriptCard } from '../format'
import { findSessionPullRequest, type SessionPullRequest } from '../../lib/github/sessionPr'
import { installPackedBody } from './transcriptBodies'
import type { SessionMessage } from '../../lib/types'
import { rememberTaskRegistryBlocks, taskRegistryMessage } from '../../lib/taskRegistry'
import type { ThreadedMessage } from '../../lib/threading'
import { compactStableFingerprint } from '../../lib/compactFingerprint'

// Process-local structured clones only. Keep Bun dependencies out of Node
// callers of the service and out of the persisted transcript format.
type Codec = {
  zstdCompressSync(data: ArrayBuffer, options: { level: number }): Uint8Array
  zstdDecompressSync(data: Uint8Array): Uint8Array
  hash: { xxHash64(data: ArrayBuffer): bigint }
}
const bun = (globalThis as { Bun?: Codec }).Bun
const jsc: {
  serialize(data: unknown): ArrayBuffer
  deserialize(data: Uint8Array): unknown
} | undefined = bun && require('bun:jsc')

// Verify every field, including undefined, key order and nested tool input.
// Chunking bounds scratch space and avoids constructing a second full wire
// representation just to check an idle poll.
export function coldTranscriptFingerprint(rows: SessionMessage[]) {
  if (jsc && bun?.hash?.xxHash64) {
    try {
      let result = 'jsc'
      for (let start = 0; start < rows.length; start += 256) {
        const data = jsc.serialize(rows.slice(start, start + 256))
        result += ':' + data.byteLength + '.' + bun.hash.xxHash64(data).toString(36)
      }
      return result
    } catch { /* A provider extension may be outside the supported clone types. */ }
  }
  return compactStableFingerprint(rows)
}

type Field = 'content' | 'blocks' | 'body'
type Page = { field: Field; start: number; count: number; bytes: Uint8Array; lines?: number[]; chars?: number[] }
export type SourceDelivery = {
  rawMessages: SessionMessage[]
  threadedMessages: ThreadedMessage[]
  transcriptCards: TuiTranscriptCard[]
  sourcePages?: Page[]
  pullRequest?: SessionPullRequest | null
  toolSummaries?: Map<number, ReturnType<typeof summarizeDeferredToolSource>>
}

// The foreground reader mounts up to 120 cards plus one eight-card slide.
const tail = 128
const width = 64
const pageLimit = 512 * 1024
const minimumRows = 512
const batch = minimumRows - tail

// Small appends normally send just the changed suffix. Once another batch
// has settled, include it in that suffix once so growing sessions also page
// their history. Never skip an earlier edit, or widen an unchanged poll.
export function sourceDeliveryPrefix(shared: number, previous: number, next: number) {
  if (next <= previous || next < minimumRows || process.env.AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS === '0') return shared
  const prior = Math.max(0, Math.floor((previous - tail) / batch) * batch)
  return next >= prior + minimumRows ? Math.min(shared, prior) : shared
}

// These are new wire envelopes. Never change the worker's identity baseline.
// Raw and threaded arrays have independent offsets (e.g. a late tool result).
export function packTranscriptSource(
  rawMessages: SessionMessage[], threadedMessages: ThreadedMessage[], transcriptCards: TuiTranscriptCard[],
  fullThread = threadedMessages,
): SourceDelivery {
  if (!jsc || !bun?.zstdCompressSync || !bun.zstdDecompressSync
    || process.env.AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS === '0') return { rawMessages, threadedMessages, transcriptCards }
  // A patch can remove or replace the last PR, so summarize the complete
  // worker thread, including the part already delivered on an earlier read.
  const pullRequest = fullThread.length >= minimumRows ? findSessionPullRequest(fullThread) : undefined
  if (Math.max(rawMessages.length, threadedMessages.length, transcriptCards.length) < minimumRows) {
    return { rawMessages, threadedMessages, transcriptCards, pullRequest }
  }

  const raw = rawMessages.slice()
  const threaded = threadedMessages.slice()
  const cards = transcriptCards.slice()
  const sourcePages: Page[] = []
  const emptyTasks: ThreadedMessage['blocks'] = []
  function encode(field: Field, start: number, values: unknown[]) {
    const data = jsc!.serialize(values)
    if (data.byteLength > pageLimit) {
      if (values.length === 1) return
      const split = values.length >>> 1
      encode(field, start, values.slice(0, split))
      encode(field, start + split, values.slice(split))
      return
    }
    if (data.byteLength < 4096) return
    const bytes = bun!.zstdCompressSync(data, { level: 1 })
    // Account for the renderer's per-field locator as well as packed bytes.
    if (data.byteLength < 65536 && bytes.byteLength + values.length * 128 >= data.byteLength * 0.8) return
    if (field === 'body') {
      const lines = values.map((body, i) => body ? cards[start + i]!.expandedLines.length : -1)
      const chars = values.map((body, i) => body ? cards[start + i]!.markdownContent?.length ?? 0 : 0)
      sourcePages.push({ field, start, count: values.length, bytes, lines, chars })
      for (let i = 0; i < values.length; i++) {
        if (values[i]) cards[start + i] = { ...cards[start + i]!, expandedLines: [], codeBlocks: undefined, markdownContent: undefined }
      }
      return
    }
    sourcePages.push({ field, start, count: values.length, bytes })
    for (let i = start; i < start + values.length; i++) {
      if (field === 'blocks') {
        // Only the compact task projection travels alongside a packed row.
        const tasks = taskRegistryMessage(threaded[i]!).blocks
        threaded[i] = { ...threaded[i]!, blocks: tasks.length ? tasks : emptyTasks }
      } else {
        const row = raw[i]!
        if (Object.hasOwn(row.message, 'content')) raw[i] = { ...row, message: { ...row.message, content: '' } }
      }
    }
  }
  try {
    for (let i = 0; i < raw.length - tail; i += width) {
      encode('content', i, raw.slice(i, Math.min(i + width, raw.length - tail)).map(row => row.message.content))
    }
    for (let i = 0; i < threaded.length - tail; i += width) {
      encode('blocks', i, threaded.slice(i, Math.min(i + width, threaded.length - tail)).map(row => row.blocks))
    }
    for (let i = 0; i < cards.length - tail; i += width) {
      encode('body', i, cards.slice(i, Math.min(i + width, cards.length - tail)).map(card => {
        if ('deferredTool' in card || card.expandedLines[0]?.text.startsWith('tool TodoWrite')) return null
        const markdownContent = card.markdownContent
        if (markdownContent !== undefined && !markdownContent.trim()) return null
        if (!card.codeBlocks && card.expandedLines.length < 8 && (markdownContent?.length ?? 0) < 1024) return null
        return { expandedLines: card.expandedLines, codeBlocks: card.codeBlocks, markdownContent }
      }))
    }
    // Grouping reads headers for the entire history. Compute them while
    // the worker owns the source, before the renderer has to open a page.
    const toolSummaries: NonNullable<SourceDelivery['toolSummaries']> = new Map()
    if (threadedMessages.length === cards.length) {
      for (let i = 0; i < cards.length - tail; i++) {
        if ('deferredTool' in cards[i]! && cards[i]!.key === threadedMessages[i]!.uuid) {
          toolSummaries.set(i, summarizeDeferredToolSource(threadedMessages[i]!.blocks))
        }
      }
    }
    return { rawMessages: raw, threadedMessages: threaded, transcriptCards: cards, sourcePages, toolSummaries, pullRequest }
  } catch {
    return { rawMessages, threadedMessages, transcriptCards }
  }
}

// Real arrays and stable row objects keep indexing, iteration, deltas and
// metadata reads cheap. Only a body access decodes a page. Never retain a
// decoded history after an export or a plugin scan. Weak references preserve
// identity for a caller that is still holding an immutable block array.
type ResidentPage = { field: Field; data: number | Uint8Array; pool: typeof sourcePagePool }
type Slot = { page: ResidentPage; offset: number; live?: WeakRef<object> }
const slots = new WeakMap<object, Slot>()
const decoded = new WeakMap<ResidentPage, WeakRef<unknown[]>>()
export const sourcePageMetrics = {
  installed: { content: 0, blocks: 0, body: 0 },
  decoded: { content: 0, blocks: 0, body: 0 },
}

function readPage(page: ResidentPage) {
  let values = decoded.get(page)?.deref()
  if (!values) {
    sourcePageMetrics.decoded[page.field]++
    values = jsc!.deserialize(bun!.zstdDecompressSync(page.pool.read(page.data))) as unknown[]
    decoded.set(page, new WeakRef(values))
  }
  return values
}

function cardBody(page: ResidentPage, offset: number) {
  return () => readPage(page)[offset] as Pick<TuiTranscriptCard, 'expandedLines' | 'codeBlocks' | 'markdownContent'>
}

const property: PropertyDescriptor = {
  enumerable: true, configurable: true,
  get(this: object) {
    const slot = slots.get(this)!
    const existing = slot.live?.deref()
    if (existing) return existing
    const value = readPage(slot.page)[slot.offset]
    if (value && typeof value === 'object') slot.live = new WeakRef(value)
    return value
  },
  set(this: object, value: unknown) {
    const { page } = slots.get(this)!
    slots.delete(this)
    Object.defineProperty(this, page.field, { value, writable: true, enumerable: true, configurable: true })
  },
}

export function installTranscriptSource({ rawMessages, threadedMessages, transcriptCards, sourcePages }: SourceDelivery, pool = sourcePagePool) {
  if (!sourcePages) return
  for (const wire of sourcePages) {
    const page = pool.install(wire.field, wire.bytes)
    sourcePageMetrics.installed[page.field]++
    for (let offset = 0; offset < wire.count; offset++) {
      const index = wire.start + offset
      if (page.field === 'body') {
        const lines = wire.lines![offset]!
        if (lines >= 0) installPackedBody(transcriptCards[index]!, { lines, chars: wire.chars?.[offset], read: cardBody(page, offset) })
        continue
      }
      if (page.field === 'blocks') rememberTaskRegistryBlocks(threadedMessages[index]!, threadedMessages[index]!.blocks)
      const target = page.field === 'blocks' ? threadedMessages[index]! : rawMessages[index]!.message
      if (!Object.hasOwn(target, page.field)) continue
      slots.set(target, { page, offset })
      Object.defineProperty(target, page.field, property)
    }
  }
}

const pullRequests = new WeakMap<ThreadedMessage[], SessionPullRequest | null>()
export function rememberSourcePullRequest(thread: ThreadedMessage[], result: SourceDelivery['pullRequest']) {
  if (result !== undefined) pullRequests.set(thread, result)
}

export function readerPullRequest(thread: ThreadedMessage[]) {
  const cached = pullRequests.get(thread)
  return cached === undefined ? findSessionPullRequest(thread) : cached
}

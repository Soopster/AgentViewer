import { type RawPart, rawHeaders, type RawHeaders } from './rawTranscript'
import { durableCheckpoint } from './messageFingerprint'
import { installImages, setImagesAside, type SourceImages } from './sourceImages'
import { sourcePagePool } from './transcriptSourceStore'
import { summarizeDeferredToolSource, type TuiTranscriptCard } from '../format'
import { findSessionPullRequest, type SessionPullRequest } from '../../lib/github/sessionPr'
import { BODY_IMAGES, BODY_PATCH, installPackedBody, pageBodyFields, type PageBodyData } from './transcriptBodies'
import { isFilePart, type DeliveryFile, type PartBytes } from './deliveryFile'
import { PREPARED_TRANSCRIPTS } from './buildId'
import type { SessionMessage } from '../../lib/types'
import { threadHeaders, type ThreadPart } from './threadDocument'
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
const jsc:
  | {
      serialize(data: unknown): ArrayBuffer
      deserialize(data: Uint8Array): unknown
    }
  | undefined = bun && require('bun:jsc')

// Verify every field, including undefined, key order and nested tool input.
// Chunking bounds scratch space and avoids constructing a second full wire
// representation just to check an idle poll.
// Fingerprints live only for the lifetime of this worker. Store the tail
// first so same-length live edits can reject the snapshot in one chunk.
function coldChunks(rows: SessionMessage[], expected?: string) {
  if (jsc && bun?.hash?.xxHash64) {
    try {
      let result = 'jsc'
      let position = result.length
      if (expected !== undefined && !expected.startsWith(result)) return compactStableFingerprint(rows)
      for (let end = rows.length; end > 0; end -= 256) {
        const data = jsc.serialize(rows.slice(Math.max(0, end - 256), end))
        const chunk = ':' + data.byteLength + '.' + bun.hash.xxHash64(data).toString(36)
        if (expected === undefined) result += chunk
        else if (!expected.startsWith(chunk, position)) return null
        position += chunk.length
      }
      return expected === undefined ? result : position === expected.length ? expected : null
    } catch {
      /* A provider extension may be outside the supported clone types. */
    }
  }
  return compactStableFingerprint(rows)
}

export function coldTranscriptFingerprint(rows: SessionMessage[]) {
  return coldChunks(rows)!
}

export function matchesColdTranscript(rows: SessionMessage[], expected: string) {
  return coldChunks(rows, expected) === expected
}

type Field = 'content' | 'blocks' | 'body'
type Page = { start: number; count: number; bytes: PartBytes } & (
  | { field: 'content'; headers: RawHeaders }
  | { field: 'blocks'; thread: ReturnType<typeof threadHeaders> }
  | { field: 'body'; lines: Int32Array; chars: Uint32Array; fields: Uint8Array }
)
export type SourceDelivery = {
  rawMessages: SessionMessage[]
  threadedMessages: ThreadedMessage[]
  transcriptCards: TuiTranscriptCard[]
  sourcePages?: Page[]
  /** Where the parts that are not in the message are (deliveryFile.ts): a name when sent, and open once received. */
  partsFile?: string | DeliveryFile
  images?: SourceImages
  checkpoint?: ReturnType<typeof durableCheckpoint>
  pullRequest?: SessionPullRequest | null
  toolSummaries?: Map<number, ReturnType<typeof summarizeDeferredToolSource>>
}

// The foreground reader mounts up to 120 cards plus one eight-card slide.
// Where pages stay on disk (deliveryFile.ts) a session of any length is worth paging, and so are the
// source rows behind the last cards: the cards are what is drawn.
const tail = PREPARED_TRANSCRIPTS ? 32 : 128
const width = PREPARED_TRANSCRIPTS ? 32 : 64
const pageLimit = 512 * 1024
const minimumRows = PREPARED_TRANSCRIPTS ? 64 : 512
const TAIL_WIDTH = 4
/** Rows of the tail that together are smaller than this are sent as they are. */
const TAIL_PAGE_BYTES = 32 * 1024
const batch = minimumRows - tail

// Small appends normally send just the changed suffix. Once another batch
// has settled, include it in that suffix once so growing sessions also page
// their history. Never skip an earlier edit, or widen an unchanged poll.
export function sourceDeliveryPrefix(shared: number, previous: number, next: number) {
  if (next <= previous || next < minimumRows || process.env.BRUMBY_TUI_PAGED_TRANSCRIPTS === '0') return shared
  const prior = Math.max(0, Math.floor((previous - tail) / batch) * batch)
  return next >= prior + minimumRows ? Math.min(shared, prior) : shared
}

// These are new wire envelopes. Never change the worker's identity baseline.
// Raw and threaded arrays have independent offsets (e.g. a late tool result).
export function packTranscriptSource(...source: Parameters<typeof packPages>): SourceDelivery {
  return setImagesAside(packPages(...source))
}

function packPages(
  rawMessages: SessionMessage[],
  threadedMessages: ThreadedMessage[],
  transcriptCards: TuiTranscriptCard[],
  fullThread = threadedMessages,
  fullRaw = rawMessages,
): SourceDelivery {
  // A patch can remove or replace the last PR, so summarize the complete
  // worker thread, including the part already delivered on an earlier read.
  // Always, however short: left out, the renderer searches it on every open,
  // decoding the pages when only the raw side was long enough to be packed.
  const pullRequest = findSessionPullRequest(fullThread)
  if (!jsc || !bun?.zstdCompressSync || !bun.zstdDecompressSync || process.env.BRUMBY_TUI_PAGED_TRANSCRIPTS === '0')
    return { rawMessages, threadedMessages, transcriptCards, pullRequest }
  if (!PREPARED_TRANSCRIPTS && Math.max(rawMessages.length, threadedMessages.length, transcriptCards.length) < minimumRows) {
    return { rawMessages, threadedMessages, transcriptCards, pullRequest }
  }

  const raw = rawMessages.slice()
  const threaded = threadedMessages.slice()
  const cards = transcriptCards.slice()
  const sourcePages: Page[] = []
  function encode(field: Field, start: number, values: unknown[], atLeast = 4096) {
    const data = jsc!.serialize(values)
    if (data.byteLength > pageLimit) {
      if (values.length === 1 && !PREPARED_TRANSCRIPTS) return
      if (values.length > 1) {
        const split = values.length >>> 1
        encode(field, start, values.slice(0, split), atLeast)
        encode(field, start + split, values.slice(split), atLeast)
        return
      }
    }
    if (data.byteLength < atLeast) return
    const bytes = bun!.zstdCompressSync(data, { level: 1 })
    // Account for the renderer's per-field locator as well as packed bytes.
    if (data.byteLength < 65536 && bytes.byteLength + values.length * 128 >= data.byteLength * 0.8) return
    if (field === 'content') {
      sourcePages.push({ field, start, count: values.length, bytes, headers: rawHeaders(values as SessionMessage[]) })
      raw.fill(undefined!, start, start + values.length)
      return
    }
    if (field === 'body') {
      const lines = new Int32Array(values.length).fill(-1)
      const chars = new Uint32Array(values.length)
      const fields = new Uint8Array(values.length)
      sourcePages.push({ field, start, count: values.length, bytes, lines, chars, fields })
      for (let i = 0; i < values.length; i++) {
        if (!values[i]) continue
        const card = cards[start + i]!
        lines[i] = card.expandedLines.length
        chars[i] = card.markdownContent?.length ?? 0
        fields[i] = pageBodyFields(values[i] as TuiTranscriptCard)
        cards[start + i] = {
          ...card,
          expandedLines: [],
          codeBlocks: undefined,
          markdownContent: undefined,
          editDiff: fields[i]! & BODY_PATCH ? undefined : card.editDiff,
          images: fields[i]! & BODY_IMAGES ? undefined : card.images,
        }
      }
      return
    }
    sourcePages.push({ field, start, count: values.length, bytes, thread: threadHeaders(values as ThreadedMessage[]) })
    threaded.fill(undefined!, start, start + values.length)
  }
  try {
    for (let i = 0; i < raw.length - tail; i += width) {
      encode('content', i, raw.slice(i, Math.min(i + width, raw.length - tail)))
    }
    for (let i = 0; i < threaded.length - tail; i += width) {
      encode('blocks', i, threaded.slice(i, Math.min(i + width, threaded.length - tail)))
    }
    for (let i = 0; i < cards.length - tail; i += width) {
      encode(
        'body',
        i,
        cards.slice(i, Math.min(i + width, cards.length - tail)).map((card) => {
          if ('deferredTool' in card || card.expandedLines[0]?.text.startsWith('tool TodoWrite')) return null
          const markdownContent = card.markdownContent
          if (markdownContent !== undefined && !markdownContent.trim()) return null
          if (
            !card.editDiff &&
            (PREPARED_TRANSCRIPTS || !card.images?.length) &&
            !card.codeBlocks &&
            card.expandedLines.length < 8 &&
            (markdownContent?.length ?? 0) < 1024
          )
            return null
          return {
            expandedLines: card.expandedLines,
            codeBlocks: card.codeBlocks,
            markdownContent,
            editDiff: card.editDiff,
            // Set aside on their own (sourceImages.ts), not decoded with the text of 32 rows.
            images: PREPARED_TRANSCRIPTS ? undefined : card.images,
          }
        }),
      )
    }
    if (PREPARED_TRANSCRIPTS) {
      for (let i = Math.max(0, raw.length - tail); i < raw.length; i += TAIL_WIDTH) encode('content', i, raw.slice(i, i + TAIL_WIDTH), TAIL_PAGE_BYTES)
      for (let i = Math.max(0, threaded.length - tail); i < threaded.length; i += TAIL_WIDTH)
        encode('blocks', i, threaded.slice(i, i + TAIL_WIDTH), TAIL_PAGE_BYTES)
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
    const checkpoint = sourcePages.some((page) => page.field === 'content') ? durableCheckpoint(fullRaw) : undefined
    return { rawMessages: raw, threadedMessages: threaded, transcriptCards: cards, checkpoint, sourcePages, toolSummaries, pullRequest }
  } catch {
    return { rawMessages, threadedMessages, transcriptCards, pullRequest }
  }
}

/** A page's rows, straight from the wire. */
export function readDeliveryPage<T>(page: { bytes: PartBytes }): T[] {
  return jsc!.deserialize(bun!.zstdDecompressSync(page.bytes as Uint8Array)) as T[]
}

type ResidentPage = { field: Field; data: number | PartBytes; pool: { read(data: number | PartBytes): Uint8Array } }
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

function pageReader<T>(page: ResidentPage) {
  return () => readPage(page) as T[]
}

function cardBody(page: ResidentPage, offset: number) {
  return () => readPage(page)[offset] as PageBodyData
}

export function installTranscriptSource(delivery: SourceDelivery, pool = sourcePagePool) {
  const { transcriptCards, sourcePages } = delivery
  installImages(delivery, pool)
  const raw: RawPart[] = []
  const thread: ThreadPart[] = []
  for (const wire of sourcePages ?? []) {
    const page: ResidentPage = isFilePart(wire.bytes)
      ? { field: wire.field, data: wire.bytes, pool: delivery.partsFile as DeliveryFile }
      : pool.install(wire.field, wire.bytes)
    sourcePageMetrics.installed[page.field]++
    if (wire.field === 'content') {
      raw.push({ start: wire.start, count: wire.count, offset: 0, page: { headers: wire.headers, read: pageReader<SessionMessage>(page) } })
      continue
    }
    if (wire.field === 'blocks') {
      thread.push({ start: wire.start, count: wire.count, offset: 0, page: { headers: wire.thread, read: pageReader<ThreadedMessage>(page) } })
      continue
    }
    for (let offset = 0; offset < wire.count; offset++) {
      const lines = wire.lines[offset]!
      if (lines >= 0)
        installPackedBody(transcriptCards[wire.start + offset]!, {
          lines,
          chars: wire.chars[offset],
          fields: wire.fields[offset]!,
          read: cardBody(page, offset),
        })
    }
  }
  return { raw, thread }
}

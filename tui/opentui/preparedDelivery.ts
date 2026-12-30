// A reader's whole delivery, stored so the next open of an unchanged session is a file read
// (lib/preparedTranscripts.ts). Runs in the transcript worker only.
import { createHash } from 'node:crypto'
import { closeSync, openSync } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { openPreparedTranscript, writePreparedTranscript, PREPARED_FILE_BYTES, type PreparedKey } from '../../lib/preparedTranscripts'
import { readPluginSettings } from '../../lib/plugins/enablement'
import { localPluginDiscovery } from '../../lib/plugins/localPlugins'
import type { Session, SessionMessage } from '../../lib/types'
import type { SessionMessageWindow } from '../../lib/adapters/types'
import { PREPARED_TRANSCRIPTS, TUI_BUILD } from './buildId'
import { copyPartsFile, discardPartsFile, isFilePart, readPart as readFilePart, type PartBytes } from './deliveryFile'
import { installImages } from './sourceImages'
import { readDeliveryPage, type SourceDelivery } from './transcriptSourcePages'

type Codec = {
  version: string
  zstdCompressSync(data: ArrayBuffer, options: { level: number }): Uint8Array
  zstdDecompressSync(data: Uint8Array): Uint8Array
}
const bun = (globalThis as { Bun?: Codec }).Bun

/**
 * Cards are the output of this code, so they are only good for the code that made them. A bundle
 * knows which build it is; run from source nothing does, and nothing is stored.
 */
export const preparedDeliveries = PREPARED_TRANSCRIPTS && Boolean(bun?.zstdCompressSync)

export type PreparedDelivery = {
  revision: string
  /** Its shell diffs are still to be looked up. */
  provisional?: boolean
  /** The model the transcript names, for a session record that has none. */
  currentModel: string | null
  fingerprint: string
  turnDurationLabels?: Record<string, string>
  estimatedRetainedBytes?: number
  source: SourceDelivery
}

function preparedKey(session: Session, cardsVariant: string): PreparedKey {
  // Plugins and mods decide how some blocks are drawn.
  const plugins = createHash('sha256')
    .update(JSON.stringify([readPluginSettings(), localPluginDiscovery()]))
    .digest('hex')
  const provider = session.provider ?? 'claude'
  // A row that names no instance is the default one, which others name after the provider.
  return {
    sessionId: session.sessionId,
    variant: JSON.stringify([TUI_BUILD, bun!.version, provider, session.providerInstanceId ?? provider, cardsVariant, plugins]),
  }
}

function jsc(): { serialize(data: unknown): ArrayBuffer; deserialize(data: Uint8Array): unknown } {
  return require('bun:jsc')
}

// A file is its parts' lengths, the compressed rows, then each large page and image as it is. Those are
// compressed already, and are most of a long transcript: each is read once, into the buffer it is sent in.
const OWN_PART_BYTES = 2 * 1024
const MAX_PARTS = 100_000
type Bytes = Uint8Array<ArrayBuffer>

function mapBuffers(source: SourceDelivery, map: (bytes: Bytes) => PartBytes): SourceDelivery {
  return {
    ...source,
    ...(source.sourcePages && { sourcePages: source.sourcePages.map((page) => ({ ...page, bytes: map(page.bytes as Bytes) })) }),
    ...(source.images && { images: { ...source.images, data: source.images.data.map((bytes) => map(bytes as Bytes)) } }),
  }
}

/** Encode before sending: a delivery's page buffers are transferred, and gone from here after. */
export function encodePrepared(delivery: PreparedDelivery): Uint8Array | null {
  try {
    const parts: Uint8Array[] = []
    const source = mapBuffers(delivery.source, (bytes) => (bytes.byteLength < OWN_PART_BYTES ? bytes : ((parts.push(bytes) - 1) as never)))
    const rows = jsc().serialize({ ...delivery, source })
    if (rows.byteLength > PREPARED_FILE_BYTES * 4) return null
    parts.unshift(bun!.zstdCompressSync(rows, { level: 1 }))
    const lengths = Uint32Array.of(parts.length, ...parts.map((part) => part.byteLength))
    const file = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, lengths.byteLength))
    file.set(new Uint8Array(lengths.buffer))
    let at = lengths.byteLength
    for (const part of parts) {
      file.set(part, at)
      at += part.byteLength
    }
    return file
  } catch {
    return null
  }
}

export function storePrepared(session: Session, cardsVariant: string, bytes: Uint8Array): Promise<void> {
  return writePreparedTranscript(preparedKey(session, cardsVariant), bytes)
}

async function readPart(file: FileHandle, at: number, length: number): Promise<Bytes> {
  const part = new Uint8Array(length)
  for (let done = 0; done < length;) {
    const { bytesRead } = await file.read(part, done, length - done, at + done)
    if (!bytesRead) throw new Error('A prepared transcript ended early')
    done += bytesRead
  }
  return part
}

/** The rows, with numbers where their large buffers go. Null for another revision. */
async function readRows(file: FileHandle, revision: string) {
  const count = new Uint32Array((await readPart(file, 0, 4)).buffer)[0]!
  if (!count || count > MAX_PARTS) return null
  const lengths = new Uint32Array((await readPart(file, 4, count * 4)).buffer)
  const at = 4 + count * 4
  const delivery = jsc().deserialize(bun!.zstdDecompressSync(await readPart(file, at, lengths[0]!))) as PreparedDelivery
  return delivery.revision === revision ? { delivery, lengths, at } : null
}

/** With `inPlace` its large parts are left in a copy of the file, for the reader to take what it draws. */
export async function loadPrepared(session: Session, cardsVariant: string, revision: string, inPlace = false): Promise<PreparedDelivery | null> {
  return openPreparedTranscript(preparedKey(session, cardsVariant), async (file, name) => {
    const rows = await readRows(file, revision)
    if (!rows) return null
    const { delivery, lengths } = rows
    let at = rows.at + lengths[0]!
    if (inPlace && lengths.length > 1) {
      const partsFile = copyPartsFile(name, file.fd)
      if (!partsFile) return null
      const places = Array.from(lengths.subarray(1), (size) => ({ at: (at += size) - size, size }))
      return { ...delivery, source: { ...mapBuffers(delivery.source, (bytes) => (typeof bytes === 'number' ? places[bytes]! : bytes)), partsFile } }
    }
    const parts: Bytes[] = []
    for (const length of lengths.subarray(1)) {
      parts.push(await readPart(file, at, length))
      at += length
    }
    return { ...delivery, source: mapBuffers(delivery.source, (bytes) => (typeof bytes === 'number' ? parts[bytes]! : bytes)) }
  })
}

/** For one that is not sent after all. */
export function discardPrepared({ source }: PreparedDelivery): void {
  if (typeof source.partsFile === 'string') discardPartsFile(source.partsFile)
}

/** Without reading its pages and images. */
export async function hasPrepared(session: Session, cardsVariant: string, revision: string): Promise<boolean> {
  return (await openPreparedTranscript(preparedKey(session, cardsVariant), (file) => readRows(file, revision))) !== null
}

/** What preparedTail needs, in buffers of its own: sending a delivery takes the ones it came in. */
export function keepTailParts(delivery: PreparedDelivery, limit: number): PreparedDelivery {
  const { source } = delivery
  const offset = Math.max(0, source.rawMessages.length - limit)
  const { sourcePages, images, partsFile, ...rows } = source
  const file = typeof partsFile === 'string' ? openSync(partsFile, 'r') : undefined
  const own = (bytes: PartBytes) => (isFilePart(bytes) ? readFilePart(file!, bytes) : bytes.slice())
  try {
    return {
      ...delivery,
      source: {
        ...rows,
        threadedMessages: [],
        transcriptCards: [],
        sourcePages: sourcePages
          ?.filter((page) => page.field === 'content' && page.start + page.count > offset)
          .map((page) => ({ ...page, bytes: own(page.bytes) })),
        // Images are only set aside in rows that are on no page.
        images: images?.rows.rawMessages.some((row) => row >= offset)
          ? { ...images, data: images.data.map(own), rows: { rawMessages: images.rows.rawMessages, threadedMessages: [], transcriptCards: [] } }
          : undefined,
      },
    }
  } finally {
    if (file !== undefined) closeSync(file)
  }
}

/** The last `limit` messages, decoding only the pages they are on. */
export function preparedTail({ source, provisional }: PreparedDelivery, limit: number): SessionMessageWindow {
  const total = source.rawMessages.length
  const offset = Math.max(0, total - limit)
  installImages(source)
  const messages = source.rawMessages.slice(offset)
  for (const page of source.sourcePages ?? []) {
    if (page.field !== 'content' || page.start + page.count <= offset) continue
    const rows = readDeliveryPage<SessionMessage>(page)
    for (let i = Math.max(0, offset - page.start); i < page.count; i++) messages[page.start + i - offset] = rows[i]!
  }
  return { offset, total, messages, ...(provisional && { provisional }) }
}

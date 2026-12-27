// A reader's whole delivery, stored so the next open of an unchanged session is a file read
// (lib/preparedTranscripts.ts). Runs in the transcript worker only.
import { createHash } from 'node:crypto'
import { readPreparedTranscript, writePreparedTranscript, PREPARED_FILE_BYTES, type PreparedKey } from '../../lib/preparedTranscripts'
import { readPluginSettings } from '../../lib/plugins/enablement'
import { localPluginDiscovery } from '../../lib/plugins/localPlugins'
import type { Session, SessionMessage } from '../../lib/types'
import type { SessionMessageWindow } from '../../lib/adapters/types'
import { PREPARED_TRANSCRIPTS, TUI_BUILD } from './buildId'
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
  const plugins = createHash('sha256').update(JSON.stringify([readPluginSettings(), localPluginDiscovery()])).digest('hex')
  const provider = session.provider ?? 'claude'
  // A row that names no instance is the default one, which others name after the provider.
  return { sessionId: session.sessionId, variant: JSON.stringify([TUI_BUILD, bun!.version, provider, session.providerInstanceId ?? provider, cardsVariant, plugins]) }
}

function jsc(): { serialize(data: unknown): ArrayBuffer; deserialize(data: Uint8Array): unknown } { return require('bun:jsc') }

/** Encode before sending: a delivery's page buffers are transferred, and gone from here after. */
export function encodePrepared(delivery: PreparedDelivery): Uint8Array | null {
  try {
    const data = jsc().serialize(delivery)
    return data.byteLength > PREPARED_FILE_BYTES * 4 ? null : bun!.zstdCompressSync(data, { level: 1 })
  } catch { return null }
}

export function storePrepared(session: Session, cardsVariant: string, bytes: Uint8Array): Promise<void> {
  return writePreparedTranscript(preparedKey(session, cardsVariant), bytes)
}

export async function loadPrepared(session: Session, cardsVariant: string, revision: string): Promise<PreparedDelivery | null> {
  const bytes = await readPreparedTranscript(preparedKey(session, cardsVariant))
  if (!bytes) return null
  try {
    const delivery = jsc().deserialize(bun!.zstdDecompressSync(bytes)) as PreparedDelivery
    return delivery.revision === revision ? delivery : null
  } catch { return null }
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
  return { offset, total, messages, ...provisional && { provisional } }
}

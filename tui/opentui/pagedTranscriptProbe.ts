// Experiment only. Intercept the synthetic provider's real worker delivery
// before structured clone. Both modes keep the same worker cache policy.
import assert from 'node:assert/strict'
// @ts-ignore Bun-only in-process snapshot codec
import { serialize, deserialize } from 'bun:jsc'
import type { SessionMessage } from '../../lib/types'
import type { ThreadedMessage } from '../../lib/threading'
import type { TuiTranscriptCard } from '../format'

export type Page = { threadedMessages: ThreadedMessage[]; transcriptCards: TuiTranscriptCard[] }
export type Delivery = Page & { rawMessages: SessionMessage[] }
const codec = (
  globalThis as unknown as {
    Bun: {
      zstdCompressSync(input: ArrayBuffer, options: { level: number }): Uint8Array
      zstdDecompressSync(input: Uint8Array): Uint8Array
    }
  }
).Bun
const width = 64
const verify = process.env.PAGE_MODE === 'verify'
function pack(value: unknown): Uint8Array {
  const bytes = codec.zstdCompressSync(serialize(value), { level: 1 })
  if (verify) assert.deepEqual(unpack(bytes), value)
  return bytes
}
function unpack(bytes: Uint8Array) {
  return deserialize(codec.zstdDecompressSync(bytes))
}

function snapshot({ rawMessages, threadedMessages, transcriptCards }: Delivery) {
  // Balanced density with tools shown has one wire card per threaded row.
  assert.equal(threadedMessages.length, transcriptCards.length)
  const pages: Uint8Array[] = []
  const source: Uint8Array[] = []
  const prompts: number[] = []
  for (let i = 0; i < rawMessages.length; i += width) source.push(pack(rawMessages.slice(i, i + width)))
  for (let i = 0; i < transcriptCards.length; i += width) {
    pages.push(
      pack({
        threadedMessages: threadedMessages.slice(i, i + width),
        transcriptCards: transcriptCards.slice(i, i + width),
      }),
    )
  }
  transcriptCards.forEach((card, index) => {
    if (card.role === 'user' && card.category === 'conversation') prompts.push(index)
  })
  const bytes = [...source, ...pages].reduce((sum, page) => sum + page.byteLength, 0)
  return { pages, source, index: { bytes, count: transcriptCards.length, prompts: Uint32Array.from(prompts), pages: pages.length } }
}

const scope = globalThis as unknown as {
  onmessage(event: MessageEvent): void
  postMessage(value: unknown): void
}
const send = scope.postMessage.bind(scope)
const snapshots = new Map<number, ReturnType<typeof snapshot>>()
await import('./pinnedTranscriptWorker')
const handle = scope.onmessage
scope.postMessage = (value) => {
  const reply = value as Delivery & { id: number; ok: boolean }
  if (process.env.PAGE_MODE === 'full' || !reply.ok || !reply.transcriptCards) return send(value)
  const stored = snapshot(reply)
  snapshots.set(reply.id, stored)
  send({ id: reply.id, ok: true, index: stored.index, ...unpack(stored.pages.at(-1)!) })
}
scope.onmessage = (event) => {
  const request = event.data
  if (request.kind !== 'page') return handle(event)
  const stored = snapshots.get(request.id)!
  send({ ok: true, ...unpack(stored.pages[request.page]!) })
}
send({ ok: true })

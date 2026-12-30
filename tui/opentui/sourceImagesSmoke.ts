// Images cross to the renderer once, as bytes, and read back exactly from the message, the threaded
// message and the card. One read back wrong still draws as a picture that failed to load.
import assert from 'node:assert/strict'
import type { SessionMessage } from '../../lib/types'
import { buildThreadedMessages } from '../../lib/threading'
import { formatTranscriptCards } from '../format'
import { installTranscriptSource, packTranscriptSource } from './transcriptSourcePages'
import { SourcePagePool } from './transcriptSourceStore'

const png = Buffer.from(Array.from({ length: 30_000 }, (_, i) => (i * 7919) % 251)).toString('base64')
const wrapped = png.replace(/.{76}/g, '$&\n')
const small = Buffer.from('tiny').toString('base64')
const image = (data: string) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data } })
const row = (uuid: string, type: 'user' | 'assistant', content: unknown[]) =>
  ({
    type,
    uuid,
    session_id: 's',
    parent_tool_use_id: null,
    timestamp: new Date(1_700_000_000_000).toISOString(),
    message: { role: type, content },
  }) as unknown as SessionMessage
const raw = [
  row('a', 'user', [{ type: 'text', text: 'look' }, image(png), image(small)]),
  row('b', 'assistant', [{ type: 'tool_use', id: 't', name: 'Read', input: { file_path: '/x.png' } }]),
  row('c', 'user', [{ type: 'tool_result', tool_use_id: 't', content: [image(png), image(wrapped)] }]),
  row('d', 'assistant', [{ type: 'text', text: 'no picture' }]),
]
const threaded = buildThreadedMessages(raw)
const cards = formatTranscriptCards(threaded)
assert.ok(
  cards.some((card) => card.images?.length),
  'the fixture has cards with images',
)
const before = JSON.stringify([raw, threaded, cards.map((card) => card.images)])

const packed = packTranscriptSource(raw, threaded, cards)
assert.equal(JSON.stringify([raw, threaded, cards.map((card) => card.images)]), before, "the worker's own rows were changed")
assert.equal(packed.rawMessages[3], raw[3], 'a row without an image was copied')
assert.equal(packed.images?.data.length, 2, 'the same image is sent once')
const text = JSON.stringify([packed.rawMessages, packed.threadedMessages, packed.transcriptCards])
assert(!text.includes(png.slice(0, 200)), 'image text still crosses with the rows')

const wire = structuredClone(packed, { transfer: packed.images!.data.map((bytes) => (bytes as Uint8Array).buffer as ArrayBuffer) })
const pool = new SourcePagePool()
installTranscriptSource(wire, pool)
assert.equal(pool.usage().resident, 0, 'the bytes stay in memory')
assert(pool.usage().spilled > 0)
const after = () => JSON.stringify([wire.rawMessages, wire.threadedMessages, wire.transcriptCards.map((card) => card.images)])
assert.equal(after(), before)
assert.equal(after(), before, 'a second read differs')
assert.equal(JSON.stringify(structuredClone(wire.threadedMessages)), JSON.stringify(threaded), 'a row sent back to the worker lost its image')
assert.equal(packTranscriptSource(raw.slice(3), threaded.slice(-1), cards.slice(-1)).images, undefined)
console.log('source images smoke passed')

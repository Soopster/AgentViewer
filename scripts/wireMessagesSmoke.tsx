import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import MessageItem from '../components/MessageItem'
import { buildThreadedMessages } from '../lib/threading'
import { inlineImageRefs } from '../lib/web/inlineImageRefs'
import { messageImages, slimForWire, wireMedia } from '../lib/web/wireMessages'
import type { SessionMessage } from '../lib/types'

const data = Buffer.from('not really a png').toString('base64')
const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data } }
const svg = { type: 'image', source: { type: 'base64', media_type: 'image/svg+xml', data } }
const message = {
  type: 'user',
  uuid: 'u1',
  session_id: 's 1',
  message: {
    role: 'user',
    content: [{ type: 'thinking', thinking: 'x', signature: 'opaque' }, { type: 'tool_result', tool_use_id: 't', content: [image] }, image, svg],
  },
} as unknown as SessionMessage

const plain = JSON.stringify(slimForWire(message))
assert.ok(!plain.includes('opaque'), 'signatures are never sent')
assert.equal(messageImages((slimForWire(message).message as { content: unknown }).content).length, 2, 'without media=ref the bytes stay')

assert.equal(wireMedia('s 1', new URLSearchParams('provider=claude')), undefined)
const sent = slimForWire(message, wireMedia('s 1', new URLSearchParams('media=ref&provider=claude')))
const content = (sent.message as unknown as { content: Array<Record<string, any>> }).content
const url = content[2]!.source.url as string
assert.match(url, /^\/api\/sessions\/s%201\/messages\/u1\/image\?v=[^&]+&provider=claude$/)
assert.equal(content[1]!.content[0].source.url, url, 'images inside tool results are referenced too')
assert.equal(content[3]!.source.data, data, 'an SVG is never served by address')
assert.equal(slimForWire(message, wireMedia('s 1', new URLSearchParams('media=ref'))), sent, 'identity is kept between reads')

const threaded = buildThreadedMessages([{ ...sent, message: { role: 'user', content: [content[2]] } } as unknown as SessionMessage])
const html = renderToStaticMarkup(<MessageItem message={threaded[0]!} />)
assert.ok(html.includes(`src="${`${url}&size=shown`.replaceAll('&', '&amp;')}"`), 'the card shows the referenced image at its own size')
assert.ok(html.includes(`href="${url.replaceAll('&', '&amp;')}"`), 'and the original is a click away')

const before = globalThis.fetch
globalThis.fetch = async () => new Response(Buffer.from(data, 'base64'))
const [restored] = await inlineImageRefs([sent])
globalThis.fetch = before
assert.equal(JSON.stringify(restored).split(data).length - 1, 3, 'export gets every image back')
console.log('Wire messages: signatures dropped, images referenced, rendered and restored')

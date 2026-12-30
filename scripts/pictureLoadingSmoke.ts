// Pictures cost what is on screen, in both apps: read once on the web, one at a time in the terminal, and never for a row that has gone.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import type { SessionMessage } from '../lib/types'
import { shownImage } from '../lib/web/shownImages'
import { transcriptImage } from '../lib/web/transcriptImages'
import { imageKey } from '../lib/web/wireMessages'
import { takeClipboardPicture } from '../tui/opentui/clipboardPicture'
import { loadThumbnail } from '../tui/opentui/thumbnail'

const picture = (uuid: string, data: string) =>
  ({
    type: 'user',
    uuid,
    session_id: 's',
    provider: 'claude',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }] },
  }) as unknown as SessionMessage

for (const before of ['c', null]) {
  const session = `s${before}`
  let reads = 0
  const read = async () => {
    reads++
    return [picture('u1', 'AAAA'), picture('u2', 'BBBB')]
  }
  const ask = (uuid: string, data: string) => transcriptImage(session, uuid, imageKey(data), before, read)
  const both = await Promise.all([ask('u1', 'AAAA'), ask('u2', 'BBBB')])
  assert.deepEqual(
    both.map((image) => image?.bytes.toString('base64')),
    ['AAAA', 'BBBB'],
  )
  assert.ok(await ask('u1', 'AAAA'))
  assert.equal(reads, 1, 'each picture read the transcript again')
  assert.equal(await ask('u1', 'CCCC'), undefined)
}

// The web's card gets a picture no larger than it can show, and one that cannot be shrunk or would stop moving as it is.
{
  type Made = {
    png(): Made
    resize(width: number, height: number, options: { fit: 'fill' }): Made
    metadata(): Promise<{ width: number; height: number }>
    bytes(): Promise<Uint8Array<ArrayBuffer>>
  }
  const Image = (globalThis as unknown as { Bun: { Image: new (from: Uint8Array) => Made } }).Bun.Image
  const icon = new Uint8Array(readFileSync(new URL('../app/icon.png', import.meta.url)))
  const large = { bytes: await new Image(icon).resize(3000, 2000, { fit: 'fill' }).png().bytes(), mediaType: 'image/png' }
  const shown = await shownImage(large)
  assert.equal(shown.mediaType, large.bytes[25] === 2 ? 'image/jpeg' : 'image/webp', 'only WebP keeps what is see-through')
  assert.ok(shown.bytes.length < large.bytes.length / 2)
  assert.deepEqual(await new Image(shown.bytes).metadata().then(({ width, height }) => [width, height]), [1440, 960])
  const ordinary = { bytes: await new Image(icon).resize(1300, 900, { fit: 'fill' }).png().bytes(), mediaType: 'image/png' }
  const broken = { bytes: new Uint8Array(100_000), mediaType: 'image/png' }
  for (const same of [broken, ordinary, { ...large, mediaType: 'image/gif' }]) assert.equal(await shownImage(same), same)
}

// `sources` is read when a picture is, so a getter sees which are.
const png = `data:image/png;base64,${readFileSync(new URL('../app/icon.png', import.meta.url)).toString('base64')}`
const read: number[] = []
const sources = Object.defineProperties(
  [] as string[],
  Object.fromEntries(
    [0, 1, 2].map((index) => [
      index,
      {
        enumerable: true,
        get: () => {
          read.push(index)
          return png
        },
      },
    ]),
  ),
)
let gone = false
const size = { width: 40, height: 20 }
const first = loadThumbnail(sources, 0, size),
  second = loadThumbnail(sources, 1, size, {}, () => !gone),
  third = loadThumbnail(sources, 2, size)
gone = true
const shown = await first
assert.ok(shown && shown.width <= 40 && shown.height <= 20)
assert.ok(!read.includes(2), 'pictures were read together')
assert.equal(await second, undefined, 'a picture was read for a row that had gone')
const last = await third
assert.ok(last)
assert.ok(!read.includes(1))
shown.dispose()
last.dispose()
await assert.rejects(loadThumbnail(['data:image/png;base64,AAAA'], 0, size))
const after = await loadThumbnail(sources, 0, size)
assert.ok(after, 'one that failed held up the rest')
after.dispose()

// Shrunk to fit, in its own shape, and never enlarged.
const bun = (
  globalThis as unknown as { Bun: { Image: new (from: Uint8Array) => { resize(w: number, h: number): { jpeg(): { bytes(): Promise<Uint8Array> } } } } }
).Bun
const jpeg = async (w: number, h: number) =>
  `data:image/jpeg;base64,${Buffer.from(await new bun.Image(Buffer.from(png.split(',')[1]!, 'base64')).resize(w, h).jpeg().bytes()).toString('base64')}`
for (const [w, h, want] of [
  [924, 2000, [111, 240]],
  [300, 200, [300, 200]],
  [500, 400, [300, 240]],
] as const) {
  const image = await loadThumbnail([await jpeg(w, h)], 0, { width: 800, height: 240 })
  assert.ok(image)
  assert.deepEqual([image.width, image.height], want)
  image.dispose()
}

// A pasted photograph stays a JPEG, anything else becomes a PNG, and text is found without a single program being asked about pictures first.
type Clipboard = NonNullable<Parameters<typeof takeClipboardPicture>[0]>
const holding = (url: string | null) =>
  ({ hasClipboardImage: () => url !== null, fromClipboard: () => url && new bun.Image(Buffer.from(url.split(',')[1]!, 'base64')) }) as unknown as Clipboard
assert.equal((await takeClipboardPicture(holding(await jpeg(30, 20))))?.mimeType, 'image/jpeg')
const pasted = await takeClipboardPicture(holding(png))
assert.equal(pasted?.mimeType, 'image/png')
assert.equal(Buffer.from(pasted!.bytes).subarray(1, 4).toString(), 'PNG')
assert.equal(await takeClipboardPicture(holding(null)), null)
assert.ok(!/'swift'|pngpaste/.test(readFileSync('tui/opentui/app/clipboard.ts', 'utf8')), 'pasting text waits for programs that look for a picture')

// `<image>` keeps every pixel it is given, so only the component that shrinks them first may draw one.
const drawn = globSync('{tui/opentui,plugins}/**/*.tsx').filter((file) => !/[Ss]moke|Fixture|\/web\//.test(file) && /<image\s/.test(readFileSync(file, 'utf8')))
assert.deepEqual(drawn, ['tui/opentui/TranscriptImages.tsx'], 'draw pictures with TranscriptImages')
// It decodes a JPEG whole to say how big it is.
const asks = globSync('{tui/opentui,plugins}/**/*.{ts,tsx}').filter(
  (file) => !/[Ss]moke|\/web\//.test(file) && /\bimageInfo\(/.test(readFileSync(file, 'utf8')),
)
assert.deepEqual(asks, [], 'imageInfo decodes a picture in the app')
console.log('picture loading smoke passed')
process.exit(0)

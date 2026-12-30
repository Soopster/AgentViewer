// Pictures cost what is on screen, in both apps: read once on the web, one at a time in the terminal, and never for a row that has gone.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import type { SessionMessage } from '../lib/types'
import { transcriptImage } from '../lib/web/transcriptImages'
import { imageKey } from '../lib/web/wireMessages'
import { loadThumbnail } from '../tui/opentui/thumbnail'

const picture = (uuid: string, data: string) => ({ type: 'user', uuid, session_id: 's', provider: 'claude', parent_tool_use_id: null,
  message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }] } }) as unknown as SessionMessage

for (const before of ['c', null]) {
  const session = `s${before}`
  let reads = 0
  const read = async () => { reads++; return [picture('u1', 'AAAA'), picture('u2', 'BBBB')] }
  const ask = (uuid: string, data: string) => transcriptImage(session, uuid, imageKey(data), before, read)
  const both = await Promise.all([ask('u1', 'AAAA'), ask('u2', 'BBBB')])
  assert.deepEqual(both.map(image => image?.bytes.toString('base64')), ['AAAA', 'BBBB'])
  assert.ok(await ask('u1', 'AAAA'))
  assert.equal(reads, 1, 'each picture read the transcript again')
  assert.equal(await ask('u1', 'CCCC'), undefined)
}

// `sources` is read when a picture is, so a getter sees which are.
const png = `data:image/png;base64,${readFileSync(new URL('../app/icon.png', import.meta.url)).toString('base64')}`
const read: number[] = []
const sources = Object.defineProperties([] as string[], Object.fromEntries([0, 1, 2].map(index => [index, { enumerable: true, get: () => { read.push(index); return png } }])))
let gone = false
const size = { width: 40, height: 20 }
const first = loadThumbnail(sources, 0, size), second = loadThumbnail(sources, 1, size, {}, () => !gone), third = loadThumbnail(sources, 2, size)
gone = true
const shown = await first
assert.ok(shown && shown.width <= 40 && shown.height <= 20)
assert.ok(!read.includes(2), 'pictures were read together')
assert.equal(await second, undefined, 'a picture was read for a row that had gone')
const last = await third
assert.ok(last)
assert.ok(!read.includes(1))
shown.dispose(); last.dispose()
await assert.rejects(loadThumbnail(['data:image/png;base64,AAAA'], 0, size))
const after = await loadThumbnail(sources, 0, size)
assert.ok(after, 'one that failed held up the rest')
after.dispose()

// `<image>` keeps every pixel it is given, so only the component that shrinks them first may draw one.
const drawn = globSync('{tui/opentui,plugins}/**/*.tsx').filter(file => !/[Ss]moke|Fixture|\/web\//.test(file) && /<image\s/.test(readFileSync(file, 'utf8')))
assert.deepEqual(drawn, ['tui/opentui/TranscriptImages.tsx'], 'draw pictures with TranscriptImages')
console.log('picture loading smoke passed')
process.exit(0)

// What keeps the app under 50MB: the guard's order of work, and the helper process that does what needs more.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { deflateSync } from 'node:zlib'
import { thumbnailElsewhere } from './bulkReadClient'
import { footprintReader } from './footprint'
import { CEILING_BYTES, createMemoryCeiling, memoryLevers } from './memoryCeiling'
import { loadThumbnail } from './thumbnail'

const MB = 1024 * 1024
let bytes: number | null = 30 * MB,
  now = 0,
  drawn = true
const pulled: string[] = []
const note = (name: string) => () => {
  pulled.push(name)
}
const options = {
  drawn: () => drawn,
  dropCaches: note('caches'),
  release: note('code'),
  collect: () => {
    drawn = false
    pulled.push('main')
  },
}
const levers = memoryLevers({ ...options, worker: { collect: note('worker'), release: note('worker code') } })
assert.ok(
  levers.every((lever, i) => lever.from < CEILING_BYTES && (!i || lever.from > levers[i - 1]!.from)),
  'the cheapest comes first, and all before the ceiling',
)
assert.deepEqual(
  memoryLevers({ ...options, hiddenWindows: { any: () => true, rest: () => {} } }).map((lever) => lever.name),
  ['collect', 'rest-windows', 'drop-caches', 'release'],
  "a worker in its own process has nothing of this one's to give back",
)
const ceiling = createMemoryCeiling(
  () => bytes,
  levers,
  () => now,
)
const look = (at: number, megabytes: number | null) => {
  now = at
  bytes = megabytes === null ? null : megabytes * MB
  pulled.length = 0
  return ceiling.check()
}

assert.equal(look(0, 40), false)
assert.deepEqual(pulled, [], 'nothing is done with room to spare')
assert.equal(look(100, 44), true, 'it looks again sooner when little is left')
assert.deepEqual(pulled, ['worker'], 'one at a time')
look(125, 44)
assert.deepEqual(pulled, ['main'])
look(5_000, 44)
assert.deepEqual(pulled, [], 'an app that draws nothing is left alone, however long it is near the ceiling')
drawn = true
look(5_050, 44)
assert.deepEqual(pulled, ['main'], 'one that draws is collected again')
drawn = true
look(5_500, 44)
assert.deepEqual(pulled, [], 'but not twice a second')
look(6_100, 41)
drawn = false
look(6_200, 44)
assert.deepEqual(pulled, ['worker'], 'it is for new memory')
look(6_300, 40)
const order: string[] = []
drawn = true
for (let at = 60_000; at < 60_200; at += 25) {
  look(at, 49.5)
  order.push(...pulled)
}
assert.deepEqual(order, ['worker', 'main', 'worker code', 'caches', 'main', 'code'])
assert.equal(look(70_000, null), false)

const read = await footprintReader()
if (process.platform === 'darwin' || process.platform === 'linux') {
  const before = read()!
  assert.ok(before > MB && before < 2048 * MB, `not a footprint: ${before}`)
  const held = new Uint8Array(64 * MB).fill(1)
  assert.ok(read()! - before > 48 * MB, 'memory in use is not counted')
  assert.equal(held.length, 64 * MB)
}

// A large picture is decoded elsewhere, and comes back at the size it is shown.
const chunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type), data]),
    length = Buffer.alloc(4),
    crc = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  crc.writeUInt32BE(Number((globalThis as unknown as { Bun: { hash: { crc32(data: Uint8Array): number } } }).Bun.hash.crc32(body)))
  return Buffer.concat([length, body, crc])
}
const [width, height] = [3840, 2160]
const header = Buffer.alloc(13)
header.writeUInt32BE(width)
header.writeUInt32BE(height, 4)
header.set([8, 2], 8)
const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(Buffer.alloc((width * 3 + 1) * height))),
  chunk('IEND', Buffer.alloc(0)),
])
const helpers = () => spawnSync('pgrep', ['-P', String(process.pid)], { encoding: 'utf8' }).stdout.trim()
const elsewhere = await thumbnailElsewhere({ bytes: png, width: 800, height: 240 })
assert.ok(elsewhere && elsewhere.byteLength < 100_000, 'it came back whole')
if (process.platform !== 'win32') assert.ok(helpers(), 'it was decoded here')
const shown = await loadThumbnail([`data:image/png;base64,${png.toString('base64')}`], 0, { width: 800, height: 240 })
assert.ok(shown)
assert.deepEqual([shown.width, shown.height], [427, 240])
shown.dispose()
await assert.rejects(loadThumbnail([`data:image/png;base64,${Buffer.from('not a picture').toString('base64')}`], 0, { width: 8, height: 8 }))
await new Promise((resolve) => setTimeout(resolve, 2_500))
if (process.platform !== 'win32') assert.equal(helpers(), '', 'the helper stays after its last job')
console.log('memory ceiling smoke passed')
process.exit(0)

// Pages read back as written while others come and go, and released space is used again. A page
// given another's space reads as someone else's transcript.
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { TranscriptPageStore } from './transcriptPageStore'

const folders = () => readdirSync(tmpdir()).filter((name) => name.startsWith('brumby-pages-')).length
const before = folders()
const store = TranscriptPageStore.open()
if (process.platform !== 'win32') assert.equal(folders(), before, 'the file kept a name')
let seed = 1
const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit
const held = new Map<number, Uint8Array[]>()
let live = 0,
  peak = 0
for (let step = 1; step <= 3000; step++) {
  if (held.size && random(100) < 48) {
    const doc = [...held.keys()][random(held.size)]!
    live -= held.get(doc)!.reduce((sum, page) => sum + page.length, 0)
    held.delete(doc)
    store.release(doc)
  } else {
    const pages = Array.from({ length: 1 + random(3) }, () => new Uint8Array(random(5000)).fill(step % 251))
    pages.forEach((page, part) => store.write(step, part, page))
    held.set(step, pages)
    live += pages.reduce((sum, page) => sum + page.length, 0)
    peak = Math.max(peak, live)
  }
  if (step % 50 === 0) for (const [doc, pages] of held) pages.forEach((page, part) => assert.deepEqual(store.read(doc, part), page))
}
const { end, free } = store as unknown as { end: number; free: { at: number; size: number }[] }
assert(end < peak * 1.5, `released space is not reused: ${end} bytes for at most ${peak}`)
assert(
  free.every((gap, i) => !i || free[i - 1]!.at + free[i - 1]!.size < gap.at),
  'free space is out of order, or in touching pieces',
)
assert.throws(() => store.write([...held.keys()][0]!, 0, new Uint8Array(1)), /already/)
assert.throws(() => store.read(999_999, 0), /missing/)
for (const doc of [...held.keys()]) store.release(doc)
assert.equal((store as unknown as { end: number }).end, 0, 'an empty store keeps its size')
store.close()
store.close()
assert.equal(folders(), before)
console.log('transcript page store smoke passed')

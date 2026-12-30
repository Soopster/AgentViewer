// When the transcript worker collects: walking down a list costs one collection at its end, a large
// burst does not wait for that, and a heap that has not grown is left alone (isolateMemory.ts).
import assert from 'node:assert/strict'
import { createIdleCollector } from './isolateMemory'

const MB = 1024 * 1024
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let heap = 0
let collections = 0
const collector = createIdleCollector(
  20,
  { laterMs: 120, soonBytes: 32 * MB },
  () => {
    collections++
    heap = 0
  },
  () => heap,
)

for (let session = 0; session < 5; session++) {
  heap += 5 * MB
  collector.worked()
  await wait(40)
}
assert.equal(collections, 0, 'collected between two sessions')
await wait(150)
assert.equal(collections, 1, 'what browsing left behind was never collected')

heap = 40 * MB
collector.worked()
await wait(60)
assert.equal(collections, 2, 'a large burst waited for the long quiet')

heap = 2 * MB
collector.worked()
await wait(200)
assert.equal(collections, 2, 'collected a heap that had not grown')
console.log('idle collector smoke passed')

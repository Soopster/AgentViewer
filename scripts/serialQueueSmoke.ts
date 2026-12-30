// Serial queues must run in order, survive a failed job, and let go of finished ones.
import assert from 'node:assert/strict'
import { createHook, executionAsyncId } from 'node:async_hooks'
import { createSerialQueue } from '../lib/serialQueue'

const queue = createSerialQueue()
const order: string[] = []
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const slow = queue(async () => {
  await wait(10)
  order.push('slow')
  return 1
})
const failed = queue(async () => {
  order.push('failed')
  throw new Error('no')
})
const last = queue(() => {
  order.push('last')
  return 3
})
assert.equal(await slow, 1)
await assert.rejects(failed, /no/)
assert.equal(await last, 3)
assert.deepEqual(order, ['slow', 'failed', 'last'])

// What React's development build records: each promise points at the one that triggered it. The
// longest such chain must not grow with the number of jobs an otherwise idle queue has run.
const depth = new Map<number, number>()
let deepest = 0
const hook = createHook({
  init(id, type, trigger) {
    if (type !== 'PROMISE' || trigger === executionAsyncId()) return
    const next = (depth.get(trigger) ?? 0) + 1
    depth.set(id, next)
    deepest = Math.max(deepest, next)
  },
})
async function deepestAfter(run: (job: () => void) => Promise<unknown>): Promise<number> {
  depth.clear()
  deepest = 0
  hook.enable()
  for (let i = 0; i < 200; i++) await run(() => {})
  hook.disable()
  return deepest
}
let tail: Promise<unknown> = Promise.resolve()
const chained = await deepestAfter((job) => (tail = tail.then(job)))
assert.ok(chained >= 200, `the probe sees a chained tail (${chained})`)
const queued = await deepestAfter(createSerialQueue())
assert.ok(queued < 10, `an idle queue starts afresh (${queued})`)
console.log(`serial queue smoke passed (chained tail ${chained} deep, queue ${queued})`)

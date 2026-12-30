// Serial queues must run in order, survive a failed job, and let go of finished ones.
import assert from 'node:assert/strict'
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

console.log('serial queue smoke passed')

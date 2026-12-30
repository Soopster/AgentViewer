import assert from 'node:assert/strict'
import { sharedSessionListRead } from './sessionListPoll'
import { SESSION_REFRESH_MS } from './app/timing'

let calls = 0
const read = sharedSessionListRead(async (provider, instance) => {
  calls++
  if (instance === 'broken') throw new Error('offline')
  return [{ sessionId: String(calls) }]
})
const clock = Date.now
let now = clock()
try {
  Date.now = () => now
  const first = read('claude', 'work')
  assert.equal(read('claude', 'work', true), first)
  await first
  now += SESSION_REFRESH_MS - 1
  assert.equal(read('claude', 'work', true), first)
  assert.notEqual(read('claude', 'personal', true), first)
  assert.notEqual(read('codex', 'work', true), first)
  now++
  const next = read('claude', 'work', true)
  assert.notEqual(next, first)
  assert.notEqual(read('claude', 'work'), next, 'explicit refresh after a mutation must be fresh')
  await assert.rejects(read('codex', 'broken', true), /offline/)
  await assert.rejects(read('codex', 'broken', true), /offline/)
  assert.equal(calls, 7)
} finally {
  Date.now = clock
}
console.log('Session list reuse, expiry, identity, explicit refresh and retry passed')

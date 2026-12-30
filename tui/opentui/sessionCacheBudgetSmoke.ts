import assert from 'node:assert/strict'
import { DISCARDED_TRANSCRIPT_BYTES, mainTranscriptBudget, SessionCacheBudget, TRANSCRIPT_CACHE_BYTES } from './sessionCacheBudget'
import { retainTranscriptSession } from './threadingWorkerClient'
import { sessionIdentityKey } from './sessionIdentity'
import { TranscriptDetailCache } from './transcriptDetailCache'
import type { TuiSessionDetail } from '../../lib/tui/service'
const renderer = new SessionCacheBudget(100)
const worker = new SessionCacheBudget(100)
const updates: number[] = []
renderer.onHeadroom((bytes) => {
  updates.push(bytes)
  worker.trim(() => {}, bytes)
})
worker.touch('warm', 50)
worker.touch('live', 40)
worker.retain('live')
renderer.touch('a', 10)
renderer.touch('b', 45)
await Promise.resolve()
assert.deepEqual(updates, [45])
assert.equal(worker.bytes, 40)
renderer.touch('a', 90)
await Promise.resolve()
assert.equal(worker.bytes, 40, 'a pinned in-flight read remains protected')
worker.release('live')
assert.equal(
  worker.trim(() => {}, renderer.headroom),
  40,
)
renderer.forget('a')
await Promise.resolve()
assert.deepEqual(updates, [45, 0, 55])
const budget = new SessionCacheBudget(100)
const first = new TranscriptDetailCache(budget)
const second = new TranscriptDetailCache(budget)
const payload = (bytes: number) => ({ estimatedRetainedBytes: bytes }) as TuiSessionDetail
first.set('a', payload(60))
second.set('a', payload(60))
assert.equal(budget.bytes, 60, 'shared representations account for one session')
budget.retain('a')
first.set('b', payload(60))
assert.ok(first.has('a') && second.has('a'), 'visible session survives warm eviction')
assert.ok(!first.has('b'))
budget.release('a')
first.set('c', payload(60))
assert.ok(!first.has('a') && !second.has('a'), 'eviction releases every cache owner')
assert.equal(budget.bytes, 60)
budget.retain('c')
budget.retain('c')
budget.release('c')
first.set('d', payload(60))
assert.ok(first.has('c') && !first.has('d'), 'leases are reference counted')
budget.release('c')
budget.touch('large', 140)
budget.retain('large')
assert.equal(budget.trim(), 60, 'count only the unpinned payload released')
assert.equal(budget.trim(), 0, 'a pinned oversized transcript must not trigger collection')
budget.release('large')
assert.equal(budget.trim(), 140, 'report the oversized release once')
assert.equal(budget.trim(), 0)

// Exercise the renderer policy without starting a worker or allocating a
// large transcript. A new reader should postpone pending cleanup even if
// its own payload fits comfortably in the cache.
const runtime = (globalThis as unknown as { Bun: { shrink(): void; gc(sync: boolean): void } }).Bun
const originalShrink = runtime.shrink,
  originalGc = runtime.gc
let cleanups = 0
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
try {
  runtime.gc = () => {
    cleanups++
  }
  runtime.shrink = () => {
    throw new Error('Bun.shrink drops all compiled code, so the next render is a slow one: collect with Bun.gc')
  }
  const large = { provider: 'codex' as const, sessionId: 'large' }
  const release = retainTranscriptSession(large)
  mainTranscriptBudget.touch(sessionIdentityKey(large), TRANSCRIPT_CACHE_BYTES + 1)
  release()
  assert.equal(cleanups, 0)
  await delay(750)
  const releaseNext = retainTranscriptSession({ ...large, sessionId: 'next' })
  await delay(750)
  assert.equal(cleanups, 0, 'navigation must postpone renderer cleanup')
  await delay(750)
  assert.equal(cleanups, 1, 'large eviction should trigger one idle cleanup')
  releaseNext()

  for (let i = 0; i < 3; i++) {
    const close = retainTranscriptSession(large)
    mainTranscriptBudget.touch(sessionIdentityKey(large), TRANSCRIPT_CACHE_BYTES + 1)
    close()
  }
  await delay(750)
  const closeLast = retainTranscriptSession(large)
  await delay(750)
  assert.equal(cleanups, 2, 'continuous navigation must not defer cleanup indefinitely')
  closeLast()

  // Ordinary sessions are a few MB each: no single eviction is large, and together they are.
  await delay(1500)
  cleanups = 0
  mainTranscriptBudget.touch('visible', TRANSCRIPT_CACHE_BYTES)
  mainTranscriptBudget.retain('visible')
  const evictSmall = () => {
    const small = { ...large, sessionId: 'small' }
    const close = retainTranscriptSession(small)
    mainTranscriptBudget.touch(sessionIdentityKey(small), DISCARDED_TRANSCRIPT_BYTES * 0.4)
    close()
  }
  evictSmall()
  evictSmall()
  await delay(1500)
  assert.equal(cleanups, 0, 'a little garbage is not worth a collection')
  evictSmall()
  await delay(1500)
  assert.equal(cleanups, 1, 'small evictions add up to one cleanup')
} finally {
  runtime.shrink = originalShrink
  runtime.gc = originalGc
}
console.log('Session cache budget passed with coordinated eviction, visibility leases and idle cleanup')

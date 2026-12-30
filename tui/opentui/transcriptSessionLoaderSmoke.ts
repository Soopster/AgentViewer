import assert from 'node:assert/strict'
import { registerBlockParser } from '../../lib/blockRegistry'
import type { Session } from '../../lib/types'
import type { TuiSessionDetail } from '../../lib/tui/service'
import { TranscriptSessionLoader, type TranscriptObserver } from './transcriptSessionLoader'
const session = { provider: 'claude', sessionId: 'one' } as Session
const pending: { resolve: (value: TuiSessionDetail) => void; reject: (error: Error) => void }[] = []
const loader = new TranscriptSessionLoader(() => new Promise((resolve, reject) => pending.push({ resolve, reject })), 2)
const first = loader.read(session, 'balanced', true, 1)
assert.equal(loader.read(session, 'balanced', true, 1), first, 'simultaneous same-revision reads must share work')
const newer = loader.read(session, 'balanced', true, 2)
await Promise.resolve()
const oldDetail = { marker: 'old' } as unknown as TuiSessionDetail
const newDetail = { marker: 'new' } as unknown as TuiSessionDetail
pending[1]!.resolve(newDetail)
await newer
pending[0]!.resolve(oldDetail)
await first
assert.equal(loader.peek(session, 'balanced', true)?.detail, newDetail, 'late older completion must not overwrite newer data')
assert.equal(loader.peek(session, 'balanced', false), undefined, 'tool variants must not collide')
const invalidated = loader.read(session, 'balanced', true, 3)
await Promise.resolve()
loader.invalidate(session)
pending[2]!.resolve(oldDetail)
await invalidated
assert.equal(loader.peek(session, 'balanced', true), undefined, 'invalidated in-flight reads must not repopulate cache')
const failure = loader.read(session, 'balanced', true, 4)
await Promise.resolve()
pending[3]!.reject(new Error('offline'))
await assert.rejects(failure, /offline/)
const retry = loader.read(session, 'balanced', true, 4)
await Promise.resolve()
pending[4]!.resolve(newDetail)
await retry
assert.equal(loader.peek(session, 'balanced', true)?.detail, newDetail)
const staleParsers = loader.read(session, 'balanced', true, 4)
const removeParser = registerBlockParser({ id: 'loader-fixture', find: () => [] })
try {
  assert.equal(loader.peek(session, 'balanced', true), undefined, 'a parser change invalidates cached detail for the same provider revision')
  assert.equal(loader.hasCurrentParsers(newDetail), false)
  const refreshed = loader.read(session, 'balanced', true, 4)
  assert.notEqual(refreshed, staleParsers, 'a request made under old parsers cannot satisfy a new read')
  await Promise.resolve()
  pending[6]!.resolve(newDetail)
  await refreshed
  pending[5]!.resolve(oldDetail)
  await staleParsers
  assert.equal(loader.peek(session, 'balanced', true)?.detail, newDetail)
  assert.equal(loader.hasCurrentParsers(newDetail), true)
} finally {
  removeParser()
}
console.log('Transcript session loader: deduplication, revision races, variant isolation, invalidation, and retry passed')

const bounded = new TranscriptSessionLoader(async () => newDetail, 2)
const second = { ...session, sessionId: 'two' }
const third = { ...session, sessionId: 'three' }
await bounded.read(session, 'balanced', true, 1)
await bounded.read(second, 'balanced', true, 1)
bounded.peek(session, 'balanced', true)
await bounded.read(third, 'balanced', true, 1)
assert.equal(bounded.peek(second, 'balanced', true), undefined, 'least recently used payload must be evicted')
assert.ok(bounded.peek(session, 'balanced', true))
const otherWorkspace = new TranscriptSessionLoader(async () => oldDetail)
assert.equal(otherWorkspace.peek(session, 'balanced', true), undefined, 'workspace instances must not share payloads')
console.log('Transcript session loader: bounded cache and workspace isolation passed')

// Two adjacent tabs exceed the byte limit together. A fresh mount can still
// find the previous detail while another consumer holds it.
const a = { ...oldDetail, estimatedRetainedBytes: 60 }
const b = { ...newDetail, estimatedRetainedBytes: 60 }
const tabs = new TranscriptSessionLoader(async (target) => (target === session ? a : b), 8, 100)
const observer: TranscriptObserver = {
  session,
  density: 'balanced' as const,
  tools: true,
  revision: () => 1,
  active: () => false,
  priority: () => 0,
  shouldYield: () => false,
  onDetail: () => {},
  onError: (error) => {
    throw error
  },
}
async function alternate() {
  await tabs.read(session, 'balanced', true, 1)
  await tabs.read(second, 'balanced', true, 1)
  assert.equal(tabs.peek(session, 'balanced', true), undefined)
  assert.equal(tabs.stats.estimatedBytes, 60)
}
function mount(options: Partial<TranscriptObserver>, expected?: TuiSessionDetail) {
  const seen: TuiSessionDetail[] = []
  const stop = tabs.observe({ ...observer, ...options, onDetail: (detail) => seen.push(detail) })
  stop()
  assert.deepEqual(seen, expected ? [expected] : [])
  assert.equal(tabs.stats.estimatedBytes, 60)
}
await alternate()
mount({}, a)
assert.equal(tabs.peek(second, 'balanced', true), undefined)
mount({ session: second }, b)
for (const options of [
  { active: () => true },
  { revision: () => 2 },
  { revision: () => undefined },
  { tools: false },
  { density: 'dense' as const },
  { session: { ...session, providerInstanceId: 'other' } },
]) {
  await alternate()
  mount(options)
}
await alternate()
tabs.invalidate(session)
mount({})

await alternate()
const unregister = registerBlockParser({ id: 'tab-handoff', find: () => [] })
try {
  mount({})
} finally {
  unregister()
}

// A third tab can displace the second before the first one remounts.
await alternate()
await tabs.read(third, 'balanced', true, 1)
mount({}, a)
await alternate()
const inFlight = tabs.read(session, 'balanced', true, 2)
mount({})
await inFlight

const expired = new TranscriptSessionLoader(async () => a, 8, 100, 0)
await expired.read(session, 'balanced', true, 1)
await expired.read(second, 'balanced', true, 1)
const stop = expired.observe({ ...observer, onDetail: () => assert.fail('expired snapshot was reused') })
stop()
console.log('Adjacent tab handoff preserves the byte cap, revision, expiry and variant isolation')

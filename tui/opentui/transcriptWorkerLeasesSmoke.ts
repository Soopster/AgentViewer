import assert from 'node:assert/strict'
import { SessionCacheBudget } from './sessionCacheBudget'
import { TranscriptWorkerLeases } from './transcriptWorkerLeases'

const budget = new SessionCacheBudget(100)
const discarded: string[] = []
const leases = new TranscriptWorkerLeases(budget, () => budget.trim(key => discarded.push(key)), 50)
const delay = () => new Promise(resolve => setTimeout(resolve, 100))
function read(key: string, bytes = 120) {
  const finish = leases.begin(key)
  assert.ok(finish)
  budget.touch(key, bytes)
  budget.trim(row => discarded.push(row))
  return finish
}

leases.retain('a')
leases.retain('a')
leases.retain('b')
leases.retain('c')
read('a')()
leases.release('a')
assert.ok(budget.isPinned('a'), 'a second reader still owns the latest delivery')
read('b')()
assert.deepEqual(discarded, ['a'], 'a single idle snapshot competes for the warm budget')
read('b')()
read('c')()
assert.ok(budget.isPinned('b'), 'preserve a recurring poll across requests from another pane')
await delay()
assert.deepEqual(discarded, ['a', 'b'])
assert.ok(budget.isPinned('c'), 'the most recent request stays incremental')

const first = read('a')
const second = read('a')
read('b')()
first()
await delay()
assert.ok(budget.isPinned('a'), 'the other in-flight request still needs its baseline')
second()
assert.ok(!budget.isPinned('a'))
const stale = read('c')
leases.release('c')
leases.retain('c')
read('c')()
stale()
assert.ok(budget.isPinned('c'), 'completion from a closed pane cannot release its replacement')
for (const key of ['a', 'b', 'c']) leases.release(key)
assert.equal(budget.bytes, 0)
assert.equal(leases.begin('background'), undefined)

leases.retain('small')
leases.retain('other')
read('small', 25)()
read('other', 25)()
assert.equal(budget.bytes, 50, 'small snapshots still fit in the shared warm cache')
leases.release('small')
leases.release('other')
console.log('Worker leases passed for budget pressure, active polling, overlap, replacement and shared readers')

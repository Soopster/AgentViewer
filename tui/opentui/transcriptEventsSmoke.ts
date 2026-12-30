import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { subscribeTranscriptEvent } from './transcriptEvents'

const renderer = new EventEmitter()
const other = new EventEmitter()
let reads = 0
const read = () => {
  reads++
}
const releases = Array.from({ length: 32 }, () => subscribeTranscriptEvent(renderer, 'frame', read))
const releaseOther = subscribeTranscriptEvent(other, 'frame', read)
const once = subscribeTranscriptEvent(renderer, 'layout', () => {
  once()
  read()
})
const persistent = subscribeTranscriptEvent(renderer, 'layout', read)
assert.equal(renderer.listenerCount('frame'), 1)
assert.equal(renderer.listenerCount('layout'), 1)
renderer.emit('frame')
assert.equal(reads, 32)
renderer.emit('layout')
renderer.emit('layout')
assert.equal(reads, 35)
for (const release of releases) {
  release()
  release()
}
persistent()
assert.deepEqual(renderer.eventNames(), [])
other.emit('frame')
assert.equal(reads, 36)
releaseOther()
assert.deepEqual(other.eventNames(), [])
console.log('Shared renderer subscriptions passed for 32 readers, self-removal, isolation and cleanup')

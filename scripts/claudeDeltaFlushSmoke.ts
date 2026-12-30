// A text block's deltas are coalesced for render cost, never held back: the
// coalescer must flush on a timer, or a reply under the spill size appears only
// when its block ends — i.e. it does not stream at all.
import assert from 'node:assert/strict'
import { createClaudeDeltaCoalescer } from '../lib/extensions/providers/claude/helpers'

const frames: string[] = []
const coalescer = createClaudeDeltaCoalescer((chunk) => frames.push(chunk))
const delta = (text: string) =>
  ({
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  }) as never

// Models send a piece every 50-130ms. Each goes straight through: a wait before it only makes it late.
for (const piece of ['a', 'b', 'c']) {
  const before = frames.length
  coalescer.emit(delta(piece))
  assert.equal(frames.length, before + 1, 'a piece after a quiet spell is passed on at once')
  await new Promise((resolve) => setTimeout(resolve, 60))
}

frames.length = 0
for (const piece of ['1', '2', '3']) coalescer.emit(delta(piece))
assert.equal(frames.length, 1, 'a burst coalesces rather than forwarding one frame each')
await new Promise((resolve) => setTimeout(resolve, 120))
assert.equal(frames.length, 2, 'a pending delta must flush on its own, mid-block, without waiting for the block to end')
assert.match(frames[1]!, /"23"/, 'the flushed frame carries the merged text')

frames.length = 0
for (const piece of ['4', '5']) coalescer.emit(delta(piece))
coalescer.flush()
await new Promise((resolve) => setTimeout(resolve, 120))
assert.equal(frames.length, 2, 'an explicit flush cancels the timer rather than emitting twice')

console.log('Claude delta flush smoke passed')
process.exit(0)

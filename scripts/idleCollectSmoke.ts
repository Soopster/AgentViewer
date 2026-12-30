// The web server's heap is collected once it goes quiet, and not while it works or when there is nothing to gain.
import assert from 'node:assert/strict'
import { createIdleCollect } from '../lib/web/idleCollect'
import { WEB_NODE_ARGS } from '../lib/tuiAllocatorEnv.mjs'

let held = 100e6,
  cpu = 0,
  collected = 0
const look = createIdleCollect(
  () => {
    collected++
    held = 60e6
    cpu += 50
  },
  () => held,
  () => cpu,
)
cpu += 500
assert.equal(look(), false, 'collected in the middle of work')
assert.equal(look(), true, 'what the work left was kept')
assert.equal(look(), false, 'collected again with nothing new')
held += 5e6
assert.equal(look(), false, 'a few idle polls paid for a whole collection')
held += 20e6
cpu += 20
assert.equal(look(), true)
assert.equal(collected, 2)
// Without the idle collection this much room is simply kept.
assert.ok(WEB_NODE_ARGS.some((arg) => arg.startsWith('--initial-old-space-size=')))
console.log('idle collect smoke passed')

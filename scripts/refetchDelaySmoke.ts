import assert from 'node:assert/strict'
import { refetchDelay } from '../lib/web/refetchDelay'

assert.equal(refetchDelay(80, 5, 0), 80, 'a cheap read keeps the debounce')
assert.equal(refetchDelay(80, 100, 0), 500, 'an expensive one waits in proportion')
assert.equal(refetchDelay(80, 100, 450), 80, 'time already waited counts')
assert.equal(refetchDelay(80, 5_000, 0), 1_000, 'the wait is capped')
console.log('Refetch delay: scales with read cost, bounded')

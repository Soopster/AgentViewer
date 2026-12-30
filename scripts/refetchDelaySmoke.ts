import assert from 'node:assert/strict'
import { refetchDelay, sharedPollDelay } from '../lib/web/refetchDelay'

assert.equal(refetchDelay(80, 5, 0), 80, 'a cheap read keeps the debounce')
assert.equal(refetchDelay(80, 100, 0), 500, 'an expensive one waits in proportion')
assert.equal(refetchDelay(80, 100, 450), 80, 'time already waited counts')
assert.equal(refetchDelay(80, 5_000, 0), 1_000, 'the wait is capped')
// Windows that connected at different moments poll together from their next poll on.
const polls = [10_200, 10_900, 11_499].map((now) => now + sharedPollDelay(1_500, now))
assert.deepEqual(
  polls.map((at) => at % 1_500),
  [0, 0, 0],
)
assert.equal(sharedPollDelay(1_500, 12_000), 1_500)
assert.equal(sharedPollDelay(1_500, 11_999), 1_501, 'a timer a moment early must not poll twice')
console.log('Refetch delay: scales with read cost, bounded')

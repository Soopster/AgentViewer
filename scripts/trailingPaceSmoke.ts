import assert from 'node:assert/strict'
import { createTrailingPace } from '../lib/trailingPace'

const ran: string[] = []
const task = (name: string) => async () => {
  ran.push(name)
}
const pace = createTrailingPace(30)
const settle = () => new Promise((resolve) => setTimeout(resolve, 90))

await pace.run('a', task('first'))
assert.deepEqual(ran, ['first'], 'the first call runs at once')
await pace.run('a', task('second'))
await pace.run('a', task('third'))
await pace.run('b', task('other'))
assert.deepEqual(ran, ['first', 'other'], 'keys are paced apart, later calls wait')
await settle()
assert.deepEqual(ran, ['first', 'other', 'third'], 'only the newest runs afterwards')
await pace.run('a', task('again'))
await pace.run('a', task('dropped'))
pace.cancel((key) => key === 'a')
await settle()
assert.deepEqual(ran, ['first', 'other', 'third', 'again'], 'a cancelled key never runs late')
console.log('Trailing pace: immediate first run, newest-only trailing run, cancellation')

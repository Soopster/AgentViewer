import assert from 'node:assert/strict'
import { createCodexThreadList } from '../lib/codexThreadList'

const thread = (id: string, cwd: string, updatedAt = 1) => ({ id, cwd, createdAt: 1, updatedAt }) as any
let clock = 0
let indexed = [thread('a', '/private/var/x', 2)]
const asked: boolean[] = []
const listThreads = createCodexThreadList(
  async ({ useStateDbOnly }) => {
    asked.push(useStateDbOnly)
    return useStateDbOnly ? indexed : [thread('a', '/var/x')]
  },
  () => clock,
)

await listThreads('main', 500)
const polled = await listThreads('main', 500)
assert.deepEqual(asked, [false, true], 'the first listing scans, the next reads the index')
assert.equal(polled[0]!.cwd, '/var/x', 'a path keeps the spelling the scan gave it')
assert.equal(polled[0]!.updatedAt, 2, 'activity comes from the index')

clock = 61_000
asked.length = 0
await listThreads('main', 500)
assert.deepEqual(asked.sort(), [false, true], 'an old scan is refreshed behind the answer')

indexed = []
asked.length = 0
assert.equal((await listThreads('main', 500)).length, 1, 'a short index falls back to scanning')
await listThreads('other', 500)
assert.equal(asked.at(-1), false, 'each account scans for itself')
console.log('Codex listing: scans once, polls the index, refreshes and falls back')

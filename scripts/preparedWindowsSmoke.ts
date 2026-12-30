// The web server's kept transcript ends (lib/preparedWindows.ts): a window answered from one must be
// the window the whole transcript would give, and a changed, deleted or rebuilt one must not answer.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { SessionMessage } from '../lib/types'

const directory = mkdtempSync(path.join(tmpdir(), 'brumby-windows-'))
const home = process.cwd()
process.chdir(directory)
const { KEPT_TAIL_MESSAGES, enablePreparedWindows, forgetKeptTail, keepTail, readKeptTail } = await import('../lib/preparedWindows')
const { windowForParams, windowFromTail } = await import('../lib/sessionReads')
const { forgetPreparedTranscripts } = await import('../lib/preparedTranscripts')

const row = (i: number) =>
  ({ type: 'user', uuid: `m${i}`, session_id: 's', message: { role: 'user', content: `text ${i}` }, parent_tool_use_id: null }) as unknown as SessionMessage
const files = () => {
  try {
    return readdirSync('.brumby-data/prepared-transcripts')
  } catch {
    return []
  }
}
async function until(ready: () => boolean) {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(ready(), 'the kept end was never written')
}

try {
  let answered = 0
  const random = (n: number) => Math.floor(Math.random() * n)
  for (let i = 0; i < 20_000; i++) {
    const all = Array.from({ length: random(30) }, (_, n) => row(n))
    const tail = { total: all.length, messages: all.slice(-1 - random(30)) }
    const params = {
      offset: random(35) - 2,
      limit: 1 + random(35),
      tail: random(3) === 0,
      ...(random(2) ? { expectUuid: `m${random(32)}` } : {}),
    }
    const page = windowFromTail(tail, params)
    if (!page) continue
    answered++
    assert.deepEqual(page, windowForParams(all, params), JSON.stringify({ params, total: all.length, held: tail.messages.length }))
  }
  assert.ok(answered > 5000, `only ${answered} windows were answered from the end`)

  const all = Array.from({ length: KEPT_TAIL_MESSAGES + 500 }, (_, n) => row(n))
  enablePreparedWindows('build-1')
  keepTail('one', 'r1', all)
  const held = await readKeptTail('one', 'r1')
  assert.equal(held?.total, all.length)
  assert.equal(held?.messages.length, KEPT_TAIL_MESSAGES)
  assert.equal(await readKeptTail('one', 'r2'), null, 'a changed transcript was answered from the old one')

  // Going round more sessions than memory holds, each opened again before its write was due.
  for (let i = 0; i < 6; i++) keepTail(`other-${i}`, 'r1', all.slice(0, 3))
  assert.equal((await readKeptTail('one', 'r1'))?.total, all.length, 'one waiting to be written was read again')
  const again = setInterval(() => keepTail('one', 'r1', all), 500)
  await until(() => files().length === 7)
  clearInterval(again)
  for (let i = 0; i < 6; i++) await forgetPreparedTranscripts(`other-${i}`)
  assert.equal(statSync('.brumby-data/prepared-transcripts').mode & 0o777, 0o700)
  assert.equal(statSync(`.brumby-data/prepared-transcripts/${files()[0]}`).mode & 0o777, 0o600)
  forgetKeptTail('one')
  assert.deepEqual(await readKeptTail('one', 'r1'), held, 'the copy on disk differs from what was read')
  forgetKeptTail('one')
  assert.equal(await readKeptTail('one', 'r2'), null, 'a changed transcript was answered from disk')
  enablePreparedWindows('build-2')
  assert.equal(await readKeptTail('one', 'r1'), null, 'another build answered')
  enablePreparedWindows('build-1')
  await forgetPreparedTranscripts('one')
  assert.equal(await readKeptTail('one', 'r1'), null, 'a deleted session was answered')
  console.log(`prepared windows smoke passed (${answered} windows compared)`)
} finally {
  process.chdir(home)
  rmSync(directory, { recursive: true, force: true })
}

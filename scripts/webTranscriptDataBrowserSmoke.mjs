import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const directory = await mkdtemp(path.join(tmpdir(), 'web-transcript-data-'))
let browser
let server
try {
  const bundle = path.join(directory, 'fixture.js')
  await build({
    entryPoints: ['scripts/webTranscriptDataBrowserFixture.tsx'],
    bundle: true,
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundle,
    logLevel: 'silent',
  })
  const script = await readFile(bundle)
  server = createServer((request, response) => {
    response.setHeader('Content-Type', request.url === '/fixture.js' ? 'text/javascript' : 'text/html')
    response.end(request.url === '/fixture.js' ? script : '<!doctype html><div id="root"></div><script src="/fixture.js"></script>')
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.install()
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.getByRole('button', { name: 'Session A', exact: true }).waitFor()
  const read = async () => JSON.parse(await page.locator('output').textContent())
  const click = async (name) => page.getByRole('button', { name, exact: true }).click()
  const requests = async () => page.evaluate(() => window.__requests.map(({ url, init }) => ({ url, aborted: init?.signal?.aborted, body: init?.body })))
  const waitRequests = async (count) => page.waitForFunction((count) => window.__requests.length === count, count)
  const answer = async (index, body) => page.evaluate(({ index, body }) => window.__requests[index].resolve(body), { index, body })
  const message = (uuid, sessionId) => ({
    uuid,
    session_id: sessionId,
    type: 'assistant',
    provider: 'codex',
    providerInstanceId: 'work',
    parent_tool_use_id: null,
    message: { role: 'assistant', content: [{ type: 'text', text: uuid }] },
  })
  const feed = (dir, uuid) => ({
    sessions: [{ sessionId: dir, summary: uuid, provider: 'codex' }],
    sessionsKey: uuid,
    cursors: { [`work:${dir}`]: { count: 101, modified: 5 } },
    messages: [message(uuid, dir)],
  })

  // Opening a session reads its history from the stream alone.
  const opened = async (id) => page.waitForFunction((id) => window.__streams.at(-1)?.url.includes(`/${id}/messages/events?tail=1`), id)
  const seed = async (index, payload) =>
    page.evaluate(({ index, payload }) => window.__streams.at(index).emit('messages', payload), {
      index,
      payload: { replace: true, initialTail: true, ...payload },
    })

  await click('Session A')
  await opened('a')
  assert.equal((await read()).loading, true)
  const streamA = await page.evaluate(() => window.__streams.length - 1)
  await click('Session B')
  await opened('b')
  assert.equal(await page.evaluate((index) => window.__streams[index].closed, streamA), true)
  await seed(-1, { offset: 900, messages: [message('b-current', 'b')], externalWriter: true })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('b-current'))
  await seed(streamA, { messages: [message('a-stale', 'a')] })
  assert.deepEqual((await read()).messages, ['b-current'])
  assert.equal((await read()).externalWriter, true)
  assert.equal((await requests()).length, 0, 'the history was asked for twice')
  await page.evaluate(() =>
    window.__streams
      .filter((source) => !source.closed)
      .at(-1)
      .onerror(),
  )
  await waitRequests(1)
  assert.ok((await requests())[0].url.includes('offset=881'), 'fallback uses the absolute tail offset')
  await click('Project alpha')
  await waitRequests(2)
  assert.equal((await requests())[0].aborted, true)
  await answer(0, { messages: [message('b-stale-poll', 'b')] })
  await click('Project beta')
  await waitRequests(3)
  assert.equal((await requests())[1].aborted, true)
  assert.equal((await read()).loading, true)
  await answer(1, feed('/alpha', 'alpha-stale'))
  assert.equal((await read()).loading, true, 'an obsolete load cannot clear the new loading state')
  await answer(2, feed('/beta', 'beta-current'))
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('beta-current'))
  assert.deepEqual((await read()).messages, ['beta-current'])
  assert.equal((await read()).metadata, '/beta:beta-current')
  await page.clock.runFor(2100)
  await waitRequests(4)
  const poll = JSON.parse((await requests())[3].body)
  assert.equal(poll.dir, '/beta')
  assert.equal(poll.providerInstanceId, 'work')
  assert.deepEqual([poll.cursors, poll.sessionsKey], [{ 'work:/beta': { count: 101, modified: 5 } }, 'beta-current'], 'a poll says what it has')
  await page.clock.runFor(2100)
  assert.equal((await requests()).length, 4, 'project poll requests cannot overlap')
  await click('Session B')
  await opened('b')
  assert.deepEqual((await read()).messages, ['b-current'], 'a transcript left behind is shown at once')
  assert.equal((await requests())[3].aborted, true)
  await answer(3, feed('/beta', 'beta-stale-poll'))
  await seed(-1, { offset: 0, messages: [message('b-return', 'b')] })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('b-return'))
  assert.equal((await read()).metadata, '/beta:beta-current', 'an aborted project poll cannot update navigation metadata')
  await click('Deep link')
  await waitRequests(5)
  assert.ok((await requests())[4].url.includes('all=1'))
  await answer(4, { messages: [message('anchored', 'b')] })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('anchored'))
  await click('Deep link')
  await waitRequests(6)
  await click('Pending')
  assert.equal((await requests())[5].aborted, true)
  await answer(5, { messages: [message('anchored-stale', 'b')] })
  assert.equal((await requests()).length, 6, 'pending sessions do not read provider transcripts')
  assert.deepEqual((await read()).messages, [])
  assert.equal((await read()).loading, false)
  await click('Project alpha')
  await waitRequests(7)
  await click('Clear')
  assert.equal((await requests())[6].aborted, true)
  await answer(6, feed('/alpha', 'alpha-cleared'))
  assert.deepEqual((await read()).messages, [])
  assert.equal((await read()).target, null)

  // A session that cannot be read says so, and Retry opens it again.
  await click('Session A')
  await opened('a')
  await page.evaluate(() => window.__streams.at(-1).onerror())
  await waitRequests(8)
  await answer(7, { error: 'Not readable' })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('Not readable'))
  assert.equal((await read()).loading, false)
  await click('Retry')
  await opened('a')
  assert.deepEqual([(await read()).error, (await read()).loading], [undefined, true])

  await click('Restore session')
  await opened('restored')
  assert.equal((await read()).loading, true)
  assert.deepEqual((await read()).messages, [])
  await seed(-1, { offset: 900, messages: [message('restored-history', 'restored')] })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('restored-history'))
  assert.equal((await read()).loading, false)
  assert.equal((await requests()).length, 8, 'restoration reuses the stream for its history')
  await page.evaluate((payload) => window.__streams.at(-1).emit('messages', payload), {
    offset: 901,
    total: 902,
    messages: [message('delta', 'restored')],
  })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('delta'))
  assert.deepEqual((await read()).messages, ['restored-history', 'delta'])
  const initialStreams = await page.evaluate(() => window.__streams.length)
  await page.clock.runFor(8100)
  assert.equal((await requests()).length, 8, 'the initial history cancels the download fallback')
  assert.equal(await page.evaluate(() => window.__streams.length), initialStreams, 'seeding does not reopen the stream')
  await click('Session A')
  await opened('a')
  await click('Restore session')
  await opened('restored')
  await page.evaluate(() => window.__streams.at(-1).onerror())
  await waitRequests(9)
  assert.match((await requests())[8].url, /restored\/messages\?limit=2000&tail=1&provider=codex&providerInstanceId=work/)
  await answer(8, { messages: [message('restored-fallback-history', 'restored')] })
  await page.waitForFunction(() => document.querySelector('output').textContent.includes('restored-fallback-history'))
  await page.evaluate(() => window.__unmount())
  assert.equal(await page.evaluate(() => window.__streams.filter((source) => !source.closed).length), 0)
  assert.deepEqual(errors, [])
  console.log('Web transcript data browser: SSE tail, fallback, unreadable sessions, session/project races, deep links, pending sessions, and cleanup passed')
} finally {
  await browser?.close()
  if (server) await new Promise((resolve) => server.close(resolve))
  await rm(directory, { recursive: true, force: true })
}

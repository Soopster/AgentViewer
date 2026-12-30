// A session opened at its end draws its last rows once and then holds still. One diff that settles to
// another height changes the estimate of every row not yet measured; when that moved the page further than
// the overscan, the rows on screen were dropped, built again and settled again, without end, and each round
// started new diff workers. Runs the reader in Chrome over synthetic rows; needs a server for the page.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
const origin = process.env.WEB_COMPOSER_ORIGIN ?? 'http://127.0.0.1:3118'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})

const row = (sessionId, index, type, content) => ({
  type,
  uuid: `${sessionId}-${index}`,
  session_id: sessionId,
  parent_tool_use_id: null,
  provider: 'claude',
  timestamp: new Date(1_780_000_000_000 + index * 1000).toISOString(),
  message: { role: type, content },
})
const diff = (turn) => ({
  files: [
    {
      path: '/synthetic/a.ts',
      kind: 'update',
      diff: [
        'diff --git a/a.ts b/a.ts',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -0,0 +1,60 @@',
        ...Array.from({ length: 60 }, (_, line) => `+export const value${turn}_${line} = ${line}`),
      ].join('\n'),
      added: 60,
      removed: 0,
    },
  ],
})
// Two diffs at the end of a long run of short turns: few rows are measured, and those few speak for all.
// The short session has none, so opening it takes the last diff off the page.
const transcript = (sessionId, turns, diffs) =>
  Array.from({ length: turns }, (_, turn) => [
    row(sessionId, turn * 4, 'user', `Question ${turn}`),
    row(sessionId, turn * 4 + 1, 'assistant', [{ type: 'tool_use', id: `call-${turn}`, name: 'Bash', input: { command: `python3 fix.py ${turn}` } }]),
    row(sessionId, turn * 4 + 2, 'user', [
      { type: 'tool_result', tool_use_id: `call-${turn}`, content: 'done', ...(turn >= turns - diffs ? { fileChanges: diff(turn) } : {}) },
    ]),
    row(sessionId, turn * 4 + 3, 'assistant', [{ type: 'text', text: `Answer ${turn} of ${sessionId}.` }]),
  ]).flat()
const sessions = ['long', 'short'].map((sessionId, index) => ({
  sessionId,
  provider: 'claude',
  summary: sessionId,
  firstPrompt: sessionId,
  cwd: '/synthetic',
  lastModified: Date.now() - index,
}))
const transcripts = { long: transcript('long', 700, 2), short: transcript('short', 12, 0) }

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const info = sessions.find((session) => url.pathname === `/api/sessions/${session.sessionId}`)
    const data =
      url.pathname === '/api/provider'
        ? { provider: 'claude', providerInstanceId: 'claude', instances: [] }
        : url.pathname === '/api/sessions'
          ? { sessions }
          : info
            ? { info }
            : null
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { error: 'Not available in fixture' }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  let workers = 0
  page.on('worker', () => {
    workers++
  })
  await page.addInitScript((transcripts) => {
    window.EventSource = class extends EventTarget {
      constructor(url) {
        super()
        const sessionId = /sessions\/(\w+)\/messages/.exec(String(url))?.[1]
        const messages = transcripts[sessionId]
        if (messages)
          setTimeout(() => {
            this.onopen?.()
            this.dispatchEvent(
              new MessageEvent('messages', {
                data: JSON.stringify({ sessionId, provider: 'claude', messages, offset: 0, total: messages.length, replace: true, initialTail: true }),
              }),
            )
          })
      }
      close() {}
    }
  }, transcripts)
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const open = async (sessionId) => {
    await page.evaluate(() => {
      window.__built = []
      window.__watch?.disconnect()
      window.__watch = new MutationObserver((records) => {
        for (const record of records)
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue
            for (const row of node.matches('.timeline-row') ? [node] : node.querySelectorAll('.timeline-row')) window.__built.push(row.dataset.timelineKey)
          }
      })
      window.__watch.observe(document.body, { childList: true, subtree: true })
    })
    await page.locator(`[data-session-key="claude:${sessionId}"]`).first().click()
    await page.getByText(`of ${sessionId}.`).last().waitFor()
    await page.waitForTimeout(2_000)
    return page.evaluate(() => {
      const node = document.querySelector('.brumby-timeline-scroll')
      const times = {}
      for (const key of window.__built) times[key] = (times[key] ?? 0) + 1
      return { most: Math.max(0, ...Object.values(times)), end: Math.round(node.scrollHeight - node.scrollTop - node.clientHeight) }
    })
  }
  for (const sessionId of ['long', 'short', 'long', 'short', 'long']) {
    const { most, end } = await open(sessionId)
    assert.ok(most <= 2, `${sessionId}: a row was built ${most} times after one click`)
    assert.ok(end <= 2, `${sessionId}: opened ${end}px above its end`)
  }
  assert.equal(workers, 2, 'every diff on the page shares one pair of workers')
  console.log(`Settled timeline: each row is built once, at the end, with ${workers} diff workers`)
} finally {
  await browser.close()
}

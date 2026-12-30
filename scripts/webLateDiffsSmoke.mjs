// The diffs of a long session arrive after its text (diffs_follow in the events route) and change the
// height of rows anywhere in it. A reader who has scrolled up keeps the row being read where it is, and
// one at the end stays there. Runs the reader in Chrome over synthetic rows; needs a server for the page.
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

const sessionId = 'late-diffs'
const session = { sessionId, provider: 'claude', summary: 'Late diffs', firstPrompt: 'Late diffs', cwd: '/synthetic/late', lastModified: Date.now() }
const row = (index, type, content) => ({
  type,
  uuid: `row-${index}`,
  session_id: sessionId,
  parent_tool_use_id: null,
  provider: 'claude',
  timestamp: new Date(1_780_000_000_000 + index * 1000).toISOString(),
  message: { role: type, content },
})
const lines = Array.from({ length: 40 }, (_, line) => `+line ${line}`)
const fileChanges = {
  files: [
    {
      path: '/synthetic/late/a.ts',
      kind: 'update',
      diff: ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -0,0 +1,40 @@', ...lines].join('\n'),
      added: 40,
      removed: 0,
    },
  ],
}
// `long`: each command is far taller than its diff, so a reader can be deep inside a card that shrinks.
const script = Array.from({ length: 120 }, (_, line) => `print(${line})`).join('\n')
const transcript = (diffs, long) =>
  Array.from({ length: 60 }, (_, turn) => [
    row(turn * 4, 'user', `Question ${turn}`),
    row(turn * 4 + 1, 'assistant', [
      { type: 'tool_use', id: `call-${turn}`, name: 'Bash', input: { command: long ? `python3 - <<'EOF'\n${script}\nEOF` : `python3 fix.py ${turn}` } },
    ]),
    row(turn * 4 + 2, 'user', [{ type: 'tool_result', tool_use_id: `call-${turn}`, content: `done ${turn}`, ...(diffs ? { fileChanges } : {}) }]),
    row(turn * 4 + 3, 'assistant', [{ type: 'text', text: `Answer ${turn}. ${'It goes on for a while. '.repeat(20)}` }]),
  ]).flat()

async function moved(up, long = false) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const data =
      url.pathname === '/api/provider'
        ? { provider: 'claude', providerInstanceId: 'claude', instances: [] }
        : url.pathname === '/api/sessions'
          ? { sessions: [session] }
          : url.pathname === `/api/sessions/${sessionId}`
            ? { info: session }
            : null
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { error: 'Not available in fixture' }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  await page.addInitScript(
    ({ sessionId, before, after }) => {
      const readers = new Set()
      const show = (reader, messages, extra) =>
        reader.dispatchEvent(
          new MessageEvent('messages', { data: JSON.stringify({ sessionId, provider: 'claude', messages, offset: 0, total: messages.length, ...extra }) }),
        )
      window.EventSource = class extends EventTarget {
        constructor(url) {
          super()
          if (String(url).includes('/messages/')) {
            readers.add(this)
            setTimeout(() => {
              this.onopen?.()
              show(this, before, { replace: true, initialTail: true })
            })
          }
        }
        close() {
          readers.delete(this)
        }
      }
      window.__diffs = () => readers.forEach((reader) => show(reader, after))
    },
    { sessionId, before: transcript(false, long), after: transcript(true, long) },
  )
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator(`[data-session-key="claude:${sessionId}"]`).first().click()
  await page.getByText('Answer 59.').first().waitFor()
  await page.waitForTimeout(300)
  await page.mouse.move(850, 400)
  for (let left = up; left > 0; left -= 400) {
    await page.mouse.wheel(0, -Math.min(400, left))
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(up % 2 ? 40 : 500) // odd: they arrive before the gesture has settled
  const result = await page.evaluate(async () => {
    const node = document.querySelector('.brumby-timeline-scroll')
    const box = node.getBoundingClientRect()
    const shown = () =>
      [...node.querySelectorAll('[data-timeline-key]')].map((row) => ({
        key: row.dataset.timelineKey,
        top: row.getBoundingClientRect().top,
        bottom: row.getBoundingClientRect().bottom,
      }))
    const gap = () => node.scrollHeight - node.scrollTop - node.clientHeight
    const height = node.scrollHeight
    // Below it a card in full view may grow and push the rest down.
    const visible = () =>
      shown()
        .filter((row) => row.bottom > box.top + 1 && row.top < box.bottom)
        .sort((a, b) => a.top - b.top)
    const inside = visible()[0]
    const held = visible().find((row) => row.top >= box.top)
    window.__diffs()
    let most = 0
    let widest = 0
    for (let frame = 0; frame < 60; frame++) {
      await new Promise(requestAnimationFrame)
      const now = held && shown().find((row) => row.key === held.key)
      most = Math.max(most, now ? Math.abs(now.top - held.top) : Infinity)
      widest = Math.max(widest, gap())
    }
    return {
      filled: !held,
      stays: visible().some((row) => row.key === inside.key),
      most: Math.round(most),
      widest: Math.round(widest),
      end: Math.round(gap()),
      grew: node.scrollHeight - height,
    }
  })
  await context.close()
  assert.ok(Math.abs(result.grew) > 500, `the diffs changed the height of the page (${JSON.stringify(result)})`)
  return result
}

try {
  for (const up of [500, 1200, 1201, 4000, 4001]) {
    const result = await moved(up)
    assert.ok(result.most <= 2, `scrolled up ${up}: the row being read moved (${JSON.stringify(result)})`)
  }
  // Deep inside a command far taller than its diff: the card must not end above the reader.
  for (const up of [900, 1500, 1800]) {
    const inside = await moved(up, true)
    assert.ok(inside.filled && inside.stays, `scrolled up ${up}: a card that shrank left the screen (${JSON.stringify(inside)})`)
  }
  const end = await moved(0)
  assert.ok(end.end <= 2, `the reader was left above the end (${JSON.stringify(end)})`)
  console.log('Late diffs: the row being read stays in place, and the end stays the end')
} finally {
  await browser.close()
}

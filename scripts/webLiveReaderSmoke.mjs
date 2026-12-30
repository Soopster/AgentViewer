// The reader while a reply streams, in Chrome against a running server with every API answer faked:
// the reply and a tool's result are drawn as they arrive, the view follows the end until the reader
// scrolls away, and a session left and reopened mid-turn follows again without a blank frame.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
const origin = process.env.WEB_COMPOSER_ORIGIN ?? 'http://127.0.0.1:3118'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const sessions = ['alpha', 'beta'].map((sessionId, i) => ({
  sessionId,
  provider: 'claude',
  summary: `Reader ${sessionId}`,
  firstPrompt: `Reader ${sessionId}`,
  cwd: '/synthetic/reader',
  lastModified: Date.now() - i * 1000,
}))
const history = (id) =>
  Array.from({ length: 30 }, (_, i) => ({
    type: i % 2 ? 'assistant' : 'user',
    uuid: `${id}-${i}`,
    session_id: id,
    parent_tool_use_id: null,
    provider: 'claude',
    message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text: `${id} message ${i}. ${'Some words to fill the row. '.repeat(12)}` }] },
  }))
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const id = url.pathname.split('/')[3]
    const data =
      url.pathname === '/api/provider'
        ? { provider: 'claude', providerInstanceId: 'claude', instances: [] }
        : url.pathname === '/api/sessions'
          ? { sessions }
          : url.pathname.endsWith('/messages')
            ? { messages: history(id), offset: 0, total: 30 }
            : /^\/api\/sessions\/(alpha|beta)$/.test(url.pathname)
              ? { info: sessions.find((s) => s.sessionId === id) }
              : null
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { error: 'Not available in fixture' }) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window)
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin)
      if (!/^\/api\/sessions\/[^/]+\/messages$/.test(url.pathname) || options?.method !== 'POST') return nativeFetch(input, options)
      return new Response(
        new ReadableStream({
          start(controller) {
            window.__turn = (data) => controller.enqueue(new TextEncoder().encode(`event: message\ndata: ${JSON.stringify(data)}\n\n`))
            window.__close = () => controller.close()
            window.__event = (event, parent = null) =>
              window.__turn({ type: 'stream_event', session_id: 'alpha', parent_tool_use_id: parent, uuid: 'x', event })
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      )
    }
  })
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const row = (id) => page.locator(`[data-session-key="claude:${id}"]`).first()
  const open = async (id) => {
    await row(id).click()
    await page.getByText(`${id} message 29.`).first().waitFor()
    await page.waitForTimeout(500)
  }
  const keys = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-timeline-key^="live:"]')]
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((node) => node.dataset.timelineKey),
    )
  const reply = () => page.locator('[data-timeline-key="live:threaded:0"]').innerText()
  const fromEnd = () =>
    page.evaluate(() => {
      const n = document.querySelector('.brumby-timeline-scroll')
      return Math.round(n.scrollHeight - n.clientHeight - n.scrollTop)
    })
  let line = 0
  const grow = async (count) => {
    for (let i = 0; i < count; i++) {
      await page.evaluate(
        (text) => window.__event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
        `\n\nLine ${++line} of the reply.`,
      )
      await page.waitForTimeout(40)
    }
    await page.waitForTimeout(150)
  }
  const wheel = async (delta) => {
    await page.mouse.move(850, 450)
    await page.mouse.wheel(0, delta)
    await page.waitForTimeout(350)
  }

  await open('beta')
  await open('alpha')

  // Rows passing under a still pointer must not each start a fade; hovering at rest still does.
  await page.evaluate(() => {
    window.__fades = 0
    document.addEventListener(
      'transitionrun',
      (event) => {
        if (event.target.closest('.timeline-row')) window.__fades++
      },
      true,
    )
  })
  await page.mouse.move(850, 450)
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.__fades = 0
  })
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, i < 15 ? -120 : 120)
    await page.waitForTimeout(20)
  }
  await page.waitForTimeout(500)
  const scrollFades = await page.evaluate(() => window.__fades)
  assert.ok(scrollFades <= 4, `rows do not fade while the timeline scrolls (${scrollFades} fades)`)
  await page.mouse.move(850, 250)
  await page.waitForTimeout(300)
  assert.ok((await page.evaluate(() => window.__fades)) > scrollFades, 'the row under a moving pointer fades in')
  const input = page.getByRole('textbox', { name: 'Message', exact: true })
  await input.fill('go')
  await input.press('Enter')
  await page.waitForFunction(() => window.__event)
  await page.evaluate(() => {
    window.__event({ type: 'message_start', message: { id: 'm', role: 'assistant', content: [] } })
    window.__event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
  })
  await grow(3)
  assert.match(await reply(), /Line 3 of/, 'the reply is drawn')
  assert.deepEqual(await keys(), ['live:user', 'live:threaded:0'], 'and nothing else is, while it is written')
  await grow(20)
  assert.match(await reply(), /Line 23 of/, 'and drawn again as it grows')
  assert.equal(await fromEnd(), 0, 'the view follows a growing reply')

  await wheel(-20)
  await grow(6)
  assert.ok((await fromEnd()) > 20, 'a small scroll up stops following')
  await wheel(6000)
  await grow(6)
  assert.equal(await fromEnd(), 0, 'scrolling to the end follows again')
  await wheel(-900)
  await grow(4)
  const away = await fromEnd()
  assert.ok(away >= 800, `a long scroll up stays where it was put (${away})`)

  await row('beta').click()
  await page.getByText('beta message 29.').first().waitFor()
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    window.__blank = 0
    const look = () => {
      if (!document.querySelector('[data-timeline-key]')) window.__blank++
      requestAnimationFrame(look)
    }
    look()
  })
  await open('alpha')
  assert.equal(await page.evaluate(() => window.__blank), 0, 'a session shown before is never replaced by an empty reader')
  await grow(8)
  assert.equal(await fromEnd(), 0, 'a session reopened mid-turn follows its reply')

  await page.evaluate(() => {
    window.__event({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tool-1', name: 'Bash', input: {} } })
    window.__event({
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify({ command: 'echo reader-tool' }) },
    })
    window.__event({ type: 'content_block_stop', index: 1 })
  })
  await page.getByText('echo reader-tool').first().waitFor({ timeout: 3000 })
  await page.waitForTimeout(200)
  assert.deepEqual(
    await keys(),
    ['live:user', 'live:threaded:0', 'live:threaded:1', 'live:assistant'],
    'the tool is under the reply, and what the turn is doing under both',
  )
  // The finished block takes the id it is saved under without being drawn anew.
  await page.evaluate(() => {
    document.querySelector('[data-timeline-key="live:threaded:0"]').__same = true
    const text = [...document.querySelectorAll('[data-timeline-key="live:threaded:0"] p')].map((node) => node.textContent).join('\n\n')
    window.__turn({
      type: 'assistant',
      uuid: 'saved-text',
      session_id: 'alpha',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'text', text }] },
    })
    window.__event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'words of a sub-agent' } }, 'tool-1')
    window.__turn({
      type: 'user',
      uuid: 'r',
      session_id: 'alpha',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'reader-tool output' }] },
    })
    window.__event({ type: 'message_start', message: { id: 'm2', role: 'assistant', content: [] } })
    window.__event({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } })
    window.__event({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Weighing the output.' } })
  })
  await page.getByText('Weighing the output.').first().waitFor({ timeout: 3000 })
  assert.ok(await page.evaluate(() => document.querySelector('[data-timeline-key="live:threaded:0"]').__same), 'the finished reply keeps its element')
  await page.evaluate(() => window.__event({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'The second reply.' } }))
  await page.getByText('The second reply.').first().waitFor({ timeout: 3000 })
  await page.waitForTimeout(200)
  assert.deepEqual(await keys(), ['live:user', ...[0, 1, 2, 3].map((place) => `live:threaded:${place}`)], 'the thought stays above the reply that followed it')
  assert.doesNotMatch(await page.locator('body').innerText(), /words of a sub-agent/, 'a sub-agent does not write into the reply')
  assert.doesNotMatch(await reply(), /The second reply/, 'a new reply is a row of its own')

  // Reply reveal: a view can hold back the line or paragraph being written.
  for (const [reveal, text, shown, held] of [
    ['lines', ['First line.\n', 'Second '], /First line\.$/, /Second/],
    ['paragraphs', ['One.\nStill one.\n\n', 'Two.\nStill '], /One\.\s+Still one\.$/, /Two/],
  ]) {
    await page.evaluate((reveal) => localStorage.setItem('brumby:viewStyle', JSON.stringify({ streamReveal: reveal })), reveal)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await open('alpha')
    await input.fill('go')
    await input.press('Enter')
    await page.waitForFunction(() => window.__event)
    const write = async (text) => {
      await page.evaluate((text) => window.__event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), text)
      await page.waitForTimeout(200)
    }
    await page.evaluate(() => {
      window.__event({ type: 'message_start', message: { id: 'm', role: 'assistant', content: [] } })
      window.__event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    })
    await write(text[0].slice(0, 4))
    assert.deepEqual(await keys(), ['live:user', 'live:assistant'], `${reveal}: only the turn's status, until there is something to show`)
    await write(text[0].slice(4))
    await write(text[1])
    assert.deepEqual(await keys(), ['live:user', 'live:threaded:0'])
    assert.match((await reply()).trim(), shown, `${reveal}: what is complete is drawn`)
    assert.doesNotMatch(await reply(), held, `${reveal}: what is being written is not`)
    await page.evaluate(() => window.__close())
    await page.waitForTimeout(300)
    assert.match(await reply(), held, `${reveal}: the end of the turn shows the rest`)
  }
  assert.deepEqual(errors, [])
  console.log(
    'Web live reader: a growing reply and its tool are drawn, following stops and resumes with the reader, a switch never blanks, and a view can hold back unfinished text',
  )
} finally {
  await browser.close()
}

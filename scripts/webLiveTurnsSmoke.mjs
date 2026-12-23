// A turn recorded with each real provider, replayed through the reader in Chrome: every reply and tool
// appears once, in order, and none leaves the screen, not even while the saved transcript takes over.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
const origin = process.env.WEB_COMPOSER_ORIGIN ?? 'http://127.0.0.1:3118'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })

async function replay(provider) {
  const { sessionId, frames, saved } = JSON.parse(readFileSync(new URL(`./fixtures/live-turns/${provider}.json`, import.meta.url), 'utf8'))
  // Codex returns the prompt as it was sent to it. A plugin may have added something this app does not know.
  if (provider === 'codex') for (const frame of frames) {
    if (frame.item?.type === 'userMessage') frame.item.content[0].text += '\n\nAdded by a plugin.'
  }
  const blocks = saved.flatMap(row => row.type !== 'assistant' ? [] : typeof row.message.content === 'string' ? [{ type: 'text', text: row.message.content }] : row.message.content)
  const marks = blocks.filter(block => block.type === 'text' && block.text.trim()).map(block => block.text.trim().slice(0, 24))
  const commands = blocks.filter(block => block.type === 'tool_use').map(block => String(block.input.command ?? block.input.cmd))
  assert.ok(marks.length >= 2 && commands.length >= 1, `${provider}: the recording has replies and tools`)
  const thoughts = blocks.filter(block => block.type === 'thinking' && block.thinking.trim()).map(block => block.thinking.trim().slice(0, 40))
  const [prompt] = saved
  // What the person typed. The provider has it with the context that was added to it.
  const asked = (typeof prompt.message.content === 'string' ? prompt.message.content : prompt.message.content[0].text).split('\n\n<')[0]
  const history = [{ ...prompt, uuid: 'old-user', message: { role: 'user', content: 'Earlier question' } }, { type: 'assistant', uuid: 'old-reply', session_id: sessionId, parent_tool_use_id: null, provider, message: { role: 'assistant', content: [{ type: 'text', text: 'Earlier answer.' }] } }]
  const session = { sessionId, provider, summary: 'Recorded turn', firstPrompt: 'Recorded turn', cwd: '/synthetic/turn', lastModified: Date.now() }

  const context = await browser.newContext({ viewport: { width: 1440, height: 1400 }, serviceWorkers: 'block' })
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const data = url.pathname === '/api/provider' ? { provider, providerInstanceId: provider, instances: [] }
      : url.pathname === '/api/sessions' ? { sessions: [session] }
      : url.pathname.endsWith('/messages') ? { sessionId, provider, messages: history, offset: 0, total: history.length }
      : url.pathname === `/api/sessions/${sessionId}` ? { info: session } : null
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { error: 'Not available in fixture' }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.addInitScript(({ history, sessionId, provider }) => {
    let transcript = history
    const readers = new Set()
    const show = reader => reader.dispatchEvent(new MessageEvent('messages', { data: JSON.stringify({ sessionId, provider, messages: transcript, offset: 0, total: transcript.length, replace: true, initialTail: true }) }))
    window.EventSource = class extends EventTarget {
      constructor(url) { super(); if (String(url).includes('/messages/')) { readers.add(this); setTimeout(() => { this.onopen?.(); show(this) }) } }
      close() { readers.delete(this) }
    }
    window.__save = rows => { transcript = [...history, ...rows]; readers.forEach(show) }
    const nativeFetch = window.fetch.bind(window)
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin)
      if (!/^\/api\/sessions\/[^/]+\/messages$/.test(url.pathname) || options?.method !== 'POST') return nativeFetch(input, options)
      return new Response(new ReadableStream({ start(controller) {
        window.__turn = data => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`))
        window.__end = () => controller.close()
      } }), { headers: { 'Content-Type': 'text/event-stream' } })
    }
  }, { history, sessionId, provider })
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator(`[data-session-key="${provider}:${sessionId}"]`).first().click()
  await page.getByText('Earlier answer.').first().waitFor()
  const input = page.getByRole('textbox', { name: 'Message', exact: true })
  await input.fill(asked); await input.press('Enter')
  await page.waitForFunction(() => window.__turn)

  // Every frame drawn, look at the rows from top to bottom.
  await page.evaluate(({ marks, commands, thoughts, asked }) => {
    const wanted = [...marks.map(mark => ({ mark, row: 'reply' })), ...commands.map(mark => ({ mark: `Bash ${mark}`, row: 'tool' }))]
    const seen = new Set()
    window.__faults = []
    window.__order = []
    const look = () => {
      const rows = [...document.querySelectorAll('[data-timeline-key]')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(row => row.innerText.replace(/\s+/g, ' ')).filter(text => !text.includes(asked.slice(0, 40)))
      for (const thought of thoughts) if (rows.filter(text => text.includes(thought)).length > 1) window.__faults.push(`thought "${thought}" is drawn twice`)
      const prompts = document.querySelector('.av-timeline-scroll').innerText.split(asked.slice(0, 40)).length - 1
      if (prompts !== 1) window.__faults.push(`the prompt is drawn ${prompts} times`)
      const order = []
      rows.forEach((text, at) => wanted.forEach(({ mark }) => { if (text.includes(mark)) order.push({ mark, at }) }))
      for (const { mark, row } of wanted) {
        const times = order.filter(entry => entry.mark === mark).length
        if (times) seen.add(mark)
        if (seen.has(mark) && times !== 1) window.__faults.push(`${row} "${mark}" is drawn ${times} times`)
      }
      window.__order = order.map(entry => entry.mark)
      window.__seen = seen.size
      requestAnimationFrame(look)
    }
    look()
  }, { marks, commands, thoughts, asked })

  const pace = Math.max(10, Math.floor(2_400 / frames.length))
  const savedLive = [prompt, ...saved.slice(1)]
  for (const [at, frame] of frames.entries()) {
    await page.evaluate(data => window.__turn(data), frame)
    // Its own prompt and first rows are saved while the turn runs, as every provider does.
    if (at === Math.floor(frames.length / 2)) await page.evaluate(rows => window.__save(rows), savedLive.slice(0, 2))
    await page.waitForTimeout(pace)
  }
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => window.__seen), marks.length + commands.length, `${provider}: all of the turn was drawn live`)
  const live = await page.evaluate(() => window.__order)
  // The stream ends before the last reply is saved.
  await page.evaluate(() => window.__end())
  await page.evaluate(rows => window.__save(rows), savedLive.slice(0, -1))
  await page.waitForTimeout(400)
  await page.evaluate(rows => window.__save(rows), savedLive)
  await page.waitForFunction(() => !document.querySelector('[data-timeline-key^="live:"]'), undefined, { timeout: 5_000 })
  await page.waitForTimeout(200)
  assert.deepEqual(await page.evaluate(() => [...new Set(window.__faults)]), [], `${provider}: each part of the turn is on screen once, from when it first appears`)
  assert.deepEqual(await page.evaluate(() => window.__order), live, `${provider}: the saved transcript has the order the live turn had`)
  assert.deepEqual(errors, [])
  await context.close()
}
try {
  const results = await Promise.allSettled(['claude', 'codex', 'opencode', 'copilot', 'pi'].map(replay))
  const failed = results.filter(result => result.status === 'rejected')
  for (const { reason } of failed) console.error(String(reason?.message ?? reason).slice(0, 1200), '\n')
  assert.equal(failed.length, 0, `${failed.length} providers failed`)
  console.log('Web live turns: recorded turns of all five providers are drawn once, in order, through to the saved transcript')
} finally { await browser.close() }

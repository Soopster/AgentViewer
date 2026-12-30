// The corner widgets (Proof, next schedule, a mod's card) beside the composer, in Chrome against a
// running server with every API answer faked: they never sit on a control, open or collapsed, at any
// width, and the row takes no room when they have nothing to say.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
const origin = process.env.WEB_COMPOSER_ORIGIN ?? 'http://127.0.0.1:3118'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const cwd = '/synthetic/corner'
const session = { sessionId: 'alpha', provider: 'claude', summary: 'Corner alpha', firstPrompt: 'Corner alpha', cwd, lastModified: Date.now() }
const messages = Array.from({ length: 12 }, (_, i) => ({
  type: i % 2 ? 'assistant' : 'user',
  uuid: `m-${i}`,
  session_id: 'alpha',
  parent_tool_use_id: null,
  provider: 'claude',
  message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text: `message ${i}. ${'Some words to fill the row. '.repeat(12)}` }] },
}))
const check = { id: 'types', label: 'Types', executable: 'tsc', args: [], cwd: '.', timeoutMs: 1000 }
const proof = {
  cwd,
  config: { checks: [check], version: '1' },
  suggestions: [],
  fingerprint: 'a',
  runs: [{ id: 'r', cwd, createdAt: 1, startedAt: 1, finishedAt: 2, results: [{ check, status: 'failed', exitCode: 1 }] }],
}
const schedules = [
  {
    id: 's',
    title: 'Standup',
    enabled: true,
    nextRunAt: Date.now() + 720_000,
    trigger: { kind: 'interval', everyMs: 3_600_000 },
    action: { kind: 'session-prompt', prompt: 'x' },
    runs: [],
  },
]
const mod = { source: 'local', id: 'tall-mod', title: 'Tall mod', localWidgets: [{ id: 'card', slot: 'corner', refreshMs: 5000 }] }
const shots = process.env.CORNER_SCREENSHOTS
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})
async function run(name, { widgets, card }) {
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
          : url.pathname.endsWith('/messages')
            ? { messages, offset: 0, total: messages.length }
            : url.pathname === '/api/sessions/alpha'
              ? { info: session }
              : url.pathname === '/api/proof' && widgets
                ? { result: proof }
                : url.pathname === '/api/schedules' && widgets
                  ? { schedules }
                  : url.pathname === '/api/plugins/local' && card
                    ? { widgets: [{ pluginId: 'tall-mod', id: 'card', title: 'TALL', lines: Array.from({ length: 8 }, (_, i) => `line ${i}`), tone: 'info' }] }
                    : url.pathname === '/api/plugins' && card
                      ? { local: { dir: '/mods', plugins: [mod], refused: [] } }
                      : null
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { error: 'Not available in fixture' }) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-session-key="claude:alpha"]').first().click()
  await page.getByText('message 11.').first().waitFor()
  const look = async (state) => {
    await page.waitForTimeout(400)
    if (shots) await page.screenshot({ path: `${shots}/${name}-${state}.png` })
    return page.evaluate(() => {
      const shown = [...document.querySelectorAll('[data-plugin-widget-slot="corner"] [data-plugin-widget]')].filter((node) => node.offsetHeight)
      const covered = shown.flatMap((node) => {
        const a = node.getBoundingClientRect()
        const roots = document.querySelectorAll('.brumby-web-composer-shell :is(button, textarea, select), [title="Expand composer"]')
        return [...roots]
          .filter((control) => {
            const b = control.getBoundingClientRect()
            return !node.contains(control) && b.width && b.left < a.right - 1 && b.right > a.left + 1 && b.top < a.bottom - 1 && b.bottom > a.top + 1
          })
          .map((control) => `${node.dataset.pluginWidget} over ${control.getAttribute('aria-label') || control.textContent}`)
      })
      const slot = document.querySelector('.brumby-corner-slot').getBoundingClientRect()
      return {
        shown: shown.map((node) => node.dataset.pluginWidget),
        covered,
        slotHeight: slot.height,
        inView: shown.every((node) => {
          const r = node.getBoundingClientRect()
          return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
        }),
      }
    })
  }
  const expected = [...(widgets ? ['proof:status', 'schedules:next-run'] : []), ...(card ? ['tall-mod:card'] : [])]
  if (expected.length)
    await page
      .locator(`[data-plugin-widget="${expected.at(-1)}"]`)
      .getByText(/./)
      .first()
      .waitFor()
  if (widgets) await page.locator('[data-proof-status]').waitFor()
  for (const [state, width] of [
    ['wide', 1440],
    ['medium', 900],
    ['narrow', 700],
    ['collapsed', 1440],
  ]) {
    await page.setViewportSize({ width, height: 900 })
    if (state === 'collapsed') await page.getByRole('button', { name: 'Collapse composer' }).click({ force: true })
    const seen = await look(state)
    assert.deepEqual(seen.shown, expected, `${name} ${state}: widgets shown`)
    assert.deepEqual(seen.covered, [], `${name} ${state}: a widget covers a control`)
    assert.ok(seen.inView, `${name} ${state}: a widget leaves the window`)
    if (!widgets) assert.equal(seen.slotHeight, 0, `${name} ${state}: an empty row takes room`)
  }
  await page.getByTitle('Expand composer').click()
  assert.deepEqual((await look('expanded')).shown, expected, `${name}: widgets come back with the composer`)
  assert.deepEqual(errors, [])
  await context.close()
}
try {
  await Promise.all([run('widgets', { widgets: true }), run('empty', {}), run('card', { widgets: true, card: true })])
  console.log('Web corner widgets: beside the composer, never over it')
} finally {
  await browser.close()
}

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BRUMBY_SMOKE_URL ?? 'http://127.0.0.1:34571'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})
const defaultEndpoint = '000000000000000000000001'
const named = '000000000000000000000002'
const worktree = '/tmp/herdr-worktree'
const target = (endpoint) => ({ endpoint, pane: 'w1:p1', terminal: endpoint })
const defaultConversation = {
  provider: 'codex',
  providerInstanceId: 'codex',
  sessionId: 'companion-source',
  instanceLabel: 'Personal',
  runId: 'companion-existing-team',
}
const otherConversation = { ...defaultConversation, providerInstanceId: 'work', instanceLabel: 'Work', runId: undefined }

try {
  for (const width of [1300, 550]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    let offline = false
    const focus = []
    let pendingPreview
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // The plugin is off until someone turns it on.
    await page.route('**/api/plugins', async (route) => {
      const settings = await (await route.fetch()).json()
      await route.fulfill({ json: { ...settings, disabled: settings.disabled.filter((id) => id !== 'herdr'), enabledOptIns: ['herdr'] } })
    })
    await page.route('**/api/web/startup*', (route) => route.fulfill({ status: 404, json: {} }))
    await page.route('**/api/plugins/herdr', async (route) => {
      const input = route.request().postDataJSON()
      let data
      switch (input.action) {
        case 'sessions':
          data = [
            { endpoint: defaultEndpoint, name: 'default', running: true },
            { endpoint: named, name: 'other', running: !offline },
          ]
          break
        case 'agents':
          if (input.endpoint === named && offline) return route.fulfill({ status: 409, json: { error: 'Named session offline.' } })
          data = [
            {
              ...target(input.endpoint),
              title: input.endpoint === defaultEndpoint ? 'Needs input' : 'Named agent',
              state: 'blocked',
              kind: 'codex',
              workspace: 'Fixture workspace',
              cwd: worktree,
            },
          ]
          break
        case 'preview':
          if (input.target.endpoint === defaultEndpoint && pendingPreview === undefined) {
            await new Promise((resolve) => {
              pendingPreview = resolve
            })
          }
          data = input.target.endpoint === named ? 'Named terminal output' : 'Original terminal output'
          break
        case 'repository':
          data = worktree
          break
        case 'detail':
          data = { cwd: worktree, conversations: [defaultConversation, otherConversation] }
          break
        case 'focus':
          focus.push(input.target.endpoint)
          break
        default:
          assert.fail(`Unexpected Herdr action ${input.action}`)
      }
      await route.fulfill({ json: { data } }).catch((error) => {
        if (!/already handled|Target page|Invalid interception/i.test(error.message)) throw error
      })
    })
    await page.route('**/api/sessions/companion-source/**', (route) => route.fulfill({ json: {} }))
    await page.route('**/api/agent-protocol/runs/companion-existing-team', (route) => route.fulfill({ status: 404, json: { error: 'Fixture team' } }))
    await page.goto(base, { waitUntil: 'domcontentloaded' })
    const open = () => page.getByRole('button', { name: 'Open Herdr agents', exact: true }).first().click()
    await open()
    await page.getByRole('button', { name: 'Needs input blocked' }).waitFor()
    await page.getByRole('combobox', { name: 'Herdr session' }).selectOption(named)
    await page.getByText('Named terminal output', { exact: true }).waitFor()
    pendingPreview?.()
    assert.equal(await page.getByText('Original terminal output', { exact: true }).count(), 0)
    await page.getByRole('button', { name: 'Focus in Herdr' }).click()
    await page.getByText('Focused in Herdr.').waitFor()
    assert.deepEqual(focus, [named])
    offline = true
    await page.getByRole('button', { name: 'Refresh' }).click()
    await page.getByText('Stale · Named session offline.', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Focus in Herdr' }).isDisabled(), true)
    offline = false
    await page.getByRole('combobox', { name: 'Herdr session' }).selectOption(defaultEndpoint)
    await page.getByRole('button', { name: /^conversation$/i }).click()
    await page.getByRole('combobox', { name: 'Provider instance' }).selectOption('work')
    await page.getByRole('button', { name: 'Open transcript' }).waitFor()
    if (width < 700) {
      const viewport = await page.locator('section[aria-label="Herdr agents"]').evaluate((node) => ({ scroll: node.scrollWidth, width: node.clientWidth }))
      assert.ok(viewport.scroll <= viewport.width + 1, 'narrow Herdr surface should fit its viewport')
    }
    if (width > 700) {
      await page.getByRole('button', { name: /^team$/i }).click()
      await page.getByRole('button', { name: 'Create team' }).click()
      await page.getByText('Start creates a separate lead. Your Herdr pane keeps running.').waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('combobox', { name: 'Provider instance' }).selectOption('codex')
      const requestedTeam = page.waitForRequest('**/api/agent-protocol/runs/companion-existing-team')
      await page.getByRole('button', { name: 'Open team', exact: true }).click()
      await requestedTeam
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log(
    'Herdr Web smoke passed (Next.js dashboard, responsive layout, delayed responses, exact focus, stale session, qualified conversation, linked team and workflow setup)',
  )
} finally {
  await browser.close()
}

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'

// Requires bun run build. Exercise the production shell with synthetic transcripts and model responses.
const reservation = createServer()
await new Promise((resolve, reject) => {
  reservation.once('error', reject)
  reservation.listen(0, '127.0.0.1', resolve)
})
const port = reservation.address().port
await new Promise((resolve) => reservation.close(resolve))
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
  stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
server.stdout.on('data', (data) => {
  serverLog = (serverLog + data).slice(-8000)
})
server.stderr.on('data', (data) => {
  serverLog = (serverLog + data).slice(-8000)
})
let browser
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      clearInterval(poll)
      reject(new Error(`Next server startup timed out: ${serverLog}`))
    }, 30000)
    const poll = setInterval(() => {
      if (server.exitCode !== null) {
        clearTimeout(timer)
        clearInterval(poll)
        reject(new Error(serverLog))
        return
      }
      if (!serverLog.includes('Ready in')) return
      clearTimeout(timer)
      clearInterval(poll)
      resolve()
    }, 50)
  })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
  page.setDefaultTimeout(15000)
  const errors = []
  const factReads = []
  let factsDisabled = false
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error.stack)
  })
  const session = {
    sessionId: 'alpha',
    provider: 'claude',
    providerInstanceId: 'claude',
    summary: 'Alpha production fixture',
    firstPrompt: 'Alpha fixture',
    cwd: '/fixture/alpha',
    lastModified: Date.now(),
  }
  const transcript = [
    {
      type: 'user',
      uuid: 'user',
      session_id: 'alpha',
      parent_tool_use_id: null,
      provider: 'claude',
      message: { role: 'user', content: [{ type: 'text', text: 'Production fixture prompt' }] },
    },
    {
      type: 'assistant',
      uuid: 'assistant',
      session_id: 'alpha',
      parent_tool_use_id: null,
      provider: 'claude',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Production fixture response' }] },
    },
  ]
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const pathname = url.pathname
    if (pathname === '/api/provider')
      return route.fulfill({
        json: {
          provider: 'claude',
          providerInstanceId: 'claude',
          instances: [{ id: 'claude', provider: 'claude', displayName: 'Claude', enabled: true, isDefault: true, configured: true }],
        },
      })
    if (pathname === '/api/sessions') return route.fulfill({ json: { sessions: [session] } })
    if (pathname === '/api/plugins') {
      if (request.method() === 'PATCH' && request.postDataJSON().id === 'did-you-know') {
        factsDisabled = !request.postDataJSON().enabled
      }
      return route.fulfill({ json: { version: 1, disabled: factsDisabled ? ['did-you-know'] : [] } })
    }
    if (pathname.endsWith('/did-you-know')) {
      const sessionId = pathname.split('/')[3]
      const { provider, providerInstanceId, force } = request.postDataJSON()
      factReads.push({ sessionId, provider, providerInstanceId, force })
      if (force) return route.fulfill({ status: 502, json: { code: 'claude-auth' } })
      return route.fulfill({
        json: {
          updatedAt: Date.now(),
          facts: [
            {
              title: `Project fact for ${sessionId}`,
              fact: 'The project keeps this session as a fixture.',
              sources: [{ messageId: 'assistant', quote: 'Production fixture response' }],
            },
          ],
        },
      })
    }
    if (pathname.endsWith('/messages/events')) return route.fulfill({ status: 204, body: '' })
    if (pathname.endsWith('/messages')) return route.fulfill({ json: { messages: transcript, offset: 0, total: transcript.length } })
    if (pathname === '/api/files') return route.fulfill({ json: { files: [], total: 0 } })
    if (pathname === '/api/bridge-messages') return route.fulfill({ json: { messages: [] } })
    if (pathname === '/api/agent-protocol/attention') return route.fulfill({ json: { attention: [] } })
    return route.fulfill({ json: { sessions: [], models: [], commands: [], permissions: [], subagents: [], tools: [], activities: [] } })
  })
  const base = `http://127.0.0.1:${port}`
  await page.goto(base)
  const openPalette = async (query) => {
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Search messages, sessions, projects, commands, or providers...').fill(query)
  }
  await openPalette('Alpha production fixture')
  await page.getByText('Alpha production fixture', { exact: true }).click()
  await page.getByText('Production fixture response', { exact: true }).waitFor()
  const factsPanel = page.getByRole('region', { name: 'Project facts' })
  assert.equal(factReads.length, 0)
  await openPalette('Did you know?')
  await page.getByText('Did you know? Project facts', { exact: true }).click()
  const factsPopover = page.getByRole('dialog', { name: 'Did you know?', exact: true })
  await factsPopover.getByText('Project fact for alpha', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await factsPopover.waitFor({ state: 'detached' })
  await openPalette('Did you know?')
  await page.getByText('Did you know? Project facts', { exact: true }).click()
  await factsPopover.getByRole('button', { name: 'View source', exact: true }).click()
  await factsPopover.waitFor({ state: 'detached' })
  await page.locator('[data-timeline-key]').getByText('Production fixture response', { exact: true }).waitFor()
  factReads.length = 0
  await openPalette('Did you know?')
  await page.getByText('Did you know? Open in side panel', { exact: true }).click()
  await factsPanel.getByText('Project fact for alpha', { exact: true }).waitFor()
  assert.deepEqual(factReads.at(-1), { sessionId: 'alpha', provider: 'claude', providerInstanceId: 'claude', force: false })
  await factsPanel.getByRole('button', { name: 'Refresh now' }).click()
  await factsPanel.getByRole('alert').filter({ hasText: 'Run claude auth login' }).waitFor()
  assert.deepEqual(
    factReads.map((call) => call.force),
    [false, true],
  )
  assert.equal(await factsPanel.getByText('Project fact for alpha', { exact: true }).isVisible(), true)
  await page.getByRole('button', { name: 'Expand panel', exact: true }).click()
  await factsPanel.getByRole('button', { name: 'View source', exact: true }).click()
  await page.locator('[data-timeline-key]').getByText('Production fixture response', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-right-panel]').getAttribute('data-right-panel-expanded'), 'false')
  await openPalette('Plugins')
  await page.getByText('Plugins', { exact: true }).filter({ visible: true }).first().click()
  const pluginsDialog = page.getByRole('dialog', { name: 'Plugins', exact: true })
  await pluginsDialog.locator('[data-plugin-row="did-you-know"]').getByRole('switch').click()
  await page.keyboard.press('Escape')
  await factsPanel.waitFor({ state: 'detached' })
  assert.equal(factsDisabled, true)
  await page.getByRole('button', { name: 'Hide panel', exact: true }).click()
  assert.deepEqual(errors, [])
  console.log('Production Web Did you know: palette, popover, panel, refresh, source and disable passed')
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const stopped = once(server, 'exit')
    server.kill('SIGTERM')
    await stopped
  }
}

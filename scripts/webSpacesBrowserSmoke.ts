// Spaces and workspaces on the Web, in a real browser over the real /api/spaces route
// (run with bun, which loads the route's TypeScript): the workspace bar swaps the tabs,
// a reload restores them, and the manager's keys add, rename, reorder and close.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'

const repo = process.cwd()
const directory = mkdtempSync(path.join(tmpdir(), 'web-spaces-'))
const project = path.join(directory, 'project'); mkdirSync(project)
const otherProject = path.join(directory, 'other'); mkdirSync(otherProject)
let browser: Browser | undefined
let server: ReturnType<typeof createServer> | undefined
try {
  const out = path.join(directory, 'bundle')
  await build({ entryPoints: [path.join(repo, 'scripts/webSpacesBrowserFixture.tsx')], bundle: true, splitting: true, format: 'esm', outdir: out, entryNames: 'fixture', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    alias: { '@': repo }, define: { 'process.env.NODE_ENV': '"production"' } })
  process.chdir(project)
  const route = await import('../app/api/spaces/route')
  server = createServer(async (request, response) => {
    if (request.url?.startsWith('/api/spaces')) {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk as Buffer)
      const answer = request.method === 'POST'
        ? await route.POST(new Request('http://localhost/api/spaces', { method: 'POST', body: Buffer.concat(chunks).toString() }) as never)
        : await route.GET()
      response.statusCode = answer.status
      response.setHeader('Content-Type', 'application/json')
      response.end(await answer.text())
      return
    }
    if (request.url?.startsWith('/api/')) { response.setHeader('Content-Type', 'application/json'); response.end('{}'); return }
    const file = request.url === '/' ? null : path.join(out, path.basename(request.url ?? ''))
    response.setHeader('Content-Type', file ? 'text/javascript' : 'text/html')
    response.end(file ? await readFile(file).catch(() => '') : '<!doctype html><div id="root"></div><script type="module" src="/fixture.js"></script>')
  })
  await new Promise<void>((resolve, reject) => { server!.once('error', reject); server!.listen(0, '127.0.0.1', resolve) })
  const address = server.address() as { port: number }
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
  const page: Page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.addInitScript(() => localStorage.setItem('brumby:omniBarLayout', JSON.stringify([{ id: 'spaces', enabled: true }])))
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${address.port}`)

  const bar = page.getByTestId('workspace-bar')
  const tabsShown = () => page.getByTestId('session-tab').allTextContents()
  const workspaceNames = () => bar.getByRole('tab').allTextContents()
  const settle = () => page.waitForTimeout(700) // past the 400ms save debounce
  await bar.waitFor()
  assert.equal(await page.getByTestId('sidebar-spaces').getByRole('button', { name: /project/ }).count(), 1, 'the rail lists the one space')

  // Each workspace keeps its own tabs.
  await page.getByRole('button', { name: 'Open s1' }).click()
  await settle()
  await page.getByTestId('workspace-add').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-bar"] [role="tab"]').length === 2)
  assert.deepEqual(await tabsShown(), [], 'a new workspace starts with no tabs')
  await page.getByRole('button', { name: 'Open s2' }).click()
  await page.getByRole('button', { name: 'Open s3' }).click()
  await settle()
  await bar.getByRole('tab').first().click()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="session-tab"]')].map(node => node.textContent).join() === 's1')
  assert.equal(await page.getByTestId('selected').textContent(), 'claude:s1')

  // Back on workspace 2, then a reload restores it with its tabs and selection.
  await page.keyboard.press('Alt+Shift+ArrowRight')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="session-tab"]')].map(node => node.textContent).join() === 's2,s3')
  await settle()
  await page.reload()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="session-tab"]')].map(node => node.textContent).join() === 's2,s3')
  assert.equal(await page.getByTestId('selected').textContent(), 'claude:s3')
  assert.equal(await bar.getByRole('tab', { selected: true }).textContent().then(text => text?.replace('×', '')), '2')

  // A session another workspace has as a tab is shown there, not opened again here.
  const shows = (tabs: string, selected: string) => page.waitForFunction(([tabs, selected]) => [...document.querySelectorAll('[data-testid="session-tab"]')].map(node => node.textContent).join() === tabs
    && document.querySelector('[data-testid="selected"]')?.textContent === selected, [tabs, selected])
  await page.getByRole('button', { name: 'Go to s1' }).click()
  await shows('s1', 'claude:s1')
  await settle()
  await page.getByRole('button', { name: 'Go to s2' }).click()
  await shows('s2,s3', 'claude:s2')
  await page.getByRole('button', { name: 'Go to s4' }).click()
  await shows('s2,s3,s4', 'claude:s4') // open nowhere: a tab here
  await settle()
  await page.reload()
  await shows('s2,s3,s4', 'claude:s4')

  // The manager: rename with Ctrl+R, reorder with Ctrl+←.
  await page.keyboard.press('Control+Shift+S')
  const manager = page.getByTestId('spaces-manager')
  await manager.waitFor()
  await page.keyboard.press('Control+r')
  await page.getByTestId('spaces-manager-edit').fill('Review')
  await page.keyboard.press('Enter')
  await manager.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('[data-testid="workspace-bar"]')?.textContent?.includes('Review'))
  await page.keyboard.press('Control+Shift+S')
  await manager.waitFor()
  await page.keyboard.press('Control+ArrowLeft')
  await page.waitForFunction(() => document.querySelector('[data-testid="workspace-bar"] [role="tab"]')?.textContent?.includes('Review'))
  await page.keyboard.press('Escape')
  assert.deepEqual((await workspaceNames()).map(name => name.replace('×', '')), ['Review', '1'])

  // A new space from the manager becomes the active one, with its own workspace.
  await page.keyboard.press('Control+Shift+S')
  await manager.waitFor()
  await page.keyboard.press('Control+a')
  await page.getByTestId('spaces-manager-edit').fill(otherProject)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="sidebar-spaces"] [data-testid^="space-row:"]').length === 2)
  assert.deepEqual(await tabsShown(), [], 'the new space shows its own empty workspace')
  await page.getByRole('button', { name: 'Open View Studio' }).click()
  const studio = page.getByTestId('web-view-studio')
  await studio.getByRole('button', { name: 'clone', exact: true }).first().click()
  await studio.getByRole('button', { name: 'Tabs', exact: true }).click()
  await studio.getByLabel('Show workspace switcher', { exact: true }).selectOption('false')
  await bar.waitFor({ state: 'detached' })
  const switchSpace = page.getByRole('button', { name: 'Switch Space', exact: true })
  await switchSpace.click()
  const quickPicker = page.getByRole('dialog', { name: 'Switch Space' })
  await quickPicker.waitFor()
  assert.equal(await quickPicker.getByRole('option').count(), 2, 'quick switch lists Spaces rather than workspace rows')
  await quickPicker.getByRole('textbox', { name: 'Search Spaces' }).fill('project')
  await page.keyboard.press('Enter')
  await quickPicker.waitFor({ state: 'detached' })
  assert.match(await switchSpace.getAttribute('title') ?? '', /^project\b/, 'switching updates the active Space')
  await switchSpace.click()
  await quickPicker.getByRole('button', { name: 'Manage Spaces' }).click()
  await page.getByRole('dialog', { name: 'Spaces and workspaces' }).waitFor()
  await page.keyboard.press('Escape')
  await studio.getByRole('button', { name: 'Cancel' }).click()
  await studio.getByRole('button', { name: 'Close' }).click()
  await bar.waitFor()
  // A bad directory is refused in place.
  await page.keyboard.press('Control+Shift+S')
  await manager.waitFor()
  await page.keyboard.press('Control+a')
  await page.getByTestId('spaces-manager-edit').fill(path.join(directory, 'missing'))
  await page.keyboard.press('Enter')
  await manager.getByRole('alert').filter({ hasText: 'existing project directory' }).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  // Closing a workspace from its ×.
  await page.getByTestId('sidebar-spaces').getByRole('button', { name: /project/ }).first().click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-bar"] [role="tab"]').length === 2)
  const firstWorkspace = await bar.getByRole('tab').nth(1).getAttribute('data-testid')
  await page.getByTestId(firstWorkspace!.replace('workspace-tab:', 'workspace-close:')).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-bar"] [role="tab"]').length === 1)

  // What the terminal app reads: the shared file holds the Web's tabs under web: keys.
  const stored = JSON.parse(readFileSync(path.join(project, '.brumby-data', 'spaces.json'), 'utf8'))
  const review = stored.spaces[0].workspaces.find((workspace: { name: string }) => workspace.name === 'Review')
  assert.deepEqual(review.values['web:tabs'].map((tab: { sessionId: string }) => tab.sessionId), ['s2', 's3', 's4'])
  assert.equal(stored.spaces.length, 2)
  assert.deepEqual(errors, [])
  console.log('webSpacesBrowserSmoke: PASS (workspace tabs, reload and shortcuts, management, quick switch, View Studio visibility)')
} finally {
  await browser?.close()
  server?.close()
  process.chdir(repo)
  rmSync(directory, { recursive: true, force: true })
}
process.exit(0)

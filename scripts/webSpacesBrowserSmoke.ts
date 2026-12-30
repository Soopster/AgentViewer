// Spaces and workspaces on the Web, in a real browser over the real /api/spaces route
// (run with bun, which loads the route's TypeScript): the workspace bar swaps the tabs,
// a reload restores them, and the manager's keys add, rename, reorder and close.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright-core'

const repo = process.cwd()
const directory = mkdtempSync(path.join(tmpdir(), 'web-spaces-'))
const project = path.join(directory, 'project')
mkdirSync(project)
const otherProject = path.join(directory, 'other')
mkdirSync(otherProject)
let browser: Browser | undefined
let server: ReturnType<typeof createServer> | undefined
try {
  const out = path.join(directory, 'bundle')
  await build({
    entryPoints: [path.join(repo, 'scripts/webSpacesBrowserFixture.tsx')],
    bundle: true,
    splitting: true,
    format: 'esm',
    outdir: out,
    entryNames: 'fixture',
    platform: 'browser',
    jsx: 'automatic',
    logLevel: 'silent',
    alias: { '@': repo },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  process.chdir(project)
  const route = await import('../app/api/spaces/route')
  const folders = await import('../app/api/spaces/folders/route')
  const { NextRequest } = await import('next/server')
  const css = readFileSync(path.join(out, 'fixture.css'), 'utf8')
  server = createServer(async (request, response) => {
    if (request.url?.startsWith('/api/spaces/folders')) {
      response.setHeader('Content-Type', 'application/json')
      response.end(await (await folders.GET(new NextRequest(`http://localhost${request.url}`))).text())
      return
    }
    if (request.url?.startsWith('/api/spaces')) {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk as Buffer)
      const answer =
        request.method === 'POST'
          ? await route.POST(new Request('http://localhost/api/spaces', { method: 'POST', body: Buffer.concat(chunks).toString() }) as never)
          : await route.GET()
      response.statusCode = answer.status
      response.setHeader('Content-Type', 'application/json')
      response.end(await answer.text())
      return
    }
    if (request.url?.startsWith('/api/')) {
      response.setHeader('Content-Type', 'application/json')
      response.end('{}')
      return
    }
    const file = request.url === '/' ? null : path.join(out, path.basename(request.url ?? ''))
    response.setHeader('Content-Type', file ? 'text/javascript' : 'text/html')
    response.end(
      file
        ? await readFile(file).catch(() => '')
        : `<!doctype html><style>*{scrollbar-color:#888 transparent}:root{--bg:#101014;--surface:#17171c;--surface-2:#1f1f26;--surface-3:#2a2a33;--border:#2c2c35;--border-2:#3a3a45;--text:#eee;--text-2:#bbb;--text-3:#888;--cyan:#5cc8d8;--amber:#e0a040;--red:#e06060;--green:#60c080}body{margin:0;background:var(--bg);color:var(--text);font-family:system-ui}button,input{font:inherit}${css}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`,
    )
  })
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address() as { port: number }
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({
    headless: true,
    ignoreDefaultArgs: ['--hide-scrollbars'],
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
  })
  const page: Page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.addInitScript(() => localStorage.setItem('brumby:omniBarLayout', JSON.stringify([{ id: 'spaces', enabled: true }])))
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${address.port}`)

  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) })
  }
  const bar = page.getByTestId('workspace-bar')
  const tabsShown = () => page.getByTestId('session-tab').allTextContents()
  const workspaceNames = () => bar.getByRole('tab').allTextContents()
  const settle = () => page.waitForTimeout(700) // past the 400ms save debounce
  await bar.waitFor()
  assert.equal(
    await page
      .getByTestId('sidebar-spaces')
      .getByRole('button', { name: /project/ })
      .count(),
    1,
    'the rail lists the one space',
  )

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
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="session-tab"]')].map((node) => node.textContent).join() === 's1')
  assert.equal(await page.getByTestId('selected').textContent(), 'claude:s1')

  // Back on workspace 2, then a reload restores it with its tabs and selection.
  await page.keyboard.press('Alt+Shift+ArrowRight')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="session-tab"]')].map((node) => node.textContent).join() === 's2,s3')
  await settle()
  await page.reload()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="session-tab"]')].map((node) => node.textContent).join() === 's2,s3')
  assert.equal(await page.getByTestId('selected').textContent(), 'claude:s3')
  assert.equal(
    await bar
      .getByRole('tab', { selected: true })
      .textContent()
      .then((text) => text?.replace('×', '')),
    '2',
  )

  // A session another workspace has as a tab is shown there, not opened again here.
  const shows = (tabs: string, selected: string) =>
    page.waitForFunction(
      ([tabs, selected]) =>
        [...document.querySelectorAll('[data-testid="session-tab"]')].map((node) => node.textContent).join() === tabs &&
        document.querySelector('[data-testid="selected"]')?.textContent === selected,
      [tabs, selected],
    )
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
  assert.deepEqual(
    (await workspaceNames()).map((name) => name.replace('×', '')),
    ['Review', '1'],
  )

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
  assert.match((await switchSpace.getAttribute('title')) ?? '', /^project\b/, 'switching updates the active Space')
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
  await page
    .getByTestId('sidebar-spaces')
    .getByRole('button', { name: /project/ })
    .first()
    .click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-bar"] [role="tab"]').length === 2)
  const firstWorkspace = await bar.getByRole('tab').nth(1).getAttribute('data-testid')
  await page.getByTestId(firstWorkspace!.replace('workspace-tab:', 'workspace-close:')).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="workspace-bar"] [role="tab"]').length === 1)

  // The overview: a tile for every workspace, the session it shows in front and its other tabs under it.
  await page.keyboard.press('Alt+Shift+ArrowUp')
  const overview = page.getByTestId('workspace-overview-dialog')
  await overview.waitFor()
  assert.equal(await overview.getByRole('option').count(), 2, 'both spaces have their workspace in it')
  const tile = overview.getByRole('option').filter({ hasText: 'Session s4' })
  assert.match((await tile.locator('.overview-front').textContent()) ?? '', /Session s4/, 'the session it shows is in front')
  assert.deepEqual(await tile.locator('.spaces-session-title').allTextContents(), ['Session s2', 'Session s3'])
  assert.equal(await tile.getAttribute('aria-current'), 'true')
  await shot('overview')
  const chosenIn = () => overview.locator('[data-chosen]').allTextContents()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  assert.match((await chosenIn()).join(), /Session s2/, 'down goes through its sessions')
  await page.keyboard.press('ArrowRight')
  assert.deepEqual(await chosenIn(), [])
  assert.match((await overview.locator('[aria-selected="true"]').textContent()) ?? '', /other/, 'right goes to the next workspace')
  await overview.getByRole('combobox').fill('s3')
  assert.equal(await overview.getByRole('option').count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(await overview.getByRole('option').count(), 2, 'Escape gives up the search first')
  await overview.getByRole('combobox').fill('s3')
  await page.keyboard.press('Enter')
  await overview.waitFor({ state: 'detached' })
  await shows('s2,s3,s4', 'claude:s3')
  await page.getByTestId('workspace-overview').click()
  await overview.getByRole('option').filter({ hasText: 'other' }).click()
  await overview.waitFor({ state: 'detached' })
  await shows('', 'none')
  await page.getByTestId('workspace-overview').click()
  await overview.getByRole('button', { name: 'New workspace' }).click()
  await page.getByRole('dialog', { name: 'New workspace' }).waitFor()
  await page.keyboard.press('Escape')
  await manager.waitFor({ state: 'detached' })

  // What the terminal app has open in a workspace is listed too, and opens here. It is written as that app writes it.
  const file = path.join(project, '.brumby-data', 'spaces.json')
  const state = JSON.parse(readFileSync(file, 'utf8'))
  const other = state.spaces.find((space: { cwd: string }) => space.cwd.endsWith('other')).workspaces[0]
  const terminal = Array.from({ length: 6 }, (_, at) => ({
    sessionId: `t${at + 1}`,
    provider: 'codex',
    summary: `Terminal t${at + 1}`,
    firstPrompt: `First asked t${at + 1}`,
  }))
  other.values = { ...other.values, openTabSessions: terminal }
  writeFileSync(file, JSON.stringify(state))
  await page.reload()
  await page.getByTestId('workspace-overview').click()
  const elsewhere = overview.getByRole('option').filter({ hasText: 'other' })
  await elsewhere.getByText('in the terminal app').waitFor()
  assert.equal(await elsewhere.locator('.spaces-session').count(), 5)
  assert.match((await elsewhere.locator('.overview-front').textContent()) ?? '', /Terminal t1/, 'what it reads there is in front')
  assert.deepEqual(
    await elsewhere.locator('.spaces-session-asked').allTextContents(),
    [2, 3, 4, 5, 6].map((at) => `First asked t${at}`),
  )
  await shot('overview-terminal')
  await page.setViewportSize({ width: 390, height: 780 })
  await shot('overview-phone')
  const across = await overview.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)
  assert.equal(across, 0, 'nothing is wider than a phone')
  const line = async (name: string) => (await overview.getByRole('button', { name, exact: true }).boundingBox())!.y
  assert.ok(Math.abs((await line('Close')) - (await line('New workspace'))) < 12, 'the buttons share a line')
  await page.setViewportSize({ width: 1280, height: 720 })
  const listBar = await elsewhere
    .locator('.overview-sessions')
    .evaluate((list) => [list.scrollHeight > list.clientHeight, (list as HTMLElement).offsetWidth - list.clientWidth])
  assert.deepEqual(listBar, [true, 6], 'a list that is too long scrolls, with a bar to show it')
  await elsewhere.locator('.spaces-session').filter({ hasText: 'Terminal t5' }).click()
  await overview.waitFor({ state: 'detached' })
  await shows('t5', 'codex:t5')
  await page.getByTestId('workspace-overview').click()
  await elsewhere.getByRole('button', { name: /^Manage/ }).click()
  await manager.waitFor()
  await page.keyboard.press('Escape')
  await manager.waitFor({ state: 'detached' })

  // Making a space: a path is completed from what is on disk, and the space can be given a name.
  mkdirSync(path.join(directory, 'nested', 'deep-app'), { recursive: true })
  await page.getByTestId('spaces-add').click()
  const folder = page.getByTestId('spaces-manager-edit')
  await folder.fill(`${directory}/nes`)
  await page.getByTestId('spaces-folder').filter({ hasText: 'nested' }).waitFor()
  await shot('new-space')
  await folder.press('Tab')
  await page.getByTestId('spaces-folder').filter({ hasText: 'deep-app' }).waitFor()
  await folder.press('ArrowDown')
  await page.getByLabel('Name', { exact: true }).fill('Deep')
  await page.getByRole('button', { name: 'Create space' }).click()
  await manager.waitFor({ state: 'detached' })
  await page.getByTestId('sidebar-spaces').getByRole('button', { name: /Deep/ }).waitFor()
  // Making a workspace asks for its name, and says what it is called without one.
  await page.keyboard.press('Control+Shift+S')
  await manager.getByRole('group', { name: /^Deep/ }).getByRole('button', { name: 'New workspace' }).click()
  assert.equal(await page.getByLabel('Name', { exact: true }).getAttribute('placeholder'), 'Leave empty for 2')
  await page.getByLabel('Name', { exact: true }).fill('Spike')
  await shot('new-workspace')
  await page.keyboard.press('Enter')
  await manager.waitFor({ state: 'detached' })
  assert.equal(
    await bar
      .getByRole('tab', { selected: true })
      .textContent()
      .then((text) => text?.replace('×', '')),
    'Spike',
  )
  // Double-clicking a workspace renames it.
  await bar.getByRole('tab', { selected: true }).dblclick()
  await page.getByTestId('spaces-manager-edit').fill('Spike 2')
  await page.keyboard.press('Enter')
  await manager.waitFor({ state: 'detached' })

  // Many of everything: each list scrolls, and shows where you are.
  const post = (body: unknown) =>
    page.evaluate((body) => fetch('/api/spaces', { method: 'POST', body: JSON.stringify(body) }).then((response) => response.json()), body)
  for (let index = 1; index <= 25; index++) await post({ action: 'add-space', cwd: project, name: `Space ${index}` })
  const many = (await post({ action: 'add-space', cwd: project, name: 'Last space' })) as { result: { spaceId: string } }
  for (let index = 2; index <= 25; index++) await post({ action: 'add-workspace', spaceId: many.result.spaceId, name: `Workspace ${index}` })
  await page.reload()
  await bar.waitFor()
  const visible = (selector: string) =>
    page.evaluate((selector) => {
      const node = document.querySelector(selector)!,
        box = node.getBoundingClientRect()
      const list = node.closest('.spaces-list, .spaces-sidebar-list, .spaces-tabs')!.getBoundingClientRect()
      return box.top >= list.top - 1 && box.bottom <= list.bottom + 1 && box.left >= list.left - 1 && box.left < list.right
    }, selector)
  const lastSpace = page.getByTestId(`space-row:${many.result.spaceId}`)
  const listHeight = await page.locator('.spaces-sidebar-list').evaluate((node) => [node.clientHeight, node.scrollHeight])
  assert.ok(listHeight[1]! > listHeight[0]! && listHeight[0]! <= 160, 'the sidebar list scrolls instead of growing')
  await lastSpace.click()
  await page.keyboard.press('Alt+Shift+ArrowLeft') // round to the last workspace
  await page.waitForFunction(() => document.querySelector('[data-testid="workspace-bar"] [aria-selected="true"]')?.textContent?.includes('Workspace 25'))
  assert.ok(await visible('[data-testid="workspace-bar"] [aria-selected="true"]'), 'the workspace bar scrolls to the one you are in')
  const add = (await page.getByTestId('workspace-add').boundingBox())!
  assert.ok(add.x + add.width <= 1200, 'New workspace stays in reach however many there are')
  await page.getByRole('button', { name: 'Open s1' }).click()
  await page.getByRole('button', { name: 'Open s2' }).click()
  await settle()
  await page.keyboard.press('Control+Shift+S')
  await manager.waitFor()
  await shot('manager')
  assert.ok(await visible('[data-testid="spaces-manager"] .spaces-card[aria-selected="true"]'), 'the manager opens on the workspace you are in')
  await page.keyboard.press('PageUp')
  await page.keyboard.press('PageUp')
  await page.keyboard.press('PageUp')
  assert.ok(await visible('[data-testid="spaces-manager"]  [role="option"][aria-selected="true"]'), 'the choice stays in view')
  // Search finds a session, names its space, and its chip opens it in that workspace.
  await page.getByTestId('spaces-manager-search').fill('Session s3')
  await shot('search')
  await manager.getByRole('option').filter({ hasText: 'Review' }).getByRole('button', { name: 'Session s3' }).click()
  await shows('s2,s3,s4', 'claude:s3')

  // What the terminal app reads: the shared file holds the Web's tabs under web: keys.
  const stored = JSON.parse(readFileSync(path.join(project, '.brumby-data', 'spaces.json'), 'utf8'))
  const review = stored.spaces[0].workspaces.find((workspace: { name: string }) => workspace.name === 'Review')
  assert.deepEqual(
    review.values['web:tabs'].map((tab: { sessionId: string }) => tab.sessionId),
    ['s2', 's3', 's4'],
  )
  assert.equal(stored.spaces.length, 29)
  assert.deepEqual(errors, [])
  console.log('webSpacesBrowserSmoke: PASS (workspace tabs, reload and shortcuts, management, quick switch, View Studio visibility)')
} finally {
  await browser?.close()
  server?.close()
  process.chdir(repo)
  rmSync(directory, { recursive: true, force: true })
}
process.exit(0)

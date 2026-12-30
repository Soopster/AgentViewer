// What's new in Brumby on the Web: Try it runs the feature's command and
// the guide closes without closing what the command opened; a command no view
// here can run leaves the guide open and says why.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const directory = await mkdtemp(path.join(tmpdir(), 'web-feature-guide-'))
let browser, server
try {
  const bundle = path.join(directory, 'fixture.js')
  await build({
    entryPoints: ['scripts/webFeatureGuideBrowserFixture.tsx'],
    bundle: true,
    splitting: true,
    format: 'esm',
    outdir: directory,
    entryNames: 'fixture',
    platform: 'browser',
    jsx: 'automatic',
    logLevel: 'silent',
    alias: { '@': process.cwd() },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  server = createServer(async (request, response) => {
    const file = request.url === '/' ? null : path.join(directory, path.basename(request.url))
    response.setHeader('Content-Type', file ? 'text/javascript' : 'text/html')
    response.end(file ? await readFile(file).catch(() => '') : '<!doctype html><div id="root"></div><script type="module" src="/fixture.js"></script>')
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/**', (route) => route.fulfill({ json: { active: null, held: [], digest: null } }))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.getByRole('button', { name: 'Open guide' }).waitFor()

  const guide = page.getByRole('dialog', { name: "What's new in Brumby" })
  const openFeature = async (title) => {
    await page.getByRole('button', { name: 'Open guide' }).click()
    await guide.waitFor()
    await guide.getByRole('option', { name: title }).click()
  }

  // A plugin command: the Focus Mode panel opens and stays; the guide is gone.
  await openFeature('Focus Mode')
  await guide.getByRole('button', { name: 'Try it' }).click()
  await page.getByLabel('Focus duration').waitFor({ timeout: 5000 })
  assert.equal(await guide.count(), 0, 'the guide closes after Try it')
  assert.equal(await page.getByLabel('Focus duration').count(), 1, 'what Try it opened is still open')

  // A repository command with no project: the host explains it, and the guide is out of the way.
  await page.keyboard.press('Escape')
  await openFeature('Second Opinion: another model reviews a turn')
  await guide.getByRole('button', { name: 'Try it' }).click()
  await page.getByText('needs a project: open a session first').waitFor({ timeout: 5000 })
  assert.equal(await guide.count(), 0, 'the guide closes when the host answered')

  // A session command with no session view mounted: nothing handled it, so the guide stays and says why.
  await openFeature('Plan Review')
  await guide.getByRole('button', { name: 'Try it' }).click()
  await guide.getByRole('status').filter({ hasText: 'select a session' }).waitFor({ timeout: 5000 })
  assert.equal(await guide.count(), 1, 'a command nothing ran leaves the guide open')

  // A terminal-only command offers no Try it on the Web.
  await guide.getByRole('option', { name: 'Turn overview and outline' }).click()
  assert.equal(await guide.getByRole('button', { name: 'Try it' }).count(), 0, 'a host-only command has no Web Try it')

  assert.deepEqual(errors, [])
  console.log('webFeatureGuideBrowserSmoke: PASS')
} finally {
  await browser?.close()
  server?.close()
  await rm(directory, { recursive: true, force: true })
}

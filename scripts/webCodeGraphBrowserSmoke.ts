// Code Graph on the Web, in a real browser over the real /api/code-graph route (run with bun): the view shows the
// index, lists hot spots, searches, opens a symbol's report, and sync/rebuild round-trip through the route.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'esbuild'
import { chromium, type Browser } from 'playwright-core'

const repo = process.cwd()
const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'web-code-graph-')))
process.env.BRUMBY_CODE_GRAPH_DIR = path.join(directory, 'index')
// The user's own plugin switches (Code Graph may be disabled there) must not change what this tests.
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(directory, 'plugins.json')
const project = path.join(directory, 'project')
for (const [file, text] of Object.entries({
  'a.ts': 'export class Order { place() { return validate(1) } }\nexport function validate(n: number) { return n }\n',
  'b.ts': 'import { validate } from "./a"\nexport function checkout() { return validate(2) }\nexport function again() { return validate(3) }\n',
})) {
  mkdirSync(path.dirname(path.join(project, file)), { recursive: true })
  writeFileSync(path.join(project, file), text)
}
execFileSync('git', ['init', '-q'], { cwd: project })
execFileSync('git', ['add', '-A'], { cwd: project })
let browser: Browser | undefined
let server: ReturnType<typeof createServer> | undefined
try {
  const out = path.join(directory, 'bundle')
  await build({
    entryPoints: [path.join(repo, 'scripts/webCodeGraphBrowserFixture.tsx')],
    bundle: true,
    splitting: true,
    format: 'esm',
    outdir: out,
    entryNames: 'fixture',
    platform: 'browser',
    jsx: 'automatic',
    alias: { '@': repo },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  const route = await import('../app/api/code-graph/route')
  const settings = await import('../lib/plugins/settingsFile')
  void settings
  server = createServer(async (request, response) => {
    if (request.url?.startsWith('/api/code-graph')) {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk as Buffer)
      const url = `http://localhost${request.url}`
      const answer =
        request.method === 'POST'
          ? await route.POST(new Request(url, { method: 'POST', body: Buffer.concat(chunks).toString() }))
          : await route.GET(new Request(url))
      response.statusCode = answer.status
      response.setHeader('Content-Type', 'application/json')
      response.end(await answer.text())
      return
    }
    const file = request.url === '/' || request.url?.startsWith('/?') ? null : path.join(out, path.basename((request.url ?? '').split('?')[0]!))
    response.setHeader('Content-Type', file ? 'text/javascript' : 'text/html')
    response.end(
      file
        ? await readFile(file).catch(() => '')
        : '<!doctype html><div id="root" style="height:100vh"></div><script type="module" src="/fixture.js"></script>',
    )
  })
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', resolve)
  })
  const port = (server.address() as { port: number }).port
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${port}/?cwd=${encodeURIComponent(project)}`)

  // First open: nothing is indexed, then the status read syncs and reports the size.
  await page.getByText(/2 files · \d+ symbols/).waitFor({ timeout: 30_000 })
  await page.getByText('Biggest areas').waitFor()
  assert.ok(await page.getByText(/% of links resolved by scope/).count(), 'the trust line is shown')
  assert.ok(await page.getByText(/typescript/).count(), 'languages are listed')
  await page
    .getByRole('cell', { name: /^validate/ })
    .first()
    .waitFor()
  // Hot spots: validate has three callers (place, checkout, again), resolved by scope and through the import.
  await page.getByRole('button', { name: 'Hot spots' }).click()
  await page.getByRole('cell', { name: /^validate/ }).waitFor()
  const row = page.getByRole('row', { name: /^validate/ })
  assert.match(await row.innerText(), /\b3\b/, 'three callers')
  // A symbol's report, then another report kind.
  await row.click()
  await page
    .getByText(/function validate/)
    .first()
    .waitFor()
  await page.getByRole('button', { name: 'callers' }).click()
  await page.getByText(/Callers of validate \(3\)/).waitFor()
  assert.ok((await page.getByText(/checkout/).count()) && (await page.getByText(/again/).count()))
  await page.getByRole('button', { name: '← Back' }).click()
  // Search.
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Search symbols').fill('valid')
  await page.getByLabel('Search symbols').press('Enter')
  await page.getByRole('cell', { name: /validate/ }).waitFor()
  // Edit a file, then Sync picks it up through the route.
  writeFileSync(
    path.join(project, 'a.ts'),
    'export class Order { place() { return validate(1) } }\nexport function validate(n: number) { return n }\nexport function extra() {}\n',
  )
  await page.getByRole('button', { name: 'Sync' }).click()
  await page.getByText('Syncing…').waitFor()
  await page.getByText('Syncing…').waitFor({ state: 'hidden', timeout: 15_000 })
  await page.getByLabel('Search symbols').fill('extra')
  await page.getByLabel('Search symbols').press('Enter')
  await page.getByRole('cell', { name: /extra/ }).waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Rebuild' }).click()
  await page.getByText('Rebuilding the index…').waitFor()
  await page.getByRole('button', { name: 'Overview' }).click()
  await page.getByText(/2 files · \d+ symbols/).waitFor()
  assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`)
  console.log('Web Code Graph: status, hot spots, report, search, sync and rebuild through the real route.')
} finally {
  await browser?.close()
  server?.close()
  rmSync(directory, { recursive: true, force: true })
}
process.exit(0)

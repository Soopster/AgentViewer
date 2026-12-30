import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { createTurnCheckpoint } from '../lib/checkpoints.ts'
import { POST } from '../app/api/time-machine/route.ts'
const cwd = mkdtempSync(join(tmpdir(), 'time-machine-web-'))
let browser
try {
  execFileSync('git', ['init', '-q'], { cwd })
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=a@test.com', ...args], { cwd })
  writeFileSync(join(cwd, 'example.txt'), 'initial')
  git('add', '.')
  git('commit', '-qm', 'base')
  const original = await createTurnCheckpoint(cwd, { message: 'Implement playback', provider: 'codex' })
  writeFileSync(join(cwd, 'example.txt'), 'test content')
  const bundle = await build({
    stdin: {
      contents: `
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {module as plugin} from './plugins/time-machine/web'
 import {webTimeMachine} from './components/shell/timeMachineService'
 const View=plugin.views['time-machine']
 createRoot(document.querySelector('main')).render(<View useState={(_,v)=>useState(v)} placement="overlay" services={{repository:{cwd:${JSON.stringify(cwd)}},'time-machine':webTimeMachine,composer:{insertText:t=>window.draft=t}}} close={()=>{}}/>)
 `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    outdir: cwd,
    define: { 'process.env.NODE_ENV': '"development"' },
  })
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('http://localhost/**', async (route) => {
    if (route.request().url().endsWith('/api/time-machine')) {
      const res = await POST(new Request(route.request().url(), { method: 'POST', body: route.request().postData() }))
      return route.fulfill({ status: res.status, body: await res.text(), contentType: 'application/json' })
    }
    await route.fulfill({
      contentType: 'text/html',
      body: '<style>body{--surface:#181a20;--surface-2:#21232c;--text:#eee;--border:#404040;--text-2:#bbb;--green:lightgreen;--red:tomato;font:14px sans-serif}</style><main></main>',
    })
  })
  await page.goto('http://localhost/')
  for (const file of bundle.outputFiles)
    if (file.path.endsWith('.css')) await page.addStyleTag({ content: file.text })
    else await page.addScriptTag({ content: file.text })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.getByText('Implement playback', { exact: false }).first().waitFor()
  await page.keyboard.press('s')
  await page.keyboard.press('s')
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Pause' }).waitFor()
  await page.getByRole('button', { name: '▶ Play' }).waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('a')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('b')
  await click('Compare')
  await page.locator('pre').getByText('+test content').waitFor()
  if (process.env.TIME_MACHINE_CAPTURE) await page.screenshot({ path: process.env.TIME_MACHINE_CAPTURE + '-wide.png' })
  await click('before')
  await page.locator('pre').getByText('initial').waitFor()
  await click('Swap')
  await page.locator('pre').getByText('test content').waitFor()
  await click('Exit comparison')
  await click('Filters')
  await page.getByPlaceholder('Prompt, commit, branch…').fill('playback')
  await click('Branch from here')
  await page.getByRole('button', { name: 'Create worktree', disabled: false }).waitFor()
  await click('Cancel')
  await click('Clear')
  await click('Filters')
  await page.setViewportSize({ width: 420, height: 720 })
  await page.evaluate(() => (document.body.style.cssText = '--surface:white;--text:#111;--surface-2:#eee;--text-2:#444'))
  await click('History')
  await page
    .getByRole('button', { name: /codex.*Implement playback/ })
    .first()
    .click()
  await click('Overview')
  await page.getByRole('heading', { name: 'Implement playback' }).waitFor()
  await page.getByText(/1 file .*1 .*1/).waitFor()
  for (const name of ['Close', 'Compare', 'Branch from here']) {
    const rect = await page.getByRole('button', { name, exact: true }).boundingBox()
    assert(rect && rect.x + rect.width <= 420, name + ' clipped')
  }
  if (process.env.TIME_MACHINE_CAPTURE) await page.screenshot({ path: process.env.TIME_MACHINE_CAPTURE + '-compact.png' })
  await page.getByLabel('Ask about history').selectOption({ label: 'Investigate a regression' })
  await page.waitForFunction(() => window.draft?.includes('test content'))
  // A pre-worktree-metadata checkpoint with two dirty files and later edits.
  writeFileSync(join(cwd, 'another.txt'), 'before the prompt')
  const tree = git('write-tree').toString().trim()
  const snapshot = await createTurnCheckpoint(cwd, { message: 'old' })
  const legacy = git('commit-tree', snapshot.sha + '^{tree}', '-p', 'HEAD', '-m', 'Legacy prompt')
    .toString()
    .trim()
  git('update-ref', snapshot.ref, legacy)
  writeFileSync(join(cwd, 'another.txt'), 'later edit')
  assert.equal(git('write-tree').toString().trim(), tree)
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('Refresh')
  await page
    .getByRole('button', { name: /Turn.*Legacy prompt/ })
    .first()
    .click()
  await click('Changes')
  await page.getByText(/Before prompt ·/).waitFor()
  await page.getByRole('navigation', { name: 'Changed files' }).getByText('another.txt').click()
  await click('diff')
  await page.locator('pre').getByText('+before the prompt').waitFor()
  assert(!(await page.locator('pre').innerText()).includes('later edit'))
  if (process.env.TIME_MACHINE_CAPTURE) await page.screenshot({ path: process.env.TIME_MACHINE_CAPTURE + '-legacy.png' })
  for (let i = 0; i < 24; i++)
    writeFileSync(join(cwd, 'render-' + i + '.ts'), Array.from({ length: 1 + i * i }, (_, n) => 'export const value' + n + ' = ' + i).join('\n'))
  const old = await createTurnCheckpoint(cwd, { provider: 'claude', message: 'Review the renderer' })
  const refs = Array.from(
    { length: 56 },
    (_, i) => 'create refs/brumby-checkpoints/' + (Date.now() - Math.floor(i / 4) * 3600000 - i * 1000) + '-fixture ' + (i % 3 === 0 ? old.sha : original.sha),
  ).join('\n')
  execFileSync('git', ['update-ref', '--stdin'], { cwd, input: refs + '\n' })
  await page.evaluate(() => document.body.removeAttribute('style'))
  await click('Refresh')
  await page
    .getByRole('button', { name: /Now.*Working tree/ })
    .first()
    .click()
  await click('Overview')
  await click('Preview render-23.ts')
  await page.locator('pre').getByText('+export const value0 = 23', { exact: true }).waitFor()
  if (process.env.TIME_MACHINE_CAPTURE) await page.screenshot({ path: process.env.TIME_MACHINE_CAPTURE + '-map.png' })
  const chart = await page.getByRole('group', { name: 'Repository activity' }).boundingBox()
  await page.mouse.move(chart.x + 110, chart.y + 46)
  await page.mouse.down()
  await page.mouse.move(chart.x + chart.width - 3, chart.y + 46, { steps: 8 })
  await page.mouse.up()
  await page.locator('[data-pin="A"]').waitFor()
  await page.locator('[data-pin="B"]').waitFor()
  await click('Compare')
  await page.getByRole('button', { name: 'Exit comparison' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Time Machine browser passed')
} finally {
  await browser?.close()
  rmSync(cwd, { recursive: true, force: true })
}

// When the Web asks for a session's slash commands (components/message-view/useLiveSlashCommands.ts).
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const { outputFiles } = await build({
  entryPoints: ['scripts/webSlashCommandsBrowserFixture.tsx'],
  bundle: true,
  write: false,
  platform: 'browser',
  jsx: 'automatic',
  logLevel: 'silent',
})
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})
try {
  const page = await browser.newPage()
  await page.route('http://fixture.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }))
  await page.goto('http://fixture.test/')
  await page.addScriptTag({ content: outputFiles[0].text })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const asked = (count) =>
    page.waitForFunction((count) => window.__requests.length === count, count).then(() => page.evaluate(() => window.__requests.at(-1).url))
  const answer = (index, body, status) => page.evaluate(({ index, body, status }) => window.__requests[index].resolve(body, status), { index, body, status })
  const shows = (text) => page.waitForFunction((text) => document.querySelector('output').textContent === text, text)
  const settle = () => page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)))
  const list = (...names) => names.map((command) => ({ command, description: '' }))

  await click('A')
  assert.match(await asked(1), /\/a\/commands\?provider=claude&known=1$/, 'opening a session asked for the whole list')
  await answer(0, { commands: list('/old'), known: true })
  await shows('/old')

  await click('Focus')
  await click('Focus')
  await settle()
  await asked(1)
  await page.evaluate(() => window.__warmed())
  assert.match(await asked(2), /\/a\/commands\?provider=claude$/)
  await answer(1, { commands: list('/old', '/new') })
  await shows('/old /new')
  await click('Focus')
  await settle()
  await asked(2)

  // A known list that comes last does not replace the whole one, and one that failed is asked for again.
  await click('B')
  await asked(3)
  await click('Pick')
  await asked(4)
  await answer(3, { error: 'busy' }, 500)
  await settle()
  await click('Pick')
  await asked(5)
  await answer(4, { commands: list('/b') })
  await shows('/b')
  await answer(2, { commands: [], known: true })
  await settle()
  await shows('/b')
  await click('A')
  await asked(6)
  await answer(5, { commands: [], known: true })
  await shows('')
  console.log('Web slash commands: known on opening, whole on use, retry and late answers passed')
} finally {
  await browser.close()
}

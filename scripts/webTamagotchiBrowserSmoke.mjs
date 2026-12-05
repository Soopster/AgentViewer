import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const { outputFiles: [script] } = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { useState } from 'react'
    import { createRoot } from 'react-dom/client'
    import { ApplicationPluginHost } from './components/shell/ApplicationPluginHost'
    import { PluginWidgetHost } from './components/shell/PluginWidgetHost'
    import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from './lib/plugins/enablement'
    import { dispatchPluginCommand } from './lib/plugins/commandBus'
    import { listPluginCommands } from './lib/plugins/catalog'
    const disabled = DEFAULT_PLUGIN_SETTINGS
    const enabled = withPluginEnabled(disabled, 'tamagotchi', true)
    const session = { provider: 'codex', sessionId: 'fixture', summary: 'Fix the reader' }
    const sessions = [session]
    function Fixture() {
      const [selected, setSelected] = useState(null)
      const [on, setOn] = useState(false)
      const command = listPluginCommands('web').find(item => item.id === 'tamagotchi')
      return <>
        <button onClick={() => { applyPluginSettings(on ? disabled : enabled); setOn(!on) }}>{on ? 'Disable' : 'Enable'} pet</button>
        {on && command && <button onClick={() => dispatchPluginCommand(command.id)}>{command.label}</button>}
        <button onClick={() => setSelected(session)}>Select running task</button>
        <PluginWidgetHost slot="corner" />
        <ApplicationPluginHost sessions={sessions} selectedSession={selected} />
      </>
    }
    createRoot(document.getElementById('root')).render(<Fixture />)
  ` },
  bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic',
  define: { 'process.env': JSON.stringify({ NODE_ENV: 'production' }), 'process.browser': 'true' }, loader: { '.wasm': 'dataurl', '.css': 'empty' },
})
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
try {
  const page = await browser.newPage({ viewport: { width: 840, height: 640 } })
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.stack ?? error.message) })
  let pet = null
  let reads = 0
  await page.route('https://tamagotchi.test/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div><script type="module" src="/fixture.js"></script>' })
    if (pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script.text })
    if (pathname === '/api/sessions/running') return route.fulfill({ json: { running: [{ provider: 'codex', sessionId: 'fixture' }] } })
    if (pathname !== '/api/tamagotchi') return route.fulfill({ json: {} })
    if (route.request().method() === 'GET') {
      reads++
    } else {
      const { action } = route.request().postDataJSON()
      const at = Date.now()
      if (action === 'hatch') pet = { profileSeed: 94 << 8, hatchedAt: at, xp: 0, nextFeedAt: 0, nextPlayAt: 0, lastReaction: { kind: 'hatch', at } }
      else if (action === 'pat') pet = { ...pet, lastPatAt: at }
      else if (action === 'mute' || action === 'unmute') pet = { ...pet, muted: action === 'mute' }
      else pet = {
        ...pet, xp: pet.xp + 2, [action === 'feed' ? 'nextFeedAt' : 'nextPlayAt']: at + 300_000, lastReaction: { kind: action, at },
        traits: { company: 2, curiosity: 1, craft: 1, grit: 0, bond: (pet.traits?.bond ?? 0) + 1 },
        lastCheck: { kind: 'pass', check: 'test', at },
      }
    }
    return route.fulfill({ json: { pet } })
  })
  await page.goto('https://tamagotchi.test/')
  await page.getByRole('button', { name: 'Enable pet' }).click()
  await page.getByRole('button', { name: /Open Tamagotchi.*Ready to hatch/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Tamagotchi' })
  await dialog.getByRole('button', { name: 'Hatch' }).click()
  await dialog.getByText('Lantern beetle · Starlit').waitFor()
  await dialog.getByRole('button', { name: 'Pat', exact: true }).click()
  const patSpeech = dialog.getByText(/I’m all lit up/)
  await patSpeech.waitFor()
  await dialog.getByRole('button', { name: 'Mute', exact: true }).click()
  await patSpeech.waitFor({ state: 'hidden' })
  await dialog.getByRole('button', { name: 'Unmute', exact: true }).click()
  await patSpeech.waitFor()
  await dialog.getByText('0 XP').waitFor()
  await dialog.getByRole('button', { name: 'Feed', exact: true }).click()
  await dialog.getByRole('button', { name: 'Play', exact: true }).click()
  await dialog.getByText('4 XP').waitFor()
  assert.equal(await dialog.getByRole('button', { name: /Feed .*5m/ }).isDisabled(), true)
  assert.equal(await dialog.getByRole('button', { name: /Play .*5m/ }).isDisabled(), true)
  assert.equal(reads, 1, 'widget and care view share their initial request')
  await dialog.getByRole('button', { name: 'Profile', exact: true }).click()
  await dialog.getByRole('heading', { name: 'Companion traits' }).waitFor()
  await dialog.getByText('Check categories recovered').waitFor()
  await dialog.getByRole('button', { name: 'Check in', exact: true }).click()
  await dialog.getByText('The last check I saw was green · Tests.').waitFor()
  await dialog.getByRole('button', { name: 'Back to care' }).click()
  const sprite = dialog.locator('pre')
  const frame = await sprite.textContent()
  await page.waitForFunction(previous => document.querySelector('[role="dialog"] pre').textContent !== previous, frame)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => document.querySelector('[role="dialog"] pre').dataset.frame === '0')
  await page.waitForTimeout(850)
  assert.equal(await sprite.getAttribute('data-frame'), '0', 'reduced motion keeps the sprite still')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Select running task' }).click()
  await page.getByRole('button', { name: 'Tamagotchi', exact: true }).click()
  await dialog.getByText('Session · Fix the reader').waitFor()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Disable pet' }).click()
  await page.getByRole('button', { name: /Open Tamagotchi/ }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Enable pet' }).click()
  await page.getByRole('button', { name: /Open Tamagotchi/ }).click()
  await dialog.getByText('4 XP').waitFor()
  assert.deepEqual(errors, [])
  console.log('Tamagotchi Web: PASS (widget click, command, care, shared read, session context and enablement)')
} finally {
  await browser.close()
}

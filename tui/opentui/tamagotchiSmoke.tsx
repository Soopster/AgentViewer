/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { useState } from 'react'
import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../../lib/plugins/enablement'
import { writePluginSettingsFile } from '../../lib/plugins/settingsFile'
import { GET, POST } from '../../app/api/tamagotchi/route'
import { EMPTY_MOD_APP, modAppStore } from '../../lib/plugins/modApp'
import { PLUGIN_MANIFESTS } from '../../lib/plugins/catalog'
import { petPresentation } from '../../lib/tamagotchi/model'
import { petStore } from '../../lib/tamagotchi/store'
import { formatSessionTitle } from '../format'
import { DARK_THEME } from '../theme'
import { act, testRender, watchCells } from './testRender'
import { PluginSurfaceHost } from './shell/PluginSurfaceHost'
import { ComposerStatusWidgetHost, PluginWidgetHost } from './shell/PluginWidgetHost'
import type { TuiPluginKeyHandler } from './shell/pluginTypes'

assert.equal(formatSessionTitle({ sessionId: 'test', summary: 'Hi<brumby_project_memory>Hidden' }), 'Hi')
assert.equal(formatSessionTitle({ sessionId: 'test', customTitle: 'A chosen title', summary: 'Hi<brumby_project_memory>Hidden' }), 'A chosen title')

const originalAttach = process.env.BRUMBY_ATTACH
delete process.env.BRUMBY_ATTACH
const root = await mkdtemp(path.join(tmpdir(), 'tamagotchi-tui-'))
process.env.BRUMBY_TAMAGOTCHI_DIR = root
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(root, 'plugins.json')
process.env.BRUMBY_PLUGINS_DIR = path.join(root, 'mods')
let handler: TuiPluginKeyHandler | undefined
const register = (next: TuiPluginKeyHandler) => {
  handler = next
}
const width = 105,
  height = 30
let resizeView: ((next: { width: number; height: number }) => void) | undefined
function Fixture() {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<'overlay' | 'window'>('overlay')
  const [size, setSize] = useState({ width, height })
  resizeView = setSize
  return (
    <>
      <box position="absolute" top={0} left={0} width={size.width} height={4} flexDirection="column">
        <box id="reader-fixture" width={size.width} height={3}>
          <text>Previous prompt · Next prompt · Latest</text>
        </box>
        <box id="composer-fixture" flexDirection="row" width={size.width} height={1}>
          <text>Ready</text>
          <box flexGrow={1} />
          <ComposerStatusWidgetHost
            theme={DARK_THEME}
            width={size.width}
            runCommand={(id) => {
              if (id === 'tamagotchi') setOpen(true)
            }}
          />
        </box>
      </box>
      <PluginWidgetHost slot="corner" theme={DARK_THEME} width={size.width} height={size.height} zIndex={48} />
      {open && (
        <PluginSurfaceHost
          surfaceId="tamagotchi"
          placement={placement}
          width={size.width}
          height={size.height}
          theme={DARK_THEME}
          focused
          onDetach={() => setPlacement('window')}
          onClose={() => setOpen(false)}
          onKeyHandlerReady={register}
        />
      )}
    </>
  )
}

const disabled = PLUGIN_MANIFESTS.reduce((settings, manifest) => withPluginEnabled(settings, manifest.id, false), DEFAULT_PLUGIN_SETTINGS)
const enabled = withPluginEnabled(disabled, 'tamagotchi', true)
applyPluginSettings(disabled)
const fetchOriginal = globalThis.fetch
let daemonReads = 0
let daemonWrites = 0
let setup!: Awaited<ReturnType<typeof testRender>>
await act(async () => {
  setup = await testRender(<Fixture />, { width, height })
})
async function until(label: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    await act(async () => {
      await delay(20)
      await setup.flush()
    })
    if (setup.captureCharFrame().includes(label)) return
  }
  assert.fail(`Missing ${label}\n${setup.captureCharFrame()}`)
}
async function key(name: string) {
  await act(async () => {
    handler?.({ name, sequence: name, ctrl: false, shift: false, meta: false, option: false } as Parameters<TuiPluginKeyHandler>[0])
    await delay(30)
  })
}

try {
  assert(!setup.captureCharFrame().includes('Tamagotchi'))
  writePluginSettingsFile(enabled)
  await act(async () => {
    applyPluginSettings(enabled)
  })
  await until('Ready to hatch')
  const lines = setup.captureCharFrame().split('\n')
  const y = lines.findIndex((line) => line.includes('Tamagotchi'))
  assert(lines[y].includes('Ready'))
  assert(lines.some((line) => line.includes('Previous prompt · Next prompt · Latest')))
  assert.equal(lines.filter((line) => line.includes('Tamagotchi')).length, 1)
  await act(async () => {
    await setup.mockMouse.click(lines[y].indexOf('Tamagotchi') + 1, y)
  })
  await until('[Hatch]')
  await key('return')
  await until('Hatchling')
  const pet = await watchCells(setup, 4400)
  assert.ok(pet.runs.length > 0 && new Set(pet.runs.map((run) => `${run.y}:${run.text}`)).size > 1, 'the pet moves')
  assert.ok(pet.frames <= 1, `the pet drew ${pet.frames} frames`)
  const profile = petPresentation(await petStore().read(), false, Date.now())
  await until(profile.species)
  await key('s')
  await until('Companion traits')
  await until('Transcript interactions')
  await key('i')
  await until('My check journal')
  await key('s')
  await until('[Pat]')
  await key('a')
  await until('♥ᴗ♥')
  assert.equal((await petStore().read())?.xp, 0)
  await key('m')
  await until('[Unmute]')
  assert.equal((await petStore().read())?.muted, true)
  await key('m')
  await until('[Mute]')

  await key('f')
  await until('[Feed · 5m]')
  assert.equal((await petStore().read())?.xp, 2)
  await key('escape')
  await act(async () => {
    applyPluginSettings(disabled)
  })
  assert(!setup.captureCharFrame().includes('Tamagotchi'))

  process.env.BRUMBY_ATTACH = 'https://tamagotchi.test'
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    assert.equal(request.url, 'https://tamagotchi.test/api/tamagotchi')
    if (request.method === 'POST') {
      daemonWrites++
      return POST(request)
    }
    daemonReads++
    return GET(request)
  }
  await act(async () => {
    applyPluginSettings(enabled)
    await delay(50)
  })
  await until('Delighted')
  const attachedFrame = setup.captureCharFrame().split('\n')
  const widgetY = attachedFrame.findIndex((line) => line.includes(profile.name))
  await act(async () => {
    await setup.mockMouse.click(attachedFrame[widgetY].indexOf(profile.name) + 1, widgetY)
    await delay(30)
  })
  await until('2 XP')
  const controls = setup.captureCharFrame().split('\n')
  const playY = controls.findIndex((line) => line.includes('[Play]'))
  await act(async () => {
    await setup.mockMouse.click(controls[playY].indexOf('[Play]') + 1, playY)
    await delay(30)
  })
  await until('4 XP')
  await act(async () => {
    modAppStore.publish({
      ...EMPTY_MOD_APP,
      renderer: 'tui',
      selectedKey: 'sample',
      sessions: [
        {
          key: 'sample',
          title: 'Hi, companion\n\n<brumby_project_memory>\nInjected context',
          cwd: null,
          activity: 'idle',
          target: { provider: 'codex', sessionId: 'sample' },
        },
      ],
    })
  })
  await until('Session · Hi, companion')
  const full = setup.captureCharFrame().split('\n')
  assert(!full.some((row) => /brumby_project_memory|Injected context/.test(row)))
  const borderY = full.findIndex((row) => row.includes('Tamagotchi') && row.includes('window'))
  assert(borderY >= 0, 'the window control stays on the top border')
  const scene = full.slice(borderY + 3, borderY + 12)
  const artCenter = scene.find((row) => /[•^♥]ᴗ[•^♥]/.test(row))?.search(/ᴗ/)
  assert(artCenter && Math.abs(artCenter - width / 2) < 3, `sprite should be centered:\n${full.join('\n')}`)
  await act(async () => {
    await setup.mockMouse.click(full[borderY].indexOf('window') + 2, borderY)
    await delay(30)
  })
  assert(
    !setup
      .captureCharFrame()
      .split('\n')
      .some((row) => row.includes('Tamagotchi') && row.includes('window')),
  )
  await act(async () => {
    setup.resize(38, 12)
    resizeView?.({ width: 38, height: 12 })
    await setup.flush()
  })
  await until('[Profile]')
  const compact = setup.captureCharFrame()
  assert(compact.includes('[Pat]') && compact.includes('[Mute]') && compact.includes('4 XP'))
  assert(!compact.includes('brumby_project_memory'))
  assert.equal(daemonReads, 1)
  assert.equal(daemonWrites, 1)
  assert.equal((await petStore().read())?.xp, 4)
  console.log('Tamagotchi OpenTUI: PASS (composer widget placement, click, care keys, pat, mute, cooldown, enablement and attached daemon care)')
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
  globalThis.fetch = fetchOriginal
  if (originalAttach === undefined) delete process.env.BRUMBY_ATTACH
  else process.env.BRUMBY_ATTACH = originalAttach
  await rm(root, { recursive: true, force: true })
}
process.exit(0)

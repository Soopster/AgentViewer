/** @jsxImportSource @opentui/react */
// A plugin's strip item: drawn inline in the composer's status row, opens its
// popover on a click, and leaves with the plugin. The row renders the same
// whether the item is part of the strip or a stray widget, so only a click and a
// disable tell them apart.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../../lib/plugins/enablement'
import { testRender, act } from './testRender'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-strip-items-smoke-')))
const { default: OpenTuiApp } = await import('./App')
const { tuiFocus } = await import('./shell/focusService')

// A block running before launch: the source reads it when it starts.
await tuiFocus.start(45)
const setup = await testRender(<OpenTuiApp />, { width: 320, height: 40, kittyKeyboard: true })
const settle = async (ms = 500) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await setup.flush()
  })
}
await settle(2500)
const rowText = () => {
  const status = setup.renderer.root.findDescendantById('composer-dock-status') as unknown as { y: number } | null
  assert(status, 'composer status row is missing')
  return setup.captureCharFrame().split('\n')[status.y] ?? ''
}

const drawn = rowText()
const column = drawn.indexOf('focus 4')
assert(column >= 0, `the focus reading is not in the strip:\n${drawn}`)

// A click opens the popover; nothing in it runs anything.
const statusY = (setup.renderer.root.findDescendantById('composer-dock-status') as unknown as { y: number }).y
await act(async () => {
  await setup.mockMouse.click(column + 2, statusY)
})
await settle(300)
let frame = setup.captureCharFrame()
assert(frame.includes('Time left') && frame.includes('Held'), `the popover did not open:\n${frame}`)
await act(async () => {
  await setup.mockMouse.click(column + 2, statusY)
})
act(() => {
  setup.mockInput.pressEscape()
})
await settle(300)
frame = setup.captureCharFrame()
assert(!frame.includes('Time left'), 'Escape did not close the popover')

// The view turns plugin items off without disabling the plugin; disabling the plugin removes them.
await act(async () => {
  applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'focus-mode', false))
})
await settle(800)
assert(!rowText().includes('focus 4'), 'a disabled plugin still shows its strip item')
await act(async () => {
  applyPluginSettings(DEFAULT_PLUGIN_SETTINGS)
})
await settle(1500)
assert(rowText().includes('focus 4'), 're-enabling did not bring the strip item back')
await tuiFocus.end()
console.log('composerStripItemsSmoke: ok')
process.exit(0)

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createTestRenderer } from '@opentui/core/testing'
import { startupScreen } from '../../plugins/loading-screen/tui/startup'
import { DARK_THEME, LIGHT_THEME } from '../theme'

const config = mkdtempSync(join(tmpdir(), 'agent-viewer-startup-'))
const previousConfig = process.env.XDG_CONFIG_HOME
const originalRandom = Math.random
const markers = new Map([
  ['Orbits', '◆'],
  ['Signal rain', '▮'],
  ['Radar', '⊕'],
  ['Hyperspace', '✦'],
  ['Oscilloscope', '╋'],
  ['Bouncing logo', '╭'],
])
const observed = new Set<string>()
let last: string | undefined
process.env.XDG_CONFIG_HOME = config

try {
  await using setup = await createTestRenderer({ width: 84, height: 24, exitSignals: [] })
  // Sample every design, then sample the same end of the pool twice to
  // exercise exclusion of the last selection.
  for (const roll of [0, 0, 0.3, 0.5, 0.7, 0.9, 0.9]) {
    setup.resize(84, 24)
    Math.random = () => roll
    const close = startupScreen.mount(setup.renderer, roll === 0 ? DARK_THEME : LIGHT_THEME)
    Math.random = originalRandom
    try {
      const selected = readFileSync(join(config, 'agent-viewer', 'loading-screen-last'), 'utf8')
      assert.notEqual(selected, last)
      observed.add(selected)
      last = selected
      const marker = markers.get(selected)!
      await setup.renderOnce()
      const first = setup.captureCharFrame()
      assert.ok(first.includes(marker) && first.includes('AGENT VIEWER') && first.includes('Esc to skip'))

      const art = (frame: string) => frame.slice(0, frame.indexOf('AGENT VIEWER'))
      const deadline = performance.now() + 1000
      let animated = false
      while (!animated && performance.now() < deadline) {
        await delay(45)
        await setup.renderOnce()
        animated = art(setup.captureCharFrame()) !== art(first)
      }
      assert.ok(animated, selected + ' advances its animation')

      setup.resize(24, 10)
      await setup.renderOnce()
      assert.ok(setup.captureCharFrame().includes(marker), selected + ' fits its smallest art layout')

      setup.resize(21, 7)
      await setup.renderOnce()
      assert.match(setup.captureCharFrame(), /AGENT VIEWER/)
      assert.ok(!setup.captureCharFrame().includes(marker))
    } finally {
      close()
    }
    await setup.renderOnce()
    assert.doesNotMatch(setup.captureCharFrame(), /AGENT VIEWER/)
  }
  assert.deepEqual(observed, new Set(markers.keys()))
  console.log('Startup screen smoke passed')
} finally {
  Math.random = originalRandom
  if (previousConfig === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = previousConfig
  rmSync(config, { recursive: true, force: true })
}

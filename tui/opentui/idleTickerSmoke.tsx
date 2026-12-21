/** @jsxImportSource @opentui/react */
// The idle ticker is decoration, and every step of it repaints the whole scene. It must stop
// when the terminal reports that it lost focus and carry on when focus returns.
import React from 'react'
import assert from 'node:assert/strict'
import { act, testRender } from './testRender'
import { IdleTicker } from './app/chrome'
import { getThemePalette } from '../theme'

const setup = await testRender(<IdleTicker seed="session" theme={getThemePalette('dark')} />, { width: 60, height: 3 })
async function framesIn(ms: number): Promise<number> {
  const seen = new Set<string>()
  const until = Date.now() + ms
  while (Date.now() < until) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); await setup.flush() })
    seen.add(setup.captureCharFrame())
  }
  return seen.size
}
assert.ok(await framesIn(1500) > 1, 'the ticker moves while the terminal is watched')
await act(async () => { setup.renderer.emit('blur') })
assert.equal(await framesIn(1500), 1, 'the ticker kept repainting a terminal nobody is watching')
await act(async () => { setup.renderer.emit('focus') })
assert.ok(await framesIn(1500) > 1, 'the ticker resumes with focus')
console.log('Idle ticker smoke passed (pauses on blur, resumes on focus)')
process.exit(0)

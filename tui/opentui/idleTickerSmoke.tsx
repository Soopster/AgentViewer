/** @jsxImportSource @opentui/react */
// The idle ticker is decoration, and every step of it repaints the whole scene. It must stop
// when the terminal reports that it lost focus, or when nobody has touched it for a while, and
// carry on when focus or input returns.
import React from 'react'
import assert from 'node:assert/strict'
import { act, testRender } from './testRender'
import { IdleTicker } from './app/chrome'
import { getThemePalette } from '../theme'

const REST_MS = 2500

const setup = await testRender(<IdleTicker seed="session" theme={getThemePalette('dark')} restAfterMs={REST_MS} />, { width: 60, height: 3 })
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

const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)) })
await pause(REST_MS)
assert.equal(await framesIn(1500), 1, 'the ticker rests once nobody has touched the terminal')
await act(async () => { setup.mockInput.pressKey('j') })
assert.ok(await framesIn(1500) > 1, 'a key wakes it')
await act(async () => { setup.mockInput.pressKey('j') })
await pause(REST_MS - 1000)
await act(async () => { setup.mockInput.pressKey('j') })
await pause(1200)
assert.ok(await framesIn(900) > 1, 'input before the limit starts the wait again')
await pause(REST_MS)
assert.equal(await framesIn(1500), 1, 'it rests again')
await act(async () => { await setup.mockMouse.scroll(5, 1, 'down') })
assert.ok(await framesIn(1500) > 1, 'the wheel wakes it too')
console.log('Idle ticker smoke passed (rests on blur and without input, resumes on focus, a key or the wheel)')
process.exit(0)

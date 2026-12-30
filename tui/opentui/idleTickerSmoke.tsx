/** @jsxImportSource @opentui/react */
// The idle ticker is decoration. It must stop
// when the terminal reports that it lost focus and carry on when focus returns.
import React from 'react'
import assert from 'node:assert/strict'
import { act, testRender } from './testRender'
import { IdleTicker } from './app/chrome'
import { getThemePalette } from '../theme'

const setup = await testRender(<IdleTicker seed="session" theme={getThemePalette('dark')} />, { width: 60, height: 3 })
// A step writes its cell straight to the terminal (app/cellAnimation.tsx), so it is counted there.
Object.defineProperty(setup.renderer, 'capabilities', { get: () => ({ rgb: true }) })
const session = (setup.renderer as unknown as { nativeSession: { write(bytes: Uint8Array): boolean } }).nativeSession
const write = session.write.bind(session)
let steps = 0
session.write = (bytes) => {
  steps += 1
  return write(bytes)
}
async function stepsIn(ms: number): Promise<number> {
  await act(async () => {
    await setup.flush()
  })
  steps = 0
  await new Promise((resolve) => setTimeout(resolve, ms))
  return steps
}
assert.ok((await stepsIn(1500)) > 1, 'the ticker moves while the terminal is watched')
await act(async () => {
  setup.renderer.emit('blur')
})
assert.equal(await stepsIn(1500), 0, 'the ticker kept turning on a terminal nobody is watching')
await act(async () => {
  setup.renderer.emit('focus')
})
assert.ok((await stepsIn(1500)) > 1, 'the ticker resumes with focus')
console.log('Idle ticker smoke passed (pauses on blur, resumes on focus)')
process.exit(0)

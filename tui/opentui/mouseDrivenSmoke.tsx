/** @jsxImportSource @opentui/react */
// The App driven by the mouse alone, through the hint and tab primitives
// (mouseKeys.tsx): the status bar's keys, a popover's numbered tabs and footer,
// and the composer's own hints are buttons that press the key they name.
//
// Every target is located in the painted frame, never assumed: a hint that
// paints but takes no click looks the same in a screenshot as one that works.
import React from 'react'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { testRender, act } from './testRender'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const workspace = realpathSync(mkdtempSync(path.join(tmpdir(), 'brumby-mouse-driven-')))
process.chdir(workspace)
const { default: OpenTuiApp } = await import('./App')

const WIDTH = 160
const HEIGHT = 48
const setup = await testRender(<OpenTuiApp />, { width: WIDTH, height: HEIGHT, kittyKeyboard: true, exitOnCtrlC: false })
const settle = async (ms = 250) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await setup.flush()
  })
}
const screen = () => setup.captureCharFrame()
const waitFor = async (what: string, test: () => boolean, ms = 6000) => {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (test()) return
    await settle(60)
  }
  throw new Error(`timed out waiting for ${what}:\n${screen()}`)
}
/** The last row holding `needle` (hints sit at the bottom of what they belong to). */
const locate = (needle: string, fromBottom = true): { x: number; y: number } => {
  const lines = screen().split('\n')
  const order = fromBottom ? [...lines.keys()].reverse() : [...lines.keys()]
  for (const y of order) {
    const x = (lines[y] ?? '').indexOf(needle)
    if (x >= 0) return { x, y }
  }
  throw new Error(`could not find ${JSON.stringify(needle)}:\n${screen()}`)
}
const click = async (needle: string, offset = 0, fromBottom = true) => {
  const at = locate(needle, fromBottom)
  await act(async () => {
    await setup.mockMouse.click(at.x + offset, at.y)
  })
  await settle()
}
const key = async (name: string, modifiers: { ctrl?: boolean; shift?: boolean } = {}) => {
  await act(async () => {
    setup.mockInput.pressKey(name, modifiers)
  })
  await settle(120)
}

await waitFor('the app', () => screen().includes('⌃K commands'))

// 1. The status bar: "⌃K commands" is the palette's key, and a click presses it.
await click('⌃K commands', 1)
await waitFor('the ⌃K chord armed by the click', () => /⌃K\s{2}\S/.test(screen()))
// The pending chord's hint is clickable too: its "s" entry (daily summary) finishes the chord.
const chordRow = screen()
  .split('\n')
  .findIndex((line) => /⌃K\s{2}\S/.test(line))
const chordLine = screen().split('\n')[chordRow]!
const summary = chordLine.search(/ s sum/) + 1
assert(summary >= 0, `the ⌃K hint does not list s: ${chordLine}`)
await act(async () => {
  await setup.mockMouse.click(summary, chordRow)
})
await settle()
await waitFor('the daily summary opened from the chord hint', () => screen().includes('Esc close') && /today|Today/.test(screen()))

// The range choices above the summary are buttons too.
await click('yesterday', 0, false)
await waitFor('the yesterday range picked by a click', () => /●\s*yesterday/.test(screen()))

// 2. A popover footer: "Esc close" closes it.
await click('Esc close', 1)
await waitFor('the daily summary closed by its footer', () => !screen().includes('copy markdown') && !screen().includes('t/y/w'))

// 3. "? help" in the status bar opens the shortcut guide.
await click('? help', 0)
await waitFor('help opened from the status bar', () => screen().includes('Search messages') && screen().includes('Next search match'))
await key('escape')

console.log('mouse-driven App smoke ok')
setup.renderer.destroy()
process.exit(0)

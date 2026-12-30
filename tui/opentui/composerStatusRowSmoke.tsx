/** @jsxImportSource @opentui/react */
// The docked composer's stats/hint row is painted *into* its bottom border,
// the way the title is painted into the top one. Nothing else can see that:
// the row renders identically whether it sits on the border or on an ordinary
// flow row one line above it, and the only symptom of getting it wrong is a
// wasted row of draft area. This pins both halves — the row lands on the
// border, and the dock spends no height on it.
import React, { useState } from 'react'
import assert from 'node:assert/strict'
import { ComposerWaitingStatus } from './app/chrome'
import { WindowVisibleContext } from './windowActivity'
import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../../lib/plugins/enablement'
import { DARK_THEME } from '../theme'
import { testRender, act, watchCells } from './testRender'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

// Hermetic: state files resolve from process.cwd(). Import App AFTER chdir.
process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-composer-status-smoke-')))
process.env.BRUMBY_TAMAGOTCHI_DIR = path.join(process.cwd(), 'pet')
const { default: OpenTuiApp } = await import('./App')

const setup = await testRender(<OpenTuiApp />, { width: 180, height: 40, kittyKeyboard: true })
const settle = async (ms = 700) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await setup.flush()
  })
}
await settle(2500)

type Geometry = { x: number; y: number; width: number; height: number }
const dock = setup.renderer.root.findDescendantById('composer-dock') as unknown as Geometry | null
const status = setup.renderer.root.findDescendantById('composer-dock-status') as unknown as Geometry | null
if (!dock || !status) throw new Error('Composer dock or its status row is missing')

const borderRow = dock.y + dock.height - 1
if (status.y !== borderRow) {
  throw new Error(`Status row is on row ${status.y}, not the dock's bottom border row ${borderRow}`)
}
// It has to stay inside the border's horizontal run, or it paints over a corner.
if (status.x <= dock.x || status.x + status.width >= dock.x + dock.width) {
  throw new Error(`Status row ${status.x}..${status.x + status.width} overruns the dock's corners`)
}

// And it must actually be drawn there: an absolutely positioned row that is
// clipped by the parent would satisfy the geometry check and show nothing.
const frame = setup.captureCharFrame().split('\n')
const drawn = frame[borderRow] ?? ''
// Unfocused, the border carries the status bar's keys (the separate status-bar
// row is gone); focused, the composer's own.
if (!drawn.includes('⌃K commands')) {
  throw new Error(`Bottom border row does not carry the key hints:\n${drawn}`)
}
// And it costs the dock no height: outside fullscreen the dock is exactly the
// draft plus its two border rows. A status row that moved onto the border but
// left its row reserved renders identically — only this catches that.
const textarea = setup.renderer.root.findDescendantById('composer-textarea') as unknown as Geometry | null
if (!textarea) throw new Error('Composer textarea is missing')
if (dock.height !== textarea.height + 2) {
  throw new Error(`Dock is ${dock.height} rows for a ${textarea.height}-row draft; expected ${textarea.height + 2}`)
}

// With an enabled companion, its widget sits in the same status row and its
// click is handled by the plugin command without requiring composer focus.
await act(async () => {
  applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'tamagotchi', true))
})
// The plugin is loaded when it is turned on, so how long that takes is the machine's business.
const findCompanion = () => setup.renderer.root.findDescendantById('plugin-widget-slot:composer-status')
for (let wait = 0; wait < 60 && !findCompanion(); wait++) await settle(100)
await settle(100)
const companion = findCompanion()
assert(companion && companion.y === status.y, 'the companion shares the composer bottom-border row')
assert(companion.x + companion.width <= status.x + status.width)
const baselineHints = drawn.slice(drawn.indexOf('⌃K commands'), status.x + status.width).trimEnd()
assert(setup.captureCharFrame().split('\n')[status.y]?.includes(baselineHints), 'the widget preserves complete composer shortcuts')
await act(async () => {
  await setup.mockMouse.click(companion.x + 4, companion.y)
})
for (let wait = 0; wait < 60 && !setup.captureCharFrame().includes('[Hatch]'); wait++) await settle(100)
assert(setup.captureCharFrame().includes('[Hatch]'), 'clicking the composer widget opens Tamagotchi')
act(() => {
  setup.mockInput.pressEscape()
})
await settle(200)
await act(async () => {
  applyPluginSettings(DEFAULT_PLUGIN_SETTINGS)
})
await settle(200)

// Fullscreen has no border to hide a mismatch: every cell of the draft rows
// must be one colour, and the status band must meet both screen edges. The
// dock used to be a different shade from the textarea, a stripe down each side.
act(() => {
  setup.mockInput.pressTab()
})
await settle(300)
act(() => {
  setup.mockInput.pressKey('Z', { shift: true })
})
await settle(500)
{
  const fsDock = setup.renderer.root.findDescendantById('composer-dock') as unknown as Geometry | null
  if (!fsDock) throw new Error('Fullscreen composer dock is missing')
  const spans = setup.captureSpans().lines
  const bgsOf = (row: number) => new Set((spans[row]?.spans ?? []).map((span) => span.bg.toInts().slice(0, 3).join(',')))
  for (let row = fsDock.y; row < fsDock.y + fsDock.height - 1; row += 1) {
    const bgs = bgsOf(row)
    if (bgs.size !== 1) throw new Error(`Fullscreen composer row ${row} is painted in ${bgs.size} colours: ${[...bgs].join(' | ')}`)
  }
  const statusSpans = spans[fsDock.y + fsDock.height - 1]?.spans ?? []
  const edge = (span: (typeof statusSpans)[number] | undefined) => span?.bg.toInts().slice(0, 3).join(',')
  if (edge(statusSpans[0]) !== edge(statusSpans[statusSpans.length - 1]) || edge(statusSpans[0]) === [...bgsOf(fsDock.y)][0]) {
    throw new Error('The fullscreen status band does not span the screen edge to edge')
  }
  // Focused, the composer takes a ground of its own — there is no border to
  // light up in fullscreen — and stays one colour doing it.
  const unfocused = [...bgsOf(fsDock.y)][0]
  act(() => {
    setup.mockInput.pressKey('c')
  })
  await settle(400)
  const focusedSpans = setup.captureSpans().lines
  const focusedBgs = new Set<string>()
  for (let row = fsDock.y; row < fsDock.y + fsDock.height - 1; row += 1) {
    for (const span of focusedSpans[row]?.spans ?? []) {
      // The cursor cell is painted in its own colour; it is not the ground.
      if (span.text.length > 1 || span.text === ' ') focusedBgs.add(span.bg.toInts().slice(0, 3).join(','))
    }
  }
  if (focusedBgs.size !== 1) throw new Error(`Focused fullscreen composer is painted in ${focusedBgs.size} colours: ${[...focusedBgs].join(' | ')}`)
  if ([...focusedBgs][0] === unfocused) throw new Error('A focused fullscreen composer has the same background as an unfocused one')
  act(() => {
    setup.mockInput.pressEscape()
  })
  await settle(300)
}
act(() => {
  setup.mockInput.pressKey('Z', { shift: true })
})
await settle(500)

// Chat view docks its own composer inside the reader's frame, with its own
// border and its own status row — the same rule, a separate implementation.
act(() => {
  setup.mockInput.pressKey('v')
})
await settle(400)
for (let index = 0; index < 5; index += 1)
  act(() => {
    setup.mockInput.pressArrow('down')
  })
act(() => {
  setup.mockInput.pressEnter()
})
await settle(1500)

const chatDock = setup.renderer.root.findDescendantById('composer-dock') as unknown as Geometry | null
const chatStatus = setup.renderer.root.findDescendantById('chat-composer-status') as unknown as Geometry | null
if (!chatDock || !chatStatus) throw new Error('Chat composer dock or its status row is missing')
// The chat dock has no bottom border of its own (it shares the reader frame's), so the border row the
// status paints into is the one just below the dock.
const chatBorderRow = chatDock.y + chatDock.height
if (chatStatus.y !== chatBorderRow) {
  throw new Error(`Chat status row is on row ${chatStatus.y}, not the border row ${chatBorderRow}`)
}
// Overrunning here overwrites the chat dock's own right border, which is inside
// the reader's — the frame loses a wall rather than merely looking cramped.
if (chatStatus.x <= chatDock.x || chatStatus.x + chatStatus.width >= chatDock.x + chatDock.width) {
  throw new Error(`Chat status row ${chatStatus.x}..${chatStatus.x + chatStatus.width} overruns its border`)
}
// A notice ("Layout restored") may still be over the row, which is where notices go.
const readChatRow = () => setup.captureCharFrame().split('\n')[chatBorderRow] ?? ''
for (let wait = 0; wait < 60 && !/compose|send/.test(readChatRow()); wait++) await settle(250)
const chatDrawn = readChatRow()
if (!/compose|send/.test(chatDrawn)) {
  throw new Error(`Chat bottom border row does not carry the status text:\n${chatDrawn}`)
}
// Both dock borders must survive the overlay: the chat dock's and the reader's.
if (!/[│┘].*[│┘]\s*$/.test(chatDrawn.trimEnd())) {
  throw new Error(`Chat status row painted over a frame wall:\n${chatDrawn}`)
}
const chatTextarea = setup.renderer.root.findDescendantById('composer-textarea') as unknown as Geometry | null
if (!chatTextarea) throw new Error('Chat composer textarea is missing')
if (chatDock.height !== chatTextarea.height + 2) {
  throw new Error(`Chat dock is ${chatDock.height} rows for a ${chatTextarea.height}-row draft; expected ${chatTextarea.height + 2}`)
}
// Chat keeps one quiet row between the draft and its metadata-bearing bottom
// border, so the single-line input does not feel pinned between two rules.
if (chatTextarea.y + chatTextarea.height + 1 !== chatBorderRow) {
  throw new Error(`Chat draft does not leave one breathing row before border row ${chatBorderRow}`)
}

// Focused and unfocused carry different hints (`c compose` against the full
// key list). Both are pushed against the right end of
// the border run, and neither pads the gap between the two halves with panel
// background — the border has to show through it.
const hintEndOf = (needle: string): number => {
  const row = setup.captureCharFrame().split('\n')[chatBorderRow] ?? ''
  const index = row.indexOf(needle)
  if (index === -1) throw new Error(`Chat status row is missing "${needle}":\n${row}`)
  return index + needle.length
}
const statusRight = chatStatus.x + chatStatus.width
const unfocusedEnd = hintEndOf('c compose')
if (unfocusedEnd !== statusRight) {
  throw new Error(`Unfocused hint ends at ${unfocusedEnd}, not flush with the border run's end ${statusRight}`)
}
const gapRow = setup.captureCharFrame().split('\n')[chatBorderRow] ?? ''
const gap = gapRow.slice(chatStatus.x + 12, unfocusedEnd - 'c compose'.length - 4)
if (!gap.includes('─')) {
  throw new Error(`Border does not show through between the status halves:\n${gapRow}`)
}
// Dashes are not enough on their own: a half padded to a fixed share paints a
// run of blank panel background over the border and still leaves dashes beyond
// it. Nothing between the halves may be blank.
if (/ {4}/.test(gap)) {
  throw new Error(`Blank panel background is painted over the border between the halves:\n${gapRow}`)
}

act(() => {
  setup.mockInput.pressKey('c')
})
await settle(900)
const focusedEnd = hintEndOf('newline')
if (focusedEnd > statusRight) {
  throw new Error(`Focused hint runs past the border run's end ${statusRight} (ends ${focusedEnd})`)
}

await act(async () => {
  applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'tamagotchi', true))
})
await settle(350)
const chatWidget = setup.renderer.root.findDescendantById('plugin-widget-slot:composer-status')
assert(chatWidget && chatWidget.y === chatStatus.y, 'the embedded composer also reserves a widget slot')
assert(setup.captureCharFrame().split('\n')[chatStatus.y]?.includes('newline'))
act(() => {
  setup.mockInput.pressKey('o', { ctrl: true })
})
await settle(350)
assert(setup.renderer.root.findDescendantById('composer-backdrop:0'), 'the composer window opened')
const floatingWidget = setup.renderer.root.findDescendantById('plugin-widget-slot:composer-status')
assert(floatingWidget, 'the composer window reserves its own widget slot')
await act(async () => {
  await setup.mockMouse.click(floatingWidget.x + 4, floatingWidget.y)
})
await settle(300)
assert(setup.captureCharFrame().includes('[Hatch]'), 'the companion opens above the composer window')
assert(!setup.renderer.root.findDescendantById('composer-backdrop:0'), 'the composer window dismisses before the companion opens')
await act(async () => {
  applyPluginSettings(DEFAULT_PLUGIN_SETTINGS)
})

act(() => {
  setup.renderer.destroy()
})

type AnimationCase = 'pulse' | 'flash' | 'flash-waiting' | 'steady' | 'status-text' | 'waiting' | 'hidden' | 'settled'
let setCase: React.Dispatch<React.SetStateAction<AnimationCase>>
const startedAt = Date.now()
function AnimationFixture() {
  const [mode, setMode] = useState<AnimationCase>('pulse')
  setCase = setMode
  return (
    <WindowVisibleContext value={mode !== 'hidden'}>
      {mode === 'settled' ? (
        <text>Settled</text>
      ) : (
        <ComposerWaitingStatus
          startedAt={startedAt}
          theme={DARK_THEME}
          seed="test"
          suffix="12 tokens"
          width={58}
          animation={mode === 'flash-waiting' ? 'flash' : mode === 'waiting' || mode === 'hidden' ? 'pulse' : mode}
          message={mode === 'waiting' || mode === 'flash-waiting' ? 'Waiting for your approval' : null}
        />
      )}
    </WindowVisibleContext>
  )
}
const animationTest = await testRender(<AnimationFixture />, { width: 60, height: 6 })
const waitForFrame = async (ms: number) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await animationTest.flush()
}
const statusColor = (glyph = '●') =>
  animationTest
    .captureSpans()
    .lines[0]?.spans.find((span) => span.text.includes(glyph))
    ?.fg.toInts()
    .join(',')
const statusRow = () => animationTest.captureCharFrame().split('\n')[0]
const show = async (mode: Parameters<typeof setCase>[0]) => {
  await act(async () => {
    setCase(mode)
  })
  await animationTest.flush()
}
await waitForFrame(20)
const initialColor = statusColor()
const initialRow = statusRow()
await waitForFrame(410)
assert.ok(initialColor)
assert.notEqual(statusColor(), initialColor, 'pulse changes the indicator color')
assert.equal(statusRow(), initialRow, 'a pulse frame does not change the status text or width')
await show('steady')
const steadyColor = statusColor()
const steadyRow = statusRow()
await waitForFrame(1050)
assert.equal(statusColor(), steadyColor, 'steady mode keeps the indicator color')
assert.notEqual(statusRow(), steadyRow, 'steady mode still updates elapsed time')
assert.match(statusRow(), /12 tokens/)
for (const mode of ['waiting', 'hidden'] as const) {
  await show(mode)
  const pausedColor = statusColor()
  const pausedRow = statusRow()
  await waitForFrame(410)
  assert.equal(statusColor(), pausedColor, `pulse stops while ${mode}`)
  if (mode === 'hidden') assert.equal(statusRow(), pausedRow, 'hidden status clock stops')
  else assert.match(statusRow(), /Waiting for your approval/)
}
await show('status-text')
assert.match(statusRow(), /^Working \(\d+s · 12 tokens\)/)
assert.equal(statusColor(), undefined, 'status text does not draw a spinner glyph')
await show('flash')
const flashColor = statusColor('✦')
assert.ok(flashColor)
// One or two half-periods fit in a wait this long, and two bring the first colour back.
for (let i = 0; i < 10 && statusColor('✦') === flashColor; i++) await waitForFrame(200)
assert.notEqual(statusColor('✦'), flashColor, 'flash alternates the marker color')
assert.match(statusRow(), /^✦ .+12 tokens/)
await show('flash-waiting')
const waitingColor = statusColor('✦')
await waitForFrame(700)
assert.equal(statusColor('✦'), waitingColor, 'flash pauses while awaiting approval')
assert.match(statusRow(), /Waiting for your approval/)
// The seconds move over the line without redrawing the screen, wherever the line puts them.
for (const mode of ['steady', 'status-text', 'flash'] as const) {
  await show(mode)
  const column = statusRow().search(/\d+s/)
  const { frames, runs } = await watchCells(animationTest, 2300)
  const seconds = runs.filter((run) => run.x === column && run.y === 0)
  assert.ok(seconds.length >= 2 && seconds.every((run) => /^\d+s$/.test(run.text)), `${mode}: ${JSON.stringify(runs)}`)
  assert.ok(frames <= 1, `${mode}: only a longer time draws a frame, not ${frames}`)
}
await show('settled')
await waitForFrame(410)
assert.match(statusRow(), /Settled/)
assert.equal(statusColor('✦'), undefined)
act(() => {
  animationTest.renderer.destroy()
})

console.log('composerStatusRowSmoke: ok')
process.exit(0)

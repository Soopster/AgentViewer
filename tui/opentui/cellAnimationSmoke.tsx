/** @jsxImportSource @opentui/react */
// What moves is a few cells. It must do so without drawing a frame, without drawing over what covers
// it, and in agreement with the frames that something else draws. None of that shows in a
// screenshot: a spinner that repaints the whole screen looks the same.
import React, { useState } from 'react'
import assert from 'node:assert/strict'
import type { TabSelectRenderable } from '@opentui/core'
import { act, testRender } from './testRender'
import { ComposerWaitingStatus, Spinner, TAB_SPINNER_FRAMES } from './app/chrome'
import { paintTabSpinner, startTabSpinner, TAB_SPINNER_MARK } from './app/tabSpinner'
import { TranscriptTools } from './app/TranscriptTools'
import { VerticalTabs } from './VerticalTabs'
import { ToastOverlay } from './ToastOverlay'
import { paintModalScrim } from './layers'
import { beginProviderLoading } from '../../lib/providerLoading'
import { BUILTIN_VIEW_SPECS, viewCardStyle } from '../viewSpec'
import { getThemePalette } from '../theme'
import type { TuiTranscriptCard } from '../format'

const GLYPHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
let setCovered: (covered: boolean) => void = () => {}
let setLabel: (label: string) => void = () => {}
const tabs = React.createRef<TabSelectRenderable>()
function Scene() {
  const [covered, cover] = useState(false)
  const [label, relabel] = useState('loading')
  setCovered = cover
  setLabel = relabel
  return (
    <box width={60} height={8} flexDirection="column" backgroundColor="#102030">
      <Spinner label={label} fg="#ff8800" labelFg="#888888" frames={GLYPHS} intervalMs={120} />
      <ComposerWaitingStatus startedAt={null} seed="s" suffix={null} theme={getThemePalette('dark')} width={50} />
      <tab-select
        ref={tabs}
        width={40}
        height={1}
        tabWidth={20}
        showDescription={false}
        showUnderline={false}
        options={[
          { name: 'quiet', description: '', value: 'a' },
          { name: `${TAB_SPINNER_MARK} busy`, description: '', value: 'b' },
        ]}
      />
      {covered ? (
        <box position="absolute" left={0} top={0} width={30} height={1} backgroundColor="#ffffff">
          <text fg="#000000">MENU</text>
        </box>
      ) : null}
    </box>
  )
}
const setup = await testRender(<Scene />, { width: 60, height: 8 })
const { renderer } = setup
let rgb = true
Object.defineProperty(renderer, 'capabilities', { get: () => ({ rgb }) })
// A step reaches the terminal and nothing else, so the screen is what frames painted plus the cells
// written since.
const session = (renderer as unknown as { nativeSession: { write(bytes: Uint8Array): boolean } }).nativeSession
const write = session.write.bind(session)
let written: string[] = []
session.write = (bytes) => {
  written.push(new TextDecoder().decode(bytes))
  return write(bytes)
}
const stepsAt = (row: number, column: number): string[] =>
  written.flatMap((bytes) =>
    [...bytes.matchAll(/\x1b\[(\d+);(\d+)H\x1b\[[\d;]*m(.)/gu)]
      .filter((match) => Number(match[1]) === row + 1 && Number(match[2]) === column + 1)
      .map((match) => match[3]!),
  )
let frames = 0
renderer.on('frame', () => {
  frames += 1
})
// Not `act`: it draws a frame of its own once it is done, which is what is being counted.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const line = (row: number) => setup.captureCharFrame().split('\n')[row]!
const TAB_COLUMN = 21

const strip = (buffer: Parameters<Parameters<typeof renderer.addPostProcessFn>[0]>[0]) => paintTabSpinner(tabs.current, buffer)
renderer.addPostProcessFn(strip)
const stopTabs = startTabSpinner(renderer, tabs.current!, new Set(['b']), TAB_SPINNER_FRAMES)
await act(async () => {
  await setup.flush()
})
assert.ok(
  TAB_SPINNER_FRAMES.some((glyph) => line(2).includes(`${glyph} busy`)),
  `a frame draws the glyph over the mark: ${line(2)}`,
)

// Turning, with no frame drawn.
await wait(300)
frames = 0
written = []
await wait(800)
assert.equal(frames, 0, 'a step must not draw a frame')
const spinner = stepsAt(0, 0)
assert.ok(spinner.length >= 5, `the spinner turns: ${spinner}`)
assert.ok(
  spinner.every((glyph, i) => i === 0 || Number(glyph) === (Number(spinner[i - 1]) % 9) + 1),
  `one glyph after another: ${spinner}`,
)
assert.ok(stepsAt(1, 0).length >= 5, 'the turn status turns')
assert.ok(
  stepsAt(2, TAB_COLUMN).length >= 5 && stepsAt(2, TAB_COLUMN).every((glyph) => (TAB_SPINNER_FRAMES as readonly string[]).includes(glyph)),
  'the running tab turns',
)
assert.equal(stepsAt(2, 1).length, 0, 'a quiet tab does not')
assert.ok(
  written.some((bytes) => /^\x1b7\x1b\[1;1H\x1b\[0;38;2;255;136;0;48;2;16;32;48m\d\x1b8$/.test(bytes)),
  `the cell keeps its colours and the cursor is put back: ${JSON.stringify(written[0])}`,
)

// A frame drawn for another reason paints the glyph the terminal is showing.
const before = Number(stepsAt(0, 0).at(-1))
await act(async () => {
  setLabel('still loading')
})
const after = Number(line(0)[0])
assert.match(line(0), /^\d still loading/)
assert.ok((after - before + 9) % 9 <= 2, `a frame continued from ${before}, not from the start: ${after}`)

// Covered, nothing is written there. Uncovered, it goes on.
await act(async () => {
  setCovered(true)
})
written = []
await wait(500)
assert.equal(line(0).slice(0, 6), 'MENU  ')
assert.equal(stepsAt(0, 0).length, 0, 'the spinner drew over what covers it')
assert.ok(stepsAt(1, 0).length > 2, 'one that is not covered keeps turning')
await act(async () => {
  setCovered(false)
})
written = []
await wait(500)
assert.ok(stepsAt(0, 0).length > 2, 'uncovered, it turns again')

// Without full colour the cell cannot be restyled exactly, and without the mouse nothing says
// whether it is covered. Frames draw it then.
const drawnByFrames = async (reason: string) => {
  written = []
  frames = 0
  const seen = new Set<string>()
  for (let i = 0; i < 25; i++) {
    await wait(30)
    // Frames are being drawn, so a capture can land while one is still being written.
    try {
      seen.add(line(0)[0]!)
    } catch (error) {
      if (!/OutputBusy/.test(String(error))) throw error
    }
  }
  assert.ok(seen.size > 2 && frames > 2 && !written.length, `${reason}: ${seen.size} glyphs, ${frames} frames, ${written.length} writes`)
}
rgb = false
await drawnByFrames('no RGB')
rgb = true
renderer.useMouse = false
await drawnByFrames('no mouse')
stopTabs()
await act(async () => {
  renderer.destroy()
})

// The other things that move: a pulsing and a flashing status, a running tool, a vertical tab and a
// loading notice. All of them on screen at once draw no frame.
const theme = getThemePalette('dark')
const tool = (key: string, pending: boolean): TuiTranscriptCard => ({
  key,
  role: 'assistant',
  label: 'Bash',
  category: 'technical',
  autoFold: true,
  compactSummary: key,
  pending,
  lines: [{ text: `tool Bash: $ make ${key}`, tone: 'tool' }],
  expandedLines: [],
  searchText: '',
  searchHaystackLower: '',
})
const viewStyle = { ...viewCardStyle(BUILTIN_VIEW_SPECS.stream), activityMarker: 'pulse' as const }
const noop = () => {}
let dim: (dimmed: boolean) => void = () => {}
const running = new Set(['b'])
const endLoading = beginProviderLoading('codex')
function Movers() {
  const [dimmed, setDimmed] = useState(false)
  dim = setDimmed
  return (
    <box width={100} height={24} flexDirection="column" backgroundColor={theme.surface}>
      <ComposerWaitingStatus startedAt={null} seed="s" suffix={null} theme={theme} width={60} animation="pulse" />
      <ComposerWaitingStatus startedAt={null} seed="s" suffix={null} theme={theme} width={60} animation="flash" />
      <ComposerWaitingStatus startedAt={null} seed="s" suffix={null} theme={theme} width={9} animation="pulse" />
      <TranscriptTools
        card={tool('t1', true)}
        toolCards={[tool('t1', true)]}
        theme={theme}
        width={60}
        viewStyle={viewStyle}
        syntaxStyle={null}
        operationFailed={false}
        operationRunning
        pendingToolActive
        hasCursor={false}
        expanded={new Set()}
      />
      <VerticalTabs
        options={['a', 'b'].map((value) => ({ name: `tab ${value}`, description: '', value }))}
        activeIndex={0}
        running={running}
        width={30}
        height={5}
        theme={theme}
        onClose={noop}
        onHorizontal={noop}
        onPress={noop}
        onDrag={noop}
        onRelease={noop}
      />
      <ToastOverlay toasts={[]} theme={theme} width={100} height={24} />
      {dimmed ? <box position="absolute" left={0} top={0} width={100} height={24} zIndex={90} renderAfter={paintModalScrim} /> : null}
    </box>
  )
}
const movers = await testRender(<Movers />, { width: 100, height: 24 })
Object.defineProperty(movers.renderer, 'capabilities', { get: () => ({ rgb: true }) })
const moversSession = (movers.renderer as unknown as { nativeSession: { write(bytes: Uint8Array): boolean } }).nativeSession
const moversWrite = moversSession.write.bind(moversSession)
moversSession.write = (bytes) => {
  written.push(new TextDecoder().decode(bytes))
  return moversWrite(bytes)
}
let moverFrames = 0
await act(async () => {
  await movers.flush()
})
await wait(500)
movers.renderer.on('frame', () => {
  moverFrames += 1
})
const rows = movers.captureCharFrame().split('\n')
const at = (pattern: RegExp) => {
  const y = rows.findIndex((row) => pattern.test(row))
  return { y, x: rows[y]?.search(/[●○✦◐◓◑◒]/) ?? -1 }
}
const toolAt = at(/make t1/),
  tabAt = at(/tab b/),
  toastAt = at(/│ [◐◓◑◒] /)
for (const place of [toolAt, tabAt, toastAt]) assert.ok(place.y >= 0 && place.x >= 0, `not on screen:\n${rows.join('\n')}`)
/** Every run written at a cell: its colour and its text. */
const runsAt = (row: number, column: number) =>
  written.flatMap((bytes) =>
    [...bytes.matchAll(/\x1b\[(\d+);(\d+)H\x1b\[0;38;2;(\d+;\d+;\d+);[\d;]*m([^\x1b]+)/gu)]
      .filter((match) => Number(match[1]) === row + 1 && Number(match[2]) === column + 1)
      .map((match) => ({ fg: match[3]!, text: match[4]! })),
  )
written = []
await wait(1500)
assert.equal(moverFrames, 0, 'none of them draws a frame')
const pulse = runsAt(0, 0)
assert.ok(new Set(pulse.map(({ fg }) => fg)).size >= 3, 'a pulse changes the colour')
assert.ok(
  pulse.every(({ text }) => text.length > 5 && rows[0]!.startsWith(text)),
  `of the whole phrase and nothing else: ${pulse[0]?.text}`,
)
assert.ok(runsAt(2, 0).length > 3 && runsAt(2, 0).every(({ text }) => text.length === 9), 'a cut phrase is not written past its cut')
assert.equal(new Set(runsAt(1, 0).map(({ fg }) => fg)).size, 2, 'a flash alternates')
assert.ok(
  runsAt(1, 0).every(({ text }) => text === '✦'),
  'the marker only',
)
assert.ok(new Set(runsAt(toolAt.y, toolAt.x).map(({ fg }) => fg)).size >= 3, 'a running tool pulses')
for (const [name, place] of [
  ['tab', tabAt],
  ['notice', toastAt],
] as const)
  assert.ok(new Set(runsAt(place.y, place.x).map(({ text }) => text)).size >= 3, `a running ${name} turns`)

// A selection can still start on a tool's marker.
await act(async () => {
  await movers.mockMouse.drag(toolAt.x, toolAt.y, toolAt.x + 12, toolAt.y)
})
assert.ok(movers.renderer.getSelection()?.getSelectedText().includes('make'.slice(0, 1)), `selected: ${movers.renderer.getSelection()?.getSelectedText()}`)
await act(async () => {
  movers.renderer.clearSelection()
})

// Behind a modal the colours are dimmed, so a bright one must not be written through it.
await act(async () => {
  dim(true)
})
written = []
await wait(900)
assert.equal(runsAt(0, 0).length + runsAt(1, 0).length + runsAt(toolAt.y, toolAt.x).length, 0, 'a pulse shone through the dimming')
await act(async () => {
  dim(false)
})
written = []
await wait(500)
assert.ok(runsAt(0, 0).length > 0, 'and it pulses again after')
endLoading()
console.log('Cell animation smoke passed (one cell, no frame; never over a cover; agrees with real frames)')
process.exit(0)

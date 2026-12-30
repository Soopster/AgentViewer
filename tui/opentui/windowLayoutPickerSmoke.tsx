/** @jsxImportSource @opentui/react */
// The window layout picker on its own: keys, labels, footer fit and small terminals.
// Rendered directly (not through App) so each rule is pinned without a workspace.
import React, { useState } from 'react'
import { testRender, act } from './testRender'
import { WindowLayoutPicker, type WindowLayoutAction } from './WindowLayoutPicker'
import { DARK_THEME } from '../theme'
import { illustrateSingleWindowLayout, windowPreviewLines } from './windowLayout'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const theme = DARK_THEME
const state: {
  picked: WindowLayoutAction[]
  previews: Array<string | null>
  handler: ((key: any) => boolean) | null
  closed: number
  size: { width: number; height: number }
} = { picked: [], previews: [], handler: null, closed: 0, size: { width: 214, height: 69 } }

function Harness({ saved = 0 }: { saved?: number }) {
  const [, setTick] = useState(0)
  void setTick
  return (
    <WindowLayoutPicker
      theme={theme}
      width={state.size.width}
      height={state.size.height}
      current={null}
      fullscreen={false}
      saved={Array.from({ length: saved }, (_, index) => ({ id: `s${index}`, name: `layout ${index}`, detail: '2 panes' }))}
      onSave={() => {}}
      onPick={(action) => {
        state.picked.push(action)
      }}
      onPreview={(key) => {
        state.previews.push(key)
      }}
      previewLines={['+--+', '| 1|', '+--+']}
      previewDetail="80×24 · 1 visible"
      onClose={() => {
        state.closed += 1
      }}
      onKeyHandlerReady={(handler) => {
        state.handler = handler
      }}
    />
  )
}

const lastPreview = (): string | null | undefined => state.previews[state.previews.length - 1]
const press = async (setup: Awaited<ReturnType<typeof testRender>>, name: string, extra: Record<string, unknown> = {}) => {
  await act(async () => {
    state.handler!({ name, ctrl: false, shift: false, sequence: name.length === 1 ? name : '', ...extra })
  })
  await act(async () => {
    await setup.flush()
  })
}

async function run(width: number, height: number, saved = 0) {
  state.size = { width, height }
  state.picked.length = 0
  state.previews.length = 0
  state.closed = 0
  const setup = await testRender(<Harness saved={saved} />, { width, height })
  await act(async () => {
    await setup.flush()
  })
  return setup
}

// Wide terminal: labels and numbers are drawn, nothing is previewed until the user moves, and the footer keeps esc.
{
  const setup = await run(214, 69)
  const screen = setup.captureCharFrame()
  for (const label of ['Left', 'Right', 'Top', 'Bottom', 'Zoom', 'Two', 'Stack', 'Grid 4', 'Grid 6']) assert(screen.includes(label), `label ${label} is drawn`)
  assert(screen.includes('esc close'), 'the footer keeps esc')
  assert(
    state.previews.every((key) => !key),
    `nothing is previewed on open: ${JSON.stringify(state.previews)}`,
  )

  await press(setup, 'right')
  assert(lastPreview() === 'action:reader-right', `moving previews the new choice: ${lastPreview()}`)
  await press(setup, 'right')
  await press(setup, 'right')
  await press(setup, 'right')
  assert(lastPreview() === 'action:reader-bottom', 'right stops at the end of its row')
  await press(setup, 'down')
  assert(lastPreview() === 'action:grid', `down keeps the column: ${lastPreview()}`)
  await press(setup, 'tab')
  assert(lastPreview() === 'action:fullscreen', `tab steps to the next group: ${lastPreview()}`)
  await press(setup, 'up')
  assert(lastPreview() === 'action:grid', `up from fullscreen returns to the remembered column: ${lastPreview()}`)
  await press(setup, '5', { sequence: '5' })
  assert(state.picked.at(-1) === 'fill', `5 picks the fifth arrangement: ${state.picked.at(-1)}`)
  await press(setup, 'f', { sequence: 'f' })
  assert(state.picked.at(-1) === 'fullscreen', 'f picks fullscreen')
  await press(setup, 'escape')
  assert(state.closed === 1, 'esc closes')
  setup.renderer.destroy()
}

// Narrow and short terminals: the menu stays on screen, icons wrap, the footer still ends in esc.
for (const [width, height] of [
  [60, 40],
  [40, 30],
  [100, 24],
] as const) {
  const setup = await run(width, height, 8)
  const lines = setup.captureCharFrame().split('\n')
  assert(
    lines.every((line) => line.length <= width),
    `${width}x${height} fits the width`,
  )
  const text = lines.join('\n')
  assert(text.includes('esc'), `${width}x${height} keeps the way out: \n${text}`)
  assert(text.includes('Window layout'), `${width}x${height} draws the title`)
  setup.renderer.destroy()
}

// One window: every arrangement shows its pane plus dashed room for more, never a lone full-size box.
for (const action of ['reader-left', 'reader-right', 'reader-top', 'reader-bottom', 'two', 'main-stack', 'grid', 'grid-six']) {
  const area = { width: 214, height: 69 }
  const shape = illustrateSingleWindowLayout(action, area)
  assert(shape && shape.empty.length > 0, `${action} illustrates empty slots`)
  const lines = windowPreviewLines([shape.pane], area, 51, 6, shape.empty)
  assert(
    lines.some((line) => line.includes('┄')) && lines.some((line) => line.includes('1')),
    `${action} draws its pane and a dashed slot:\n${lines.join('\n')}`,
  )
}
assert(illustrateSingleWindowLayout('fill', { width: 10, height: 10 }) === null, 'zoom has nothing to illustrate')

console.log(
  'Window layout picker smoke passed (single-window illustrations,  (labels, no preview on open, keys, tab, column memory, footer fit, small terminals)',
)
process.exit(0)

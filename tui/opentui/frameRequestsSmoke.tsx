/** @jsxImportSource @opentui/react */
// A React commit that changed nothing on the screen draws no frame, and one that did still does.
import assert from 'node:assert/strict'
import React, { act, useState } from 'react'
import { BoxRenderable, RGBA, TextRenderable } from '@opentui/core'
import { testRender } from './testRender'
import './borderThemes'
import { useFrameOnChange } from './useFrameOnChange'

let set: (next: Partial<State>) => void = () => {}
type State = { unseen: number; label: string; row: boolean; top: boolean; painted: string; side: 'top' | 'left' }

function Painter({ look }: { look: string }) {
  useFrameOnChange(look)
  return null
}
function Fixture() {
  const [state, setState] = useState<State>({ unseen: 0, label: 'one', row: false, top: false, painted: 'a', side: 'top' })
  set = (next) => setState((previous) => ({ ...previous, ...next }))
  return (
    <>
      <box
        width={30}
        height={5}
        border={[state.side]}
        backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
        onMouseDown={() => {
          void state.unseen
        }}
      >
        <text>{state.label}</text>
        {state.row ? <text>A new row</text> : null}
        <Painter look={state.painted} />
      </box>
      {state.top ? <text>Beside it</text> : null}
    </>
  )
}

const setup = await testRender(<Fixture />, { width: 40, height: 10 })
const { renderer } = setup
let frames = 0
renderer.on('frame', () => {
  frames += 1
})
/** Frames drawn on their own: the smokes' `act` and `flush` draw one whatever happened, so React's is used here. */
const framesOf = async (change: () => void) => {
  await new Promise((resolve) => setTimeout(resolve, 60))
  frames = 0
  change()
  await new Promise((resolve) => setTimeout(resolve, 120))
  return frames
}
const commit = (next: Partial<State>) =>
  framesOf(() => {
    act(() => {
      set(next)
    })
  })
const screen = () => setup.captureCharFrame()

assert.equal(await commit({ unseen: 1 }), 0, 'a commit that changed nothing on the screen')
assert.ok((await commit({ label: 'two' })) > 0 && screen().includes('two'), 'changed text')
assert.ok((await commit({ row: true })) > 0 && screen().includes('A new row'), 'an added row')
assert.ok((await commit({ row: false })) > 0 && !screen().includes('A new row'), 'a removed row')
assert.ok((await commit({ top: true })) > 0 && screen().includes('Beside it'), 'added directly on the root')
assert.ok((await commit({ top: false })) > 0 && !screen().includes('Beside it'), 'removed directly from the root')
assert.ok((await commit({ painted: 'b' })) > 0, 'something drawn from refs asks for its own frame')

assert.ok((await commit({ side: 'left' })) > 0 && screen().includes('│'), 'a border on another side')

let detached!: BoxRenderable
assert.equal(
  await framesOf(() => {
    detached = new BoxRenderable(renderer, { id: 'detached', width: 20, height: 1 })
    detached.add(new TextRenderable(renderer, { id: 'detached-text', content: 'Built first' }))
    detached.backgroundColor = '#112233'
  }),
  0,
  'building something that is not on the screen',
)
assert.ok(
  (await framesOf(() => {
    renderer.root.add(detached)
  })) > 0 && screen().includes('Built first'),
  'putting it there',
)
assert.ok(
  (await framesOf(() => {
    renderer.root.remove(detached)
  })) > 0 && !screen().includes('Built first'),
  'taking it off',
)
assert.equal(
  await framesOf(() => {
    detached.destroyRecursively()
  }),
  0,
  'throwing it away afterwards',
)

act(() => {
  renderer.destroy()
})
console.log('Frame requests: only what changes the screen draws a frame')
process.exit(0)

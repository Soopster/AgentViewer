/** @jsxImportSource @opentui/react */
// Open windows that are not on screen: which are taken down when memory is short, and what is never lost (restingWindows.tsx).
import assert from 'node:assert/strict'
import { useState } from 'react'
import { act, testRender } from './testRender'
import { hasUnusedHiddenWindows, noteWindowUsed, restHiddenWindows, RestingWindow } from './restingWindows'
import { RetainedWindow } from './windowActivity'

const built: string[] = []
function Body({ name }: { name: string }) {
  useState(() => {
    built.push(name)
  })
  return <text>{`body of ${name}`}</text>
}
const names = ['skills', 'notes', 'editor']
let show: (name: string) => void = () => {}
function App() {
  const [shown, setShown] = useState('notes')
  show = setShown
  return (
    <box flexDirection="column">
      {names.map((name) => (
        <box key={name} visible={shown === name}>
          <RetainedWindow visible={shown === name}>
            <RestingWindow surface={name} visible={shown === name}>
              <Body name={name} />
            </RestingWindow>
          </RetainedWindow>
        </box>
      ))}
    </box>
  )
}
const { captureCharFrame, renderOnce, renderer } = await testRender(<App />, { width: 40, height: 6 })
const turn = async (work: () => void) => {
  await act(async () => work())
  await renderOnce()
}
await renderOnce()
assert.deepEqual(built, ['notes', 'editor'], 'a window nobody has seen was built, or an editor was not')

await turn(() => show('skills'))
assert.match(captureCharFrame(), /body of skills/, 'shown, it was a frame late')
await turn(() => show('editor'))
assert(hasUnusedHiddenWindows())
noteWindowUsed('notes')
await turn(restHiddenWindows)
assert(!hasUnusedHiddenWindows(), 'it would be asked again and again')

built.length = 0
await turn(() => show('notes'))
assert.deepEqual(built, [], 'a window somebody typed in lost what was there')
await turn(() => show('skills'))
assert.deepEqual(built, ['skills'], 'one nobody touched was not taken down')
await turn(restHiddenWindows)
assert.match(captureCharFrame(), /body of skills/, 'the window on screen was taken down')
await turn(() => show('editor'))
assert.deepEqual(built, ['skills'], 'an editor was taken down')
await act(async () => renderer.destroy())
console.log('resting windows: PASS')
process.exit(0)

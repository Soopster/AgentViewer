/** @jsxImportSource @opentui/react */
// A session's window that left the screen stays mounted but hidden, so going back shows its cards instead of building
// them. Hidden, it must have no way to act, and together they may hold only so much transcript.
import React, { useEffect, useState } from 'react'
import type { Renderable } from '@opentui/core'
import { act, testRender } from './testRender'
import { KeptWindows, KEEP_WINDOW_BYTES } from './KeptWindows'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}
const check = (condition: unknown, message: string) => {
  if (!condition) fail(message)
}

const running = new Set<string>()
const bytes = new Map<string, number>()
const busy = new Set<string>()
const closed = new Set<string>()
const held = new Set<string>()
const KEEP_MS = 500
type Shown = { keys: string[]; scope: string; zoomed?: string }
let show: (shown: Shown) => void = () => {}

function Transcript({ id }: { id: string }) {
  useEffect(() => {
    running.add(id)
    return () => {
      running.delete(id)
    }
  }, [id])
  return (
    <box id="transcript" flexDirection="column">
      <text>{`session ${id}`}</text>
      <input id={`field-${id}`} width={20} />
    </box>
  )
}
function Host() {
  const [{ keys, scope, zoomed }, setShown] = useState<Shown>({ keys: ['a'], scope: 'one' })
  show = setShown
  return (
    <box id="area" width={60} height={12}>
      <KeptWindows
        scope={scope}
        limit={3}
        keepMs={KEEP_MS}
        bytesOf={(key) => bytes.get(key) ?? 0}
        returnable={(key) => !closed.has(key)}
        windows={keys.map((key, index) => ({
          key,
          keep: !busy.has(key),
          hold: () => {
            held.add(key)
            return () => {
              held.delete(key)
            }
          },
          element: (
            <window-slot id={`slot-${key}`} position="absolute" top={index * 3} left={0} width={40} height={3} placed={!zoomed || zoomed === key}>
              <Transcript id={key} />
            </window-slot>
          ),
        }))}
      />
    </box>
  )
}

const setup = await testRender(<Host />, { width: 60, height: 12 })
const settle = async (ms = 20) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
const go = async (keys: string, scope = 'one', zoomed?: string) => {
  await act(async () => {
    show({ keys: [...keys], scope, zoomed })
  })
  await settle()
}
const slot = (id: string) => setup.renderer.root.findDescendantById(`slot-${id}`) as Renderable
const field = (id: string) => setup.renderer.root.findDescendantById(`field-${id}`) as Renderable | undefined
const shown = () => [...setup.captureCharFrame().matchAll(/session (\w)/g)].map((match) => match[1]).join('')
await settle()

const a = slot('a')
const fieldA = field('a')!
await act(async () => {
  fieldA.focus()
})
await go('b')
check(shown() === 'b' && !a.isDestroyed, 'the window just left was thrown away')
check([...running].join('') === 'b', `effects run in: ${[...running]}`)
check([...held].join('') === 'a', `transcripts held: ${[...held]}`)
check(!field('a'), 'a lookup by id found its way into a hidden window')
check(setup.renderer.currentFocusedRenderable !== fieldA, 'a hidden window kept the keyboard')
await go('a')
check(shown() === 'a' && slot('a') === a && field('a') === fieldA, 'going back built the window again')
check([...running].join('') === 'a', `after going back, effects run in: ${[...running]}`)
check([...held].join('') === 'b', `after going back, transcripts held: ${[...held]}`)

// Zoomed over is the layout's hiding, not a return to the shelf: it is still on screen as far as lookups go.
await go('ab', 'one', 'b')
check(shown() === 'b' && field('a') === fieldA, 'a window behind a zoomed one was lost')
await go('ab')
check(shown() === 'ab', 'unzoomed, a window did not come back')

// The oldest goes past the limit.
for (const key of 'bcde') await go(key)
check(a.isDestroyed, 'more windows were kept than the limit')
const c = slot('c')
check(!c.isDestroyed, 'a window inside the limit was dropped')

// A running transcript, or one over the whole limit, is built again.
busy.add('e')
await go('e')
const e = slot('e')
await go('f')
check(e.isDestroyed, 'a window whose turn was running was kept')
bytes.set('f', KEEP_WINDOW_BYTES + 1)
const f = slot('f')
await go('d')
check(f.isDestroyed, 'a transcript over the limit was held by its hidden window')
bytes.set('d', KEEP_WINDOW_BYTES - 10)
bytes.set('g', 20)
const d = slot('d')
await go('g')
const g = slot('g')
await go('h')
check(!g.isDestroyed && d.isDestroyed, 'hidden windows together held more than the limit')

// Only a tab is kept: not the sessions passed while browsing, nor one closed since.
const h0 = slot('h')
closed.add('i')
await go('i')
const i0 = slot('i')
await go('j')
check(!h0.isDestroyed && i0.isDestroyed, 'a session that is no tab was kept')
closed.add('h')
await go('j')
check(h0.isDestroyed, 'a closed tab was kept')
closed.clear()
await go('g')
await go('h')
const g1 = slot('g')

// Neither a change it is not told of nor a long absence leaves it there.
await go('h', 'two')
check(g1.isDestroyed, 'a hidden window outlived a change of size or theme')
const h = slot('h')
await go('i', 'two')
check(!h.isDestroyed, 'the last window was not kept')
await settle(KEEP_MS + 100)
check(h.isDestroyed, 'a hidden window was kept for good')
check(held.size === 0, `transcripts of windows no longer kept are still held: ${[...held]}`)
check(shown() === 'i', 'the window on screen went with it')
console.log('Kept windows smoke passed (kept, hidden from ids, effects and focus, dropped by count, size, scope and age)')
process.exit(0)

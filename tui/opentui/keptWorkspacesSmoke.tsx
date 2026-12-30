/** @jsxImportSource @opentui/react */
// The workspace just left stays mounted but hidden, so going back shows it instead of building it.
// Hidden, it must have no way to act: no effects, no keyboard focus, no answer to a lookup by id.
import React, { useContext, useEffect, useState } from 'react'
import type { Renderable } from '@opentui/core'
import { act, testRender } from './testRender'
import { KeptWorkspaces } from './KeptWorkspaces'
import { WorkspaceVisitContext, useWorkspaceContext, type WorkspaceContextValue } from './workspaceContext'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}
const check = (condition: unknown, message: string) => {
  if (!condition) fail(message)
}

const value = (id: string) => ({ runtime: { workspace: { id }, disposed: false, passing: () => false } }) as unknown as WorkspaceContextValue
const values = { a: value('a'), b: value('b'), c: value('c') }
type Id = keyof typeof values
const running = new Set<string>()
const visits = new Map<string, number>()

function Body() {
  const id = useWorkspaceContext()!.runtime.workspace.id
  const visit = useContext(WorkspaceVisitContext)
  useEffect(() => {
    running.add(id)
    return () => {
      running.delete(id)
    }
  }, [id])
  visits.set(id, visit)
  return (
    <box id="body" flexDirection="column">
      <text>{`workspace ${id}`}</text>
      <input id="field" focused={false} width={20} />
      <input id={`field-${id}`} width={20} />
    </box>
  )
}
const view = <Body />
let show: (id: Id) => void = () => {}
let again: () => void = () => {}
const KEEP_MS = 400
function Host() {
  const [id, setId] = useState<Id>('a')
  const [, setCount] = useState(0)
  show = setId
  again = () => setCount((count) => count + 1)
  return (
    <KeptWorkspaces id={id} value={values[id]} keepMs={KEEP_MS}>
      {view}
    </KeptWorkspaces>
  )
}

const setup = await testRender(<Host />, { width: 60, height: 12 })
const settle = async (ms = 30) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
const go = async (id: Id) => {
  await act(async () => {
    show(id)
  })
  await settle()
}
const find = (id: string) => setup.renderer.root.findDescendantById(id) as Renderable | undefined
const shown = () => /workspace (\w)/.exec(setup.captureCharFrame())?.[1]
await settle()

const first = find('body')!
const field = find('field')!
await act(async () => {
  field.focus()
})
await go('b')
check(shown() === 'b', 'the second workspace is not on screen')
check(!first.isDestroyed, 'the workspace just left was thrown away')
check(find('body') !== first && !find('field-a'), 'a lookup by id found the hidden workspace')
check([...running].join() === 'b', `effects run in: ${[...running]}`)
check(setup.renderer.currentFocusedRenderable !== field, 'the hidden workspace kept the keyboard')

// Something finishing in the hidden workspace hands its field the focus.
const second = find('field')!
await act(async () => {
  second.focus()
})
await act(async () => {
  field.focus()
})
check(setup.renderer.currentFocusedRenderable === second, 'the hidden workspace took the keyboard')

await go('a')
check(shown() === 'a' && find('body') === first, 'going back built the workspace again')
check([...running].join() === 'a', `after going back, effects run in: ${[...running]}`)
check(setup.renderer.currentFocusedRenderable === field, 'going back did not give the keyboard back')
check(visits.get('a') === 1, `the return was counted as visit ${visits.get('a')}`)

// Only one is kept.
const bodyOf = async (id: Id) => {
  await go(id)
  return find('body')!
}
const b = await bodyOf('b')
await go('c')
check(first.isDestroyed && !b.isDestroyed, 'more than the last workspace was kept')

// Left with something passing on screen, it is built again.
values.b.runtime.passing = () => true
check((await bodyOf('b')) !== b, 'a workspace left with a menu open came back as it was')
values.b.runtime.passing = () => false

// Closed while hidden.
const c = await bodyOf('c')
await go('a')
values.c.runtime.disposed = true
await act(async () => {
  again()
})
await settle()
check(c.isDestroyed, 'a closed workspace stayed mounted')

// A resize is not told to a hidden tree, so it goes; so does one not wanted for a while.
const a = await bodyOf('a')
await go('b')
await act(async () => {
  setup.resize(70, 14)
})
await settle()
check(a.isDestroyed, 'a hidden workspace outlived a resize')
const stale = find('body')!
await go('a')
check(!stale.isDestroyed, 'the last workspace was not kept after a resize')
await settle(KEEP_MS + 100)
check(stale.isDestroyed, 'a hidden workspace was kept for good')
check(shown() === 'a', 'the workspace on screen went with it')
console.log('Kept workspaces smoke passed (kept, hidden from ids, effects and focus, dropped when passing, closed, resized or stale)')
process.exit(0)

/** @jsxImportSource @opentui/react */
// What one component draws must not render the workspace root (tui/opentui/cell.ts).
//
// The screen is identical whether the root rendered or only the component did, so this counts root renders while the
// palette and the session search are typed into, and holds the two mistakes cells allow: reading one that nothing
// watches, and handing every open view a service only one of them asked for.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { testRender, act } from './testRender'
import { createCell, Drawn, useDerived, useDerivedCell, useSteadyDerivedCell, type ReadableCell } from './cell'
import { liveService, useOfferedServices } from './shell/liveServices'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-root-state-')))

// 1. Cells on their own.
{
  const count = createCell(1),
    other = createCell(10),
    renders = { owner: 0, asking: 0, plain: 0 }
  let sum!: ReadableCell<number>, steady!: ReadableCell<{ even: boolean }>
  const services = { counter: liveService(count), fixed: 'same' }
  const Asking = React.memo(() => {
    renders.asking++
    return <text content={`asking ${useOfferedServices(services, (id) => id === 'counter').counter}`} />
  })
  const Plain = React.memo(() => {
    renders.plain++
    return <text content={`plain ${useOfferedServices(services, (id) => id === 'fixed').fixed}`} />
  })
  function Owner() {
    renders.owner++
    sum = useDerivedCell([count, other], () => count.get() + other.get(), [])
    steady = useSteadyDerivedCell([count], () => ({ even: count.get() % 2 === 0 }), [])
    const big = useDerived([count], () => count.get() > 5)
    return (
      <box flexDirection="column">
        <Asking />
        <Plain />
        <text content={`big ${big}`} />
        <Drawn from={[sum]}>{() => <text content={`sum ${sum.get()}`} />}</Drawn>
      </box>
    )
  }
  const view = await testRender(<Owner />, { width: 40, height: 8 })
  await act(async () => {
    await view.flush()
  })
  const first = { ...renders },
    held = steady.get()
  await act(async () => {
    count.set(3)
  })
  await act(async () => {
    await view.flush()
  })
  assert.match(view.captureCharFrame(), /asking 3[^]*sum 13/, 'what is drawn from a cell did not follow it')
  assert.equal(renders.owner, first.owner, 'a cell rendered the component that owns it')
  assert.equal(renders.asking, first.asking + 1, 'the view that asked for a live service did not follow it')
  assert.equal(renders.plain, first.plain, 'a live service rendered a view that did not ask for it')
  assert.equal(steady.get(), held, 'a steady cell gave a new object for the same data')
  await act(async () => {
    count.set(8)
  })
  await act(async () => {
    await view.flush()
  })
  assert.match(view.captureCharFrame(), /big true/, 'a fact did not follow its cell')
  assert.equal(renders.owner, first.owner + 1, 'a fact renders its owner once, when it changes')

  // A step in a chain that comes out the same must not disturb the steps after it, watched or not read again since.
  const list = createCell(['a', 'b', 'c'])
  let kept: Array<ReadableCell<string[]>> = [],
    rows = 0,
    choose!: (value: string) => void
  const Rows = React.memo(({ cell }: { cell: ReadableCell<string[]> }) => (
    <Drawn from={[cell]}>
      {() => {
        rows++
        return <text content={cell.get().join('')} />
      }}
    </Drawn>
  ))
  function Chain() {
    const [without, setWithout] = React.useState('x')
    choose = setWithout
    const filtered = useDerivedCell([list], () => list.get().filter((entry) => entry !== without), [without])
    const upper = useDerivedCell([filtered], () => filtered.get().map((entry) => entry.toUpperCase()), [])
    kept.push(upper)
    return <Rows cell={upper} />
  }
  const chain = await testRender(<Chain />, { width: 20, height: 2 })
  await act(async () => {
    await chain.flush()
  })
  const drawnRows = rows
  for (const next of ['y', 'z', 'v', 'u', 'w']) {
    await act(async () => {
      choose(next)
    })
    await act(async () => {
      await chain.flush()
    })
  }
  assert.equal(new Set(kept).size, 1, 'an equal value at the head of a chain made a new cell at its end')
  assert.equal(rows, drawnRows, 'an equal value rendered what draws it')
  await act(async () => {
    list.set(['a', 'w', 'x'])
  })
  await act(async () => {
    await chain.flush()
  })
  assert.match(chain.captureCharFrame(), /^AX /, 'a kept cell went on working from the deps it began with')
  await act(async () => {
    list.set(['a', 'b', 'c'])
    choose('b')
  })
  await act(async () => {
    await chain.flush()
  })
  assert.match(chain.captureCharFrame(), /^AC /, 'a kept cell missed a change of its deps')
  await act(async () => {
    list.set(['a', 'b', 'd'])
  })
  await act(async () => {
    await chain.flush()
  })
  assert.match(chain.captureCharFrame(), /^AD /, 'a kept cell went on reading its first inputs')
  chain.renderer.destroy()

  // A cell read but not listed would leave the screen out of date, with nothing to say why.
  let refused = ''
  function Unlisted() {
    const cell = useDerivedCell([count], () => count.get() + other.get(), [])
    try {
      return <text content={String(useDerived([cell], cell.get))} />
    } catch (error) {
      refused = String(error)
      return null
    }
  }
  const unlisted = await testRender(<Unlisted />, { width: 20, height: 2 })
  await act(async () => {
    await unlisted.flush()
  })
  assert.match(refused, /does not list/, 'a cell read without being listed was let through')
  unlisted.renderer.destroy()
  view.renderer.destroy()
}

// 1b. A cell must not keep the render it was made in. The two below are replaced on alternate renders, so with either
// holding the scope it was made in, each render holds the one before and none is ever let go.
{
  const count = createCell(1),
    renders: WeakRef<object>[] = [],
    cells: ReadableCell<number>[] = []
  let step!: (n: number) => void
  function Alternating() {
    const [n, setN] = React.useState(0)
    step = setN
    const held = { n }
    renders.push(new WeakRef(held))
    const even = useDerivedCell([count], () => count.get() + held.n - (n % 2), [n - (n % 2)])
    const odd = useDerivedCell([count], () => count.get() + held.n + (n % 2), [n + (n % 2)])
    if (n === 0) cells.push(even)
    const both = () => even.get() + odd.get()
    return <text content={String(useDerived([even, odd], both))} />
  }
  const view = await testRender(<Alternating />, { width: 20, height: 2 })
  for (let n = 1; n <= 40; n++)
    await act(async () => {
      step(n)
    })
  assert.equal(cells[0]!.get(), 41, 'a replaced cell answers with the value of the one that took its place')
  await new Promise((resolve) => setTimeout(resolve, 50))
  ;(globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun.gc(true)
  const alive = renders.filter((ref) => ref.deref()).length
  assert(alive < 10, `${alive} of ${renders.length} renders are still held by the cells made in them`)
  act(() => view.renderer.destroy())
}

// 2. The app.
const specifier: string = 'bun:test'
const { mock } = (await import(specifier)) as { mock: { module(name: string, factory: () => unknown): void } }
const sessions = ['Alpha', 'Beta', 'Gamma'].map((summary, index) => ({
  provider: 'codex',
  sessionId: summary.toLowerCase(),
  cwd: process.cwd(),
  lastModified: Date.now() - index * 1000,
  summary,
}))
const detail = { info: sessions[0], rawMessages: [], threadedMessages: [], transcriptCards: [], contextUsage: null }
const metadata = { models: [], currentModel: null, contextUsage: null }
const client = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({ ...client, readTuiSessionsAsync: async () => sessions, readTuiSessionDetailAsync: async () => detail }))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => metadata }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiProvider: async () => 'codex',
  readTuiSessions: async () => sessions,
  readTuiSessionDetail: async () => detail,
  readTuiSessionMetadata: async () => metadata,
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({ agents: [], models: [] }),
}))
const { default: OpenTuiApp, readRootRenderCount } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 140, height: 40, kittyKeyboard: true })
const settle = async (ms = 200) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await setup.flush()
  })
}
const type = async (text: string) => {
  for (const letter of text) {
    act(() => {
      setup.mockInput.pressKey(letter)
    })
    await settle(40)
  }
}
const screen = () => setup.captureCharFrame()
await settle(2500)

const typing = async (what: string, text: string, shown: RegExp) => {
  await type(text[0]!)
  await settle()
  const before = readRootRenderCount()
  await type(text.slice(1))
  await settle()
  assert.match(screen(), shown, `${what} did not follow the keys:\n${screen()}`)
  assert.equal(readRootRenderCount() - before, 0, `typing in ${what} rendered the workspace root`)
}

act(() => {
  setup.mockInput.pressKey('/')
})
await settle(400)
await typing('the session search', 'gamma', /gamma/)
assert(!/Beta/.test(screen()), 'the search did not filter the list')
act(() => {
  setup.mockInput.pressEscape()
})
await settle(400)

act(() => {
  setup.mockInput.pressKey('?')
})
await settle(500)
await typing('the command palette', 'theme', /> ?theme|theme/)

console.log('root state smoke ok')
setup.renderer.destroy()
process.exit(0)

/** @jsxImportSource @opentui/react */
import React, { createRef, useState } from 'react'
import assert from 'node:assert/strict'
import type { ScrollBoxRenderable } from '@opentui/core'
import { testRender, act } from './testRender'
import { VirtualSidebarRows } from './app/VirtualSidebarRows'
import type { RevealRow } from './VirtualTranscriptRows'
import type { SidebarEntry } from './app/types'
import { sidebarEntrySessionKey } from './app/sessionList'

const entries: SidebarEntry[] = Array.from({ length: 2000 }, (_, index) => ({
  type: 'session',
  key: String(index),
  absoluteIndex: index,
  session: { sessionId: String(index), provider: 'codex', summary: 'Fixture', lastModified: 1 },
}))
const scroll = createRef<ScrollBoxRenderable>()
const reveal = createRef<RevealRow>()
let builds = 0
let select!: (index: number) => void
const build = (entry: SidebarEntry, selected: boolean) => {
  builds++
  return <text height={1}>{`${selected ? '*' : '-'}session-${entry.key}`}</text>
}
function Fixture() {
  const [index, setIndex] = useState(0)
  select = setIndex
  return (
    <scrollbox ref={scroll} height={20} width={60}>
      <VirtualSidebarRows
        entries={entries}
        selectedKey={sidebarEntrySessionKey(entries[index]!)}
        build={build}
        density="balanced"
        explorer={false}
        scroll={scroll}
        reveal={reveal}
      />
    </scrollbox>
  )
}
const setup = await testRender(<Fixture />, { width: 60, height: 20 })
const settle = async () => {
  for (let i = 0; i < 5; i++)
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 16))
    })
}
await settle()
assert.equal(scroll.current!.scrollHeight, entries.length)
// A workspace switch mounts the rail again: it pays for the rows in view and a few more, once each.
assert.ok(builds <= 40, `${builds} rows built for a 20-row rail`)
builds = 0
await act(async () => {
  select(1)
})
await settle()
assert.equal(builds, 2, 'moving within the viewport rebuilds only the two changed rows')
for (const index of [1999, 1100, 0]) {
  await act(async () => {
    select(index)
    reveal.current!(index, false)
  })
  await settle()
  assert.ok(setup.captureCharFrame().includes(`*session-${index}`), setup.captureCharFrame())
}
await act(async () => {
  scroll.current!.scrollTo(800)
})
await settle()
assert.ok(setup.captureCharFrame().includes('-session-800'))
assert.equal(scroll.current!.scrollHeight, entries.length)
setup.renderer.destroy()
console.log('Virtual sidebar passed bounded mounts, selection, distant jumps and manual scrolling')
process.exit(0)

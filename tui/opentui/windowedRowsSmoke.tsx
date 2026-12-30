/** @jsxImportSource @opentui/react */
// A long list mounts a viewport of rows and a margin, keeps its full extent, draws the right rows straight after any scroll,
// and brings a selected row into view even when that row was not mounted.
import assert from 'node:assert/strict'
import React, { useRef, useState } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { act, testRender } from './testRender'
import { WindowedRows } from './WindowedRows'

const height = 20,
  rows = Array.from({ length: 2_000 }, (_, index) => index),
  heightOf = (row: number) => (row % 5 === 0 ? 3 : 1)
let scroll!: React.RefObject<ScrollBoxRenderable | null>, select!: (row: number) => void
function View() {
  const [selected, setSelected] = useState(0)
  scroll = useRef<ScrollBoxRenderable | null>(null)
  select = setSelected
  return (
    <scrollbox ref={scroll} height={height}>
      <WindowedRows rows={rows} rowHeight={heightOf} height={height} scrollRef={scroll} reveal={selected}>
        {(row) => (
          <box key={row} height={heightOf(row)} flexShrink={0}>
            <text wrapMode="none">{`row ${row};`}</text>
          </box>
        )}
      </WindowedRows>
    </scrollbox>
  )
}
const view = await testRender(<View />, { width: 40, height })
const settle = () =>
  act(async () => {
    await view.renderOnce()
    await new Promise((resolve) => setTimeout(resolve, 30))
    await view.renderOnce()
  })
const drawn = () => [...view.captureCharFrame().matchAll(/row (\d+);/g)].map((match) => Number(match[1]))
await settle()
const total = rows.reduce((sum, row) => sum + heightOf(row), 0)
assert.equal(scroll.current!.scrollHeight, total, 'the full extent is kept')
const tops: number[] = []
let at = 0
for (const row of rows) {
  tops.push(at)
  at += heightOf(row)
}
for (const top of [0, 1, 9, 30, 31, 500, 1_700, total - height, 400, 0]) {
  await act(async () => {
    scroll.current!.scrollTo(top)
  })
  await view.renderOnce()
  assert.deepEqual(
    drawn(),
    rows.filter((row) => tops[row]! >= top && tops[row]! < top + height),
    `the rows at line ${top}`,
  )
  assert.ok(scroll.current!.getChildren().length <= height * 2 + 6, `${scroll.current!.getChildren().length} rows are mounted`)
}
for (const row of [1_500, 3, 1_999, 1_990]) {
  await act(async () => {
    select(row)
  })
  await settle()
  assert.ok(drawn().includes(row), `row ${row} was brought into view`)
}
console.log('windowed rows smoke passed')
process.exit(0)

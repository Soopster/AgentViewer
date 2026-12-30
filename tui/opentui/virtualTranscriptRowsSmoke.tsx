/** @jsxImportSource @opentui/react */
import React, { createRef, useEffect, useState } from 'react'
import assert from 'node:assert/strict'
import type { ScrollBoxRenderable } from '@opentui/core'
import { testRender, act } from './testRender'
import { TranscriptViewportContext, TranscriptBlockRestoreContext, type TranscriptBlockRestore, VirtualTranscriptRows } from './VirtualTranscriptRows'
import { transcriptViewportPosition } from './transcriptWindowState'
const rows = Array.from({ length: 10_000 }, (_, index) => index)
const scroll = createRef<ScrollBoxRenderable>()
let rendered = 0
const restoring = createRef<TranscriptBlockRestore>()
let remount!: (generation: number) => void
function Body() {
  const [generation, setGeneration] = useState(0)
  remount = setGeneration
  return (
    <scrollbox ref={scroll} height={20} width={60}>
      <TranscriptViewportContext value={scroll}>
        <TranscriptBlockRestoreContext value={restoring}>
          <box id="card:test" flexDirection="column">
            <VirtualTranscriptRows
              key={generation}
              rows={rows}
              documentKey="test"
              rowKey={(row) => String(row)}
              estimateHeight={(row) => (generation && row === 100 ? 40 : 1)}
              geometryKey={`fixed:${generation}`}
              renderRow={(row) => {
                rendered++
                return <text height={generation && row === 100 ? 40 : 1} wrapMode="none">{`row-${String(row).padStart(5, '0')}`}</text>
              }}
            />
          </box>
        </TranscriptBlockRestoreContext>
      </TranscriptViewportContext>
    </scrollbox>
  )
}
const setup = await testRender(<Body />, { width: 60, height: 20 })
const settle = async () => {
  for (let i = 0; i < 8; i++)
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 16))
    })
}
await settle()
assert.equal(scroll.current!.scrollHeight, rows.length, 'spacers preserve full extent')
assert.ok(setup.captureCharFrame().includes('row-00000'))
rendered = 0
await act(async () => {
  scroll.current!.scrollTo(5000)
})
await settle()
assert.ok(setup.captureCharFrame().includes('row-05000'), setup.captureCharFrame())
assert.ok(rendered < 250, `scroll mounted ${rendered} rows for a 20-row viewport`)
await act(async () => {
  scroll.current!.scrollTo(9980)
})
await settle()
assert.ok(setup.captureCharFrame().includes('row-09999'), setup.captureCharFrame())
assert.equal(scroll.current!.scrollHeight, rows.length)
await act(async () => {
  scroll.current!.scrollTo(5000)
})
await settle()
const saved = transcriptViewportPosition(scroll.current!)
assert.ok(saved.blockAnchorKey, 'capture the source row inside the large card')
restoring.current = { id: saved.blockAnchorKey, offset: saved.blockAnchorOffset ?? 0 }
await act(async () => {
  scroll.current!.scrollTo(0)
  remount(1)
})
await settle()
assert.ok(setup.captureCharFrame().includes('row-05000'), 'source anchor survives remount and earlier rows changing height')
assert.equal(scroll.current!.scrollTop, 5039)
restoring.current = null
setup.renderer.destroy()

// At the end of a transcript the edge of the mounted rows follows the height of what is mounted. A row that is
// taller while it loads must not push itself out, or it is loaded again for as long as it is there.
let mounts = 0
function LoadingRow({ row }: { row: number }) {
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    mounts++
    const timer = setTimeout(() => setLoaded(true), 20)
    return () => clearTimeout(timer)
  }, [])
  return <text height={loaded ? 3 : 9} wrapMode="none">{`row-${row}`}</text>
}
const tail = await testRender(
  <scrollbox ref={scroll} height={20} width={60} stickyScroll stickyStart="bottom">
    <TranscriptViewportContext value={scroll}>
      <VirtualTranscriptRows
        rows={rows.slice(0, 40)}
        threshold={0}
        documentKey="tail"
        rowKey={(row) => String(row)}
        estimateHeight={() => 3}
        geometryKey="tail"
        renderRow={(row) => <LoadingRow row={row} />}
      />
    </TranscriptViewportContext>
  </scrollbox>,
  { width: 60, height: 20 },
)
const wait = async (ms: number) => {
  for (const until = Date.now() + ms; Date.now() < until;)
    await act(async () => {
      await tail.renderOnce()
      await new Promise((resolve) => setTimeout(resolve, 8))
    })
}
await wait(1000)
assert.ok(tail.captureCharFrame().includes('row-39'), tail.captureCharFrame())
mounts = 0
await wait(500)
assert.equal(mounts, 0, `${mounts} rows were loaded again while nothing moved`)
assert.equal(scroll.current!.scrollTop, scroll.current!.scrollHeight - 20, 'the view is at the end')
console.log('Virtual transcript rows passed: 10k-row extent, middle/tail scrolling, bounded mounts and source-anchor restoration')
process.exit(0)

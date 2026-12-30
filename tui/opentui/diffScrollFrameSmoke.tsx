/** @jsxImportSource @opentui/react */
// A diff mounts little more than its viewport, so the frame after a scroll of any size must already hold the rows it moved to.
import assert from 'node:assert/strict'
import React, { useRef } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { DARK_THEME } from '../theme'
import { StackDiffView, useStackDiffModel } from './diff/stackDiff'
import { act, testRender } from './testRender'

const count = 3000,
  height = 40
const patch = `diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1,0 +1,${count} @@\n${Array.from({ length: count }, (_, index) => `+LINE${index}\n`).join('')}`
let scroll!: React.RefObject<ScrollBoxRenderable | null>
function View() {
  scroll = useRef<ScrollBoxRenderable | null>(null)
  const model = useStackDiffModel({ diffText: patch, documentKey: 'scroll', cwd: process.cwd(), width: 100, expandable: false })
  return <StackDiffView model={model} theme={DARK_THEME} height={height} scrollRef={scroll} highlight={false} />
}
const view = await testRender(<View />, { width: 100, height })
await act(async () => {
  await view.renderOnce()
  await new Promise((resolve) => setTimeout(resolve, 60))
  await view.renderOnce()
})
for (const step of [1, 3, 10, height, 200, 1000, -height, -700])
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      scroll.current!.scrollBy(step)
    })
    await view.renderOnce()
    const drawn = view
      .captureCharFrame()
      .split('\n')
      .filter((line) => line.includes('LINE')).length
    assert.ok(drawn >= height - 2, `${drawn} of ${height} rows were drawn in the frame after a scroll of ${step}`)
  }
const mounted = scroll.current!.getChildren().length
assert.ok(mounted < height * 2, `${mounted} rows are mounted for a viewport of ${height}`)
console.log('diff scroll frame smoke passed')
process.exit(0)

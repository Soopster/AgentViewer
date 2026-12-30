/** @jsxImportSource @opentui/react */
// Comprehension debt from a TUI diff: StackDiffView (the toolkit view the
// Engineering inspector draws, and whose rule the Git review shares) reports
// the added lines wholly on screen once they hold still for the dwell, by the
// diff's own repo-relative path, and nothing it never showed.
import React, { useRef } from 'react'
import assert from 'node:assert/strict'
import type { ScrollBoxRenderable } from '@opentui/core'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { StackDiffView, useStackDiffModel } from './diff'
import { CODE_SEEN_DWELL_MS, setCodeSeenSink } from '../../lib/comprehension/sink'

const added = Array.from({ length: 30 }, (_, index) => `export const value${index} = compute(${index})`)
const patch = [
  'diff --git a/src/values.ts b/src/values.ts',
  '--- a/src/values.ts',
  '+++ b/src/values.ts',
  `@@ -0,0 +1,${added.length} @@`,
  ...added.map((line) => `+${line}`),
  '',
].join('\n')

const notes: Array<{ file: string; lines: string[]; repoCwd?: string }> = []
const release = setCodeSeenSink((file, lines, repoCwd) => {
  notes.push({ file, lines, repoCwd })
})
let scroll: ScrollBoxRenderable | null = null

function Harness() {
  const ref = useRef<ScrollBoxRenderable | null>(null)
  scroll = null
  const model = useStackDiffModel({ diffText: patch, documentKey: 'seen-smoke', cwd: '/repo/sub', width: 100, wrap: false, expandable: false })
  return (
    <box
      ref={() => {
        scroll = ref.current
      }}
    >
      <StackDiffView model={model} theme={DARK_THEME} height={8} scrollRef={ref} highlight={false} />
    </box>
  )
}

const view = await testRender(<Harness />, { width: 100, height: 12 })
const settle = async (ms: number) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await view.flush()
  })
}
const seen = () => notes.flatMap((note) => note.lines)
try {
  await settle(CODE_SEEN_DWELL_MS + 400)
  assert(notes.length > 0, 'nothing was recorded after the dwell')
  assert(
    notes.every((note) => note.file === 'src/values.ts' && note.repoCwd === '/repo/sub'),
    `wrong path form: ${JSON.stringify(notes)}`,
  )
  const first = seen()
  // Eight rows on screen: the file and hunk headers take two, so at most the first six-ish additions — never the tail.
  assert(first.includes(added[0]!), `the first visible addition was not recorded: ${JSON.stringify(first)}`)
  assert(first.length <= 8 && !first.includes(added[12]!), `rows off screen were recorded: ${JSON.stringify(first)}`)

  // Scrolling to the end shows the tail; it is recorded only after it holds still.
  notes.length = 0
  await act(async () => {
    scroll?.scrollTo(10_000)
  })
  await settle(200)
  assert.equal(notes.length, 0, 'recorded before the dwell')
  await settle(CODE_SEEN_DWELL_MS + 400)
  const tail = seen()
  assert(tail.includes(added[added.length - 1]!), `the tail was not recorded after scrolling: ${JSON.stringify(tail)}`)
  assert(!tail.includes(added[0]!), `lines scrolled away were recorded again: ${JSON.stringify(tail)}`)
  console.log('Diff seen view: on-screen additions recorded after the dwell, by repo-relative path; off-screen rows never.')
} finally {
  release()
  view.renderer.destroy()
}
process.exit(0)

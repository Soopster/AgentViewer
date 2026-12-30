/** @jsxImportSource @opentui/react */
// A reply that is still arriving is drawn by the saved reply's view. Pins what a settled frame does
// not show: nothing already drawn blanks while the text grows, code stays where it was written, the
// finished text looks as a saved one does, and neither memory nor restyling grows with its blocks.
import assert from 'node:assert/strict'
// @ts-expect-error -- Bun-only module
import { heapStats } from 'bun:jsc'
import React, { useState } from 'react'
import { MarkdownRenderable, RGBA } from '@opentui/core'
import { act, testRenderWithSyntaxStyle } from './testRender'
import { SelectableMarkdown } from './SelectableMarkdown'
import { createLiveCardFormatter } from './app/liveCards'
import type { ThreadedMessage } from '../../lib/threading'
import { extractCodeBlocksFromBlocks } from '../format/code'
import { DARK_THEME } from '../theme'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const reply =
  'First words with **bold** and `code`.\n\n```ts\nconst one = 1\nconst two = 2\n```\n\n- a list item\n- another\n\n| a | b |\n|---|---|\n| c | d |\n\nLast words.\n'

let grow: (text: string) => void = () => {}
let finish: () => void = () => {}
function mount(initial: string, streaming: boolean, height: number) {
  return testRenderWithSyntaxStyle(
    { default: { fg: RGBA.fromHex(DARK_THEME.text) } },
    (style) => {
      function Reply() {
        const [content, setContent] = useState(initial)
        const [live, setLive] = useState(streaming)
        if (streaming) {
          grow = setContent
          finish = () => setLive(false)
        }
        return (
          <SelectableMarkdown
            content={content}
            streaming={live}
            syntaxStyle={style}
            fg={DARK_THEME.text}
            width={60}
            selectionColors={{ selectionBg: DARK_THEME.cyan, selectionFg: DARK_THEME.bg }}
            borderColor={DARK_THEME.border}
          />
        )
      }
      return <Reply />
    },
    { width: 60, height },
  )
}

// Every step of the reply, three characters at a time.
const live = await mount('', true, 24)
const rows = () =>
  live
    .captureCharFrame()
    .split('\n')
    .map((row) => row.trimEnd())
await act(async () => {
  grow('some **bold')
})
assert.equal(rows()[0], 'some bold', 'a span still being written is drawn as if it had closed')
let drawn: string[] = []
for (let end = 3; end < reply.length + 3; end += 3) {
  await act(async () => {
    grow(reply.slice(0, end))
  })
  const now = rows()
  // The line being written may change its look; every one above it stands.
  const last = drawn.findLastIndex((row) => row !== '')
  for (let row = 0; row < last - 3; row++)
    assert.equal(now[row], drawn[row], `row ${row} changed as text arrived after it, at ${JSON.stringify(reply.slice(end - 12, end))}`)
  assert.ok(now.findLastIndex((row) => row !== '') >= last - 3, `drawn text went away at ${JSON.stringify(reply.slice(end - 12, end))}`)
  drawn = now
}
await act(async () => {
  finish()
  await wait(50)
})
const at = (text: string) => {
  const row = rows().findIndex((line) => line.includes(text))
  assert.ok(row >= 0, `${text} is drawn:\n${rows().join('\n')}`)
  return row
}
assert.ok(at('First words') < at('const one') && at('const two') < at('a list item') && at('a list item') < at('Last words'), 'code stays where it was written')
const saved = await mount(reply, false, 24)
await act(async () => {
  await wait(50)
})
assert.equal(live.captureCharFrame(), saved.captureCharFrame(), 'the finished reply looks as a saved one')

// A long reply: a finished block must not keep the reply as it was when it finished, nor be restyled by later text.
let restyles = 0
const setter = Object.getOwnPropertyDescriptor(MarkdownRenderable.prototype, 'tableOptions')!
Object.defineProperty(MarkdownRenderable.prototype, 'tableOptions', {
  ...setter,
  set(value) {
    restyles += 1
    setter.set!.call(this, value)
  },
})
const heap = () => {
  ;(globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun.gc(true)
  return heapStats().heapSize / 1e6
}
const format = createLiveCardFormatter()
const part = (index: number) =>
  `${'Some words that make this a long reply. '.repeat(8)}\n\n\`\`\`ts\nconst value${index} = compute(input, ${index})\n\`\`\`\n\n`
await act(async () => {
  grow('x')
  await wait(50)
})
restyles = 0
const before = heap()
let long = ''
for (let index = 0; index < 400; index++) {
  long += part(index)
  const card = format({ uuid: 'live', role: 'assistant', provider: 'claude', blocks: [{ type: 'text', text: long }] } as unknown as ThreadedMessage, 'balanced')
  assert.ok(card.streaming && card.markdownContent, 'a growing reply is drawn by the Markdown view')
  await act(async () => {
    grow(card.markdownContent!)
  })
}
await act(async () => {
  await wait(200)
})
assert.equal(restyles, 0, 'text that grew restyled nothing')
const kept = heap() - before
assert.ok(kept < 25, `400 code blocks in ${Math.round(long.length / 1000)}KB keep ${kept.toFixed(1)}MB`)

// Fences leave the text in one pass, each where it stood, whatever its text says.
const { processedLines, codeBlocks } = extractCodeBlocksFromBlocks(
  [{ type: 'text', text: 'a\n\n```sh\necho $& $1\n```\n\nb $& c\n\n```ts\nx\n```\n\nd' }] as never,
  (() => []) as never,
)
assert.deepEqual(
  processedLines.map((line) => line.text),
  ['a', '[code: sh]', 'b $& c', '[code: ts]', 'd'],
)
assert.deepEqual(
  codeBlocks.map((block) => block.content),
  ['echo $& $1', 'x'],
)

console.log(`liveMarkdownSmoke: PASS (${kept.toFixed(1)}MB kept)`)
process.exit(0)

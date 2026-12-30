/** @jsxImportSource @opentui/react */
// The `codeBlocks` and `tableLayout` view settings, on short replies, on the large-document path and while a reply streams.
import React, { useMemo } from 'react'
import assert from 'node:assert/strict'
import { useRenderer } from '@opentui/react'
import { buildSyntaxStyle } from './App'
import { buildMarkdownBlocks } from './markdownBlocks'
import { MarkdownBlockBody, NativeSelectableMarkdown } from './SelectableMarkdown'
import { setMarkdownPanels } from './markdownGlyphs'
import { DARK_THEME } from '../theme'
import type { ViewSpec } from '../viewSpec'
import { testRender, act } from './testRender'

const CODE = '```ts\nconst answer = 42\n```'
const NARROW = '| File | Lines |\n| --- | --- |\n| a.ts | 12 |'
const WIDE =
  '| Provider | What it reads | How it resumes | Where it keeps history |\n| --- | --- | --- | --- |\n' +
  '| Claude | sessions through its SDK | `resume` with the folder | in its own store |\n| Codex | threads from the app server | a cached thread | |'
const WIDTH = 60

async function draw(content: string, code: ViewSpec['codeBlocks'], tables: ViewSpec['tableLayout'], structured = false, steps = [content], until = '') {
  setMarkdownPanels(code, tables, DARK_THEME)
  let show: (value: string) => void = () => {}
  function Body() {
    const renderer = useRenderer()
    const [text, setText] = React.useState(steps[0]!)
    show = setText
    const syntaxStyle = useMemo(() => buildSyntaxStyle(DARK_THEME, renderer.nativeScene), [renderer])
    const props = {
      content: text,
      syntaxStyle,
      fg: DARK_THEME.text,
      width: WIDTH,
      borderColor: DARK_THEME.border,
      streaming: steps.length > 1,
      selectionColors: { selectionBg: DARK_THEME.surface3, selectionFg: DARK_THEME.text },
    }
    return (
      <box width={WIDTH} flexDirection="column">
        {structured ? (
          buildMarkdownBlocks(content, 4096, 0).map((block) => <MarkdownBlockBody key={block.key} {...props} block={block} />)
        ) : (
          <NativeSelectableMarkdown {...props} />
        )}
      </box>
    )
  }
  const setup = await testRender(<Body />, { width: WIDTH, height: 24 })
  try {
    for (const step of steps) {
      act(() => show(step))
      // Code is drawn once a worker has coloured it, which takes longer on a busy machine.
      const waits = () => step === steps.at(-1) && !setup.captureCharFrame().includes(until)
      for (let turn = 0; turn < 6 || (turn < 300 && waits()); turn++)
        await act(async () => {
          await new Promise((done) => setTimeout(done, 15))
          await setup.flush()
        })
    }
    const lines = setup
      .captureCharFrame()
      .split('\n')
      .map((line) => line.trimEnd())
    if (process.env.PANELS_SHOW) console.log(lines.join('\n').trimEnd(), '\n---')
    return lines
  } finally {
    act(() => setup.renderer.destroy())
  }
}

for (const structured of [false, true]) {
  const path = structured ? 'large document' : 'short reply'
  assert.ok(!(await draw(CODE, 'plain', 'grid', structured)).some((line) => line.trim() === 'ts'), `${path}: plain code has no header`)
  const card = await draw(CODE, 'card', 'grid', structured, [CODE], 'answer = 42')
  assert.deepEqual(card.slice(0, 2), [' ts', ' const answer = 42'], `${path}: code under its language`)
  assert.ok(
    (await draw(NARROW, 'plain', 'auto', structured)).some((line) => /│/.test(line)),
    `${path}: a table that fits stays a grid`,
  )
  assert.ok(
    (await draw(WIDE, 'plain', 'grid', structured)).some((line) => /│/.test(line)),
    `${path}: grid never stacks`,
  )
  const records = await draw(WIDE, 'plain', 'auto', structured)
  assert.ok(!records.some((line) => /│/.test(line)), `${path}: a wide table has no grid`)
  assert.match(records[0]!, /^ Provider +Claude$/, `${path}: each value sits beside its column's name`)
  assert.equal(records.filter((line) => line.startsWith(' Where it keeps')).length, 1, `${path}: an empty cell takes no line`)
  assert.match((await draw(NARROW, 'plain', 'records', structured))[0]!, /^ File +a\.ts$/, `${path}: records stacks every table`)
}

const streamed = await draw(CODE, 'card', 'auto', false, ['```ts\ncon', '```ts\nconst answer', `${CODE}\n\nDone.`], 'answer = 42')
assert.deepEqual(streamed.filter(Boolean), [' ts', ' const answer = 42', 'Done.'], 'a streamed block grows inside one panel')
console.log('Markdown panels passed: code cards, records and grids on both paths, and while streaming')
process.exit(0)

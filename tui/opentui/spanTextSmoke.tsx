/** @jsxImportSource @opentui/react */
// SpanText draws what <text> draws, cell for cell, without mounting its spans.
import assert from 'node:assert/strict'
import React, { useState } from 'react'
import { TextAttributes, TextRenderable, type Renderable } from '@opentui/core'
import { act, testRender } from './testRender'
import { SpanText, sameChunks, spanChunks } from './SpanText'

const Inner = () => <span fg="#00ff00">component</span>
const samples: Array<{ name: string; props?: Record<string, unknown>; children: React.ReactNode; mounted?: boolean }> = [
  { name: 'plain', children: 'plain text' },
  { name: 'nothing', children: [null, false, undefined, ''] },
  { name: 'numbers', children: ['n ', 42, ' ', 0] },
  {
    name: 'colours',
    props: { fg: '#ff0000' },
    children: [
      'own ',
      <span key="a" fg="#00ff00">
        green
      </span>,
      <span key="b" bg="#0000ff">
        {' '}
        on blue{' '}
      </span>,
    ],
  },
  {
    name: 'nested',
    props: { fg: '#ff0000', bg: '#101010' },
    children: (
      <span fg="#00ff00">
        out{' '}
        <span attributes={TextAttributes.BOLD}>
          bold <span bg="#333333">deep</span>
        </span>{' '}
        out
      </span>
    ),
  },
  {
    name: 'a background within',
    children: (
      <span bg="#0000ff">
        out <span fg="#00ff00">in</span>
      </span>
    ),
  },
  {
    name: 'attributes add up',
    props: { attributes: TextAttributes.DIM },
    children: [
      <b key="a">b</b>,
      <strong key="b">s</strong>,
      <i key="c">i</i>,
      <em key="d">e</em>,
      <u key="e">u</u>,
      <b key="f">
        <u>bu</u>
      </b>,
    ],
  },
  {
    name: 'lines',
    props: { wrapMode: 'none' },
    children: [
      'one',
      '\n',
      <span key="a" fg="#00ff00">
        two
      </span>,
      <React.Fragment key="b">
        <br />
      </React.Fragment>,
      'three',
    ],
  },
  {
    name: 'wrapping',
    props: { wrapMode: 'word' },
    children: [
      'a long run of words that wraps, ',
      <span key="a" fg="#00ff00">
        and changes colour, part way
      </span>,
      ' through a line',
    ],
  },
  {
    name: 'links',
    children: [
      'see ',
      <a key="a" href="https://example.com/a" fg="#00ffff">
        one
      </a>,
      <a key="b" href="https://example.com/b" fg="#00ffff">
        two
      </a>,
    ],
  },
  {
    name: 'wide',
    children: [
      <span key="a" fg="#00ff00">
        日本
      </span>,
      '🙂',
      <span key="b" fg="#ff0000">
        é
      </span>,
    ],
  },
  {
    name: 'fragments',
    children: (
      <>
        <React.Fragment>
          {'a'}
          <span fg="#00ff00">b</span>
        </React.Fragment>
        {[
          'c',
          <span key="d" fg="#0000ff">
            d
          </span>,
        ]}
      </>
    ),
  },
  { name: 'empty colour', props: { fg: '#ff0000' }, children: <span fg={undefined}>inherits</span> },
  { name: 'a component', mounted: true, children: ['with a ', <Inner key="a" />] },
]

type Setup = Awaited<ReturnType<typeof testRender>>
const cells = (setup: Setup) =>
  setup.renderer.currentRenderBuffer.withBuffers(({ char, fg, bg, attributes }) => ({
    char: [...char],
    fg: [...fg],
    bg: [...bg],
    attributes: [...attributes].map((value) => value & 0xff),
  }))
const links = (setup: Setup) => Array.from({ length: 6 * 34 }, (_, at) => setup.renderer.getLinkAt(at % 34, Math.floor(at / 34)) ?? '')
const nodes = (root: Renderable): number =>
  root.getChildren().reduce((sum, child) => sum + nodes(child as Renderable), 0) + (root instanceof TextRenderable ? root.getTextChildren().length : 0)

for (const { name, props = {}, children, mounted } of samples) {
  const native = await testRender(
    <box width={34} height={6} backgroundColor="#050505">
      <text {...props}>{children}</text>
    </box>,
    { width: 34, height: 6 },
  )
  await act(async () => {})
  const expected = { cells: cells(native), links: links(native), text: native.captureCharFrame() }
  await act(async () => {
    native.renderer.destroy()
  })
  const ours = await testRender(
    <box width={34} height={6} backgroundColor="#050505">
      <SpanText {...props}>{children}</SpanText>
    </box>,
    { width: 34, height: 6 },
  )
  await act(async () => {})
  assert.equal(ours.captureCharFrame(), expected.text, name)
  assert.deepEqual(cells(ours), expected.cells, `${name}: colours and attributes`)
  assert.deepEqual(links(ours), expected.links, `${name}: links`)
  assert.equal(nodes(ours.renderer.root) > 0, Boolean(mounted), `${name}: ${mounted ? 'falls back to' : 'mounts no'} text nodes`)
  if (name === 'links')
    assert(
      expected.links.some((url) => String(url).includes('example.com/b')),
      'the fixture really has links',
    )
  await act(async () => {
    ours.renderer.destroy()
  })
}

// What cannot be read off the elements is left to <text>.
assert.equal(spanChunks(<span ref={() => {}}>x</span>, {}), null, 'a ref needs a node')
assert.equal(spanChunks(<box />, {}), null)
assert(sameChunks(spanChunks(<span fg="#ff0000">x</span>, {})!, spanChunks(<span fg="#ff0000">x</span>, {})!))
for (const other of [
  <span fg="#ff0001">x</span>,
  <span fg="#ff0000">y</span>,
  <span fg="#ff0000" bg="#000000">
    x
  </span>,
  <b>
    <span fg="#ff0000">x</span>
  </b>,
  <a href="u" fg="#ff0000">
    x
  </a>,
]) {
  assert(!sameChunks(spanChunks(<span fg="#ff0000">x</span>, {})!, spanChunks(other, {})!), 'another run is a change')
}

// Rendered again with the same runs it sets nothing; a change, the text's own colour and a switch to a component all show.
let set: (next: { n: number; word: string; fg: string; component?: boolean }) => void = () => {}
function Case() {
  const [state, update] = useState<Parameters<typeof set>[0]>({ n: 0, word: 'one', fg: '#ff0000' })
  set = update
  return (
    <SpanText id="subject" fg={state.fg}>
      {'say '}
      <span fg="#00ff00">{state.word}</span>
      {state.component ? <Inner /> : null}
    </SpanText>
  )
}
const setup = await testRender(<Case />, { width: 34, height: 2 })
const subject = () => setup.renderer.root.findDescendantById('subject') as TextRenderable
const content = subject().content
const node = subject()
await act(async () => {
  set({ n: 1, word: 'one', fg: '#ff0000' })
})
assert.equal(subject().content, content, 'the same runs are not set again')
await act(async () => {
  set({ n: 1, word: 'two', fg: '#ff0000' })
})
assert(setup.captureCharFrame().includes('say two'))
assert.equal(subject(), node, 'and the text stays the same node')
await act(async () => {
  set({ n: 1, word: 'two', fg: '#0000ff' })
})
assert.equal(cells(setup).fg[2], 255, "the text's own colour reaches runs without one")
await act(async () => {
  set({ n: 1, word: 'two', fg: '#0000ff', component: true })
})
assert(setup.captureCharFrame().includes('say twocomponent'))
await act(async () => {
  set({ n: 1, word: 'three', fg: '#0000ff' })
})
assert(setup.captureCharFrame().includes('say three') && !setup.captureCharFrame().includes('component'))

console.log('spanTextSmoke: ok')
process.exit(0)

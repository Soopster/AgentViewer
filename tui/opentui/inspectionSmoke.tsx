/** @jsxImportSource @opentui/react */
import React from 'react'
import assert from 'node:assert/strict'
import { DARK_THEME } from '../theme'
import { act, testRender } from './testRender'
import type { ImageRenderable } from '@opentui/core'
import { InspectionHost, InspectAction, inspectable } from './inspection'
import { parseCsv } from './MarkdownInspector'
import { imageCrop } from './ImageInspector'

assert.equal(inspectable({ markdownContent: '```json\n{}\n```' }), true)
assert.equal(
  inspectable({
    streaming: true,
    get markdownContent(): string {
      throw new Error('read live source')
    },
  }),
  false,
)
assert.equal(
  inspectable({
    category: 'tool',
    get markdownContent(): string {
      throw new Error('read tool source')
    },
  }),
  false,
)
assert.deepEqual(parseCsv('a,"b,c"\r\n"x""y","two\nlines"'), [
  ['a', 'b,c'],
  ['x"y', 'two\nlines'],
])
assert.deepEqual(imageCrop(101, 81, 2, 1, 0), { left: 51, top: 0, width: 50, height: 40 })
const markdownContent = [
  '~~~json',
  '{"nested":{"value":4}}',
  '~~~',
  '- [ ] ship',
  '~~~csv',
  'name,city',
  'Pat,Rome',
  '~~~',
  '~~~diff',
  '--- a/x',
  '+++ b/x',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  '~~~',
  '~~~bash',
  'echo hello',
  '~~~',
  '~~~mermaid',
  'graph LR',
  'A --> B',
  '~~~',
  '~~~diff',
  '-before',
  '+after',
  '~~~',
  '~~~json',
  '{oops',
  '~~~',
].join('\n')
const source = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg=='
const setup = await testRender(
  <InspectionHost>
    <box flexDirection="column">
      <InspectAction card={{ markdownContent }} theme={DARK_THEME} />
      <InspectAction card={{ markdownContent, images: [source, source] }} theme={DARK_THEME} />
    </box>
  </InspectionHost>,
  { width: 90, height: 20 },
)
async function frame(pattern: RegExp) {
  for (let i = 0; i < 40; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    await setup.renderOnce()
    if (pattern.test(setup.captureCharFrame())) return
  }
  assert.match(setup.captureCharFrame(), pattern)
}
async function key(name: string) {
  await act(async () => {
    setup.mockInput.pressKey(name)
  })
}
let leaked = 0
setup.renderer.keyInput.on('keypress', () => {
  leaked++
})
try {
  await frame(/Inspect/)
  await act(async () => {
    await setup.mockMouse.click(5, 0)
  })
  await frame(/nested/)
  await act(async () => {
    setup.mockInput.pressArrow('down')
  })
  await key(' ')
  await frame(/value/)
  await key('r')
  await frame(/"nested":\{/)
  await key(']')
  await frame(/ship/)
  await key(' ')
  await frame(/\[x\] ship/)
  await key(']')
  await frame(/Rome/)
  await act(async () => {
    setup.mockInput.pressArrow('right')
  })
  await frame(/Column 2/)
  await key(']')
  await frame(/old/)
  await key('s')
  await frame(/Split/)
  await key(']')
  await frame(/echo hello/)
  await key(']')
  await frame(/diagram: mermaid/)
  await key(']')
  await frame(/before/)
  await key('s')
  await frame(/Split/)
  await frame(/after/)
  await key(']')
  await frame(/Invalid json/)
  await frame(/oops/)
  await key(']')
  await frame(/value/)
  await key(']')
  await frame(/\[x\] ship/)
  await act(async () => {
    setup.mockInput.pressEscape()
  })
  await frame(/Inspect/)
  await act(async () => {
    await setup.mockMouse.click(5, 1)
  })
  await frame(/2×2/)
  await key('+')
  await frame(/200%/)
  const picture = () => setup.renderer.root.findDescendantById('inspector-image-0') as ImageRenderable
  assert.equal(picture().crop?.left, 1)
  await act(async () => {
    await setup.mockMouse.drag(25, 8, 65, 8)
  })
  await setup.renderOnce()
  assert.equal(picture().crop?.left, 0)
  await act(async () => {
    setup.resize(42, 12)
  })
  await frame(/c Compare/)
  await key('f')
  await frame(/Fill/)
  await key('c')
  await frame(/2\/2/)
  await act(async () => {
    setup.mockInput.pressKey('\t')
  })
  await frame(/nested/)
  await act(async () => {
    setup.mockInput.pressEscape()
  })
  await frame(/Inspect/)
  assert.equal(leaked, 0)
  await key('x')
  assert.equal(leaked, 1)
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}

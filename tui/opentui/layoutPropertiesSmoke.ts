// Text fitted to a width, and windows split across a screen, for any text and any arrangement.
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import { rule } from '../../scripts/properties'
import { fitText, textWidth } from './textLayout'
import {
  computeWindowSplitTree,
  reconcileWindowSplitTree,
  splitWindowLeaf,
  validWindowSplitTree,
  type SplitRect,
  type WindowSplitNode,
  type WindowSplitTree,
} from './windowSplitTree'

const text = fc
  .array(fc.oneof(fc.string({ maxLength: 6 }), fc.constantFrom('中文', '한국', '👩‍👩‍👧', '🇦🇺', 'é', 'e\u0301', '●', '✓', '…', '⌕', 'ｗ')), { maxLength: 10 })
  .map((parts) => parts.join('').replace(/[\x00-\x1f\x7f-\x9f]/g, ''))
const columns = (value: string) => (globalThis as unknown as { Bun: { stringWidth(value: string): number } }).Bun.stringWidth(value)

await rule(
  'a row is exactly as wide as asked',
  [text, fc.integer({ min: 0, max: 40 })],
  (value, width) => assert.equal(columns(fitText(value, width)), width, JSON.stringify(fitText(value, width))),
  3000,
)
await rule('text that fits is only padded', [text, fc.integer({ min: 0, max: 40 })], (value, spare) => {
  const width = columns(value) + spare
  assert.equal(fitText(value, width), value + ' '.repeat(spare))
})
await rule('the measured width is the drawn one', [text], (value) => assert.equal(textWidth(value), columns(value)), 3000)

const limits = { paneWidth: 24, paneRows: 6, readerWidth: 40, readerRows: 8 }
const keysOf = (count: number) => Array.from({ length: count }, (_, index) => `w${index}`)
/** Any arrangement a person can reach by splitting one window after another. */
const tree: fc.Arbitrary<WindowSplitTree> = fc
  .array(fc.record({ at: fc.nat(), axis: fc.constantFrom('x' as const, 'y' as const), ratio: fc.double({ min: 0.05, max: 0.95, noNaN: true }) }), {
    maxLength: 7,
  })
  .map((splits) => {
    let root: WindowSplitNode = { slot: -1 }
    splits.forEach(({ at, axis, ratio }, added) => {
      root = splitWindowLeaf(root, (at % (added + 1)) - 1, added, axis)
      const set = (node: WindowSplitNode): WindowSplitNode =>
        'slot' in node
          ? node
          : 'slot' in node.second && node.second.slot === added
            ? { ...node, ratio }
            : { ...node, first: set(node.first), second: set(node.second) }
      root = set(root)
    })
    return { root, keys: keysOf(splits.length) }
  })
const meet = (a: SplitRect, b: SplitRect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

await rule(
  'every window has its own part of the screen, and none is left over',
  [tree, fc.integer({ min: 40, max: 300 }), fc.integer({ min: 8, max: 90 })],
  (split, width, height) => {
    const { rects, layout } = computeWindowSplitTree(split, width, height, limits)
    const all = [...rects.values()]
    assert.equal(rects.size, layout.visibleCount + 1)
    all.forEach((rect, index) => {
      assert.ok(
        rect.width > 0 && rect.height > 0 && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height,
        JSON.stringify(rect),
      )
      for (const other of all.slice(index + 1)) assert.ok(!meet(rect, other), `${JSON.stringify(rect)} over ${JSON.stringify(other)}`)
    })
    assert.equal(
      all.reduce((sum, rect) => sum + rect.width * rect.height, 0),
      width * height,
    )
  },
)
await rule(
  'windows closed, opened and moved leave each window in the tree once',
  [tree, fc.uniqueArray(fc.constantFrom(...keysOf(7), 'new1', 'new2'), { maxLength: 9 }), fc.boolean()],
  (split, keys, primary) => {
    const next = reconcileWindowSplitTree(split, keys, primary || !keys.length)
    assert.deepEqual(next.keys, keys)
    assert.ok(validWindowSplitTree(next), JSON.stringify(next))
  },
  2000,
)
console.log('Layout: every rule holds')

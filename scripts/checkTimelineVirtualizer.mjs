import assert from 'node:assert/strict'

import {
  buildTimelineRowLayout,
  computeTimelineScrollCompensation,
  edgeRowScrollShift,
  findStickyPromptIndex,
  findTimelineScrollAnchor,
  getVirtualTimelineWindow,
  heldTimelineScrollAnchor,
  resolveTimelineRenderedHeight,
  scrollTopBeforeClamp,
} from '../lib/timelineVirtualizer.ts'

const tops = Float64Array.of(0, 100, 300, 450)
assert.equal(findStickyPromptIndex([], tops, 999), null)
assert.equal(findStickyPromptIndex([0, 2], tops, 0), null)
assert.equal(findStickyPromptIndex([0, 2], tops, 300), 0)
assert.equal(findStickyPromptIndex([0, 2], tops, 301), 2)

const rows = Array.from({ length: 20 }, (_, index) => ({
  key: `row-${index}`,
  estimate: 100 + (index % 3) * 25,
}))

const measuredHeights = new Map([
  ['row-2', 420],
  ['row-8', 60],
])

const layout = buildTimelineRowLayout(rows, measuredHeights, (row) => row.estimate)

assert.equal(layout.heights[2], 420, 'measured heights should replace estimates')
assert.equal(layout.heights[8], 60, 'measured short rows should replace estimates')
assert.equal(layout.indexByKey.get('row-8'), 8, 'layout should index rows by key')
assert.equal(
  layout.totalHeight,
  rows.reduce((total, row) => total + (measuredHeights.get(row.key) ?? row.estimate), 0),
  'layout total should include estimates and measurements',
)

const anchor = findTimelineScrollAnchor(rows, layout, layout.tops[7] + 12)
assert.deepEqual(anchor, { index: 7, key: 'row-7', offset: 12 }, 'anchor should identify the row occupying scrollTop and preserve its in-row offset')

const changes = [
  { index: 1, previousHeight: 100, nextHeight: 180 },
  { index: 7, previousHeight: 125, nextHeight: 260 },
  { index: 10, previousHeight: 125, nextHeight: 20 },
]

assert.equal(computeTimelineScrollCompensation(changes, anchor), 80, 'only changes strictly above the anchor row should compensate scrollTop')

const virtualWindow = getVirtualTimelineWindow({
  layout,
  rowCount: rows.length,
  scrollTop: layout.tops[7] + 20,
  viewportHeight: 300,
  overscanPx: 150,
})

assert.ok(virtualWindow.startIndex < 7, 'overscan should include rows above the viewport')
assert.ok(virtualWindow.endIndex > 7, 'visible window should include the anchor row')
assert.ok(virtualWindow.endIndex <= rows.length, 'visible window should not exceed row count')
assert.equal(virtualWindow.totalHeight, layout.totalHeight, 'virtual window should report measured total height')

assert.equal(
  resolveTimelineRenderedHeight({
    measuredTotalHeight: 2_000,
    activeScrollHeight: 2_500,
    visibleBottom: 2_200,
  }),
  2_500,
  'active user scroll should keep the prior spacer height stable',
)

assert.equal(
  resolveTimelineRenderedHeight({
    measuredTotalHeight: 2_800,
    activeScrollHeight: 2_500,
    visibleBottom: 2_900,
  }),
  2_900,
  'stable spacer height should still grow enough to contain visible rows',
)

assert.equal(
  resolveTimelineRenderedHeight({
    measuredTotalHeight: 2_800,
    activeScrollHeight: null,
    visibleBottom: 2_900,
  }),
  2_800,
  'idle rendering should use the current measured total height',
)

// Rows above shrank near the end: the browser clamps first, and the shift is counted from before that.
assert.equal(scrollTopBeforeClamp({ scrollTop: 900, scrollHeight: 1500, clientHeight: 600 }, 1200), 1200)
assert.equal(scrollTopBeforeClamp({ scrollTop: 700, scrollHeight: 1500, clientHeight: 600 }, 1200), 700, 'the reader has scrolled since')

// The row across the top edge is resized with 500 of it above the edge of a view 600 high.
{
  const resized = (previousHeight, nextHeight) => ({ index: 3, previousHeight, nextHeight })
  assert.equal(edgeRowScrollShift(resized(900, 1400), 500, 600, false), 0, 'a row that grows keeps its top')
  assert.equal(edgeRowScrollShift(resized(900, 1400), 500, 600, true), 500, 'what follows it was not kept')
  assert.equal(edgeRowScrollShift(resized(900, 200), 500, 600, false), -700, 'its bottom was on screen and stays')
  assert.equal(edgeRowScrollShift(resized(2600, 200), 500, 600, false), -900, 'its bottom lands at the end of the view')
}

// The rows changed: a, above the reader, grew without being mounted; b is at the top edge.
{
  const layoutOf = (...sizes) =>
    buildTimelineRowLayout(
      sizes.map(([key, height]) => ({ key, height })),
      new Map(),
      (row) => row.height,
    )
  const before = [
    ['a', 100],
    ['b', 300],
    ['c', 200],
    ['d', 900],
  ]
  const shown = { rows: before.map(([key]) => ({ key })), layout: layoutOf(...before) }
  const view = { top: 250, height: 600 }
  const after = layoutOf(['a', 700], ['b', 300], ['c', 200], ['d', 900])
  let names = []
  const place = (layout, changed) => {
    const anchor = heldTimelineScrollAnchor(shown, layout, view, changed, (index) => names.at(index))
    return anchor && [anchor.key, layout.tops[anchor.index] + anchor.offset]
  }
  assert.deepEqual(
    place(after, () => false),
    ['b', 850],
    'the row being read moved',
  )
  assert.deepEqual(
    place(after, (row) => row.key === 'b'),
    ['c', 850],
    'a row about to grow across the edge would push the rest down',
  )
  assert.deepEqual(
    place(layoutOf(['a', 700], ['c', 200], ['d', 900]), () => false),
    ['c', 550],
    'a merged row left nothing to hold',
  )
  names = ['a', 'n', 'm', 'c']
  assert.deepEqual(
    place(layoutOf(['a', 700], ['n', 400], ['m', 400], ['c', 200]), () => false),
    ['n', 700],
    'what took the place of the row at the edge was passed over',
  )
  assert.equal(
    place(layoutOf(['x', 100]), () => false),
    null,
    'another transcript was scrolled to',
  )
}

console.log('timeline virtualizer checks passed')

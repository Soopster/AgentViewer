/** @jsxImportSource @opentui/react */
// The transcript scrollbar draws the viewport on the WHOLE transcript, not on the mounted card window
// the scrollbox holds: its thumb must not move when the window slides under an unchanged view, it is
// sized against every card, markers cover unmounted cards, and they sit beside the track, not on it.
import React from 'react'
import assert from 'node:assert/strict'
import { measureEditText, type ScrollBoxRenderable } from '@opentui/core'
import { testRender, act } from './testRender'
import { TranscriptScrollbar, scrollMarkerRows, scrollMarkerTargets, trackThumb, steadyThumb, trackOffsetAt, type TranscriptTrack } from './app/ScrollMarkers'
import { RowHeightIndex } from './rowHeightIndex'
import { DARK_THEME } from '../theme'
import type { TuiTranscriptCard } from '../format'
import type { ViewIconSet, ViewScrollbarStyle } from '../viewSpec'
import { NERD_FONT_ICONS } from './icons'

const card = (key: string, extra: Partial<TuiTranscriptCard> & { tone?: string } = {}) =>
  ({
    key,
    role: 'assistant',
    category: 'technical',
    lines: [{ text: 'x', tone: extra.tone ?? 'muted' }],
    ...extra,
  }) as unknown as TuiTranscriptCard

// Pure mapping: markers by height on the transcript's scale.
const small = [
  card('p', { role: 'user' as never }),
  card('a'),
  card('b', { tone: 'result_error' }),
  card('c'),
  card('d', { fileEdits: [{ path: 'f.ts', added: 1, removed: 0 }] as never }),
  card('e', { role: 'user' as never, tone: 'result_error' }),
]
const trackOf = (heights: number[], top = 0, viewport = 5): TranscriptTrack => ({ lead: 0, cards: new RowHeightIndex(heights), trail: 0, top, viewport })
const uneven = trackOf([1, 1, 12, 1, 1, 4])
assert.deepEqual(
  [...scrollMarkerRows(small, uneven, 20)],
  [
    [0, 'prompt'],
    [8, 'error'],
    [15, 'edit'],
    [18, 'error'],
  ],
)
assert.deepEqual(
  [...scrollMarkerRows(small, uneven, 2)],
  [
    [0, 'error'],
    [1, 'error'],
  ],
  'the most urgent kind wins a shared row',
)
assert.equal(scrollMarkerTargets(small, uneven, 2).get(0)?.key, 'b', 'a collision clicks through to the displayed card')
assert.equal(scrollMarkerRows(small, null, 10).size, 0)
// Compare dense projection against a full scan, including priority ties,
// changing heights, partial tracks and space above/below the card list.
const dense = Array.from({ length: 5000 }, (_, i) => ({
  ...small[i % small.length]!,
  key: String(i),
}))
const denseHeights = new RowHeightIndex(4821, (i) => (i % 79 === 0 ? 500 : (i % 9) + 1))
for (const rows of [2, 13, 40, 90, 200]) {
  denseHeights.update(rows, 1000)
  const track = { cards: denseHeights, lead: 23, trail: 19, top: 0, viewport: rows }
  const expected = new Map<number, { kind: string; key: string }>()
  for (let i = 0; i < denseHeights.length; i++) {
    const item = dense[i]!
    const kind = item.lines[0]?.tone === 'result_error' ? 'error' : item.fileEdits?.length ? 'edit' : item.role === 'user' ? 'prompt' : null
    if (!kind) continue
    const row = Math.floor(((23 + denseHeights.offset(i) + denseHeights.height(i) / 2) / (denseHeights.total + 42)) * rows)
    const previous = expected.get(row)?.kind
    if (!previous || (previous !== 'error' && (kind === 'error' || (kind === 'edit' && previous === 'prompt')))) {
      expected.set(row, { kind, key: item.key })
    }
  }
  assert.deepEqual([...scrollMarkerTargets(dense, track, rows)], [...expected])
}
// Thumb: sized by viewport / whole transcript, placed by position over the scrollable range.
assert.deepEqual(trackThumb(trackOf(Array(100).fill(2), 0, 20), 20), { top: 0, size: 2 })
assert.deepEqual(trackThumb(trackOf(Array(100).fill(2), 180, 20), 20), { top: 18, size: 2 })
assert.deepEqual(trackThumb(trackOf(Array(100).fill(2), 90, 20), 20), { top: 9, size: 2 })
{
  // A card mounted while scrolling down is taller than its estimate: the longer transcript rounds the
  // thumb a row up, against the wheel. It holds, and still goes back when the reader does.
  const before = { ...trackOf(Array(100).fill(2), 86, 20), at: { index: 43, row: 0 } }
  const from = { track: before, thumb: trackThumb(before, 20) }
  const grown = (at: { index: number; row: number }) => ({ ...trackOf([...Array(99).fill(2), 12], 87, 20), at })
  assert.equal(from.thumb.top, 9)
  assert.equal(trackThumb(grown({ index: 43, row: 1 }), 20).top, 8, 'the fixture rounds back')
  assert.equal(steadyThumb(from, grown({ index: 43, row: 1 }), 20).top, 9, 'the thumb does not move against the scroll')
  assert.equal(steadyThumb(from, grown({ index: 42, row: 1 }), 20).top, 8, 'scrolling back moves it')
  assert.equal(steadyThumb(from, grown({ index: 43, row: 0 }), 20).top, 9, 'nor when the correction lands after it')
  const end = { ...trackOf(Array(100).fill(2), 180, 20), at: { index: 90, row: 0 } }
  assert.equal(steadyThumb({ track: end, thumb: { top: 17, size: 2 } }, end, 20).top, 18, 'the end of the transcript is exact')
  assert.equal(steadyThumb(null, grown({ index: 43, row: 1 }), 20).top, 8)
  const doubled = { ...trackOf(Array(200).fill(2), 87, 20), at: { index: 43, row: 1 } }
  assert.equal(steadyThumb(from, doubled, 20).top, trackThumb(doubled, 20).top, 'a transcript that really grew is not held')
}
assert.equal(trackOffsetAt(trackOf(Array(100).fill(2), 0, 20), 20, 18, 0), 180, 'the last row reaches the end')

// The real thing: 100 cards of two rows, of which the scrollbox mounts a 20-card window.
const TOTAL = 100
const cards = Array.from({ length: TOTAL }, (_, i) => card(`c${i}`, i === 90 ? { tone: 'result_error' } : i % 10 === 0 ? { role: 'user' as never } : {}))
const heightsRef = { current: { rows: new RowHeightIndex(Array(TOTAL).fill(2)) } }
let setWindow: (start: number) => void = () => {}
let setAppearance: (appearance: { style: ViewScrollbarStyle; iconSet: ViewIconSet }) => void = () => {}
const seeks: Array<[number, number]> = []
const jumps: string[] = []
const scrollRef: { current: ScrollBoxRenderable | null } = { current: null }
const Harness = () => {
  const [start, setStart] = React.useState(20)
  const [appearance, setScrollbarAppearance] = React.useState<{ style: ViewScrollbarStyle; iconSet: ViewIconSet }>({ style: 'solid', iconSet: 'standard' })
  setWindow = setStart
  setAppearance = setScrollbarAppearance
  return (
    <box width={14} height={20} paddingX={1}>
      <scrollbox
        ref={scrollRef}
        style={{ height: 20 }}
        scrollY
        scrollbarOptions={{ trackOptions: { foregroundColor: DARK_THEME.surface2, backgroundColor: DARK_THEME.surface2 } }}
      >
        {cards.slice(start, start + 20).map((c) => (
          <box key={c.key} id={`card:${c.key}`} height={2}>
            <text>{c.key}</text>
          </box>
        ))}
      </scrollbox>
      <TranscriptScrollbar
        scrollRef={scrollRef}
        heightsRef={heightsRef}
        cards={cards}
        rows={20}
        theme={DARK_THEME}
        focused
        markers
        {...appearance}
        onJump={(key) => {
          jumps.push(key)
        }}
        onSeek={(index, offset) => {
          seeks.push([index, offset])
        }}
      />
    </box>
  )
}
const setup = await testRender(<Harness />, { width: 14, height: 20 })
const settle = async () => {
  for (let i = 0; i < 6; i++)
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
}
const thumb = () => {
  const node = setup.renderer.root.findDescendantById('transcript-scrollbar-thumb')
  assert.ok(node, 'the thumb is drawn')
  return { top: node.y, size: node.height }
}
await settle()
// Card 30 at the top of a window starting at card 20: 60 of 180 scrollable rows.
await act(async () => {
  scrollRef.current!.scrollTo(20)
})
await settle()
const before = thumb()
assert.deepEqual(before, { top: 6, size: 2 }, 'the thumb is the viewport on all 100 cards, not on the 20 mounted')
// The window slides to start at card 25 and the view is held on card 30, as the reader's fixup does.
await act(async () => {
  setWindow(25)
})
await act(async () => {
  scrollRef.current!.scrollTo(10)
})
await settle()
assert.deepEqual(thumb(), before, 'a window slide under an unchanged view does not move the thumb')

const frame = setup.captureCharFrame().split('\n')
const markerColumn = 13 // right={0} inside the 14-wide box: beside the track at column 12
const column = frame.map((line) => line[markerColumn])
assert.equal(column[0], '·', 'the first prompt marks the top')
assert.equal(column[18], '▪', 'an error on an unmounted card (90) is marked at its place')
assert.equal(frame.map((line) => line[12]).filter((ch) => ch === '▪' || ch === '·').length, 0, 'no marker is drawn on the track itself')

// Move eight rows from above the error to below it. Total height and the
// viewport are unchanged, but the error must move by one track row.
const heights = heightsRef.current.rows
const redistribute = async (shift: boolean) => {
  heights.update(92, shift ? 10 : 2)
  for (let i = 81; i < 89; i++) heights.update(i, shift ? 1 : 2)
  assert.equal(heights.total, 200)
  await settle()
}
await redistribute(true)
assert.equal(setup.captureCharFrame().split('\n')[17]?.[markerColumn], '▪')
await redistribute(false)

for (const [style, glyphs] of [
  ['thin', '││'],
  ['pill', '╻╹'],
  ['dotted', '••'],
] as const) {
  for (const widthMethod of ['unicode', 'wcwidth'] as const) {
    assert.equal(measureEditText(glyphs, { widthMethod }), 2, `${style} glyphs fit the one-column track`)
  }
  await act(async () => {
    setAppearance({ style, iconSet: 'nerd-font' })
  })
  await settle()
  const lines = setup.captureCharFrame().split('\n')
  assert.deepEqual(thumb(), before, `${style} preserves thumb geometry`)
  assert.equal(
    lines
      .slice(before.top, before.top + before.size)
      .map((line) => line[12])
      .join(''),
    glyphs,
  )
  assert.equal(lines[18]?.[markerColumn], NERD_FONT_ICONS.error, 'the icon set applies in the marker column')
}

// The marker column is one text; a press on a marked row jumps to that row's card, and on a blank one does nothing.
{
  const column = setup.renderer.root.findDescendantById('scroll-markers')!
  await act(async () => {
    await setup.mockMouse.click(
      column.x,
      column.y +
        setup
          .captureCharFrame()
          .split('\n')
          .findIndex((line) => (line[markerColumn] ?? ' ') !== ' '),
    )
  })
  assert.equal(jumps.length, 1, 'a press on a marker did not jump')
  const blank = setup
    .captureCharFrame()
    .split('\n')
    .slice(0, 20)
    .findIndex((line) => line[markerColumn] === ' ')
  assert.ok(blank >= 0, 'the fixture marks every row')
  await act(async () => {
    await setup.mockMouse.click(column.x, column.y + blank)
  })
  assert.equal(jumps.length, 1, 'a press beside the markers jumped')
}

// Pressing the track's last row seeks to the end; a press on the thumb keeps its grab point.
const bar = setup.renderer.root.findDescendantById('transcript-scrollbar')!
await act(async () => {
  await setup.mockMouse.click(bar.x, bar.y + 19)
})
assert.deepEqual(seeks.at(-1), [TOTAL - 10, 0], 'the bottom of the track is the last viewport')
await act(async () => {
  setup.renderer.destroy()
})
console.log('Transcript scrollbar smoke passed (whole-transcript thumb, stable across slides, markers beside the track)')
process.exit(0)

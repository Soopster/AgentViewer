/** @jsxImportSource @opentui/react */
import { BUILTIN_VIEW_SPECS, viewCardStyle } from '../viewSpec'
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { TranscriptCard, type TranscriptCardProps } from './app/TranscriptCard'
import type { BaseRenderable } from '@opentui/core'
import { findToolRow } from './app/readerRows'
import { densityConfig } from './app/transcriptStyle'
import { DARK_THEME } from '../theme'
import type { TuiTranscriptCard } from '../format'

const tool = (key: string, command: string, output: string[]): TuiTranscriptCard => ({
  key,
  role: 'assistant',
  label: 'Bash',
  category: 'technical',
  autoFold: true,
  compactSummary: command,
  lines: [
    { text: `tool Bash: $ ${command}`, tone: 'tool' },
    { text: output[0]!, tone: 'result_ok' },
  ],
  expandedLines: [{ text: `tool Bash: $ ${command}`, tone: 'tool' }, ...output.map((text) => ({ text, tone: 'result_ok' as const }))],
  searchText: '',
  searchHaystackLower: '',
})
const first = tool('t1', 'grep -n alpha lib', ['lib/a.ts:3:const alpha = "ONE_FIRST"', 'ONE_SECOND'])
const second = tool('t2', 'cat lib/b.ts', ['TWO_FIRST', 'TWO_SECOND'])
const lines = [{ text: 'tool Bash: $ grep -n alpha lib', tone: 'tool' as const }]
const card = {
  key: 'group',
  role: 'assistant',
  label: 'Bash',
  category: 'technical',
  autoFold: true,
  compactSummary: 'group',
  lines,
  expandedLines: lines,
  searchText: '',
  searchHaystackLower: '',
  agentToolCards: [first, second],
} as TuiTranscriptCard
const noop = () => {}
const props: TranscriptCardProps = {
  card,
  display: {
    landmarks: [],
    bodyLines: lines,
    diffView: null,
    codeBlockLineCounts: [],
    headerMeta: '',
    accent: DARK_THEME.cyan,
    isThinkingCard: false,
    categoryEmoji: '',
    isInsight: false,
    markdownFallbackLines: null,
  },
  theme: DARK_THEME,
  densityState: densityConfig('balanced'),
  syntaxStyle: null,
  rightPaneWidth: 100,
  isExpanded: false,
  hasCursor: false,
  isSelected: false,
  isSearchHit: false,
  isActiveMatch: false,
  bookmarked: false,
  onSelectCard: noop,
  thinkingMode: false,
  diffLayout: 'stack',
  imessageStyle: false,
  transcriptWidth: 'readable',
  streamMode: true,
  viewStyle: viewCardStyle(BUILTIN_VIEW_SPECS.stream),
  agentsMode: true,
  agentToolCursorKey: null,
  agentToolExpandedKeys: new Set<string>(),
  agentToolCollapsedKeys: new Set(),
  onSelectAgentTool: noop,
  noteNamespace: 'test',
  diffNotes: new Map(),
  diffDraft: null,
  hoveredDiffAnchor: null,
  activateDiffHover: noop,
  openDiffNote: noop,
  sendDiffNoteToComposer: noop,
  diffPlain: false,
  diffShowLineNumbers: true,
  diffShowHunkHeaders: true,
  diffRowCursor: 0,
  diffSelectionAnchor: null,
  diffPlainCardKeys: new Set(),
  diffHiddenLineNumberCardKeys: new Set(),
  diffHiddenHunkHeaderCardKeys: new Set(),
  diffRowCursorByCardKey: {},
  diffSelectionAnchorByCardKey: {},
  setDiffRowCursor: noop,
  setDiffSelectionAnchor: noop,
}

// Mount one long activity group so the fixture measures rows, independent
// of worker startup, provider payloads and scrolling overscan.
if (process.env.TUI_TOOL_ROW_PERF) {
  const count = Number(process.env.TUI_TOOL_ROW_PERF)
  assert.ok(Number.isSafeInteger(count) && count > 0)
  const group = {
    ...card,
    agentToolCards: Array.from({ length: count }, (_, i) => tool('t' + i, 'grep -n alpha lib/' + i, ['lib/a.ts:3:const alpha = "ONE_FIRST"', 'ONE_SECOND'])),
  }
  const start = performance.now()
  const setup = await testRender(<TranscriptCard {...props} card={group} />, { width: 100, height: 30 })
  await act(async () => {
    await setup.flush()
  })
  const ms = performance.now() - start
  assert.ok(setup.renderer.root.findDescendantById('tool-row:t' + (count - 1)))
  const nodes = (node: BaseRenderable): number => 1 + node.getChildren().reduce((n, child) => n + nodes(child), 0)
  const mounted = nodes(setup.renderer.root)
  assert.ok(mounted <= count + 12, 'fixed-width tools should cost one layout node apiece plus the group chrome')
  await new Promise((resolve) => setTimeout(resolve, 500))
  console.log(JSON.stringify({ count, mounted, ms: Math.round(ms), ...process.memoryUsage() }))
  await act(async () => {
    setup.renderer.destroy()
  })
  process.exit(0)
}

let changeOpen: (keys: Set<string>) => void
function Group() {
  const [keys, setKeys] = React.useState(new Set<string>())
  changeOpen = setKeys
  return <TranscriptCard {...props} agentToolExpandedKeys={keys} />
}
const setup = await testRender(<Group />, { width: 100, height: 30 })
const frame = async () => {
  await act(async () => {
    await setup.flush()
  })
  const text = setup.captureCharFrame()
  const ids = ['tool-row:t1', 'tool-row:t2', 'tool-row-open:t1', 'tool-row-open:t2'].filter((id) => setup.renderer.root.findDescendantById(id))
  const spans = setup.captureSpans().lines.flatMap((line) => line.spans)
  const selections: string[] = []
  const y = setup.renderer.root.findDescendantById('tool-row:t1')!.y
  for (const [x1, y1, x2, y2] of [
    [5, y, 24, y],
    [5, y, 20, y + 1],
    [28, y + 2, 8, y],
    [5, y + 1, 28, y + 3],
  ] as const) {
    setup.renderer.clearSelection()
    await act(async () => {
      await setup.mockMouse.drag(x1, y1, x2, y2)
      await setup.flush()
    })
    selections.push(setup.renderer.getSelection()?.getSelectedText() ?? '')
  }
  assert.equal(selections[0]!.trim(), 'Searched "alpha"')
  assert.deepEqual(
    selections[1]!.split('\n').map((line) => line.trim()),
    ['Searched "alpha"', '│ └ lib/a.ts:3:con'],
  )
  assert.ok(selections[2]!.includes('ONE_FIRST') && selections[2]!.includes('Read b.ts'), 'reverse drag across tools')
  assert.ok(selections[3]!.includes('ONE_FIRST') && selections[3]!.includes('TWO_FIRST'), 'forward drag across tools')
  assert.equal(findToolRow(setup.renderer.root, y + 1)?.key, 't1', 'detail belongs to its command')
  setup.renderer.clearSelection()
  return { text, ids, spans }
}
try {
  const closed = await frame()
  assert(closed.text.includes('const alpha'))
  assert(!closed.text.includes('ONE_SECOND') && !closed.text.includes('TWO_SECOND'), 'every tool starts as one row plus its first output line')
  const colourOfWord = (spans: Array<{ text: string; fg: unknown }>, word: string) => spans.find((span) => span.text.includes(word))?.fg
  assert.notEqual(colourOfWord(closed.spans, 'const'), colourOfWord(closed.spans, 'ONE_FIRST'), 'search hits are syntax coloured: keyword and string differ')
  assert.deepEqual(closed.ids, ['tool-row:t1', 'tool-row:t2'], 'each tool row is addressable on its own')
  await act(async () => {
    changeOpen(new Set(['t2']))
  })
  const opened = await frame()
  assert(opened.text.includes('TWO_SECOND'), 'opening one tool shows all of its output')
  assert(!opened.text.includes('ONE_SECOND'), 'its neighbour stays folded')
  assert.deepEqual(opened.ids, ['tool-row:t1', 'tool-row-open:t2'])
  await act(async () => {
    changeOpen(new Set())
  })
  assert.equal((await frame()).text, closed.text, 'closing restores the original frame')
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}
// A live group animates independently of the completed rows around it.
let reads = 0
const settled = {
  ...first,
  get lines() {
    reads++
    return first.lines
  },
}
const live = { ...card, agentToolCards: [settled, { ...second, pending: true }] }
const spinner = await testRender(<TranscriptCard {...props} card={live} viewStyle={{ ...props.viewStyle, activityMarker: 'spinner' }} />, {
  width: 100,
  height: 30,
})
try {
  await act(async () => {
    await spinner.flush()
  })
  const before = spinner.captureCharFrame()
  const initialReads = reads
  assert.ok(initialReads > 0)
  for (let i = 0; i < 15 && spinner.captureCharFrame() === before; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
      await spinner.flush()
    })
  }
  assert.notEqual(spinner.captureCharFrame(), before, 'pending status glyph must advance')
  assert.equal(reads, initialReads, 'a spinner tick formatted the settled neighbor')
} finally {
  await act(async () => {
    spinner.renderer.destroy()
  })
}
console.log('Tool row smoke passed: per-tool ids, one tool opens alone, neighbours stay folded.')
process.exit(0)

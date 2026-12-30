/** @jsxImportSource @opentui/react */
import { BUILTIN_VIEW_SPECS, viewCardStyle } from '../viewSpec'
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { TranscriptCard, type TranscriptCardProps } from './app/TranscriptCard'
import { inlineSegmentIndexAt, renderInlineTextSegments } from './app/inlineText'
import { toolOutputPreview } from './app/toolOutputPreview'
import { densityConfig } from './app/transcriptStyle'
import { DARK_THEME } from '../theme'
import type { TuiTranscriptCard } from '../format'

const lines = [
  { text: 'tool Bash: test', tone: 'tool' as const },
  ...Array.from({ length: 25 }, (_, i) => ({ text: `OUTPUT_${String(i + 1).padStart(2, '0')}`, tone: 'default' as const })),
]
const card: TuiTranscriptCard = {
  key: 'preview-tool',
  role: 'assistant',
  label: 'Bash',
  category: 'technical',
  autoFold: true,
  compactSummary: 'test',
  lines,
  expandedLines: lines,
  searchText: '',
  searchHaystackLower: '',
}
assert.equal(toolOutputPreview(card, lines)?.lines.length, 7)
assert.equal(toolOutputPreview({ ...card, thinkingTranscript: true }, lines), null)
assert.equal(toolOutputPreview({ ...card, category: 'conversation' }, lines), null)
assert.equal(toolOutputPreview({ ...card, category: 'diff' }, lines), null)
const underDiff = toolOutputPreview(
  { ...card, category: 'diff' },
  lines.map((line, i) => (i < 2 ? line : { ...line, belowDiff: true as const })),
)
assert.deepEqual([underDiff?.lines.length, underDiff?.hidden], [8, 18], 'only the output under a diff is clipped')
assert.equal(toolOutputPreview(card, [...lines, { text: 'FAILED', tone: 'result_error' }])?.lines.at(-1)?.text, 'FAILED')
// Count physical lines, preserving trailing empty lines and a failure that
// straddles the cutoff. Compare to the original split-and-slice behavior.
for (const heading of [[], [lines[0]!]]) {
  for (let count = 0; count <= 9; count++) {
    for (const ending of ['', '\n', '\r\n']) {
      const input = [
        ...heading,
        { text: Array(count).fill('界').join('\n') + ending, tone: 'default' as const },
        { text: 'first\nsecond\nthird', tone: 'result_error' as const },
        { text: 'last', tone: 'result_error' as const },
      ]
      const all = input.flatMap((line) => line.text.split('\n').map((text) => ({ ...line, text })))
      const limit = 6 + heading.length
      const expected = all.slice(0, limit)
      const failure = all.slice(limit).find((line) => line.tone === 'result_error')
      if (failure) expected[limit - 1] = failure
      assert.deepEqual(toolOutputPreview(card, input), all.length <= limit ? null : { lines: expected, hidden: all.length - limit })
    }
  }
}
const huge = toolOutputPreview(card, [{ text: 'log\n'.repeat(100_000), tone: 'default' }])
assert.equal(huge?.hidden, 99_995)
const status = [
  { text: 'main', fg: 'white' },
  { text: ' stash:2', fg: 'white', atomic: true, action: 'git' as const },
]
assert.equal(inlineSegmentIndexAt(status, 8, 6), null, 'omitted counter is not clickable')
assert.equal(inlineSegmentIndexAt(status, 12, 6), 1)
const renderedStatus = renderInlineTextSegments(status, 8, 'white')
assert(!JSON.stringify(renderedStatus).includes('stash'), 'counter must not be rendered partially')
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
  isExpanded: true,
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
  agentsMode: false,
  agentToolCursorKey: null,
  agentToolExpandedKeys: new Set(),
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
const setup = await testRender(<TranscriptCard {...props} />, { width: 100, height: 45 })
try {
  await act(async () => {
    await setup.flush()
  })
  assert(setup.captureCharFrame().includes('OUTPUT_06'))
  assert(!setup.captureCharFrame().includes('OUTPUT_07'))
  const clickToggle = async () => {
    const button = setup.renderer.root.findDescendantById('tool-output-toggle:preview-tool')!
    assert(button)
    await act(async () => {
      await setup.mockMouse.click(button.x + 3, button.y)
      await setup.flush()
    })
  }
  await clickToggle()
  assert(setup.captureCharFrame().includes('OUTPUT_25'), 'show all reveals last output line')
  assert(setup.captureCharFrame().includes('Show less output'))
  await clickToggle()
  assert(!setup.captureCharFrame().includes('OUTPUT_07'), 'show less restores the bounded preview')
  console.log('Tool output preview passed: 6 lines, show all/less clicks, reasoning/prose/diff exemptions, failure visibility.')
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}
const { formatTranscriptCards } = await import('../format')
const { cardDiffView, renderedBodyLines } = await import('./app/transcriptRows')
const { readShellFileChanges } = await import('../../lib/shellFileChanges')
const shellCard = formatTranscriptCards([
  {
    uuid: 'shell-edit',
    role: 'assistant',
    provider: 'claude',
    blocks: [
      {
        type: 'tool_thread',
        toolUse: { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'python3 fix.py' } },
        result: {
          type: 'tool_result',
          tool_use_id: 't',
          content: lines
            .slice(1)
            .map((line) => line.text)
            .join('\n'),
          fileChanges: readShellFileChanges({
            bashEditDiff: { files: [{ filePath: '/r/a.ts', hunks: [{ oldStart: 1, newStart: 1, lines: ['-BEFORE', '+AFTER'] }] }] },
          }),
        },
      },
    ],
  },
] as never)[0]!
const shell = await testRender(
  <TranscriptCard
    {...props}
    card={shellCard}
    display={{ ...props.display, bodyLines: renderedBodyLines(shellCard, true, 20), diffView: cardDiffView(shellCard, true) }}
  />,
  { width: 100, height: 45 },
)
await act(async () => {
  await shell.flush()
})
const drawn = shell.captureCharFrame()
const order = ['python3 fix.py', 'BEFORE', 'AFTER', 'OUTPUT_01', 'OUTPUT_06', 'Show all output (19 more lines)'].map((text) => drawn.indexOf(text))
assert(
  order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]!)),
  `a command's output is clipped under its diff:\n${drawn}`,
)
await act(async () => {
  shell.renderer.destroy()
})
console.log('Shell edit card draws its diff above the clipped output')
process.exit(0)

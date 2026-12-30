/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { createLazyTranscriptIndexLookup, firstCardIndex, promptAt, promptIndex } from './app/transcriptIndex'
import React from 'react'
import type { TuiTranscriptCard } from '../format'
import { DARK_THEME } from '../theme'
import { act, testRender } from './testRender'
import { PromptNavigation, promptNavigationRows, promptNavigationState, promptNavigationPreview } from './app/PromptNavigation'

const cards = ['user', 'assistant', 'user', 'assistant'].map((role, index) => ({
  key: `card-${index}`,
  role,
  compactSummary: 'Identical request',
  lines: [{ text: 'Identical request', tone: 'default' }],
})) as TuiTranscriptCard[]
const repeated = [cards[1]!, ...cards, cards[1]!]
assert.equal(firstCardIndex(repeated, 'card-1'), 0)
assert.equal(createLazyTranscriptIndexLookup(repeated).get('card-1'), 5)
assert.equal(promptAt(promptIndex(repeated).offsets, 0), -1)
assert.equal(promptAt(promptIndex(repeated).offsets, 3), 1)
assert.equal(promptNavigationState(cards, 'card-1', false).current, 0)
assert.equal(promptNavigationState(cards, 'card-3', false).current, 1)
assert.equal(promptNavigationState(cards, 'card-0', true).current, 1, 'Following always describes the latest turn')
assert.equal(promptNavigationState([], null, false).prompts.length, 0)
assert.equal(promptNavigationState(cards, null, false).prompts.length, 2, 'Identical prompts retain separate identities')
const tablePrompt = {
  ...cards[0]!,
  lines: [
    { text: 'Do |  |  |  |', tone: 'default' as const },
    { text: '|---|---|---|', tone: 'default' as const },
    { text: '| Transcript navigation | Add a compact sticky current-turn header |  |', tone: 'default' as const },
  ],
}
assert.equal(promptNavigationPreview(tablePrompt), 'Do Transcript navigation · Add a compact sticky current-turn header')
assert.ok(
  promptNavigationPreview({ ...tablePrompt, lines: [...tablePrompt.lines, { text: 'Run cat file | head -20', tone: 'default' }] }).endsWith(
    'Run cat file | head -20',
  ),
  'Commands following a table preserve pipes',
)
assert.equal(
  promptNavigationPreview({ ...cards[0]!, lines: [{ text: 'Run cat file | head -20', tone: 'default' }] }),
  'Run cat file | head -20',
  'Ordinary shell pipes remain intact',
)

assert.equal(
  promptNavigationPreview({
    ...cards[0]!,
    lines: [
      { text: '[local image] /tmp/clipboard.png', tone: 'default' },
      { text: 'Make the inspector a window', tone: 'default' },
    ],
  }),
  'Make the inspector a window',
)
assert.equal(promptNavigationPreview({ ...cards[0]!, lines: [{ text: '[local image] /tmp/clipboard.png', tone: 'default' }] }), 'Image attachment')
assert.equal(
  promptNavigationPreview({
    ...cards[0]!,
    lines: [
      { text: 'Whats here?', tone: 'default' },
      { text: 'Project memory recalled', tone: 'default' },
      { text: '… 13 more', tone: 'dim' },
    ],
  }),
  'Whats here?',
  'Attached context and the fold marker are not the request',
)
assert.equal(
  promptNavigationPreview({
    ...cards[0]!,
    lines: [
      { text: 'Fix these:', tone: 'default' },
      { text: 'the sidebar', tone: 'default' },
      { text: '… 4 more', tone: 'dim' },
    ],
  }),
  'Fix these: the sidebar',
  'A lead-in line keeps what it introduces',
)

for (const width of [20, 24, 30, 32, 38, 40, 48, 79, 80, 120]) {
  let jumped: string | null = null
  let latest = false
  const rows = promptNavigationRows(width)
  const setup = await testRender(
    <box width={width} height={rows}>
      <PromptNavigation
        cards={cards}
        currentKey="card-3"
        following={false}
        width={width}
        theme={DARK_THEME}
        onJump={(key) => {
          jumped = key
        }}
        onLatest={() => {
          latest = true
        }}
      />
    </box>,
    { width, height: rows },
  )
  try {
    await act(async () => {
      await setup.flush()
    })
    const frame = setup.captureCharFrame()
    for (const label of ['Turn 2/2', 'Previous prompt', 'Next prompt', 'Latest']) assert.ok(frame.includes(label), `${label} fits at width ${width}`)
    const previous = setup.renderer.root.findDescendantById('prompt-navigation:previous-prompt')!
    const tail = setup.renderer.root.findDescendantById('prompt-navigation:latest')!
    assert.ok(previous.y < rows && tail.y < rows, 'Controls fit the reserved header rows')
    await act(async () => {
      await setup.mockMouse.click(previous.x + 1, previous.y)
    })
    assert.equal(jumped, 'card-0')
    assert.ok(tail.x + tail.width <= width, 'Latest fits inside the pane')
    await act(async () => {
      await setup.mockMouse.click(tail.x + tail.width - 2, tail.y)
    })
    assert.ok(latest)
  } finally {
    await act(async () => {
      setup.renderer.destroy()
    })
  }
}
// Keep the same bar mounted as the live transcript grows. While paused,
// both adjacent jumps must use the selected key, even with identical text.
let appendTurn: () => void
function GrowingTranscript() {
  const [history, setHistory] = React.useState(cards)
  const [selection, select] = React.useState<string | null>(null)
  appendTurn = () => setHistory((old) => [...old, { ...cards[0]!, key: 'card-' + old.length }])
  return (
    <PromptNavigation
      cards={history}
      currentKey={selection}
      following={selection === null}
      width={100}
      theme={DARK_THEME}
      onJump={select}
      onLatest={() => select(null)}
    />
  )
}
const live = await testRender(<GrowingTranscript />, { width: 100, height: 1 })
try {
  const check = async (turn: string) => {
    await act(async () => {
      await live.flush()
    })
    assert.ok(live.captureCharFrame().includes('Turn ' + turn), live.captureCharFrame())
  }
  const click = async (id: string) => {
    const control = live.renderer.root.findDescendantById('prompt-navigation:' + id)!
    await act(async () => {
      await live.mockMouse.click(control.x + Math.floor(control.width / 2), control.y)
    })
  }
  await check('2/2')
  await click('previous-prompt')
  await check('1/2')
  await act(async () => {
    appendTurn()
  })
  await check('1/3')
  await click('next-prompt')
  await check('2/3')
  await click('latest')
  await check('3/3')
  await act(async () => {
    appendTurn()
  })
  await check('4/4')
  assert.ok(!live.renderer.root.findDescendantById('prompt-navigation:next-prompt'))
} finally {
  await act(async () => {
    live.renderer.destroy()
  })
}
console.log('Prompt navigation boundaries, repeated identities, responsive controls and click smoke passed')
process.exit(0)

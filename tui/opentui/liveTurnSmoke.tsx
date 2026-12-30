/** @jsxImportSource @opentui/react */
// A streaming turn is shape in the root and content in its own store (liveTurn.tsx), and every
// moving decoration steps on one clock (animationClock.ts). Pins what neither shows on screen:
// growth does not commit the root, a queued removal keeps the newest text, content is pruned,
// readers are paced, and related beats land together.
import assert from 'assert'
import React, { useState } from 'react'
import { testRender, act } from './testRender'
import type { ThreadedMessage } from '../../lib/threading'
import { createTurnBurst } from './turnBurst'
import { createLiveTranscriptStore, LiveTurnProvider, onlyContentGrew, useLiveContent } from './liveTurn'
import { createDeltaPace } from '../../lib/deltaPace'
import { runningAnimationBeats, subscribeAnimationBeat } from './app/animationClock'
import { createLiveCardFormatter } from './app/liveCards'
import { useDistinctState } from './useDistinctState'
import { createComposerSessions } from '../../lib/composerSessions'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (uuid: string, value: string): ThreadedMessage =>
  ({ uuid, role: 'assistant', provider: 'claude', blocks: [{ type: 'text', text: value }] }) as unknown as ThreadedMessage
const tool = (uuid: string, input: string, result?: string): ThreadedMessage =>
  ({
    uuid,
    role: 'assistant',
    provider: 'claude',
    blocks: [
      {
        type: 'tool_thread',
        toolUse: { type: 'tool_use', id: 't', name: 'Bash', input: { command: input } },
        ...(result ? { result: { type: 'tool_result', tool_use_id: 't', content: result } } : {}),
      },
    ],
  }) as unknown as ThreadedMessage

assert(onlyContentGrew([text('a', 'x')], [text('a', 'xy')]), 'more text is growth')
assert(onlyContentGrew([tool('b', 'l')], [tool('b', 'ls')]), 'more tool input is growth')
assert(!onlyContentGrew([text('a', '')], [text('a', 'x')]), 'the first text is a change of shape')
assert(!onlyContentGrew([tool('b', 'ls')], [tool('b', 'ls', 'done')]), 'a result is a change of shape')
assert(!onlyContentGrew([text('a', 'x')], [text('a', 'x'), text('b', 'y')]), 'a new message is a change of shape')
assert(!onlyContentGrew([text('a', 'x')], [text('b', 'x')]), 'another message is a change of shape')

// The root's state, committed by hand, so a commit can be held back as a transition holds it.
let root: ThreadedMessage[] = []
let commits = 0
let queued: Array<(messages: ThreadedMessage[]) => ThreadedMessage[]> | null = null
const store = createLiveTranscriptStore(
  (action) => {
    commits += 1
    const apply = typeof action === 'function' ? action : () => action
    if (queued) queued.push(apply)
    else root = apply(root)
  },
  60,
  createTurnBurst(() => 0),
)
const shown = (messages: ThreadedMessage[]) => messages.map((message) => `${message.uuid}:${(message.blocks[0] as { text: string }).text}`).join(' ')

store.publish([text('a', 'one')])
assert.strictEqual(commits, 1)
for (const value of ['one two', 'one two three']) store.publish((messages) => messages.map((message) => (message.uuid === 'a' ? text('a', value) : message)))
assert.strictEqual(commits, 1, 'growing text does not commit the root')
assert.strictEqual(shown(root), 'a:one')
assert.strictEqual(shown(store.current(root)), 'a:one two three', 'a reader sees the newest text')
await wait(90)
assert.strictEqual(commits, 2, 'the root catches up once')
assert.strictEqual(shown(root), 'a:one two three')

// The reply's removal waits with the persisted transcript that replaces it.
store.publish((messages) => messages.map((message) => text(message.uuid, 'one two three four')))
queued = []
store.publish([])
assert.strictEqual(shown(store.current(root)), 'a:one two three four', 'a removal still queued does not take back text on screen')
store.prune(root)
assert.strictEqual(shown(store.current(root)), 'a:one two three four', 'nor does a prune before it lands')
const removal = queued
queued = null
// A new message commits at once, and must not carry the queued removal with it.
store.publish((messages) => [...messages, text('b', 'next')])
assert.strictEqual(shown(root), 'a:one two three four b:next')
for (const apply of removal) root = apply(root)
assert.deepStrictEqual(root, [])
store.publish([])
store.prune(root)
assert.strictEqual(store.size(), 0, 'content goes with its message')
store.dispose()

// A burst of tool calls: the first commits at once, with everything else its tick changes, and the
// rest together. A removal is the handover to the saved transcript, so it never waits.
{
  let held: ThreadedMessage[] = []
  let times = 0,
    notes = 0
  const burst = createTurnBurst(() => 40)
  const note = () => {
    notes += 1
  }
  const live = createLiveTranscriptStore(
    (action) => {
      times += 1
      held = typeof action === 'function' ? action(held) : action
    },
    10_000,
    burst,
  )
  burst.request(note)
  live.publish([tool('t0', 'ls')])
  assert.deepStrictEqual([times, notes], [1, 1], 'two stores changed by one event both go through at once')
  await wait(1)
  for (let i = 1; i <= 8; i++) {
    burst.request(note)
    live.publish((messages) => [...messages, tool(`t${i}`, 'ls')])
    live.publish((messages) => messages.map((message) => (message.uuid === `t${i}` ? tool(`t${i}`, 'ls', 'done') : message)))
    await wait(1)
  }
  assert.deepStrictEqual([times, notes], [1, 1], 'the rest of a burst waits')
  assert.strictEqual(live.latest().length, 9, 'and the store is never behind')
  await wait(60)
  assert.deepStrictEqual([times, notes], [2, 2], 'then arrives once')
  assert.strictEqual(held.length, 9)
  assert((held[8]!.blocks[0] as { result?: unknown }).result, 'with its results')
  live.publish((messages) => [...messages, tool('t9', 'ls')])
  live.publish([])
  assert.strictEqual(times, 4, 'a removal commits what waits, then itself, without waiting')
  assert.deepStrictEqual(held, [])
  await wait(60)
  assert.strictEqual(times, 4, 'and nothing is left to commit')
  live.publish([tool('x', 'ls')])
  await wait(1)
  live.publish((messages) => [...messages, tool('y', 'ls')])
  const before = times
  live.dispose()
  await wait(60)
  assert.strictEqual(times, before, 'a disposed store commits nothing')
}

// Readers are paced: at once when quiet, then once per interval, with the last one delivered.
let calls = 0
const pace = createDeltaPace(
  () => {
    calls += 1
  },
  () => 40,
)
for (let i = 0; i < 20; i++) pace.request()
assert.strictEqual(calls, 1, 'the first is immediate and the rest wait')
await wait(70)
assert.strictEqual(calls, 2, 'the rest arrive as one')
pace.request()
pace.request()
pace.cancel()
const held = calls
await wait(60)
assert.strictEqual(calls, held, 'a cancelled reader is not called')

// Beats of related periods land in the same step.
const at: Record<string, number[]> = { slow: [], fast: [] }
const stopFast = subscribeAnimationBeat(40, () => at.fast!.push(performance.now()))
await wait(13)
const stopSlow = subscribeAnimationBeat(80, () => at.slow!.push(performance.now()))
await wait(500)
stopFast()
stopSlow()
assert.strictEqual(runningAnimationBeats(), 0, 'nobody watching means no timer')
const onGrid = at.fast!.filter((time) => Math.abs(time - Math.round(time / 40) * 40) < 9).length
assert(onGrid > at.fast!.length * 0.6, `beats sit on multiples of their period (${onGrid} of ${at.fast!.length})`)
const stopped = at.fast!.length
assert(at.slow!.length >= 3, 'the slow beat runs')
for (const time of at.slow!)
  assert(
    at.fast!.some((other) => Math.abs(other - time) < 2),
    'a slow beat shares its instant with a fast one',
  )
await wait(60)
assert.strictEqual(at.fast!.length, stopped, 'nobody watching means no steps')

// In the tree: the window drawing the text re-renders, the component holding the shape does not.
let shapeRenders = 0
let publish: ReturnType<typeof createLiveTranscriptStore>['publish'] = () => {}
const sessions = createComposerSessions()
function Content({ messages }: { messages: ThreadedMessage[] }) {
  return <text>{shown(useLiveContent(messages)) || 'empty'}</text>
}
function Shape() {
  shapeRenders += 1
  const [messages, commit] = useState<ThreadedMessage[]>([])
  const [live] = useState(() => createLiveTranscriptStore(commit, 10_000))
  publish = live.publish
  return (
    <LiveTurnProvider transcript={live} sessions={sessions} ownerKey="s">
      <Content messages={messages} />
    </LiveTurnProvider>
  )
}
const setup = await testRender(<Shape />, { width: 60, height: 6 })
await act(async () => {
  publish([text('a', 'hello')])
  await wait(30)
})
assert(setup.captureCharFrame().includes('a:hello'))
const before = shapeRenders
for (let i = 0; i < 10; i++)
  await act(async () => {
    publish([text('a', `hello ${i}`)])
    await wait(25)
  })
const frame = setup.captureCharFrame()
assert(frame.includes('a:hello 9'), `the window shows the newest text:\n${frame}`)
assert.strictEqual(shapeRenders, before, 'text that grew did not render the component holding the shape')

// A finished message is formatted once for as long as the turn runs; a changed one is a new object.
const card = createLiveCardFormatter()
const finished = tool('t1', 'ls', 'done')
const first = card(finished, 'balanced')
assert.strictEqual(card(finished, 'balanced'), first, 'an unchanged message keeps its card')
assert(card(tool('t1', 'ls', 'other'), 'balanced') !== first, 'a changed message gets a new one')
assert(card(finished, 'dense') !== first, 'density changes the card')
const stamped = card(finished, 'dense', { timestamp: '2026-01-01T00:00:00.000Z' })
assert.strictEqual(stamped.timestampMs, Date.UTC(2026, 0, 1), 'a message with no time takes the one it is given')
assert(card(finished, 'dense', { timestamp: '2026-01-01T00:00:01.000Z' }) !== stamped, 'and another time is another card')
assert(
  card(finished, 'dense', { timestamp: '2026-01-01T00:00:01.000Z', activeForms: new Map() }) !==
    card(finished, 'dense', { timestamp: '2026-01-01T00:00:01.000Z', activeForms: new Map() }),
  'so is another task list',
)
assert.strictEqual(card(text('live-claude-assistant:0', 'words'), 'balanced').key, 'live-claude-assistant:0')

// An equal value, set again after a change, does not render its component.
let distinctRenders = 0
let setDistinct: React.Dispatch<React.SetStateAction<number>> = () => {}
function Distinct() {
  distinctRenders += 1
  const [value, set] = useDistinctState(0)
  setDistinct = set
  return <text>{String(value)}</text>
}
const distinct = await testRender(<Distinct />, { width: 10, height: 2 })
await act(async () => {
  setDistinct(1)
})
const afterChange = distinctRenders
for (let i = 0; i < 3; i++)
  await act(async () => {
    setDistinct(1)
    setDistinct((value) => value)
  })
assert.strictEqual(distinctRenders, afterChange, 'an equal value does not render')
await act(async () => {
  setDistinct((value) => value + 1)
  setDistinct((value) => value + 1)
})
assert(distinct.captureCharFrame().includes('3'), 'updaters queued together each see the last')

console.log('liveTurnSmoke: ok')
process.exit(0)

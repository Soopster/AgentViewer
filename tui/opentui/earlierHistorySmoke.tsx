/** @jsxImportSource @opentui/react */
// A compacted Claude session shows only what followed its newest compaction,
// with a strip above it that loads the rest; the palette command does the same.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildThreadedMessages } from '../../lib/threading'
import { formatTranscriptCards } from '../format'
import type { HistoryView } from '../../lib/earlierHistory'
import type { Session, SessionMessage } from '../../lib/types'
import { wantTuiEarlierHistory } from '../../lib/tui/reads'
import { buildDisplayRows } from './transcriptDisplay'
import { TranscriptPages } from './transcriptPages'
import { testRender, act } from './testRender'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-earlier-history-')))
const session: Session = { sessionId: 'earlier-history', provider: 'claude', cwd: process.cwd(), summary: 'Compacted', lastModified: 1700000000000 }
const row = (uuid: string, type: 'user' | 'assistant', content: unknown) =>
  ({
    type,
    uuid,
    session_id: session.sessionId,
    parent_tool_use_id: null,
    message: { role: type, content },
  }) as SessionMessage
const earlier = [row('e1', 'user', 'OLDEST PROMPT'), row('e2', 'assistant', 'oldest reply')]
const tail = [
  row('s', 'user', 'This session is being continued from a previous conversation that ran out of context.'),
  row('p', 'user', 'NEWEST PROMPT'),
  row('r', 'assistant', 'newest reply'),
]
let loaded = false
let view: HistoryView = { cursors: ['s'], from: 0, to: 0 }

// An unfocused window reads pages, not the transcript, so the pages have to say it.
const page = async (messages: SessionMessage[], provider: Session['provider'], count: number | 'all') => {
  const query = {
    session: { ...session, provider },
    revision: 1,
    generation: 0,
    density: 'balanced' as const,
    showToolCalls: true,
    count,
    scrollback: count === 'all' ? undefined : { showThinking: true, showSubagents: true },
  }
  const pages = new TranscriptPages()
  const read = () => pages.read('k', query, () => buildDisplayRows(messages, query))
  const flags = [Boolean((await read()).earlierHidden), Boolean((await read()).earlierHidden)]
  pages.clear()
  return flags
}
for (const count of ['all', 1] as const) {
  assert.deepEqual(await page(tail, 'claude', count), [true, true], `a page of ${count} hid that earlier messages exist`)
  assert.deepEqual(await page(earlier, 'claude', count), [false, false], 'an uncompacted session was marked')
  assert.deepEqual(await page(tail, 'codex', count), [false, false], 'another provider was marked')
}
const detailOf = (rawMessages: SessionMessage[]) => {
  const threadedMessages = buildThreadedMessages(rawMessages)
  return {
    info: session,
    rawMessages,
    threadedMessages,
    transcriptCards: formatTranscriptCards(threadedMessages),
    transcriptCardsDensity: 'balanced' as const,
    transcriptCardsShowToolCalls: true,
    contextUsage: null,
  }
}
const specifier = 'bun:test'
const { mock } = (await import(specifier)) as { mock: { module: (name: string, factory: () => unknown) => void } }
const client = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...client,
  readTuiSessionsAsync: async () => [session],
  readTuiSessionDetailAsync: async () => detailOf(loaded ? [...earlier, ...tail] : tail),
  warmTranscriptAsync: async () => {},
}))
const threading = await import('./threadingWorkerClient')
const asked: string[] = [],
  directions: string[] = []
let failing = true
mock.module('./threadingWorkerClient', () => ({
  ...threading,
  loadTuiEarlierHistoryAsync: async (target: Session, direction = 'earlier') => {
    directions.push(direction)
    asked.push(target.sessionId)
    if (failing) throw new Error('store unreadable')
    await new Promise((resolve) => setTimeout(resolve, 400))
    wantTuiEarlierHistory(target, view)
    loaded = true
    return { added: earlier.length, view }
  },
}))
const metadata = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadata, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiProvider: async () => 'claude',
  readTuiTranscriptView: async () => 'stream',
  readTuiSessions: async () => [session],
  readTuiSessionDetail: async () => detailOf(tail),
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({ agents: [], models: [] }),
  readTuiSessionReaderState: async () => null,
  writeTuiSessionReaderState: async () => {},
}))
const { default: App } = await import('./App')
const setup = await testRender(<App />, { width: 140, height: 44, kittyKeyboard: true })
const settle = async (ms = 250) => {
  const until = performance.now() + ms
  while (performance.now() < until)
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 8))
    })
}
const frame = () => setup.captureCharFrame()
await settle(1800)
assert(frame().includes('NEWEST PROMPT'), frame())
assert(!frame().includes('OLDEST PROMPT'), 'earlier history showed before it was asked for')
if (process.env.SHOW) console.log(frame())

await act(async () => {
  setup.mockInput.pressKey('?')
})
await settle(300)
assert(setup.renderer.root.findDescendantById('command-palette'), 'the palette did not open')
for (const letter of 'Load earlier')
  await act(async () => {
    setup.mockInput.pressKey(letter)
  })
await settle(300)
assert(frame().includes('Load earlier history'), `the command is not listed:\n${frame()}`)
await act(async () => {
  setup.mockInput.pressEnter()
})
await settle(500)
assert.deepEqual(asked, ['earlier-history'], 'the command did not ask for the history')
assert(!frame().includes('OLDEST PROMPT'))

// The failure left the strip, so it can be tried again there.
const press = async () => {
  const button = setup.renderer.root.findDescendantById('earlier-history-load')
  assert(button, `no control to load earlier messages:\n${frame()}`)
  await act(async () => {
    await setup.mockMouse.click(button.x + 3, button.y)
  })
}
assert(frame().includes('Load earlier messages'), frame())
failing = false
await press()
await settle(150)
assert(frame().includes('Loading…'), `nothing says it is loading:\n${frame()}`)
await settle(1800)
assert.equal(asked.length, 2, 'the click did not ask for the history')
assert(frame().includes('OLDEST PROMPT'), `the earlier history did not appear:\n${frame()}`)
assert(frame().includes('NEWEST PROMPT'), 'the newest prompt went away')
assert(!setup.renderer.root.findDescendantById('earlier-history-strip'), 'the strip stayed after everything was loaded')

// Far enough back, the parts nearest the end are put away; the same strip brings them back.
view = { cursors: ['s', 'b', 'c', 'd'], from: 1, to: 3 }
await act(async () => {
  setup.mockInput.pressKey('?')
})
await settle(300)
for (const letter of 'Load earlier')
  await act(async () => {
    setup.mockInput.pressKey(letter)
  })
await settle(300)
await act(async () => {
  setup.mockInput.pressEnter()
})
await settle(1500)
assert(frame().includes('↓ Load later (1 put away)'), `nothing says a later part was put away:\n${frame()}`)
assert(!frame().includes('Load earlier messages'), 'the start of the conversation offered more')
const forward = setup.renderer.root.findDescendantById('later-history-load')!
view = { cursors: ['s', 'b', 'c', 'd'], from: 0, to: 2 }
await act(async () => {
  await setup.mockMouse.click(forward.x + 3, forward.y)
})
await settle(1500)
assert.equal(directions.at(-1), 'later')
assert(frame().includes('Load earlier messages') && !frame().includes('Load later'), frame())
if (process.env.SHOW) console.log(frame())
await act(async () => {
  setup.renderer.destroy()
})
console.log('earlierHistorySmoke: OK')
process.exit(0)

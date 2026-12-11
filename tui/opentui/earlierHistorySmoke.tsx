/** @jsxImportSource @opentui/react */
// "Load earlier history" in the palette: a compacted Claude session shows only
// what followed its newest compaction until asked, and then shows the rest.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildThreadedMessages } from '../../lib/threading'
import { formatTranscriptCards } from '../format'
import type { Session, SessionMessage } from '../../lib/types'
import { testRender, act } from './testRender'

process.chdir(mkdtempSync(path.join(tmpdir(), 'agent-viewer-earlier-history-')))
const session: Session = { sessionId: 'earlier-history', provider: 'claude', cwd: process.cwd(), summary: 'Compacted', lastModified: 1700000000000 }
const row = (uuid: string, type: 'user' | 'assistant', content: unknown) => ({
  type, uuid, session_id: session.sessionId, parent_tool_use_id: null, message: { role: type, content },
}) as SessionMessage
const earlier = [row('e1', 'user', 'OLDEST PROMPT'), row('e2', 'assistant', 'oldest reply')]
const tail = [
  row('s', 'user', 'This session is being continued from a previous conversation that ran out of context.'),
  row('p', 'user', 'NEWEST PROMPT'), row('r', 'assistant', 'newest reply'),
]
let loaded = false
const detailOf = (rawMessages: SessionMessage[]) => {
  const threadedMessages = buildThreadedMessages(rawMessages)
  return { info: session, rawMessages, threadedMessages, transcriptCards: formatTranscriptCards(threadedMessages),
    transcriptCardsDensity: 'balanced' as const, transcriptCardsShowToolCalls: true, contextUsage: null }
}
const specifier = 'bun:test'
const { mock } = await import(specifier) as { mock: { module: (name: string, factory: () => unknown) => void } }
const client = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({ ...client,
  readTuiSessionsAsync: async () => [session],
  readTuiSessionDetailAsync: async () => detailOf(loaded ? [...earlier, ...tail] : tail),
  warmTranscriptAsync: async () => {},
}))
const threading = await import('./threadingWorkerClient')
const asked: string[] = []
mock.module('./threadingWorkerClient', () => ({ ...threading,
  loadTuiEarlierHistoryAsync: async (target: Session) => { asked.push(target.sessionId); loaded = true; return earlier.length },
}))
const metadata = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadata, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({ ...service,
  readTuiProvider: async () => 'claude', readTuiTranscriptView: async () => 'stream',
  readTuiSessions: async () => [session], readTuiSessionDetail: async () => detailOf(tail),
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [], prewarmTuiSession: async () => {},
  readTuiSlashCommands: async () => [], readTuiComposerOptions: async () => ({ agents: [], models: [] }),
  readTuiSessionReaderState: async () => null, writeTuiSessionReaderState: async () => {},
}))
const { default: App } = await import('./App')
const setup = await testRender(<App />, { width: 140, height: 44, kittyKeyboard: true })
const settle = async (ms = 250) => {
  const until = performance.now() + ms
  while (performance.now() < until) await act(async () => { await setup.flush(); await new Promise((resolve) => setTimeout(resolve, 8)) })
}
const frame = () => setup.captureCharFrame()
await settle(1800)
assert(frame().includes('NEWEST PROMPT'), frame())
assert(!frame().includes('OLDEST PROMPT'), 'earlier history showed before it was asked for')

await act(async () => { setup.mockInput.pressKey('?') })
await settle(300)
assert(setup.renderer.root.findDescendantById('command-palette'), 'the palette did not open')
for (const letter of 'Load earlier') await act(async () => { setup.mockInput.pressKey(letter) })
await settle(300)
assert(frame().includes('Load earlier history'), `the command is not listed:\n${frame()}`)
await act(async () => { setup.mockInput.pressEnter() })
await settle(1500)
assert.deepEqual(asked, ['earlier-history'], 'the command did not ask for the history')
assert(frame().includes('OLDEST PROMPT'), `the earlier history did not appear:\n${frame()}`)
assert(frame().includes('NEWEST PROMPT'), 'the newest prompt went away')
await act(async () => { setup.renderer.destroy() })
console.log('earlierHistorySmoke: OK')
process.exit(0)

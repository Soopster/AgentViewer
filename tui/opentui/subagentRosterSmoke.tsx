/** @jsxImportSource @opentui/react */
// Sub-agents at work: the registry built from Claude's task events, and the roster and the
// "waiting" row in the real app, both of which are View Studio settings and nothing else.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readWorkingSubagent } from '../../lib/claudeWorkingSubagents'
import { clearClaudeSubagents, listLiveSubagents, noteClaudeSubagentMessage, subagentsOfExternalSession } from '../../lib/liveSubagents'
import { subagentActivityOfTool, type LiveSubagent, type LiveSubagentSession } from '../../lib/subagentActivity'
import { buildThreadedMessages } from '../../lib/threading'
import type { Session, SessionMessage } from '../../lib/types'
import { formatTranscriptCards } from '../format'
import { BUILTIN_VIEW_SPECS } from '../viewSpec'
import { testRender, act } from './testRender'

const note = (subtype: string, fields: object, sessionId = 's', instance = 'claude') =>
  noteClaudeSubagentMessage(sessionId, instance, { type: 'system', subtype, ...fields })
const agents = () => listLiveSubagents().flatMap((entry) => entry.agents)
const started = (id: string, extra: object = {}) =>
  note('task_started', { task_id: id, task_type: 'local_agent', subagent_type: 'general-purpose', description: `Task ${id}`, ...extra })
started('a')
started('b', { is_backgrounded: true })
started('c', { ambient: true })
started('d', { task_type: 'local_bash' })
assert.deepEqual(
  agents().map((agent) => agent.id),
  ['a', 'b'],
  "only agents doing the session's work are listed",
)
note('task_progress', { task_id: 'a', description: 'Task a', summary: 'Reading\n\u001b[31m the lockfile' })
assert.equal(agents()[0]!.activity, 'Reading [31m the lockfile', 'the summary replaces the task, on one line and without control characters')
note('task_progress', { task_id: 'a', description: 'Task a' })
assert.equal(agents()[0]!.activity, 'Reading [31m the lockfile', 'progress without a summary keeps the last one')
note('background_tasks_changed', { tasks: [{ task_id: 'e', task_type: 'local_agent', subagent_type: 'Explore', description: 'Look' }] })
assert.deepEqual(
  agents().map((agent) => agent.id),
  ['a', 'e'],
  'the background set drops b, adds e and leaves a foreground agent alone',
)
note('task_updated', { task_id: 'a', patch: { status: 'completed' } })
note('task_notification', { task_id: 'e', status: 'completed' })
assert.deepEqual(listLiveSubagents(), [], 'a session with no agents left is forgotten')
started('x')
note('task_started', { task_id: 'y', task_type: 'local_agent' }, 's', 'work')
clearClaudeSubagents('s', 'claude')
assert.deepEqual(
  listLiveSubagents().map((entry) => entry.providerInstanceId),
  ['work'],
  'two accounts do not share a session',
)
clearClaudeSubagents('s', 'work')

// A chat another program runs: what its agents have saved says who is at work.
const now = Date.parse('2026-12-27T10:00:00Z')
const saved = (type: string, content: unknown, stop?: string | null, at = now - 5_000) => ({
  type,
  timestamp: new Date(at).toISOString(),
  message: { content, stop_reason: stop },
})
const bash = [{ type: 'tool_use', name: 'Bash', input: { command: 'ls', description: 'List files' } }]
const result = [{ type: 'tool_result', content: 'ok' }]
assert.equal(
  readWorkingSubagent([saved('user', 'task'), saved('assistant', bash, 'tool_use'), saved('user', result)], now)?.activity,
  'List files',
  'between tools it is still on the last one',
)
assert.equal(readWorkingSubagent([saved('user', 'task')], now)?.activity, '', 'an agent that has only been asked is at work')
assert.equal(
  readWorkingSubagent([saved('assistant', bash, 'tool_use'), saved('assistant', [{ type: 'text', text: 'done' }], 'end_turn')], now),
  null,
  'a finished turn',
)
assert.equal(readWorkingSubagent([saved('user', [{ type: 'text', text: '[Request interrupted by user]' }])], now), null, 'an interrupted agent')
assert.equal(readWorkingSubagent([saved('assistant', bash, 'tool_use', now - 13 * 60_000)], now), null, 'one whose program was killed')
assert.equal(subagentActivityOfTool('Edit', { file_path: '/a/b/claudeShellEdits.ts' }), 'Editing claudeShellEdits.ts')
assert.equal(subagentActivityOfTool('Bash', { command: 'cd /x && npm test' }), 'Running npm test')

const stored = async () => [{ id: 'z', type: 'Explore', activity: 'Reading', lastAt: Date.now() - 1_000 }]
assert.deepEqual(await subagentsOfExternalSession('outside', 'claude', stored), [{ id: 'z', type: 'Explore', activity: 'Reading' }])
noteClaudeSubagentMessage('ours', 'claude', { type: 'assistant' })
assert.deepEqual(await subagentsOfExternalSession('ours', 'claude', stored), [], 'a session run here is heard live, never guessed at')
clearClaudeSubagents('ours', 'claude')
assert.deepEqual(await subagentsOfExternalSession('ours', 'claude', stored), [], 'agents end with the process that ran them')
assert.equal(
  (await subagentsOfExternalSession('ours', 'claude', async () => [{ ...(await stored())[0]!, lastAt: Date.now() + 5 }])).length,
  1,
  'and it may be continued elsewhere',
)

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-roster-')))
const session: Session = { sessionId: 'roster', provider: 'claude', cwd: process.cwd(), summary: 'Roster', lastModified: 1700000000000 }
const row = (uuid: string, type: 'user' | 'assistant', content: string) =>
  ({
    type,
    uuid,
    session_id: session.sessionId,
    parent_tool_use_id: null,
    message: { role: type, content },
  }) as SessionMessage
const rawMessages = [row('p1', 'user', 'PROMPT'), row('r1', 'assistant', 'LAST REPLY')]
const threadedMessages = buildThreadedMessages(rawMessages)
const detail = {
  info: session,
  rawMessages,
  threadedMessages,
  transcriptCards: formatTranscriptCards(threadedMessages),
  transcriptCardsDensity: 'dense' as const,
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
}
let live: LiveSubagentSession[] | undefined
// Read when the chat is opened, so the app starts on another program's agents.
let external: LiveSubagent[] = [{ id: 'ext', type: 'Explore', activity: 'Reading a file' }]
const working = (count: number, activity = 'Searching inputPerf.tsx'): LiveSubagentSession[] => [
  {
    sessionId: session.sessionId,
    provider: 'claude',
    agents: Array.from({ length: count }, (_, index) => ({
      id: `agent${index}`,
      type: index ? 'Explore' : 'general-purpose',
      activity: `${activity} ${index}`,
    })),
  },
]
const specifier = 'bun:test'
const { mock } = (await import(specifier)) as { mock: { module: (name: string, factory: () => unknown) => void } }
const client = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...client,
  readTuiSessionsAsync: async () => [session],
  readTuiSessionDetailAsync: async () => detail,
  readTuiWorkingSubagentsAsync: async () => external,
  warmTranscriptAsync: async () => {},
}))
const metadata = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadata, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiProvider: async () => 'claude',
  readTuiTranscriptView: async () => 'claude-code',
  readTuiSessions: async () => [session],
  readTuiSessionDetail: async () => detail,
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [], subagents: live }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({ agents: [], models: [] }),
  readTuiSessionReaderState: async () => null,
  writeTuiSessionReaderState: async () => {},
}))
const { default: App, readRootRenderCount } = await import('./App')
const { registerSubagentRowOpener } = await import('./app/windowCardActions')
const setup = await testRender(<App />, { width: 130, height: 48, kittyKeyboard: true })
const settle = async (ms = 250) => {
  const until = performance.now() + ms
  while (performance.now() < until)
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 8))
    })
}
const until = async (what: string, ready: () => boolean) => {
  const deadline = performance.now() + 12_000
  while (!ready()) {
    assert.ok(performance.now() < deadline, `${what}\n${setup.captureCharFrame()}`)
    await settle(60)
  }
}
const node = (id: string) => setup.renderer.root.findDescendantById(id)
const frame = () => setup.captureCharFrame()
const line = (needle: string) =>
  frame()
    .split('\n')
    .findIndex((text) => text.includes(needle))

await until('the transcript opens', () => frame().includes('LAST REPLY'))
await until("another program's agent is listed", () => /○ Explore {2}Reading a file/.test(frame()))
await until('its transcript ends in a reply, so its turn is over', () => /Waiting for 1 background agent to finish/.test(frame()))
external = []
await until('and leaves when it is done', () => !node('subagent-roster'))
await settle(600)
assert.ok(!node('subagent-roster'), 'a daemon that reports no agents draws none')
const dockTop = () => node('composer-dock')?.y ?? -1
const before = dockTop()

live = working(2)
await until('the roster appears', () => Boolean(node('subagent-roster')))
await settle()
assert.match(frame(), /● main/)
assert.match(frame(), /○ general-purpose {2}Searching inputPerf\.tsx 0/)
assert.match(frame(), /○ Explore {10}Searching inputPerf\.tsx 1/, 'activities line up')
assert.match(frame(), /Waiting for 2 background agents to finish/)
assert.ok(line('Waiting for 2') > line('LAST REPLY') && line('● main') > line('Waiting for 2'), 'the reply, the waiting row, then the roster')
const roster = node('subagent-roster')!
assert.equal(roster.height, 4)
assert.ok(roster.y + roster.height <= 48, 'the roster is on the screen')
assert.equal(before - dockTop(), 4, "the transcript gives up exactly the roster's rows")
assert.ok(!node('subagent-strip'), 'the list replaces the row over the transcript')

const renders = readRootRenderCount()
live = working(2, 'Editing in copy')
await until('a new summary is drawn', () => frame().includes('Editing in copy 1'))
assert.equal(readRootRenderCount(), renders, 'a new summary does not render the root')

const opened: string[] = []
registerSubagentRowOpener((_parent, entry) => {
  opened.push(entry.threadId)
})
await act(async () => {
  await setup.mockMouse.click(roster.x + 8, line('○ Explore'))
})
assert.deepEqual(opened, ['agent1'], 'a click opens that agent')

live = working(9)
await until('the rest are counted', () => frame().includes('+4 more'))
live = working(1)
await until('one agent', () => frame().includes('Waiting for 1 background agent to finish'))

// Only the settings decide: the shipped presets differ in nothing the app reads by name.
const { agentList, agentWaiting, subagentGlyphs } = BUILTIN_VIEW_SPECS['claude-code']
assert.deepEqual([agentList, agentWaiting, subagentGlyphs], ['list', true, 'circles'])
assert.deepEqual([BUILTIN_VIEW_SPECS.stream.agentList, BUILTIN_VIEW_SPECS.stream.agentWaiting], ['strip', false])
live = []
await until('finished agents leave', () => !node('subagent-roster') && !frame().includes('Waiting for'))
await settle()
assert.equal(dockTop(), before, 'and the transcript has its rows back')
console.log('subagent roster smoke passed')
process.exit(0)

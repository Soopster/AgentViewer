/** @jsxImportSource @opentui/react */
// The Phone view in the whole app: folded steps with a counted failure, a sub-agent left out of the fold, a notice that is
// not a prompt, a code panel and a stacked table. PHONE_VIEW_FRAME=<file> writes the painted cells as HTML to look at.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildThreadedMessages } from '../../lib/threading'
import { formatTranscriptCards } from '../format'
import type { Session, SessionMessage } from '../../lib/types'
import { testRender, act } from './testRender'

const view = 'phone'
// A fixed basename: the spaces bar names the workspace after its directory.
const workdir = path.join(mkdtempSync(path.join(tmpdir(), 'brumby-phone-view-')), 'parity')
mkdirSync(workdir)
process.chdir(workdir)

const session: Session = {
  sessionId: 'view-parity',
  provider: 'claude',
  cwd: '/srv/parity',
  summary: 'View parity',
  lastModified: 1_600_000_000_000,
}
let n = 0
const at = (minute: number) => `2020-09-13T12:${String(minute).padStart(2, '0')}:00.000Z`
const message = (type: 'user' | 'assistant', content: unknown, minute: number): SessionMessage => ({
  type,
  uuid: `parity-${(n += 1)}`,
  session_id: session.sessionId,
  parent_tool_use_id: null,
  timestamp: at(minute),
  message: { role: type, content } as SessionMessage['message'],
})
const step = (id: string, name: string, input: Record<string, unknown>, result: string, failed = false) => [
  message('assistant', [{ type: 'tool_use', id, name, input }], 2),
  message('user', [{ type: 'tool_result', tool_use_id: id, content: result, is_error: failed }], 2),
]
const edit = { file_path: '/srv/parity/lib/pool.ts', old_string: 'const a = 1\n', new_string: 'const a = 2\n' }
const rawMessages: SessionMessage[] = [
  message('user', 'Why does the pool **respawn** after a model change?', 0),
  message('assistant', 'It does not. Let me show you.', 1),
  ...step('read', 'Read', { file_path: '/srv/parity/README.md' }, '# Parity'),
  ...step('edit-1', 'Edit', edit, 'The file has been updated.'),
  ...step('edit-2', 'Edit', edit, 'The file has been updated.'),
  ...step('build', 'Bash', { command: 'npm run build' }, 'exit code 1', true),
  ...step('agent', 'Agent', { description: 'Check the tests', prompt: 'Check the tests' }, 'All tests pass.'),
  message('user', '<task-notification><task-id>check</task-id><status>failed</status><summary>Background command failed</summary></task-notification>', 3),
  message('assistant', 'One more edit.', 3),
  ...step('edit-3', 'Edit', edit, 'The file has been updated.'),
  message(
    'assistant',
    'The answer is a **constant**.\n\n```ts\nexport const answer = 42\n```\n\n' +
      '| Provider | What it reads | How it resumes | Where it keeps history | What it cannot do yet |\n| --- | --- | --- | --- | --- |\n' +
      '| Claude | sessions through its own SDK | with the folder it started in | in its own store on this computer | list the sessions of another machine |',
    4,
  ),
]
const threadedMessages = buildThreadedMessages(rawMessages)
const transcriptCards = formatTranscriptCards(threadedMessages)
const detail = {
  info: session,
  rawMessages,
  threadedMessages,
  transcriptCards,
  transcriptCardsDensity: 'balanced' as const,
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
}

const specifier = 'bun:test'
const { mock } = (await import(specifier)) as { mock: { module: (name: string, factory: () => unknown) => void } }
const client = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...client,
  readTuiSessionsAsync: async () => [session],
  readTuiSessionDetailAsync: async () => detail,
  warmTranscriptAsync: async () => {},
}))
const metadata = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadata, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiProvider: async () => 'claude',
  readTuiTranscriptView: async () => view,
  writeTuiTranscriptView: async () => {},
  readTuiSessions: async () => [session],
  readTuiSessionDetail: async () => detail,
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
const setup = await testRender(<App />, { width: 220, height: 54, kittyKeyboard: true })
const settle = async (ms = 250) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

const lines = () =>
  setup
    .captureCharFrame()
    .split('\n')
    .map((line) => line.trimEnd())
function writeHtml(file: string) {
  const hex = (c: { r: number; g: number; b: number } | null | undefined) =>
    c
      ? `#${[c.r, c.g, c.b]
          .map((x) =>
            Math.round(x * 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')}`
      : 'inherit'
  const rows = setup
    .captureSpans()
    .lines.map((line) =>
      line.spans
        .map(
          (span) =>
            `<span style="color:${hex(span.fg)};background:${hex(span.bg)};${(span.attributes ?? 0) & 1 ? 'font-weight:700' : ''}">${span.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`,
        )
        .join(''),
    )
  writeFileSync(file, `<meta charset="utf-8"><pre style="font:14px/18px Menlo;margin:0">${rows.join('\n')}</pre>`)
}
try {
  await settle(2500)
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(1200)
  if (process.env.PHONE_VIEW_FRAME) writeHtml(process.env.PHONE_VIEW_FRAME)
  const frame = lines().join('\n')
  assert.match(frame, /Read 1 file, edited 1 file, ran 1 shell command/, `one line for the whole run\n${frame}`)
  assert.match(frame, /^[^\n]*\s{2}Edited 1 file\s*$/m, 'a lone edit folds like a run')
  const start = (text: string) =>
    frame
      .split('\n')
      .find((line) => line.includes(text))!
      .indexOf(text)
  assert.equal(start('Edited 1 file') - start('One more edit.'), 2, 'tool rows share the column of the text')
  assert.match(frame, /1 failed/, 'a failure is counted, not hidden')
  assert.match(frame, /Check the tests/, 'the sub-agent keeps its own row')
  assert.match(frame, /● Background command failed/, 'a notice is a row with its status')
  assert.match(frame, / ts\s*\n.*export const answer = 42/, 'code sits under its language')
  assert.match(frame, /Where it keeps history\s+in its own store/, 'the wide table is stacked')
  assert.doesNotMatch(frame, /❯ Why does|• It does not/, 'no markers')
  // Expand-all belongs to the view it was pressed in.
  act(() => {
    setup.mockInput.pressKey('e')
  })
  await settle(600)
  assert.match(lines().join('\n'), /@@ -1,2 \+1,2 @@/, 'e opens every run')
  // `v` belongs to an open diff, so the view menu is opened from the command palette.
  await act(async () => {
    await setup.mockMouse.click(lines()[0]!.indexOf('Commands') + 2, 0)
  })
  await settle()
  await act(async () => {
    await setup.mockInput.typeText('Switch transcript view')
  })
  await settle()
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle()
  assert.match(lines().join('\n'), /Conversation/i, 'the view menu is open')
  act(() => {
    setup.mockInput.pressArrow('up')
  })
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(800)
  assert.doesNotMatch(lines().join('\n'), /@@ -1,2 \+1,2 @@/, 'the next view starts folded')
} finally {
  await act(async () => setup.renderer.destroy())
}
console.log('Phone view passed: folded steps, sub-agent, notice, code panel and stacked table')
process.exit(0)

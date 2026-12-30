/** @jsxImportSource @opentui/react */
// Comprehension debt in the TUI: the plugin view over a stand-in report draws
// the totals, opens a file at its longest unread run, marks a file read only on
// the second press, and groups by directory.
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import type { ComprehensionReport } from '../../lib/comprehension/model'

const report: ComprehensionReport = {
  repoRoot: '/repo',
  generatedAt: Date.now(),
  files: [
    {
      path: 'src/never.ts',
      agentLines: 40,
      unseenLines: 40,
      unseenRuns: [{ start: 9, end: 48 }],
      newestAgentEditAt: Date.now() - 3_600_000,
      topProvider: 'codex',
    },
    { path: 'src/half.ts', agentLines: 20, unseenLines: 10, unseenRuns: [{ start: 4, end: 13 }], newestAgentEditAt: null, topProvider: 'claude' },
    { path: 'lib/read.ts', agentLines: 8, unseenLines: 0, unseenRuns: [], newestAgentEditAt: null, topProvider: 'claude' },
  ],
  totals: { agentLines: 68, unseenLines: 50, files: 3, filesFullyUnseen: 1 },
  seenRecords: 18,
}
const opened: string[] = []
const marked: string[] = []
const { module } = await import('../../plugins/comprehension/tui')
const View = module.views.comprehension!
let keys: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => unknown) | null = null
const view = await testRender(
  <View
    pluginId="comprehension"
    surfaceId="comprehension"
    instanceId="c"
    placement="overlay"
    target={{ sessionKey: null, cwd: '/repo' }}
    theme={DARK_THEME}
    accent={DARK_THEME.cyan}
    syntaxStyle={null}
    width={130}
    height={30}
    focused
    zIndex={60}
    services={{
      comprehension: {
        report: async () => report,
        markRead: async (file) => {
          marked.push(file)
        },
      },
      repository: { cwd: '/repo', sessionId: null },
      'open-file': {
        open: (path, line) => {
          opened.push(`${path}:${line}`)
        },
      },
      notices: { show: () => {} },
    }}
    useState={((name: string, initial: unknown) => React.useState(initial)) as never}
    onDispose={() => () => {}}
    registerKeys={(handler) => {
      keys = handler as never
    }}
    setCapture={() => {}}
    runCommand={() => false}
    close={() => {}}
  />,
  { width: 130, height: 30 },
)
const press = async (sequence: string, name = sequence) => {
  await act(async () => {
    keys?.({ name, sequence, ctrl: false, shift: false })
  })
  await act(async () => {
    await view.flush()
  })
}
const waitFor = async (what: string, predicate: (frame: string) => boolean) => {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline && !predicate(view.captureCharFrame())) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    await act(async () => {
      await view.flush()
    })
  }
  assert(predicate(view.captureCharFrame()), `${what}:\n${view.captureCharFrame()}`)
}
try {
  await waitFor(
    'totals',
    (frame) => frame.includes('50 of 68 agent-written lines') && frame.includes('(74%)') && frame.includes('1 of 3 files not read at all'),
  )
  if (process.env.SHOW) console.log(view.captureCharFrame())
  // r once arms, r again marks.
  await press('j')
  await press('r')
  await waitFor('armed', (frame) => frame.includes('r again marks src/half.ts read'))
  assert.deepEqual(marked, [], 'one press marked a file read')
  await press('r')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  assert.deepEqual(marked, ['/repo/src/half.ts'])
  // Enter opens at the first line of the longest unread run (1-based).
  await press('\r', 'return')
  assert.deepEqual(opened, ['/repo/src/half.ts:5'])
  await press('d')
  await waitFor('directories', (frame) => frame.includes('src/ (2)') && frame.includes('lib/ (1)'))
  console.log('Comprehension TUI: totals, open at the unread run, two-press mark read, directories.')
} finally {
  act(() => view.renderer.destroy())
}
process.exit(0)

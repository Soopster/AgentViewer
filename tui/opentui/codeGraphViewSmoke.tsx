/** @jsxImportSource @opentui/react */
// Code Graph in the TUI: the plugin view over a stand-in service shows the index size and what could not be
// indexed, lists hot spots with how much an agent wrote, searches, opens a symbol's report, and syncs.
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import type { CodeGraphService } from '../../lib/plugins/codeGraph'

const calls: string[] = []
const row = (qname: string, path: string, line: number) => ({ id: `${path}#${qname}`, qname, kind: 'function' as const, path, line, signature: qname })
const hotFixture = [
  { ...row('Session.open', 'src/session.ts', 10), dependents: 31, files: 12, agentShare: 0.75, model: 'claude-opus-5-5', sessionTitle: null },
  { ...row('log', 'src/log.ts', 3), dependents: 12, files: 5, agentShare: null, model: null, sessionTitle: null },
]
const service: CodeGraphService = {
  status: async () => ({
    root: '/repo',
    indexed: true,
    files: 12,
    symbols: 240,
    edges: 600,
    heuristicEdges: 90,
    languages: { typescript: 10, csharp: 2 },
    unindexed: [{ path: 'src/broken.ts', status: 'syntax-errors', reason: 'syntax errors' }],
    unindexedTotal: 1,
    indexedAt: Date.now(),
    schemaVersion: 1,
  }),
  hotSpots: async (_cwd, _signal, options) => {
    calls.push(`hot:${options?.includeTests ? 'tests' : 'product'}`)
    return options?.includeTests
      ? [
          ...hotFixture,
          ...Array.from({ length: 60 }, (_, i) => ({
            ...row(`helper${i}`, `src/h${i}.ts`, i + 1),
            dependents: 60 - i,
            files: 3,
            agentShare: 0,
            model: null,
            sessionTitle: null,
          })),
        ]
      : hotFixture
  },
  overview: async () => ({
    languages: [
      { language: 'typescript', files: 10, symbols: 200 },
      { language: 'csharp', files: 2, symbols: 40 },
    ],
    areas: [
      { path: 'src/', files: 8, symbols: 180 },
      { path: 'lib/', files: 4, symbols: 60 },
    ],
    subsystems: [{ label: 'src/ · around Session.open', files: 8, symbols: 180, cohesion: 0.8, core: ['Session.open', 'log'] }],
    parsedShare: 0.92,
  }),
  search: async (_cwd, query) => {
    calls.push(`search:${query}`)
    return [row('Widget.render', 'src/widget.ts', 7)]
  },
  report: async (_cwd, tool, symbol) => {
    calls.push(`${tool}:${symbol}`)
    return `Callers of ${symbol} (1)\n  main [function] src/main.ts:1 (line 1)\n~ = linked by name only, not by scope.`
  },
  sync: async (_cwd, force) => {
    calls.push(`sync:${force}`)
    return { parsed: 1, removed: 0, durationMs: 5 }
  },
}
const { module } = await import('../../plugins/code-graph/tui')
const CodeGraph = module.views['code-graph']!
let keys: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => unknown) | null = null
const press = async (sequence: string, name = sequence) => {
  await act(async () => {
    keys?.({ name, sequence, ctrl: false, shift: false })
  })
  await act(async () => {
    await view.flush()
  })
}
const view = await testRender(
  <CodeGraph
    pluginId="code-graph"
    surfaceId="code-graph"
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
    services={{ 'code-graph': service, repository: { cwd: '/repo', sessionId: null } } as never}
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
  await waitFor('overview', (frame) => frame.includes('12 files · 240 symbols · 510 links by scope · 90 by name · 1 unparsed'))
  await waitFor('hot spots on the overview', (frame) => frame.includes('Session.open'))
  if (process.env.SHOW) console.log(view.captureCharFrame())
  const overview = view.captureCharFrame()
  assert(
    overview.includes('85% of links resolved by scope') && overview.includes('15% by name only') && overview.includes('92% of files parsed'),
    `trust line:\n${overview}`,
  )
  assert(overview.includes('typescript') && overview.includes('around Session.open') && overview.includes('8 files'), `languages and areas:\n${overview}`)
  assert(
    overview.includes('1 files not cleanly indexed') && overview.includes('unknown, not absent') && overview.includes('broken.ts'),
    `unindexed files are not named:\n${overview}`,
  )
  // The overview's own list is selectable: ⏎ opens the symbol.
  await press('\r', 'return')
  await waitFor('node report from the overview', () => calls.includes('node:Session.open'))
  await press('\u001b', 'escape')
  await press('2')
  await waitFor('hot spots', (frame) => frame.includes('Session.open') && frame.includes('75%') && frame.includes('claude-opus-5-5'))
  assert(view.captureCharFrame().includes('   ?'), 'a symbol provenance could not attribute must read ?, not 0%')
  assert(
    view.captureCharFrame().includes('used by 31 symbols in 12 files') && view.captureCharFrame().includes('used by'),
    'the selected row says who uses it, in how many files',
  )
  assert.ok(calls.includes('hot:product'), 'hot spots leave test code out by default')
  await press('t')
  await waitFor('tests included', (frame) => calls.includes('hot:tests') && frame.includes('helper0'))
  // A long list shows a scrollbar, and moving down scrolls it.
  const long = view.captureCharFrame()
  assert(long.includes('█') && long.includes('│'), `a long list needs a scrollbar:\n${long}`)
  assert(!long.includes('helper40'), 'the window must not hold the whole list')
  for (let i = 0; i < 45; i++) await press('j')
  await waitFor('scrolled to helper40', (frame) => frame.includes('helper40'))
  if (process.env.SHOW) console.log(view.captureCharFrame())
  await press('t')
  await waitFor('product only again', (frame) => !frame.includes('helper40') && frame.includes('Session.open'))
  await press('c')
  await waitFor('callers report', (frame) => frame.includes('Callers of Session.open (1)'))
  assert.ok(calls.includes('callers:Session.open'))
  await press('\u001b', 'escape')
  await waitFor('back to the list', (frame) => !frame.includes('Callers of Session.open') && frame.includes('log'))
  await press('r')
  await waitFor('sync ran', () => calls.includes('sync:false'))
  await press('R')
  await waitFor('rebuild ran', () => calls.includes('sync:true'))
  console.log('Code Graph TUI: status, unindexed files, hot spots with authorship, report, back, sync and rebuild.')
} finally {
  act(() => view.renderer.destroy())
}
process.exit(0)

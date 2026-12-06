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
const service: CodeGraphService = {
  status: async () => ({ root: '/repo', indexed: true, files: 12, symbols: 240, edges: 600, heuristicEdges: 90, languages: { typescript: 10, csharp: 2 }, unindexed: [{ path: 'src/broken.ts', status: 'syntax-errors', reason: 'syntax errors' }], unindexedTotal: 1, indexedAt: Date.now(), schemaVersion: 1 }),
  hotSpots: async () => [{ ...row('Session.open', 'src/session.ts', 10), dependents: 31, agentShare: 0.75, model: 'claude-opus-5-5', sessionTitle: null }, { ...row('log', 'src/log.ts', 3), dependents: 12, agentShare: null, model: null, sessionTitle: null }],
  search: async (_cwd, query) => { calls.push(`search:${query}`); return [row('Widget.render', 'src/widget.ts', 7)] },
  report: async (_cwd, tool, symbol) => { calls.push(`${tool}:${symbol}`); return `Callers of ${symbol} (1)\n  main [function] src/main.ts:1 (line 1)\n~ = linked by name only, not by scope.` },
  sync: async (_cwd, force) => { calls.push(`sync:${force}`); return { parsed: 1, removed: 0, durationMs: 5 } },
}
const { module } = await import('../../plugins/code-graph/tui')
const CodeGraph = module.views['code-graph']!
let keys: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => unknown) | null = null
const press = async (sequence: string, name = sequence) => { await act(async () => { keys?.({ name, sequence, ctrl: false, shift: false }) }); await act(async () => { await view.flush() }) }
const view = await testRender(<CodeGraph pluginId="code-graph" surfaceId="code-graph" instanceId="c" placement="overlay" target={{ sessionKey: null, cwd: '/repo' }} theme={DARK_THEME} accent={DARK_THEME.cyan} syntaxStyle={null} width={130} height={30} focused zIndex={60}
  services={{ 'code-graph': service, repository: { cwd: '/repo', sessionId: null } } as never}
  useState={((name: string, initial: unknown) => React.useState(initial)) as never} onDispose={() => () => {}} registerKeys={(handler) => { keys = handler as never }} setCapture={() => {}} runCommand={() => false} close={() => {}} />, { width: 130, height: 30 })
const waitFor = async (what: string, predicate: (frame: string) => boolean) => {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline && !predicate(view.captureCharFrame())) { await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) }); await act(async () => { await view.flush() }) }
  assert(predicate(view.captureCharFrame()), `${what}:\n${view.captureCharFrame()}`)
}
try {
  await waitFor('status', frame => frame.includes('12 files · 240 symbols · 600 links (90 by name only) · 1 not indexed'))
  const status = view.captureCharFrame()
  assert(status.includes('src/broken.ts') && status.includes('unknown, not absent') && status.includes('510 by scope') && !status.includes('The grammar reported'), `unindexed files are not named:\n${status}`)
  await press('2')
  await waitFor('hot spots', frame => frame.includes('Session.open') && frame.includes('75%') && frame.includes('claude-opus-5-5'))
  assert(view.captureCharFrame().includes('   ?'), 'a symbol provenance could not attribute must read ?, not 0%')
  await press('c')
  await waitFor('callers report', frame => frame.includes('Callers of Session.open (1)'))
  assert.ok(calls.includes('callers:Session.open'))
  await press('\u001b', 'escape')
  await waitFor('back to the list', frame => !frame.includes('Callers of Session.open') && frame.includes('log'))
  await press('r')
  await waitFor('sync ran', () => calls.includes('sync:false'))
  await press('R')
  await waitFor('rebuild ran', () => calls.includes('sync:true'))
  console.log('Code Graph TUI: status, unindexed files, hot spots with authorship, report, back, sync and rebuild.')
} finally {
  act(() => view.renderer.destroy())
}
process.exit(0)

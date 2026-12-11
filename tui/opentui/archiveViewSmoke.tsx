/** @jsxImportSource @opentui/react */
// The shared archive view: tabs, range, scope and opening a row's session.
import assert from 'node:assert/strict'
import { useState } from 'react'
import { buildReport } from '../../lib/archive/reports'
import type { ArchiveRecord, ArchiveRequest } from '../../lib/archive/types'
import { getThemePalette } from '../theme'
import { ArchiveReportView } from './shell/ArchiveReportView'
import type { TuiPluginViewProps } from './shell/pluginTypes'
import { act, testRender } from './testRender'

const now = Date.now()
const record: ArchiveRecord = {
  key: 'claude:s1', provider: 'claude', sessionId: 's1', title: 'Fix the build', cwd: '/repo', modified: now,
  startedAt: now - 60_000, endedAt: now, prompts: 1, replies: 1, intervals: [[now - 60_000, now]], usage: [], tools: {}, skills: {}, turns: [], days: [], sequences: [], vitals: { toolMs: 0, slowest: null, subagents: 0 },
  health: { score: 55, grade: 'D', basis: ['outcome', 'tool_health'], outcome: 'completed', archetype: 'quick', penalties: { tool_retries: 10 }, compactions: 0, midTaskCompactions: 0 },
  friction: [], secrets: [], edits: [{ path: 'src/a.ts', at: now - 1000, tool: 'Edit', uuid: 'm1' }],
}
const requests: ArchiveRequest[] = []
const opened: unknown[] = []
let handle: ((key: never) => boolean) | null = null

function Harness() {
  const [state, setState] = useState<Record<string, unknown>>({})
  const props = {
    pluginId: 'recent-edits', surfaceId: 'recent-edits', placement: 'overlay', theme: getThemePalette('dark'), accent: '#ffffff',
    width: 110, height: 30, focused: true, close: () => {}, registerKeys: (next: typeof handle) => { handle = next },
    useState: (name: string, initial: unknown) => [name in state ? state[name] : initial, (next: unknown) => setState((previous) => ({ ...previous, [name]: typeof next === 'function' ? (next as (value: unknown) => unknown)(name in previous ? previous[name] : initial) : next }))],
    services: {
      archive: { read: async (request: ArchiveRequest) => { requests.push(request); return buildReport([record], request, { running: false, done: 0, total: 0, finishedAt: now, errors: 0 }, now) }, rescan: async () => {} },
      'session-navigation': { open: (...args: unknown[]) => opened.push(args) },
    },
  } as unknown as TuiPluginViewProps
  return <ArchiveReportView {...props} report="edits" />
}

const setup = await testRender(<Harness />, { width: 110, height: 30 })
const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)) }); await setup.renderOnce() }
const press = async (name: string, sequence = name) => { await act(async () => { handle?.({ name, sequence, shift: false } as never) }); await settle() }

await settle()
let frame = setup.captureCharFrame()
assert.match(frame, /Recent edits/)
assert.match(frame, /src\/a\.ts/)
assert.match(frame, /▸ repo\/src\/a\.ts/)
assert.match(frame, /╭─ 1 file changed/)
assert.match(frame, /\[30 days ▾\]/)
await press('j')
await press('return', '\r')
frame = setup.captureCharFrame()
assert.match(frame, /▾ repo\/src\/a\.ts/, 'a file row opens onto its edits')
assert.match(frame, /Fix the build/)
await press('j')
await press('return', '\r')
assert.deepEqual(opened[0], [{ provider: 'claude', sessionId: 's1', providerInstanceId: undefined }, 'm1'])
await press('r')
assert.equal(requests.at(-1)?.range, '90d')
await press('p')
assert.equal(requests.at(-1)?.provider, 'claude')

console.log('Archive view smoke: PASS')
process.exit(0)

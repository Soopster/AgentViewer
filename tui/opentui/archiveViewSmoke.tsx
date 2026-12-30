/** @jsxImportSource @opentui/react */
// The shared archive view: tabs, range, scope and opening a row's session.
import assert from 'node:assert/strict'
import { useState } from 'react'
import { buildReport } from '../../lib/archive/reports'
import type { ArchiveRecord, ArchiveReportId, ArchiveRequest } from '../../lib/archive/types'
import { getThemePalette } from '../theme'
import { ArchiveReportView } from './shell/ArchiveReportView'
import type { TuiPluginViewProps } from './shell/pluginTypes'
import { act, testRender } from './testRender'
import { KeyDispatchProvider } from './mouseKeys'
import { module as analytics } from '../../plugins/analytics/tui'

const now = Date.now()
const day = new Date(now).toLocaleDateString('sv-SE')
const record: ArchiveRecord = {
  key: 'claude:s1',
  provider: 'claude',
  sessionId: 's1',
  title: 'Fix the build',
  cwd: '/repo',
  modified: now,
  startedAt: now - 60_000,
  endedAt: now,
  prompts: 1,
  replies: 1,
  subagentRuns: [],
  intervals: [[now - 60_000, now]],
  usage: [{ day, model: 'claude-sonnet', input: 100, output: 50, cacheRead: 0, cacheWrite: 0, cost: null }],
  tools: {},
  skills: {},
  turns: [],
  days: [{ day, user: 1, assistant: 1, other: 0, output: 50, chars: 0, hours: Array(24).fill(0), tools: {}, skills: {} }],
  sequences: [],
  vitals: { toolMs: 0, slowest: null, subagents: 0 },
  health: {
    score: 55,
    grade: 'D',
    basis: ['outcome', 'tool_health'],
    outcome: 'completed',
    archetype: 'quick',
    penalties: { tool_retries: 10 },
    compactions: 0,
    midTaskCompactions: 0,
  },
  friction: [],
  secrets: [],
  edits: [{ path: 'src/a.ts', at: now - 1000, tool: 'Edit', uuid: 'm1' }],
}
const dashboardRecords = Array.from({ length: 20 }, (_, index) => ({
  ...record,
  key: `claude:s${index}`,
  sessionId: `s${index}`,
  cwd: `/project-${String(index).padStart(2, '0')}`,
}))
const requests: ArchiveRequest[] = []
const opened: unknown[] = []
let handle: ((key: never) => boolean) | null = null
let closed = 0

function Harness({
  report = 'edits',
  placement = 'overlay',
  width = 110,
  height = 30,
}: {
  report?: ArchiveReportId
  placement?: 'overlay' | 'window'
  width?: number
  height?: number
}) {
  const [state, setState] = useState<Record<string, unknown>>({})
  const props = {
    pluginId: 'analytics',
    surfaceId: 'analytics-reports',
    placement,
    theme: getThemePalette('dark'),
    accent: '#ffffff',
    width,
    height,
    focused: true,
    close: () => {
      closed++
    },
    registerKeys: (next: typeof handle) => {
      handle = next
    },
    useState: (name: string, initial: unknown) => [
      name in state ? state[name] : initial,
      (next: unknown) =>
        setState((previous) => ({
          ...previous,
          [name]: typeof next === 'function' ? (next as (value: unknown) => unknown)(name in previous ? previous[name] : initial) : next,
        })),
    ],
    services: {
      archive: {
        read: async (request: ArchiveRequest) => {
          requests.push(request)
          return buildReport(
            report === 'dashboard' ? dashboardRecords : [record],
            request,
            { running: false, done: 0, total: 0, finishedAt: now, errors: 0 },
            now,
          )
        },
        rescan: async () => {},
      },
      'session-navigation': { open: (...args: unknown[]) => opened.push(args) },
    },
  } as unknown as TuiPluginViewProps
  const Reports = analytics.views['analytics-reports']!
  return (
    <KeyDispatchProvider
      dispatch={(key) => {
        handle?.(key as never)
      }}
    >
      {report === 'dashboard' ? <Reports {...props} /> : <ArchiveReportView {...props} report={report} />}
    </KeyDispatchProvider>
  )
}

const setup = await testRender(<Harness />, { width: 110, height: 30 })
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  await setup.renderOnce()
}
const press = async (name: string, sequence = name) => {
  await act(async () => {
    handle?.({ name, sequence, shift: false } as never)
  })
  await settle()
}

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
await press('/')
for (const letter of 'src') await press(letter)
await press('return', '\r')
assert.equal(requests.at(-1)?.options?.path, 'src', 'typed text filters recent edits by path')
await press('/')
await press('escape', '\x1b')
assert.equal(requests.at(-1)?.options?.path, '')
await act(async () => {
  setup.renderer.destroy()
})

for (const [placement, width, height] of [
  ['overlay', 156, 40],
  ['window', 72, 20],
] as const) {
  const previouslyClosed = closed
  const dashboard = await testRender(<Harness report="dashboard" placement={placement} width={width} height={height} />, { width, height })
  const find = (id: string) => dashboard.renderer.root.findDescendantById(id)
  const click = async (id: string, offset = 0) => {
    const target = find(id)
    assert.ok(target, id)
    await act(async () => {
      await dashboard.mockMouse.click(target.x + offset, target.y)
    })
  }
  const key = async (name: string, sequence = '', shift = false) => {
    await act(async () => {
      handle?.({ name, sequence, shift } as never)
    })
  }
  const rendered = () => dashboard.captureCharFrame()
  await dashboard.flush()
  let bar = find('archive-scrollbar')
  assert.ok(bar && bar.height > 4, 'the dashboard has a vertical scrollbar')
  assert.ok(find('archive-line:0'))
  assert.ok(find('archive-control:provider'))
  assert.ok(find('archive-control:model'), 'model filter fits the toolbar')
  await key('down')
  assert.ok(!find('archive-line:0') && find('archive-line:1'), 'arrow keys scroll the report by a line')
  await key('pagedown')
  assert.ok(!find('archive-line:1'), 'Page Down moves a full viewport')
  await key('end')
  const atEnd = rendered()
  assert.match(atEnd, /Dashboard/, 'the header stays visible while scrolling')
  await key('home')
  bar = find('archive-scrollbar')!
  await act(async () => {
    await dashboard.mockMouse.drag(bar.x, bar.y, bar.x, bar.y + bar.height - 1)
  })
  assert.equal(rendered(), atEnd, 'dragging the thumb reaches the same bottom as End')
  await act(async () => {
    await dashboard.mockMouse.click(bar.x, bar.y)
  })
  assert.ok(find('archive-line:0'), 'clicking the track jumps to the top')
  const first = find('archive-line:0')!
  await act(async () => {
    await dashboard.mockMouse.scroll(first.x + 1, first.y, 'down')
  })
  assert.ok(find('archive-line:3') && !find('archive-line:0'), 'the wheel scrolls from the pointer without selecting a row')
  await key('home')
  await key('tab')
  await key('return')
  assert.ok(find('archive-picker'), 'Tab then Enter opens the range filter')
  await key('up')
  await key('return')
  assert.equal(requests.at(-1)?.range, '7d')
  await click('archive-control:provider')
  assert.ok(find('archive-picker'))
  await click('archive-option:claude')
  assert.equal(requests.at(-1)?.provider, 'claude')
  await click('archive-control:model')
  assert.ok(find('archive-option:claude-sonnet'), 'the model filter is clickable even in the narrow window')
  await key('escape')
  await click('archive-control:project')
  const pickerBar = find('archive-picker-scrollbar')
  assert.ok(pickerBar, 'long filter menus also get a scrollbar')
  await act(async () => {
    await dashboard.mockMouse.click(pickerBar.x, pickerBar.y + pickerBar.height - 1)
  })
  assert.ok(find('archive-option:/project-19'))
  await key('escape')
  await key('home')
  if (!find('archive-panel-control:heat')) await key('pagedown')
  await click('archive-panel-control:heat', 3)
  await click('archive-option:output')
  assert.equal(requests.at(-1)?.options?.heat, 'output')
  if (placement === 'overlay') {
    for (let page = 0; page < 3 && !find('archive-panel-control:rank'); page++) await key('pagedown')
    const rank = find('archive-panel-control:rank')
    assert.ok(rank)
    await click('archive-panel-control:rank', 3)
    assert.ok(!find('archive-picker'), 'the left heatmap does not activate the adjacent rank control')
    await click('archive-panel-control:rank', Math.floor(rank.width / 2) + 3)
    assert.ok(find('archive-picker'), 'the rank control opens from its own panel')
    await key('escape')
  }
  await key('?', '?')
  assert.match(rendered(), /Analytics shortcuts/)
  await key('s', 's')
  assert.equal(requests.at(-1)?.report, 'dashboard', 'help owns input while open')
  await key('escape')
  assert.doesNotMatch(rendered(), /Analytics shortcuts/)
  assert.equal(closed, previouslyClosed, 'Escape closes help without closing the dashboard')
  await click('analytics-section:usage')
  assert.equal(requests.at(-1)?.report, 'usage')
  await key('s', 'S', true)
  assert.equal(requests.at(-1)?.report, 'dashboard', 'keyboard can return to the original report')
  await act(async () => {
    dashboard.renderer.destroy()
  })
}

console.log('Archive view smoke: PASS')
process.exit(0)

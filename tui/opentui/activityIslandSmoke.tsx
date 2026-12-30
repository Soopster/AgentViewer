/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { useState } from 'react'
import { act, testRender, watchCells } from './testRender'
import { DARK_THEME } from '../theme'
import { PluginWidgetHost } from './shell/PluginWidgetHost'
import { PluginSurfaceHost } from './shell/PluginSurfaceHost'
import type { TuiPluginKeyHandler } from './shell/pluginTypes'
import { tuiNotifications } from '../../lib/plugins/notifications'
import { tuiActivityFeed } from '../../lib/plugins/activityFeed'
import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../../lib/plugins/enablement'
import { beginPiActivity, completePiActivity, getPiActivitySnapshot } from '../../lib/piActivity'
import { beginProviderLoading } from '../../lib/providerLoading'
import { toast, dismissAllToasts } from './toastStore'
import type { PluginSessionRef } from '../../lib/plugins/bookmarks'
import { usePublishObservedTranscript } from '../../lib/plugins/observedTranscripts'
import type { ThreadedMessage } from '../../lib/threading'

let show: (value: boolean) => void
let reservedRows = 0
let resize: (width: number) => void
let keys: TuiPluginKeyHandler | null = null
const opened: PluginSessionRef[] = []
const controlled: string[] = []
const control = {
  interrupt: async (to: PluginSessionRef) => {
    controlled.push(`stop:${to.providerInstanceId}`)
  },
  stopTask: async () => {},
  rerunChecks: async () => {},
  open: () => {},
  draft: (to: PluginSessionRef | undefined, text: string) => {
    controlled.push(`draft:${to?.providerInstanceId}:${text}`)
  },
}
const target = { provider: 'codex' as const, providerInstanceId: 'work', sessionId: 'same' }
const messages: ThreadedMessage[] = [
  {
    role: 'system',
    uuid: 'bg-start',
    provider: 'claude',
    blocks: [{ type: 'claude_system', payload: { type: 'system', subtype: 'task_started', task_id: 'background', description: 'Worker build' } }],
  } as unknown as ThreadedMessage,
]
function Fixture() {
  const [expanded, setExpanded] = useState(false)
  const [width, setWidth] = useState(100)
  const [headerRows, setHeaderRows] = useState(0)
  show = setExpanded
  resize = setWidth
  reservedRows = headerRows
  usePublishObservedTranscript('tui', target, messages, { messages: [] })
  return (
    <box width={width} height={30} flexDirection="column">
      <box position="absolute" top={5}>
        <text>READER CONTENT</text>
      </box>
      <PluginWidgetHost
        slot="top-center"
        theme={DARK_THEME}
        width={width}
        height={30}
        zIndex={48}
        reserveRows
        onRowsChange={setHeaderRows}
        runCommand={() => setExpanded((value) => !value)}
      />
      <text height={1} flexShrink={0}>
        Omni navigation · {headerRows} reserved
      </text>
      <PluginWidgetHost slot="corner" theme={DARK_THEME} width={width} height={30} zIndex={48} />
      <PluginWidgetHost slot="viewport" theme={DARK_THEME} width={width} height={30} zIndex={80} />
      {expanded ? (
        <PluginSurfaceHost
          surfaceId="activity-island"
          placement="overlay"
          theme={DARK_THEME}
          width={width}
          height={30}
          focused
          provided={{
            'activity-control': control,
            'session-navigation': {
              open: (value) => {
                opened.push(value)
              },
            },
          }}
          onClose={() => setExpanded(false)}
          onKeyHandlerReady={(value) => {
            keys = value
          }}
        />
      ) : null}
    </box>
  )
}
applyPluginSettings(DEFAULT_PLUGIN_SETTINGS)
const setup = await testRender(<Fixture />, { width: 100, height: 30 })
const screen = () => setup.captureCharFrame()
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  await setup.flush()
}
const waitFor = async (label: string, condition: () => boolean) => {
  for (let index = 0; index < 100; index++) {
    if (condition()) return
    await settle()
  }
  throw new Error(`${label}\n${screen()}`)
}
const press = async (name: string) => {
  await act(async () => {
    keys?.({ name, sequence: name, ctrl: false, shift: false })
  })
  await settle()
}
try {
  await waitFor('background task computed in the real worker', () => screen().includes('1 running'))
  const compact = () => setup.renderer.root.findDescendantById('activity-island-compact')
  assert.equal(compact()?.height, 1, 'compact activity uses a single terminal row')
  await waitFor('the capsule floats on the navigation row', () => /Omni navigation · 0 reserved.*1 running/.test(screen().split('\n')[0] ?? ''))
  assert(screen().includes('READER CONTENT'), 'compact widget preserves surrounding content')
  await act(async () => {
    toast.info('SHARED NOTIFICATION', { durationMs: 0 })
  })
  await waitFor(
    'island and toast both display a shared notification',
    () => tuiActivityFeed.getSnapshot().some((item) => item.title === 'SHARED NOTIFICATION') && screen().includes('SHARED NOTIFICATION'),
  )
  assert.equal((screen().match(/SHARED NOTIFICATION/g) || []).length, 1, 'running work stays primary while the toast shows the notice')
  await act(async () => {
    applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'toasts', false))
  })
  await settle()
  assert(!screen().includes('SHARED NOTIFICATION'), 'disabling toasts removes its presentation while the island keeps its queued notice')
  assert(
    tuiNotifications.getSnapshot().some((item) => item.title === 'SHARED NOTIFICATION'),
    'disabling toasts does not clear shared notifications',
  )
  await act(async () => {
    await setup.mockMouse.click(compact()!.x + 2, compact()!.y)
  })
  await waitFor('expanded island', () => screen().includes('SHARED NOTIFICATION') && screen().includes('Activity'))
  assert(!compact(), 'the expanded panel takes over from the capsule')
  assert.equal(reservedRows, 0, 'opening the panel does not move the header')
  assert(screen().includes('Worker build'), 'the panel names what the capsule only counts')
  await act(async () => {
    tuiNotifications.service.show('error', 'Needs review', { target })
  })
  await waitFor('error visible', () => screen().includes('Needs review'))
  // A setting flipped back and forth leaves only where it ended up.
  await act(async () => {
    toast.info('Rail disabled', { replaceKey: 'toggle:Rail' })
    toast.info('Rail enabled', { replaceKey: 'toggle:Rail' })
  })
  assert.deepEqual(
    tuiNotifications
      .getSnapshot()
      .map((item) => item.title)
      .filter((title) => title.startsWith('Rail ')),
    ['Rail enabled'],
  )
  await act(async () => {
    for (const item of tuiNotifications.getSnapshot()) if (item.title === 'Rail enabled') tuiNotifications.service.dismiss(item.id)
  })
  await waitFor('toggle notice gone', () => !tuiActivityFeed.getSnapshot().some((item) => item.title === 'Rail enabled'))
  // Stable order: worker, notification, then the newly arrived error.
  await press('down')
  await press('down')
  await press('return')
  await waitFor('navigation closes overlay', () => !screen().includes('Activity'))
  assert.equal(opened[0]?.providerInstanceId, 'work')
  await act(async () => {
    show(true)
  })
  await waitFor('reopened island', () => screen().includes('Activity'))
  await press('d')
  assert(!screen().includes('Needs review'), 'dismiss removes the selected presentation row')
  await press('escape')
  // Inline approvals: a/r act on the selected row; Enter opens and never approves.
  const decisions: string[] = []
  await act(async () => {
    tuiActivityFeed.publish({
      id: 'approval:fixture',
      source: 'approvals',
      kind: 'approval',
      status: 'needs-input',
      title: 'Work needs approval',
      detail: 'Bash: rm -rf build',
      target,
      actions: [
        {
          id: 'reject',
          key: 'r',
          label: 'Reject',
          tone: 'danger',
          run: () => {
            decisions.push('reject')
          },
        },
        {
          id: 'approve',
          key: 'a',
          label: 'Approve',
          tone: 'primary',
          run: () => {
            decisions.push('approve')
          },
        },
      ],
    })
  })
  await act(async () => {
    show(true)
  })
  await waitFor(
    'approval row leads with its actions',
    () => screen().includes('Work needs approval') && screen().includes('a Approve') && screen().includes('r Reject'),
  )
  await press('return')
  assert.deepEqual(decisions, [], 'Enter opens the session and never approves')
  await act(async () => {
    show(true)
  })
  await waitFor('reopened with approval', () => screen().includes('Work needs approval'))
  await press('a')
  assert.deepEqual(decisions, ['approve'])
  await press('r')
  assert.deepEqual(decisions, ['approve', 'reject'])
  process.stdout.write(screen())
  await press('escape')
  await act(async () => {
    tuiActivityFeed.remove('approval:fixture')
  })
  // Actions fit the row: stopping a turn needs two presses, and moving on disarms it.
  await act(async () => {
    tuiActivityFeed.publish({
      id: 'session:fixture',
      source: 'sessions',
      kind: 'session',
      status: 'needs-input',
      title: 'Long build',
      detail: 'Needs input',
      target,
      context: { turn: 'running' },
    })
  })
  await act(async () => {
    show(true)
  })
  await waitFor('running row offers message and stop', () => screen().includes('m Message') && screen().includes('s Stop turn'))
  await act(async () => {
    tuiActivityFeed.publish({ id: 'bars:fixture', source: 'bars', kind: 'session', status: 'running', title: 'Moving row' })
  })
  await waitFor('a running row', () => screen().includes('Moving row'))
  const bars = await watchCells(setup, 1700)
  assert.ok(new Set(bars.runs.map((run) => run.text)).size >= 3, 'the bars move')
  assert.equal(bars.frames, 0, 'without drawing a frame')
  await act(async () => {
    tuiActivityFeed.remove('bars:fixture')
  })
  await press('s')
  assert.deepEqual(controlled, [], 'one press only arms')
  await waitFor('armed', () => screen().includes('s again: Stop turn'))
  assert(!screen().includes('needs-input · Needs input'), 'status is human-readable and is not repeated')
  await press('escape')
  await waitFor('escape disarms without closing', () => screen().includes('s Stop turn') && !screen().includes('again'))
  await press('s')
  await press('s')
  assert.deepEqual(controlled, ['stop:work'])
  await waitFor('says what happened', () => screen().includes('Stop requested'))
  await press('m')
  assert.deepEqual(controlled, ['stop:work', 'draft:work:'])
  await waitFor('leaving actions close the list', () => !screen().includes('Activity ·'))
  await act(async () => {
    tuiActivityFeed.remove('session:fixture')
  })
  // D dismisses every row at once.
  await act(async () => {
    tuiActivityFeed.publish({ id: 'bulk:a', source: 'bulk', status: 'info', title: 'Bulk row A' })
    tuiActivityFeed.publish({ id: 'bulk:b', source: 'bulk', status: 'error', title: 'Bulk row B' })
  })
  await act(async () => {
    show(true)
  })
  await waitFor('dismiss all offered', () => screen().includes('Bulk row A') && screen().includes('dismiss all'))
  await press('D')
  await waitFor('dismiss all clears the list', () => !screen().includes('Bulk row A') && !screen().includes('Bulk row B'))
  assert(!tuiActivityFeed.getSnapshot().some((item) => item.source === 'bulk'), 'dismiss all dismisses in the feed')
  await press('escape')
  await act(async () => {
    tuiActivityFeed.removeSource('bulk')
  })
  await act(async () => {
    resize(24)
  })
  await settle()
  assert(screen().includes('READER CONTENT'), 'narrow geometry preserves the reader')
  await act(async () => {
    applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'dynamic-island', false))
    resize(100)
  })
  await waitFor('empty header collapses', () => screen().split('\n')[0]?.includes('Omni navigation · 0 reserved') === true)
  let token = ''
  await act(async () => {
    token = beginPiActivity('island-smoke', 'Pi startup fixture')
  })
  await waitFor('Pi falls back when island is disabled', () => screen().includes('Pi activity') && screen().includes('Pi startup fixture'))
  assert(getPiActivitySnapshot().active)
  await act(async () => {
    applyPluginSettings(DEFAULT_PLUGIN_SETTINGS)
  })
  await waitFor(
    'Pi folds into re-enabled island',
    () => !screen().includes('Pi activity') && tuiActivityFeed.getSnapshot().some((item) => item.title === 'Pi startup fixture'),
  )
  await act(async () => {
    completePiActivity(token)
  })
  let finish: () => void = () => {}
  await act(async () => {
    applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'toasts', false))
    finish = beginProviderLoading('codex')
  })
  await waitFor('provider loading independent of toast plugin', () => tuiActivityFeed.getSnapshot().some((item) => item.title === 'Loading Codex…'))
  await act(async () => {
    finish()
  })
  console.log(
    'TUI activity island: PASS (real worker and hosts, expansion, keys, instance navigation, dismissal, narrow geometry, independent toasts, Pi fallback and provider startup)',
  )
} finally {
  act(() => {
    setup.renderer.destroy()
    dismissAllToasts()
    applyPluginSettings(DEFAULT_PLUGIN_SETTINGS)
  })
}
process.exit(0)

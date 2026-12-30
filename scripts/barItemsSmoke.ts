// Bar items: other plugins' and mods' segments in the Omni bar.
import assert from 'node:assert/strict'
import { PLUGIN_MANIFESTS, registerLocalPluginManifests } from '../lib/plugins/catalog'
import {
  createBarItemRegistry,
  decodeBarItemReading,
  listBarItems,
  BAR_ITEM_TEXT_LIMIT,
  type BarItemContext,
  type BarItemReading,
  type ShellOverviewBarItem,
} from '../lib/plugins/barItems'
import { barItemPlugins } from '../lib/plugins/barItemLoaders'
import { parseLocalPluginManifest, setLocalWidgetReader } from '../lib/plugins/localManifest'
import { selectLocalPluginWidgets } from '../lib/plugins/useLocalPluginWidgets'
import { availableActions, overviewSegments, runOmniAction } from '../plugins/omni-bar/model'
import {
  DEFAULT_OMNI_LAYOUT,
  mergeVisibleLayout,
  moveLayoutItem,
  normalizeLayout,
  toggleLayoutItem,
  visibleLayout,
  withBarItems,
} from '../plugins/omni-bar/layout'
import type { PluginShellOverview } from '../lib/plugins/shellOverview'

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const ran: string[] = []
const failing = {
  id: 's1',
  name: 'Digest',
  enabled: true,
  nextRunAt: Date.now() + 600_000,
  recentRuns: [
    { scheduleId: 's1', startedAt: 1, endedAt: 2, outcome: 'ok' },
    { scheduleId: 's1', startedAt: 5, endedAt: 6, outcome: 'failed' },
  ],
}
let schedules: unknown[] = [failing]
let reads = 0
const block = { startedAt: Date.now(), endsAt: Date.now() + 25 * 60_000 }
const context: BarItemContext = {
  cwd: '/repo',
  sessionKey: 'a',
  services: {
    schedules: {
      list: async () => {
        reads++
        return schedules as never
      },
      setEnabled: async () => {},
      runNow: async () => {},
      remove: async () => {},
      create: async () => {},
    },
    'focus-mode': {
      read: async () => ({ active: block, held: [], last: null }),
      start: async () => ({ active: block, held: [], last: null }),
      end: async () => ({ active: null, held: [], last: null }),
      hold: async () => {},
      clearDigest: async () => ({ active: null, held: [], last: null }),
    },
  },
}
const list = (disabled: string[] = [], manifests: readonly (typeof PLUGIN_MANIFESTS)[number][] | readonly any[] = PLUGIN_MANIFESTS) =>
  listBarItems({ renderer: 'tui', manifests, disabled: new Set(disabled), registry: barItemPlugins, context, runCommand: (id) => ran.push(id) })
const read = async (item: ShellOverviewBarItem) => {
  let latest: BarItemReading | null = null
  const stop = item.watch((value) => {
    latest = value
  })
  await wait()
  stop()
  return latest as BarItemReading | null
}

// Declaring an item without a loader fails at load, not on first show.
assert.throws(() => createBarItemRegistry({}, PLUGIN_MANIFESTS), /has no bar item loader/)
const items = list()
assert.deepEqual(items.map((item) => item.key).sort(), ['beads:ready', 'focus-mode:remaining', 'schedules:next-run'])
assert(
  items.every((item) => !item.enabled),
  'an item whose corner widget already shows it must start off',
)
assert.deepEqual(
  list(['schedules'])
    .map((item) => item.key)
    .sort(),
  ['beads:ready', 'focus-mode:remaining'],
  'a disabled plugin still offered its item',
)
assert.equal(barItemPlugins.peek('schedules'), undefined, 'listing items loaded a plugin')

const byKey = (key: string) => items.find((item) => item.key === key)!
assert.match((await read(byKey('focus-mode:remaining')))!.text, /^focus 25m · 0 held$/)
assert.deepEqual(await read(byKey('schedules:next-run')), { text: 'Digest failed', tone: 'bad' })
schedules = [{ ...failing, recentRuns: [] }]
assert.match((await read(byKey('schedules:next-run')))!.text, /^Digest in 10m$/)
// Stopped before its module arrived: it never starts reading.
const before = reads
byKey('schedules:next-run').watch(() => assert.fail('a stopped watch emitted'))()
await wait()
assert.equal(reads, before)
byKey('focus-mode:remaining').run!()
assert.deepEqual(ran, ['focus-mode'])

assert.equal(decodeBarItemReading({ text: 'x'.repeat(90) })!.text.length, BAR_ITEM_TEXT_LIMIT)
assert.deepEqual(decodeBarItemReading({ text: 'a\nb‮c', tone: 'loud' }), { text: 'a b c' })
assert.equal(decodeBarItemReading({ text: '   ' }), null)

// A mod's item: parsed, kept off widget slots, and answered by the mod widget poller.
const source = {
  id: 'deploys',
  title: 'Deploys',
  commands: [{ id: 'open', label: 'Open deploys' }],
  barItems: [{ id: 'status', label: 'Deploy status', glyph: '▲', command: 'open', refreshMs: 60_000 }],
}
const parsed = parseLocalPluginManifest(source, new Set())
assert.deepEqual(parsed.problems, [])
const mod = parsed.manifest!
assert.deepEqual(mod.barItems, [{ id: 'status', label: 'Deploy status', glyph: '▲', enabled: true, command: 'deploys:open' }])
assert.deepEqual(mod.localWidgets, [{ id: 'status', slot: 'bar', refreshMs: 60_000 }])
assert.equal(mod.widgets, undefined)
for (const bad of [{ command: 'nope' }, { label: '' }, { glyph: 'ab' }]) {
  assert(parseLocalPluginManifest({ ...source, barItems: [{ ...source.barItems[0], ...bad }] }, new Set()).problems.length, `accepted ${JSON.stringify(bad)}`)
}
assert(parseLocalPluginManifest({ ...source, widgets: [{ id: 'status' }] }, new Set()).problems.length, 'a widget and a bar item shared an id')
registerLocalPluginManifests([mod])
const entry = { pluginId: 'deploys', id: 'status', title: 'Deploys', lines: ['2 deploying', 'api, web'], tone: 'warning' as const }
setLocalWidgetReader(async () => [entry])
assert.deepEqual(selectLocalPluginWidgets([entry], 'corner'), [], 'a bar item was drawn as a widget')
const [modItem] = list([], [mod])
assert.deepEqual(await read(modItem!), { text: '2 deploying', tone: 'warn', detail: '2 deploying · api, web' })

// The Web rebuilds a mod's manifest from the daemon's copy: its bar item survives that.
const { applyWebLocalPlugins } = await import('../components/shell/localPlugins')
registerLocalPluginManifests([])
applyWebLocalPlugins({ local: { plugins: [JSON.parse(JSON.stringify(mod))], refused: [] } })
const { listLocalPluginManifests } = await import('../lib/plugins/catalog')
assert.deepEqual([listLocalPluginManifests()[0]?.barItems, listLocalPluginManifests()[0]?.localWidgets], [mod.barItems, mod.localWidgets])

// The layout keeps another plugin's item, including while its plugin is off.
const stored = normalizeLayout([
  ...DEFAULT_OMNI_LAYOUT,
  { id: 'gone:item', enabled: true },
  { id: 'schedules:next-run', enabled: true },
  { id: 'Bad Id', enabled: true },
])
assert.deepEqual(
  stored.slice(-2).map((item) => item.id),
  ['gone:item', 'schedules:next-run'],
)
assert(!visibleLayout(stored, items).some((item) => item.id === 'gone:item'))
assert.equal(withBarItems(DEFAULT_OMNI_LAYOUT, items).length, DEFAULT_OMNI_LAYOUT.length + 3)
const visible = visibleLayout(stored, items)
const moved = mergeVisibleLayout(stored, moveLayoutItem(visible, visible.length - 1, -1), items)
assert.equal(
  moved.findIndex((item) => item.id === 'gone:item'),
  stored.findIndex((item) => item.id === 'gone:item'),
  'editing moved a hidden item',
)
assert.equal(mergeVisibleLayout(stored, toggleLayoutItem(visible, 0), items).length, moved.length)

// In the bar: in the user's order, only when switched on, with room, and clickable.
const snapshot = { cwd: '/repo', sessionKey: 'a', sessionTitle: 'T', activity: 'Idle', running: false, startedAt: null, runningCount: 0, attentionCount: 0 }
const live = { items: new Map([[modItem!.key, { item: modItem!, reading: { text: '2 deploying', tone: 'warn' as const } }]]) }
const segments = (width: number, layout = DEFAULT_OMNI_LAYOUT, from = live) =>
  overviewSegments(snapshot, null, width, 0, [], layout, undefined, undefined, from)
const shown = segments(160).find((segment) => segment.action === 'bar:deploys:status')!
assert.deepEqual([shown.text, shown.tone, shown.title], ['▲ 2 deploying', 'warn', 'Deploy status'])
assert.equal(segments(160).at(-1)!.action, 'commands')
assert(!segments(69).some((segment) => segment.action.startsWith('bar:')))
assert(!segments(160, [...DEFAULT_OMNI_LAYOUT, { id: 'deploys:status', enabled: false }]).some((segment) => segment.action.startsWith('bar:')))
const crowd = {
  items: new Map(
    Array.from({ length: 20 }, (_, index) => [
      `many:i${index}`,
      { item: { ...modItem!, key: `many:i${index}`, enabled: true }, reading: { text: 'x'.repeat(30), tone: 'dim' as const } },
    ]),
  ),
}
const crowded = segments(160, DEFAULT_OMNI_LAYOUT, crowd as never).filter((segment) => segment.action.startsWith('bar:'))
assert(crowded.length > 0 && crowded.reduce((sum, segment) => sum + segment.text.length + 2, 0) <= 130, 'contributed items overran the bar')
const overview: PluginShellOverview = { snapshot, readGit: async () => null, run: () => assert.fail('a bar item ran a host action'), barItems: [modItem!] }
ran.length = 0
runOmniAction(overview, 'bar:deploys:status')
assert.deepEqual(ran, ['deploys:open'])
assert(availableActions(overview).some((action) => action.id === 'bar:deploys:status'))
console.log('Bar items: bundled and mod sources, lazy loading, disabling, layout and bar placement passed')
process.exit(0)

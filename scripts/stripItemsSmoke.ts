// Strip items: plugin readings in the composer's status strip.
import assert from 'node:assert/strict'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import { createBarItemRegistry, decodeBarItemReading, watchBundled, POPOVER_MAX_ROWS, type BarItemReading } from '../lib/plugins/barItems'
import { stripItemPlugins } from '../lib/plugins/stripItemLoaders'
import { buildStripItemEntries, listStripItemSpecs, stripItemKey } from '../lib/plugins/stripItems'
import { isStripStat, orderStripGroups, shapeStripSegments } from '../lib/composerStrip'
import { BUILTIN_VIEW_SPECS } from '../tui/viewSpec'

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const palette = { muted: 'm', accent: 'a', bright: 'b' }

// A declared item without a loader fails at load.
assert.throws(() => createBarItemRegistry({}, PLUGIN_MANIFESTS, 'stripItems'), /has no bar item loader/)

const specs = listStripItemSpecs(PLUGIN_MANIFESTS, 'tui', new Set())
assert(specs.some((spec) => spec.pluginId === 'focus-mode' && spec.id === 'remaining' && spec.command === 'focus-mode'))
assert.equal(
  listStripItemSpecs(PLUGIN_MANIFESTS, 'tui', new Set(['focus-mode'])).some((spec) => spec.pluginId === 'focus-mode'),
  false,
  'a disabled plugin still offered its item',
)

// A real source reads through the loader.
const block = { startedAt: Date.now(), endsAt: Date.now() + 25 * 60_000 }
const services = {
  'focus-mode': {
    read: async () => ({ active: block, held: [], last: null }),
    start: async () => ({ active: block, held: [], last: null }),
    end: async () => ({ active: null, held: [], last: null }),
    hold: async () => {},
    clearDigest: async () => ({ active: null, held: [], last: null }),
  },
} as never
let reading: BarItemReading | null = null
const stop = watchBundled(
  stripItemPlugins,
  'focus-mode',
  'remaining',
  () => ({ cwd: '/r', sessionKey: null, services }),
  (value) => {
    reading = value
  },
)
await wait()
stop()
assert(reading && (reading as BarItemReading).text.startsWith('focus '), 'the focus source did not answer')

// Entries: no reading shows nothing; the glyph leads; order sorts.
const key = stripItemKey('focus-mode', 'remaining')
assert.deepEqual(buildStripItemEntries(specs, {}), [])
const [entry] = buildStripItemEntries(
  specs.filter((spec) => spec.pluginId === 'focus-mode'),
  { [key]: { text: 'focus 25m', tone: 'warn' } },
)
assert.equal(entry!.text, '◐ focus 25m')
assert.equal(entry!.tone, 'warn')
assert.equal(entry!.part, key)

// The strip hides plugin entries with stripPlugins, and keeps other parts.
const segments = [
  { text: 'x', fg: 'f', part: key },
  { text: 'cost', fg: 'f', part: 'cost' as const },
]
assert.equal(shapeStripSegments(segments, { ...BUILTIN_VIEW_SPECS.conversation, stripPlugins: false, stripCost: true }, palette).length, 1)
assert.equal(shapeStripSegments(segments, { ...BUILTIN_VIEW_SPECS.conversation, stripPlugins: true, stripCost: true }, palette).length, 2)
// A stats-group item moves to the second row.
assert.equal(isStripStat({ part: key, statRow: true }), true)
assert.equal(isStripStat({ part: key }), false)
orderStripGroups('settings', [{ part: key }], [])

// A popover is opt-in, untrusted and bounded.
const decoded = decodeBarItemReading({
  text: 'portkey:$61.84',
  popover: {
    title: 'portkey\u202e',
    rows: [
      { label: 'Spent', value: '$61.84', tone: 'good' },
      { heading: true, label: 'By day' },
      { label: 'x', value: 'y', tone: 'nope' },
      {},
      7,
      ...Array.from({ length: 100 }, (_, i) => ({ label: `r${i}`, value: 'v' })),
    ],
    footer: 'refreshes\n every 30m',
  },
})
assert(decoded?.popover, 'popover dropped')
assert.equal(decoded!.popover!.rows.length, POPOVER_MAX_ROWS - 2, 'rows not bounded, or empty rows kept')
assert.equal(decoded!.popover!.title, 'portkey', 'control characters kept in the title')
assert.equal(decoded!.popover!.rows[2]!.tone, undefined, 'unknown tone kept')
assert.equal(decoded!.popover!.footer, 'refreshes  every 30m')
assert.equal(decodeBarItemReading({ text: 'a' })?.popover, undefined, 'a reading without a popover is not clickable')
assert.equal(decodeBarItemReading({ text: 'a', popover: { rows: [] } })?.popover, undefined)
const [withPopover] = buildStripItemEntries(
  specs.filter((spec) => spec.pluginId === 'focus-mode'),
  { [key]: decoded! },
)
assert.equal(withPopover!.popover?.rows[0]?.value, '$61.84')
console.log('stripItemsSmoke ok')

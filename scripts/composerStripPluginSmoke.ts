// The Composer strip plugin: its readings say what the workspace is doing, and each opens a popover.
import assert from 'node:assert/strict'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import { decodeBarItemReading } from '../lib/plugins/barItems'
import { activityReading, nextRunReading } from '../plugins/composer-strip/model'
import { listStripItemSpecs } from '../lib/plugins/stripItems'
import type { ScheduleListing } from '../lib/schedules/service'

const session = (key: string, activity: 'needs-input' | 'running' | 'waiting' | 'idle', title = key) => ({
  key,
  title,
  cwd: null,
  activity,
  target: {} as never,
})
const specs = listStripItemSpecs(PLUGIN_MANIFESTS, 'tui', new Set())
assert.deepEqual(
  specs.filter((spec) => spec.pluginId === 'composer-strip').map((spec) => spec.id),
  ['activity', 'next-run'],
)
assert.equal(
  listStripItemSpecs(PLUGIN_MANIFESTS, 'web', new Set(['composer-strip'])).some((spec) => spec.pluginId === 'composer-strip'),
  false,
)

// Idle workspaces say nothing; waiting sessions lead and make the reading warn.
assert.equal(activityReading({ sessions: [session('a', 'idle'), session('b', 'waiting')], selectedKey: null }), null)
const busy = activityReading({
  sessions: [session('a', 'running', 'Build'), session('b', 'needs-input', 'Deploy'), session('c', 'running')],
  selectedKey: 'a',
})!
assert.equal(busy.text, '1 waiting · 2 running')
assert.equal(busy.tone, 'warn')
const rows = busy.popover!.rows
assert.equal(rows[0]!.label, 'Waiting on you')
assert.equal(rows[1]!.label, 'Deploy')
assert.equal(rows.find((row) => row.label === 'Build')!.value, 'this chat')
// The reading survives the host's own decoding, popover included.
assert.equal(decodeBarItemReading(busy)?.popover?.rows.length, rows.length)
// A long list is cut and says so.
const many = activityReading({ sessions: Array.from({ length: 30 }, (_, i) => session(`s${i}`, 'running')), selectedKey: null })!
assert.equal(many.popover!.rows.filter((row) => !row.heading).length, 12)
assert.equal(many.popover!.footer, '+18 more')

const now = 1_000_000
const schedule = (name: string, nextRunAt: number | undefined, outcome?: 'ok' | 'failed', enabled = true) =>
  ({ id: name, name, enabled, nextRunAt, recentRuns: outcome ? [{ scheduleId: name, startedAt: 1, endedAt: 2, outcome }] : [] }) as unknown as ScheduleListing
assert.equal(nextRunReading([], now), null)
assert.equal(nextRunReading([schedule('Off', now + 5000, undefined, false)], now), null, 'a paused schedule is not next')
const next = nextRunReading([schedule('Later', now + 3_600_000), schedule('Soon', now + 120_000)], now)!
assert(next.text.startsWith('Soon'), next.text)
assert.equal(next.tone, 'dim')
assert.equal(next.popover!.rows[1]!.label, 'Soon', 'upcoming runs are in order')
const failing = nextRunReading([schedule('Digest', now + 60_000, 'failed'), schedule('Soon', now + 5000, 'ok')], now)!
assert.equal(failing.text, 'Digest failed')
assert.equal(failing.tone, 'bad')
console.log('composerStripPluginSmoke ok')

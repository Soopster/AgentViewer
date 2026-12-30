import { createActivityCatalog } from '../components/shell/activityCatalog'
import assert from 'node:assert/strict'
import { EMPTY_MOD_APP, modAppStore, modAppCommands } from '../lib/plugins/modApp'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import { PROVIDER_PLUGINS } from '../lib/plugins/providerPlugins'
import { filterPluginManagerEntries } from '../lib/plugins/managerSearch'

function measure(workload: string, task: (i: number) => void) {
  const samples = []
  for (let i = 0; i < 35; i++) {
    const start = performance.now()
    task(i)
    if (i >= 5) samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  console.log(JSON.stringify({ workload, medianMs: samples[15], p95Ms: samples[28] }))
}

const sessions = Array.from({ length: 5000 }, (_, i) => ({
  key: 'codex:' + i,
  title: 'Test ' + i,
  cwd: '/test',
  activity: 'idle' as const,
  target: { provider: 'codex' as const, sessionId: String(i) },
}))
const app = { ...EMPTY_MOD_APP, instanceId: 'web-test', sessions, commands: modAppCommands('web', '/test', 'codex:0') }
let changes = 0
const off = modAppStore.subscribe(() => changes++)
measure('plugin-snapshot-idle', () => modAppStore.publish(app))
assert.equal(changes, 1)
const frozen = modAppStore.getSnapshot().sessions
measure('plugin-snapshot-selection', (i) => modAppStore.publish({ ...app, selectedKey: sessions[i].key }))
assert.equal(changes, 36)
assert.equal(modAppStore.getSnapshot().sessions, frozen)
assert.equal(frozen.length, 5000)
assert.ok(Object.isFrozen(frozen[0].target))
sessions[0].title = 'Updated'
modAppStore.publish({ ...app, selectedKey: sessions[34].key })
assert.equal(changes, 37)
assert.equal(frozen[0].title, 'Test 0')
assert.equal(modAppStore.getSnapshot().sessions[0].title, 'Updated')
const running = { ...sessions[0], activity: 'running' as const, startedAt: 123 }
modAppStore.publish({ ...app, sessions: [running] })
modAppStore.publish({ ...app, sessions: [{ ...running, startedAt: 456 }] })
assert.equal(modAppStore.getSnapshot().sessions[0].startedAt, 456)
off()
const entries = [...PLUGIN_MANIFESTS, ...PROVIDER_PLUGINS]
measure('plugin-catalog-filter', (i) => {
  const results = filterPluginManagerEntries(entries, ['', 'a', 'toggle activity', 'git'][i % 4])
  assert.ok(results.length)
})

const catalog = createActivityCatalog(sessions.map((row) => ({ ...row.target, summary: row.title })))
const outside = { provider: 'codex', providerInstanceId: 'second', sessionId: '4' }
const runningRefs = [outside, sessions[4].target]
const ordered = catalog.activityRows({ running: runningRefs })
assert.equal(ordered.length, sessions.length + 1)
assert.equal(ordered[0].key, 'codex@second:4')
assert.equal(ordered[1].title, sessions[4].title)
assert.ok(Object.isFrozen(ordered[1].target))
measure('plugin-activity-same-order', () => {
  assert.equal(catalog.activityRows({ waiting: runningRefs }), ordered)
})
assert.equal(catalog.activityRows({ running: [...runningRefs].reverse() })[0].key, 'codex:4')
assert.equal(catalog.activityRows({ running: [] }).length, sessions.length)

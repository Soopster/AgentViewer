// Feature plugin host contract: manifests are metadata only, activation is lazy
// and retryable, API and service mismatches are refused before a view mounts,
// scoped state survives a placement move and is released on close, and the
// state codec keeps what it cannot apply. Hermetic: no renderer, no network.
import assert from 'node:assert/strict'
import { PLUGIN_MANIFESTS, getPluginCommand, isPluginSurfaceId, listPluginCommands, listPluginSurfaces } from '../lib/plugins/catalog'
import { resolvePluginServices, createPluginViewRegistry, pluginStateVersions } from '../lib/plugins/activation'
import { createPluginStateStore, decodePluginStateSnapshot } from '../lib/plugins/scopedState'
import { dispatchPluginCommand, subscribePluginCommands } from '../lib/plugins/commandBus'
import { PLUGIN_API_VERSION, type PluginManifest, type PluginViewModule } from '../lib/plugins/types'
import {
  applyPluginSettings,
  decodePluginSettings,
  isPluginEnabled,
  subscribePluginEnablement,
  withPluginEnabled,
  DEFAULT_PLUGIN_SETTINGS,
} from '../lib/plugins/enablement'
import { readPluginSettingsFile, writePluginSettingsFile } from '../lib/plugins/settingsFile'
import { RIGHT_PANEL_SURFACE_KINDS } from '../lib/rightPanel'
import { isPluginPanelSurfaceId } from '../lib/plugins/catalog'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

// Catalog: every command opens a declared surface; ids are unique and resolvable.
assert.ok(PLUGIN_MANIFESTS.length >= 1)
for (const manifest of PLUGIN_MANIFESTS) {
  assert.equal(manifest.apiVersion, PLUGIN_API_VERSION)
  for (const surface of manifest.surfaces) assert.equal(isPluginSurfaceId(surface.id), true)
  for (const command of manifest.commands) assert.equal(getPluginCommand(command.id)?.pluginId, manifest.id)
}
assert.equal(isPluginSurfaceId('__proto__'), false)
assert.equal(isPluginSurfaceId('attention'), false, 'built-in kinds are not plugin surfaces')
assert.deepEqual(
  listPluginCommands('tui')
    .map((command) => command.id)
    .includes('analytics'),
  true,
)
assert.deepEqual(
  listPluginSurfaces('web')
    .map((surface) => surface.id)
    .includes('analytics'),
  true,
)

// Manifests are browser-safe: bundling the catalog reaches no dependency, view,
// worker or server module.
const graph: string[] = []
type BunBuildPlugin = { name: string; setup(build: { onLoad(options: { filter: RegExp }, load: (args: { path: string }) => undefined): void }): void }
const { Bun } = globalThis as unknown as {
  Bun: { build(options: { entrypoints: string[]; target: string; minify: boolean; plugins: BunBuildPlugin[] }): Promise<{ success: boolean; logs: unknown[] }> }
}
const bundle = await Bun.build({
  entrypoints: ['./lib/plugins/catalog.ts'],
  target: 'browser',
  minify: true,
  plugins: [
    {
      name: 'plugin-metadata-boundary',
      setup(build) {
        build.onLoad({ filter: /.*/ }, (args) => {
          graph.push(args.path)
          return undefined
        })
      },
    },
  ],
})
assert.equal(bundle.success, true, String(bundle.logs))
assert.equal(
  graph.some((name) => /\/node_modules\/|\/plugins\/[^/]+\/(tui|web|server)\/|\/tui\/opentui\/|\/components\//.test(name)),
  false,
  `plugin metadata escaped its browser-safe boundary: ${graph.join(', ')}`,
)

// Activation: lazy, deduplicated, retryable, validated.
const fixture: PluginManifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'fixture',
  title: 'Fixture',
  description: 'A fixture.',
  renderers: ['tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'fixture-view',
      title: '◇ Fixture',
      pin: null,
      single: true,
      keys: 'window',
      placements: ['overlay'],
      windowLabel: 'Fixture',
      services: ['session-transcript'],
    },
  ],
  commands: [],
}
const view = () => null
let loads = 0
let flaky = 0
let shape: 'good' | 'old-api' | 'wrong-id' | 'no-view' = 'good'
const moduleFor = (): PluginViewModule<typeof view> => {
  if (shape === 'old-api') return { apiVersion: 0 as never, pluginId: 'fixture', views: { 'fixture-view': view } }
  if (shape === 'wrong-id') return { apiVersion: PLUGIN_API_VERSION, pluginId: 'other', views: { 'fixture-view': view } }
  if (shape === 'no-view') return { apiVersion: PLUGIN_API_VERSION, pluginId: 'fixture', views: {} }
  return { apiVersion: PLUGIN_API_VERSION, pluginId: 'fixture', views: { 'fixture-view': view } }
}
const registry = createPluginViewRegistry<typeof view>(
  'tui',
  {
    fixture: async () => {
      loads++
      if (++flaky === 1) throw new Error('chunk offline')
      return moduleFor()
    },
  } as never,
  ['session-transcript'],
  [fixture],
)
assert.equal(loads, 0, 'registration activates nothing')
assert.equal(registry.isLoaded('fixture'), false)
await assert.rejects(registry.load('fixture'), /chunk offline/)
assert.equal(registry.isLoaded('fixture'), false, 'a failed load is evicted')
for (const bad of ['old-api', 'wrong-id', 'no-view'] as const) {
  shape = bad
  await assert.rejects(registry.load('fixture'), /API|identity|no tui view/)
  assert.equal(registry.isLoaded('fixture'), false, `${bad} is refused, not cached`)
}
shape = 'good'
const before = loads
const loaded = await Promise.all(Array.from({ length: 10 }, () => registry.load('fixture')))
assert.equal(loads, before + 1, 'concurrent opens share one load')
assert.ok(loaded.every((entry) => entry === loaded[0]))
assert.equal(registry.peek('fixture')?.views['fixture-view'], view)
await assert.rejects(registry.load('missing'), /Unknown extension/)
// A host lacking a declared service refuses activation.
const noServices = createPluginViewRegistry<typeof view>('tui', { fixture: async () => moduleFor() } as never, [], [fixture])
await assert.rejects(noServices.load('fixture'), /needs services this host lacks: session-transcript/)
// A manifest claiming a renderer with no loader is a registration error, at boot.
assert.throws(() => createPluginViewRegistry('tui', {}, [], [fixture]), /no tui loader/)

// Scoped state: survives an unmount/remount in one tick (a placement move),
// is released after a close, and runs cleanups once.
const store = createPluginStateStore()
let cleanups = 0
let release = store.hold('fixture', 'a')
store.set('fixture', 'a', 'pane', 3)
store.onDispose('fixture', 'a', () => {
  cleanups++
})
release()
release = store.hold('fixture', 'a')
await tick()
assert.equal(store.get('fixture', 'a', 'pane', 0), 3, 'a move keeps state')
assert.equal(cleanups, 0)
release()
release()
await tick()
assert.equal(store.has('fixture', 'a'), false, 'a closed view releases its instance')
assert.equal(cleanups, 1, 'cleanups run once, on dispose')
assert.equal(store.get('fixture', 'a', 'pane', 0), 0)
// Instances are independent: two sessions' views never share a value.
store.set('fixture', 'x', 'pane', 1)
store.set('fixture', 'y', 'pane', 2)
assert.equal(store.get('fixture', 'x', 'pane', 0), 1)
assert.equal(store.get('fixture', 'y', 'pane', 0), 2)
let notified = 0
const unsubscribe = store.subscribe('fixture', 'x', () => {
  notified++
})
store.set('fixture', 'x', 'pane', 1)
store.set('fixture', 'y', 'pane', 5)
assert.equal(notified, 0, 'an unchanged value or another instance does not notify')
store.set('fixture', 'x', 'pane', 4)
assert.equal(notified, 1)
unsubscribe()

// Codec: unknown plugins and other state versions survive a round trip.
const versions = { fixture: 2, ...pluginStateVersions([]) }
const saved = {
  version: 1,
  plugins: {
    fixture: { stateVersion: 2, instances: { b: { pane: 6 } } },
    uninstalled: { stateVersion: 1, instances: { z: { note: 'keep me' } } },
    downgraded: { stateVersion: 9, instances: { q: { pane: 1 } } },
  },
}
const restoredStore = createPluginStateStore()
restoredStore.restore(saved, { ...versions, downgraded: 1 })
assert.equal(restoredStore.get('fixture', 'b', 'pane', 0), 6)
assert.equal(restoredStore.get('downgraded', 'q', 'pane', 0), 0, 'a state version mismatch restores defaults')
const roundTrip = restoredStore.snapshot({ ...versions, downgraded: 1 })
assert.deepEqual(roundTrip.plugins.uninstalled, saved.plugins.uninstalled, 'an unknown plugin keeps its data')
assert.deepEqual(roundTrip.plugins.downgraded, saved.plugins.downgraded, 'a mismatched version keeps its data')
assert.deepEqual(roundTrip.plugins.fixture, saved.plugins.fixture)
for (const junk of [null, 'x', [], { version: 2 }, { version: 1, plugins: [] }, { version: 1, plugins: { a: { stateVersion: 'x' } } }]) {
  assert.deepEqual(decodePluginStateSnapshot(junk).plugins, {})
}

// Command bus: the first host that claims a command handles it.
const seen: string[] = []
const offA = subscribePluginCommands((id) => {
  seen.push(`a:${id}`)
  return false
})
const offB = subscribePluginCommands((id) => {
  seen.push(`b:${id}`)
  return id === 'analytics'
})
assert.equal(dispatchPluginCommand('analytics'), true)
assert.equal(dispatchPluginCommand('nothing'), false)
offA()
offB()
assert.equal(dispatchPluginCommand('analytics'), false)
assert.deepEqual(seen, ['a:analytics', 'b:analytics', 'a:nothing', 'b:nothing'])

// Panel surfaces are side-panel kinds the hosts and saved layouts already know.
for (const surface of listPluginSurfaces('tui')) {
  if (surface.placements.includes('panel'))
    assert.ok((RIGHT_PANEL_SURFACE_KINDS as readonly string[]).includes(surface.id), `${surface.id} is a panel surface but no side-panel kind`)
}
assert.equal(isPluginPanelSurfaceId('diff'), true)
assert.equal(isPluginPanelSurfaceId('analytics'), false)
const { POPOVER_WINDOWS } = await import('../tui/opentui/popoverWindows')
assert.equal('diff' in POPOVER_WINDOWS, false, 'a panel surface is not also a popover window kind')
assert.equal('analytics' in POPOVER_WINDOWS, true)
assert.equal(POPOVER_WINDOWS.editor?.keys, 'capture', 'the editor plugin keeps capturing keys as a window')

// Enablement: malformed settings mean every plugin on; unknown ids survive;
// the store notifies only on a change.
for (const junk of [null, 'x', [], { version: 2, disabled: ['git'] }, { version: 1, disabled: 'git' }]) {
  assert.deepEqual(decodePluginSettings(junk), DEFAULT_PLUGIN_SETTINGS)
}
// Plugins that ship off (enabledByDefault: false) stay in the list unless opted into.
assert.deepEqual(
  decodePluginSettings({ version: 1, disabled: ['git', 'git', 7, '', 'retired'] }).disabled,
  [...new Set(['git', 'retired', ...DEFAULT_PLUGIN_SETTINGS.disabled])].sort(),
)
let changes = 0
const offEnablement = subscribePluginEnablement(() => {
  changes++
})
const off = withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'git', false)
applyPluginSettings(off)
applyPluginSettings(off)
assert.equal(isPluginEnabled('git'), false)
assert.equal(isPluginEnabled('analytics'), true)
assert.equal(changes, 1, 'reapplying the same choice notifies nobody')
applyPluginSettings(withPluginEnabled(off, 'git', true))
assert.equal(isPluginEnabled('git'), true)
offEnablement()
const settingsFile = path.join(mkdtempSync(path.join(tmpdir(), 'plugin-settings-')), 'nested', 'plugins.json')
assert.deepEqual(readPluginSettingsFile(settingsFile), DEFAULT_PLUGIN_SETTINGS, 'a missing file is every plugin on')
writePluginSettingsFile(withPluginEnabled(decodePluginSettings({ version: 1, disabled: ['retired'] }), 'analytics', false), settingsFile)
assert.deepEqual(
  readPluginSettingsFile(settingsFile).disabled,
  [...new Set(['analytics', 'retired', ...DEFAULT_PLUGIN_SETTINGS.disabled])].sort(),
  'a plugin this build lacks keeps its choice',
)
writeFileSync(settingsFile, '{"version":1,"disabled":[')
assert.deepEqual(readPluginSettingsFile(settingsFile), DEFAULT_PLUGIN_SETTINGS)

console.log(JSON.stringify({ test: 'plugin host', passed: true, plugins: PLUGIN_MANIFESTS.length, metadataModules: graph.length }))

// A retired generation must never release or dispose its replacement.
const generations = createPluginStateStore({ disposeDelayMs: 10 })
const oldRelease = generations.hold('fixture', 'generation')
oldRelease()
generations.disposeNow('fixture', 'generation')
const newRelease = generations.hold('fixture', 'generation')
let replacementCleanups = 0
generations.onDispose('fixture', 'generation', () => {
  replacementCleanups++
})
await new Promise((resolve) => setTimeout(resolve, 30))
assert.equal(generations.has('fixture', 'generation'), true, 'an old timer disposed a mounted replacement')
assert.equal(replacementCleanups, 0)
const staleRelease = generations.hold('fixture', 'generation')
generations.disposeNow('fixture', 'generation')
const finalRelease = generations.hold('fixture', 'generation')
staleRelease()
newRelease()
await new Promise((resolve) => setTimeout(resolve, 30))
assert.equal(generations.has('fixture', 'generation'), true, 'a stale release decremented a replacement hold')
finalRelease()
await new Promise((resolve) => setTimeout(resolve, 30))
assert.equal(generations.has('fixture', 'generation'), false)

// Service declarations are enforced against each view, not just renderer metadata.
const required = fixture.surfaces[0]!
assert.match(resolvePluginServices(required, {}).error!.message, /session-transcript/)
const transcript = {}
const scoped = resolvePluginServices(required, { 'session-transcript': transcript, secret: {} })
assert.equal(scoped.error, null)
assert.deepEqual(Object.keys(scoped.services), ['session-transcript'])
assert.equal(scoped.services['session-transcript'], transcript)
assert.equal(resolvePluginServices({ ...required, optionalServices: ['clipboard'] }, { 'session-transcript': transcript }).error, null)

// Separate owners share values only after an explicit relocation.
store.set('fixture', 'window-a:target', 'selection', 7)
store.set('fixture', 'window-b:target', 'selection', 9)
store.copyOwner('window-a', 'window-c')
assert.equal(store.get('fixture', 'window-b:target', 'selection', 0), 9)
assert.equal(store.get('fixture', 'window-c:target', 'selection', 0), 7)
console.log('Plugin generation safety, per-view service validation and explicit ownership transfer passed')

assert.deepEqual(
  RIGHT_PANEL_SURFACE_KINDS,
  [
    'browser',
    'terminal',
    'files',
    'diff',
    'proof',
    'tasks',
    'pull-request',
    'time-machine',
    'schedules',
    'did-you-know',
    'plan-review',
    'skills-manager',
    'projects',
    'spec-kit',
    'compound-engineering',
    'instructions-manager',
    'beads',
    'project-memory',
    'corrections',
    'workflow-packs',
    'adaptive-ui',
    'agents',
  ],
  'manifest registration includes tasks and preserves relative panel order',
)
store.set('other-plugin', 'window-a:target', 'private', 1)
store.copyOwner('window-a', 'window-d', 'fixture')
assert.equal(store.get('fixture', 'window-d:target', 'selection', 0), 7)
assert.equal(store.has('other-plugin', 'window-d:target'), false, 'relocation copied another plugin into the destination')

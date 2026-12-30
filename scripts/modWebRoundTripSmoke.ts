// What the daemon parsed must survive the Web parsing it again: nothing a mod declares is lost.
import assert from 'node:assert/strict'
import { parseLocalPluginManifest } from '../lib/plugins/localManifest'
import { listLocalPluginManifests } from '../lib/plugins/catalog'
import { applyWebLocalPlugins } from '../components/shell/localPlugins'

const source = {
  id: 'everything',
  title: 'Everything',
  commands: [{ id: 'go', label: 'Go' }],
  widgets: [{ id: 'corner', slot: 'corner' }],
  barItems: [{ id: 'status', label: 'Status', command: 'go', refreshMs: 30_000 }],
  themes: [
    {
      id: 'ink',
      label: 'Ink',
      category: 'dark',
      icon: 'i',
      css: '--bg: #000000;',
      tui: { bg: '#000000', text: '#ffffff', muted: '#888888', accent: '#00ffff', warm: '#ffaa00' },
    },
  ],
  transcriptViews: [{ id: 'calm', name: 'Calm', base: 'stream', overrides: { density: 'compact' } }],
  blocks: [{ kind: 'ticket', pattern: 'TICKET-(\\d+)', flags: 'i', title: 'Ticket $1', lines: ['one'], tone: 'warning' }],
  hints: [{ context: 'composer', key: 'g', label: 'go', order: 2 }],
  mentions: [{ id: 'people', items: [{ name: 'Ops', detail: 'team', insert: 'ops' }] }],
}
const parsed = parseLocalPluginManifest(source, new Set())
assert(parsed.manifest, parsed.problems.join('; '))
applyWebLocalPlugins({ local: { dir: '/mods', plugins: [JSON.parse(JSON.stringify(parsed.manifest))], refused: [] } })
const registered = listLocalPluginManifests().find((manifest) => manifest.id === 'everything')
assert(registered, 'the Web refused a mod the daemon accepted')
for (const key of ['commands', 'widgets', 'localWidgets', 'barItems', 'themes', 'transcriptViews', 'blocks', 'hints', 'mentions'] as const) {
  assert.deepEqual(registered[key], parsed.manifest[key], `the Web lost or changed ${key}`)
}
// A mod that only ships a theme is the case a partial rebuild refuses outright.
const themeOnly = parseLocalPluginManifest({ id: 'only-theme', title: 'Only theme', themes: source.themes }, new Set()).manifest!
applyWebLocalPlugins({ local: { dir: '/mods', plugins: [JSON.parse(JSON.stringify(themeOnly))], refused: [] } })
assert(
  listLocalPluginManifests().some((manifest) => manifest.id === 'only-theme'),
  'a theme-only mod did not reach the Web',
)
console.log('Mod Web round trip: every declared contribution survives')
process.exit(0)

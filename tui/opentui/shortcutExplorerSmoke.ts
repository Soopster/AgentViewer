import assert from 'node:assert/strict'
import { filterPaletteCommands } from './app/commandPaletteState'
import { COMMANDS } from './app/commands'
import { shortcutGuide } from './app/shortcutGuide'
import { installUserKeys, resolveChords } from './userKeys'
const context = {
  effectiveFocus: 'messages',
  sidebarView: 'sessions',
  matches: false,
  diff: false,
  paging: false,
  tabs: false,
  rail: true,
  panel: false,
  tasks: false,
  composerActive: false,
  split: false,
} as const
const active = (overrides: Partial<Parameters<typeof shortcutGuide>[1]> = {}) =>
  new Map(shortcutGuide(COMMANDS, { ...context, ...overrides }).commands.map((c) => [c.id, c.key]))
const normal = active()
assert.equal(normal.get('search'), '/')
assert(!normal.has('session-search') && !normal.has('search-next') && !normal.has('diff-layout'))
const rail = active({ effectiveFocus: 'sessions' })
assert.equal(rail.get('session-search'), '/')
assert(!rail.has('copy') && !rail.has('search'))
const diff = active({ matches: true, diff: true, paging: true })
assert.equal(diff.get('diff-layout'), 's')
assert(!diff.has('search-next') && !diff.has('technical-prev'))
assert(active({ matches: true }).has('search-next'))
assert(active({ tasks: true }).has('tasks-expand'))
installUserKeys(
  resolveChords(
    { chords: { g: 'refresh' }, commands: [{ key: '!', name: 'Custom build', run: ['build'] }], problems: [] },
    new Map(COMMANDS.map((c) => [c.id, c.label])),
  ),
)
assert(active().get('refresh')?.includes('⌃K g'))
const guide = shortcutGuide(COMMANDS, { ...context, inspectable: true })
assert.equal(filterPaletteCommands(guide.commands, 'ctrl+k !')[0]?.label, 'Run Custom build')
assert.equal(filterPaletteCommands(guide.commands, 'shift+i')[0]?.id, 'inspect-current')
installUserKeys(null)

import { handleWindowAndTabKeys } from './app/keys/windowTabKeys'
import { handleWindowControlKeys } from './app/keys/windowControlKeys'
import assert from 'node:assert/strict'
import { COMMANDS } from './app/commands'
import { chordEntries, SPLIT_CHORD_MAP, chordHelpRows } from './chordHelp'
import { PORTABLE_COMMAND_CHORDS } from './shortcutKeys'
import { installUserKeys, resolveChords } from './userKeys'

const key = (id: string) => COMMANDS.find((command) => command.id === id)!.key
const seen = new Map<string, string>()
for (const command of COMMANDS) {
  for (const shortcut of command.key.split(' / ')) {
    if (!shortcut || shortcut === '? palette') continue
    assert.ok(!seen.has(shortcut), `${shortcut} shared by ${seen.get(shortcut)} and ${command.id}`)
    seen.set(shortcut, command.id)
  }
}
for (const [letter, entry] of Object.entries(PORTABLE_COMMAND_CHORDS)) {
  assert.equal(seen.get('⌃K ' + letter), entry.command)
}
const splitKeys = chordEntries(SPLIT_CHORD_MAP).flatMap((entry) => entry.keys.split(' · '))
assert.equal(new Set(splitKeys).size, splitKeys.length)
for (const shortcut of seen.keys()) {
  if (shortcut.startsWith('⌃B ')) assert.ok(splitKeys.includes(shortcut === '⌃B Enter' ? 'enter' : shortcut.slice(3)), shortcut)
}
assert.equal(key('split-focus-prev'), '')
assert.ok(chordHelpRows(SPLIT_CHORD_MAP).some((row) => row.keys === 'x' && !row.runnable && row.label.includes('zoom')))
assert.ok(COMMANDS.find((command) => command.id === 'mark')?.label.includes('resume'))
installUserKeys(
  resolveChords(
    { chords: { v: null, g: 'refresh', ' ': 'split-flip' }, commands: [], problems: [] },
    new Map(COMMANDS.map((command) => [command.id, command.label])),
  ),
)
assert.equal(key('transcript-pager'), '')
assert.equal(key('pull-requests'), '⌃⇧G')
assert.equal(key('refresh'), '⌃K g / r')
assert.ok(key('window-previous').includes('⌃K space'))
installUserKeys(null)

const handled = (action: () => void) => action()
const closed: string[] = []
for (const shift of [false, true]) {
  handleWindowAndTabKeys({
    effectiveFocus: 'messages',
    showTabs: true,
    shownPopoverTab: 'editor',
    handled,
    key: { name: 'w', shift },
    sequence: shift ? 'W' : 'w',
    closePopoverTab: (tab: string) => closed.push(tab),
  } as unknown as Parameters<typeof handleWindowAndTabKeys>[0])
}
assert.deepEqual(closed, ['editor'], 'only plain w closes a tab')

const actions: string[] = []
handleWindowControlKeys({
  key: { name: 'return' },
  sequence: '\r',
  handled,
  splitChordPending: true,
  workspacesEnabled: true,
  workspaceLaunched: false,
  isCtrl: () => false,
  isCtrlShift: () => false,
  setSplitChordPending: () => {},
  focusedControlKey: () => null,
  openWindowControlMenu: () => actions.push('menu'),
  setWorkspaceLaunched: () => actions.push('launch'),
  setWorkspaceHasSession: () => {},
  setFocusedPane: () => {},
} as unknown as Parameters<typeof handleWindowControlKeys>[0])
assert.deepEqual(actions, ['menu'], '⌃B Enter takes priority over the workspace launcher')

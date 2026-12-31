import assert from 'node:assert/strict'
import { parseKeypress } from '@opentui/core'
import { handleWindowControlKeys } from './app/keys/windowControlKeys'
import { PORTABLE_COMMAND_CHORDS, isCtrlKey, isCtrlShiftKey } from './shortcutKeys'

function dispatch(raw: string, prefix = 'b') {
  const key = parseKeypress(raw, { useKittyKeyboard: true })
  assert.ok(key)
  const actions: string[] = []
  const record = (name: string) => () => actions.push(name)
  const consumed = handleWindowControlKeys({
    key,
    sequence: key.sequence,
    handled: (run: () => void) => run(),
    isCtrl: (letter: string) => isCtrlKey(key, letter),
    isCtrlShift: (letter: string) => isCtrlShiftKey(key, letter),
    splitChordPending: prefix === 'b',
    commandChordPending: prefix === 'k',
    windowControlMode: prefix === 'manage' ? 'manage' : null,
    endWindowResizeGroup: () => {},
    focusedControlKey: () => 'test',
    runWindowControlAction: (_id: string, action: string) => actions.push(action),
    setSplitChordPending: record('clear'),
    setCommandChordPending: record('clear'),
    executeCommandPalette: (id: string) => actions.push(id),
    openPopoverKind: () => 'editor',
    openPopoverWindow: record('popover'),
    toggleWorkspaces: record('workspaces'),
    setWindowPickerOpen: record('layout'),
    openSpaces: record('spaces'),
    addSplitPane: (axis: string) => actions.push(axis),
    windowItems: [],
    readControlWindows: () => [],
    windowNumberOffset: 1,
    setChordHelp: record('help'),
    resizeFocusedWindow: (delta: number) => actions.push('resize' + delta),
    resizeSecondaryDivider: (delta: number) => actions.push('row' + delta),
    resizeSplitReader: record('even'),
    swapWindowInDirection: (direction: string) => actions.push('swap ' + direction),
    focusWindowInDirection: (direction: string) => actions.push('focus ' + direction),
    focusedWindowItem: { kind: 'session', session: { provider: 'claude', id: 'test' } },
    windowItemKey: () => 'test',
    breakOutWindowTab: record('detach'),
    undoWindowLayout: record('undo'),
    redoWindowLayout: record('redo'),
    reopenClosedWindow: record('reopen'),
    closeSplitPane: record('close'),
    openRecentWindows: record('recent'),
    showNotice: record('notice'),
  } as unknown as Parameters<typeof handleWindowControlKeys>[0])
  assert.ok(consumed)
  return actions
}

for (const [letter, action] of Object.entries({ W: 'workspaces', S: 'spaces', U: 'redo', X: 'reopen', L: 'recent' })) {
  const code = letter.toLowerCase().charCodeAt(0)
  for (const raw of [letter, `\x1b[${code};2u`, `\x1b[27;2;${code}~`, `\x1b[${code};6u`]) {
    assert.deepEqual(dispatch(raw), ['clear', action], JSON.stringify(raw))
  }
}
for (const [letter, action] of Object.entries({ w: 'layout', s: 'rows', u: 'undo', x: 'close' })) {
  assert.deepEqual(dispatch(letter), ['clear', action])
}
for (const prefix of ['b', 'k']) {
  for (const shift of ['\x1b[57441;2u', '\x1b[57447;2u']) assert.deepEqual(dispatch(shift, prefix), [], 'Shift alone must leave the chord pending')
}
for (const [letter, { command }] of Object.entries(PORTABLE_COMMAND_CHORDS)) {
  for (const raw of [letter, letter.toUpperCase(), `\x1b[27;2;${letter.charCodeAt(0)}~`]) {
    assert.deepEqual(dispatch(raw, 'k'), ['clear', command], JSON.stringify(raw))
  }
}
for (const [base, action] of Object.entries({
  '5': 'columns',
  "'": 'rows',
  '/': 'help',
  ',': 'resize-1',
  '.': 'resize1',
  '=': 'row1',
  '-': 'row-1',
  '1': 'detach',
})) {
  const code = base.charCodeAt(0)
  for (const raw of [`\x1b[27;2;${code}~`, `\x1b[${code};2u`]) assert.deepEqual(dispatch(raw), ['clear', action], JSON.stringify(raw))
}
assert.deepEqual(dispatch('\x1b[27;2;47~', 'k'), ['clear', 'help'])
assert.deepEqual(dispatch('\x1b[53:43;2u'), ['clear', 'row1'], 'keep the symbol supplied by the keyboard layout')
for (const [suffix, direction] of Object.entries({ A: 'up', B: 'down', C: 'right', D: 'left' })) {
  assert.deepEqual(dispatch(`\x1b[1;2${suffix}`), ['clear', 'swap ' + direction])
  assert.deepEqual(dispatch(`\x1b[${suffix}`), ['clear', 'focus ' + direction])
}

assert.deepEqual(dispatch('\x1b[27;2;61~', 'manage'), ['row-grow'], 'Shift+= grows instead of equalizing')
assert.deepEqual(dispatch('\x1b[27;2;46~', 'manage'), ['reader-grow'])
assert.deepEqual(dispatch('=', 'manage'), ['equalize'])

/** @jsxImportSource @opentui/react */
// The bar's two-click Stop, pins, Git actions, search prefixes, shortcuts and per-Space layouts.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
// Layouts are saved under the working directory; keep the smoke out of the real one.
process.chdir(mkdtempSync(path.join(tmpdir(), 'omni-bar-more-')))
import { useState } from 'react'
import { BoxRenderable, RGBA } from '@opentui/core'
import { act, testRender } from './testRender'
import { DARK_THEME } from '../theme'
import { OmniBar, OmniGit, OmniPin, OmniSearch, OmniSettings } from '../../plugins/omni-bar/tui'
import { omniLayoutStore } from '../../plugins/omni-bar/tui/storage'
import { WEB_DEFAULT_LAYOUT } from '../../plugins/omni-bar/web/storage'
import { availableActions, OMNI_COMMAND_SHORTCUTS, overviewSegments, runOmniAction } from '../../plugins/omni-bar/model'
import {
  createLayoutStore,
  DEFAULT_OMNI_LAYOUT,
  mergeVisibleLayout,
  normalizeLayout,
  OMNI_ITEMS,
  togglePin,
  visibleLayout,
} from '../../plugins/omni-bar/layout'
import { gitActions } from '../../plugins/omni-bar/gitActions'
import { localRows, parseSearch, remoteRows } from '../../plugins/omni-bar/search'
import { STOP_ARM_MS } from '../../plugins/omni-bar/useOmniLive'
import { getPluginCommand } from '../../lib/plugins/catalog'
import type { PluginShellOverview } from '../../lib/plugins/shellOverview'
import type { TuiPluginKeyHandler, TuiPluginViewProps } from './shell/pluginTypes'
import type { ViewIconSet } from '../viewSpec'
import { iconSetSegmentCaps } from './icons'

const log: string[] = []
const snapshot = {
  cwd: '/repo',
  sessionKey: 'a',
  sessionTitle: 'Test',
  activity: 'Working',
  running: true,
  startedAt: null,
  runningCount: 1,
  attentionCount: 0,
  spaces: { id: 'space-1', name: 'One' },
}
const git = { branch: 'feature/x', modified: 2, untracked: 1, stashes: 0 }
const commandList: { id: string; label: string }[] = [
  { id: 'daily-summary', label: 'Daily summary of agent work' },
  { id: 'demo:deploy', label: 'Deploy preview' },
]
const base: PluginShellOverview = {
  snapshot,
  readGit: async () => git,
  run: (action) => log.push(`run ${action}`),
  stop: () => log.push('stop'),
  copyText: (text) => log.push(`copy ${text}`),
  insertText: (text) => log.push(`insert ${text}`),
  listSessions: () => [{ key: 'b', title: 'Fix the parser', project: 'repo' }],
  openSession: (session) => log.push(`open ${session.key}`),
  searchFiles: async (query) => {
    log.push(`files ${query}`)
    return ['src/lib/parser.ts']
  },
  openFile: (file) => log.push(`file ${file}`),
  searchHistory: async (query) => {
    log.push(`history ${query}`)
    return [{ session: { key: 'old', title: 'Old chat', project: 'repo' }, snippet: 'we broke the \u001b[31mparser‮ here' }]
  },
  commands: {
    ids: ['omni-bar-git', 'omni-bar-pin', 'checkpoints', 'daily-summary', 'demo:deploy'],
    run: (id) => log.push(`command ${id}`),
    list: () => commandList,
  },
}

// Every built-in shortcut names a command that exists and has a layout item.
for (const shortcut of OMNI_COMMAND_SHORTCUTS) {
  assert(getPluginCommand(shortcut.id), `${shortcut.id} is not a plugin command`)
  assert(
    OMNI_ITEMS.some((item) => item.id === shortcut.id),
    `${shortcut.id} has no layout item`,
  )
}

// Stop: shown only for a running turn, and listed in the actions menu.
const bar = (overview: PluginShellOverview, width = 220, stop: 'ready' | null = 'ready') =>
  overviewSegments(overview.snapshot, git, width, 0, overview.commands?.ids, DEFAULT_OMNI_LAYOUT, undefined, undefined, { stop: stop ?? undefined })
assert(bar(base).some((segment) => segment.action === 'stop') && bar(base, 40).some((segment) => segment.action === 'stop'))
assert(!bar({ ...base, snapshot: { ...snapshot, running: false } }).some((segment) => segment.action === 'stop'))
assert(!bar(base, 220, null).some((segment) => segment.action === 'stop'))
assert(availableActions(base).some((action) => action.id === 'stop') && !availableActions({ ...base, stop: undefined }).some((action) => action.id === 'stop'))
runOmniAction({ ...base, snapshot: { ...snapshot, running: false } }, 'stop')
assert(!log.includes('stop'), 'an idle session was stopped')

// Pins: kept through normalising, ahead of the shortcuts, hidden while unavailable, removable.
const pinned = togglePin(DEFAULT_OMNI_LAYOUT, 'demo:deploy')
assert(
  normalizeLayout(JSON.parse(JSON.stringify(pinned))).some((item) => item.id === 'command:demo:deploy'),
  'a saved pin was dropped',
)
assert(pinned.findIndex((item) => item.id === 'command:demo:deploy') < pinned.findIndex((item) => item.id === 'files'))
const named = new Map([['demo:deploy', 'Deploy preview']])
const pinSegment = (ids: readonly string[]) =>
  overviewSegments(snapshot, null, 220, 0, ids, pinned, undefined, undefined, { pinned: named }).find((segment) => segment.action === 'command:demo:deploy')
assert(pinSegment(['demo:deploy'])?.text.includes('Deploy preview'))
assert.equal(pinSegment([]), undefined, 'a pin whose command is unavailable was drawn')
// The Web's header is about 73 columns: a pin still fits there, ahead of the shortcuts, and Stop is on by default.
const header = overviewSegments(snapshot, null, 73, 0, ['files', 'demo:deploy'], togglePin(WEB_DEFAULT_LAYOUT, 'demo:deploy'), undefined, undefined, {
  pinned: named,
  stop: 'ready',
}).map((segment) => segment.action)
assert(header.includes('stop'), "Stop is off in the Web's default layout")
// Measured in a browser: 70 columns of content, with a cost reading beside a long command name.
const roomy = overviewSegments(
  { ...snapshot, running: false, runningCount: 0, spaces: undefined, usage: { costUsd: 7.52 } },
  null,
  70,
  0,
  ['files', 'demo:deploy'],
  togglePin(WEB_DEFAULT_LAYOUT, 'demo:deploy'),
  undefined,
  undefined,
  { pinned: new Map([['demo:deploy', 'Daily summary of agent work']]) },
).map((segment) => segment.action)
assert(roomy.includes('command:demo:deploy') && roomy.includes('usage'), 'a pin did not fit the Web header')
runOmniAction(base, 'command:demo:deploy')
assert.equal(log.at(-1), 'command demo:deploy')
const visible = visibleLayout(pinned)
const removed = mergeVisibleLayout(
  pinned,
  visible.filter((item) => item.id !== 'command:demo:deploy'),
)
assert.deepEqual(
  removed.map((item) => item.id),
  DEFAULT_OMNI_LAYOUT.map((item) => item.id),
  'unpinning from settings disturbed the other items',
)
assert.deepEqual(
  togglePin(pinned, 'demo:deploy').map((item) => item.id),
  DEFAULT_OMNI_LAYOUT.map((item) => item.id),
)

// Per Space: shared until a Space is given its own, and saved in a shape old files still read as.
let saved: unknown = DEFAULT_OMNI_LAYOUT.map((item) => ({ ...item }))
const storage = {
  read: () => saved,
  write: (value: unknown) => {
    saved = JSON.parse(JSON.stringify(value))
  },
}
const store = createLayoutStore(storage)
const filesOn = (scope?: string) => store.get(scope).find((item) => item.id === 'files')!.enabled
const flip = (scope?: string) =>
  store.set(
    store.get(scope).map((item) => (item.id === 'files' ? { ...item, enabled: !item.enabled } : item)),
    scope,
  )
flip('s1')
assert(!filesOn() && !filesOn('s2'), 'a Space with no layout of its own did not edit the shared one')
assert(Array.isArray(saved))
store.setOwn('s1', true)
flip('s1')
assert(filesOn('s1') && !filesOn() && !filesOn('s2'), "one Space's change reached another")
assert.equal(store.get('s1'), store.get('s1'), 'a read must be stable for useSyncExternalStore')
const reread = createLayoutStore(storage)
assert(reread.hasOwn('s1') && reread.get('s1').find((item) => item.id === 'files')!.enabled)
assert.deepEqual(reread.getProfile('s1').appearance, { fill: 'default', separators: true })
store.setAppearance({ fill: 'deep' })
assert.equal(store.getProfile('s1').appearance.fill, 'default', 'shared fill reached a Space with its own layout')
store.setAppearance({ separators: false, border: true }, 's1')
const restored = createLayoutStore(storage)
assert.deepEqual(restored.getProfile().appearance, { fill: 'deep', separators: true })
assert.deepEqual(restored.getProfile('s1').appearance, { fill: 'default', separators: false, border: true })
assert(filesOn('s1') && !filesOn(), 'updating appearance changed item visibility')
store.reset('s1')
assert(store.hasOwn('s1') && !filesOn(), 'resetting one Space touched the shared layout')
assert.deepEqual(store.getProfile('s1').appearance, { fill: 'default', separators: true })
store.setAppearance({ fill: 'default' })
store.setOwn('s1', false)
assert(!filesOn('s1') && Array.isArray(saved))

// Git actions: a commit request only fills the composer, and only with something to commit.
const actionsFor = (overview: PluginShellOverview, summary = git) => gitActions(overview, summary)
assert.deepEqual(
  actionsFor(base).map((action) => action.id),
  ['status', 'copy-branch', 'checkpoints', 'ask-commit'],
)
assert(!actionsFor(base, { ...git, modified: 0, untracked: 0 }).some((action) => action.id === 'ask-commit'))
actionsFor(base)
  .find((action) => action.id === 'ask-commit')!
  .run()
assert(log.at(-1)!.startsWith('insert Commit the current changes'))
assert(bar(base).some((segment) => segment.action === 'omni-bar-git'))
assert(!bar({ ...base, commands: { ids: [], run: () => {} } }).some((segment) => segment.action === 'omni-bar-git'))

// Search prefixes.
assert.deepEqual(
  ['x', '>x', '@ x', '#x'].map((query) => parseSearch(query).mode),
  ['sessions', 'commands', 'files', 'history'],
)
assert.deepEqual(
  localRows(base, '>deploy').map((row) => row.title),
  ['Deploy preview'],
)
// Host palette commands carry their own runner and detail, and match on the detail (category, key).
{
  const ran: string[] = []
  const host = {
    ...base,
    commands: {
      ...base.commands!,
      list: () => [...commandList, { id: 'toggle-fleet', label: 'Toggle fleet strip', detail: 'View · ⇧A', run: () => ran.push('toggle-fleet') }],
    },
  }
  const [row] = localRows(host, '>view fleet')
  assert.equal(row?.title, 'Toggle fleet strip')
  assert.equal(row?.detail, 'View · ⇧A')
  row!.run()
  assert.deepEqual(ran, ['toggle-fleet'], 'a host command ran through commands.run instead of its own runner')
  assert.equal(localRows(host, '>deploy')[0]?.detail, 'command')
}
assert.equal(remoteRows(base, '#a'), null, 'one letter searched the whole history')
assert.equal(remoteRows({ ...base, searchFiles: undefined }, '@x'), null)
const hit = (await remoteRows(base, '#parser')!())[0]!
assert(!/[\u001b‮]/.test(hit.detail), 'a snippet kept control characters')

let show: (view: string) => void
let useIconSet: (iconSet: ViewIconSet) => void
let keys: TuiPluginKeyHandler | null = null
function Harness() {
  const [view, setView] = useState('bar')
  const [iconSet, setIconSet] = useState<ViewIconSet>('standard')
  show = setView
  useIconSet = setIconSet
  const props = {
    services: { 'shell-overview': base },
    theme: DARK_THEME,
    width: 180,
    height: 20,
    close: () => {
      log.push('close')
      setView('bar')
    },
    registerKeys: (handler: TuiPluginKeyHandler | null) => {
      keys = handler
    },
  } as unknown as TuiPluginViewProps
  return (
    <box flexDirection="column" width={180} height={22}>
      <OmniBar
        slot="top-bar"
        theme={DARK_THEME}
        width={180}
        height={2}
        services={{
          'shell-overview': {
            ...base,
            terminalIconSet: iconSet,
            commands: { ...base.commands!, ids: [...base.commands!.ids, ...OMNI_COMMAND_SHORTCUTS.map((shortcut) => shortcut.id)] },
          },
        }}
      />
      <box width={180} height={20}>
        {view === 'search' ? (
          <OmniSearch {...props} />
        ) : view === 'pin' ? (
          <OmniPin {...props} />
        ) : view === 'git' ? (
          <OmniGit {...props} />
        ) : view === 'settings' ? (
          <OmniSettings {...props} />
        ) : null}
      </box>
    </box>
  )
}
const setup = await testRender(<Harness />, { width: 180, height: 22 })
const settle = async (ms = 80) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await setup.flush()
  })
}
const screen = () => setup.captureCharFrame()
const press = async (name: string, sequence = name.length === 1 ? name : '') => {
  await act(async () => {
    keys?.({ name, sequence, ctrl: false, shift: false } as never)
  })
  await settle(30)
}
const type = async (text: string) => {
  for (const char of text) await press(char === ' ' ? 'space' : char, char)
}
const open = async (view: string) => {
  await act(async () => {
    show(view)
  })
  await settle()
}
const click = async (id: string) => {
  const node = setup.renderer.root.findDescendantById(id)!
  assert(node, `${id} is not on screen`)
  await act(async () => {
    await setup.mockMouse.click(node.x + 1, node.y)
  })
  await settle()
}
try {
  await settle()
  const stops = () => log.filter((entry) => entry === 'stop').length
  await click('omni-bar:stop')
  assert.equal(stops(), 0, 'one click stopped the turn')
  assert(screen().includes('Stop?'), screen().split('\n')[0])
  await click('omni-bar:stop')
  assert.equal(stops(), 1)
  await click('omni-bar:stop')
  await settle(STOP_ARM_MS + 200)
  assert(!screen().includes('Stop?'), 'Stop stayed armed')
  await click('omni-bar:stop')
  assert.equal(stops(), 1, 'a click after the time ran out stopped the turn')
  await click('omni-bar:omni-bar-git')
  assert.equal(log.at(-1), 'command omni-bar-git')

  await open('git')
  assert(screen().includes('Copy branch name · feature/x') && screen().includes('3 changed files'))
  await press('down')
  await press('return')
  assert.equal(log.at(-1), 'copy feature/x')

  await open('search')
  await type('>deploy')
  assert(screen().includes('Deploy preview'))
  await press('return')
  assert.equal(log.at(-1), 'command demo:deploy')
  // More results than fit: the list scrolls with the cursor instead of cutting rows off.
  const extras = Array.from({ length: 30 }, (_, n) => ({ id: `demo:zz${n}`, label: `Zz command ${String(n).padStart(2, '0')}` }))
  commandList.push(...extras)
  await open('search')
  await type('>zz')
  assert(screen().includes('Zz command 00') && !screen().includes('Zz command 29'))
  await press('up')
  assert(screen().includes('Zz command 29') && !screen().includes('Zz command 00'), 'the cursor moved past the visible rows')
  assert(screen().includes('30 of 30'), 'the position is not shown')
  assert(setup.renderer.root.findDescendantById('omni-bar-search:scrollbar'), 'an overflowing list has no scrollbar')
  await press('return')
  assert.equal(log.at(-1), 'command demo:zz29')
  commandList.splice(2)
  await open('search')
  await type('@pars')
  await settle(300)
  assert(screen().includes('parser.ts'))
  assert.deepEqual(
    log.filter((entry) => entry.startsWith('files')),
    ['files pars'],
    'typing was not debounced',
  )
  await press('return')
  assert.equal(log.at(-1), 'file src/lib/parser.ts')
  await open('search')
  await type('#parser')
  await settle(300)
  assert(screen().includes('Old chat') && screen().includes('we broke'))
  await press('return')
  assert.equal(log.at(-1), 'open old')

  omniLayoutStore.reset()
  await open('pin')
  await type('deploy')
  await press('return')
  assert(screen().includes('[x] Deploy preview'))
  await open('bar')
  assert(screen().includes('◇ Deploy preview'), 'the pin is not on the bar')

  await open('settings')
  await press('s')
  assert(omniLayoutStore.hasOwn('space-1') && screen().includes('[x] s  This Space has its own layout'))
  await act(async () => {
    useIconSet('slant')
  })
  await press('f')
  assert.equal(omniLayoutStore.getProfile('space-1').appearance.fill, 'surface')
  const separator = iconSetSegmentCaps('slant')!.right
  assert(screen().split('\n')[0]!.includes(separator))
  await click('omni-bar-settings:separators')
  assert(!screen().split('\n')[0]!.includes(separator), 'the selected icon set still paints separators')
  const barNode = setup.renderer.root.findDescendantById('omni-bar') as BoxRenderable
  const expectedFill = RGBA.fromHex(DARK_THEME.surface)
  assert(barNode.backgroundColor.equals(expectedFill), 'the bar does not use the selected fill')
  assert(
    barNode.getChildren().every((child) => child instanceof BoxRenderable && child.backgroundColor.equals(expectedFill)),
    'segments broke the continuous fill',
  )
  await press('d')
  await press('F')
  assert.deepEqual(omniLayoutStore.getProfile('space-1').appearance, { fill: 'default', separators: true })
  await press('b')
  await act(async () => {
    useIconSet('standard')
  })
  await settle()
  const borderRow = () => setup.captureSpans().lines[barNode.y + 1]!.spans
  const borderBefore = borderRow()
  assert.equal(borderBefore.map((span) => span.text).join(''), '─'.repeat(barNode.width))
  assert(borderBefore.every((span) => span.fg.equals(RGBA.fromHex(DARK_THEME.border)) && span.bg.equals(RGBA.fromHex(DARK_THEME.surface2))))
  const commandsSegment = setup.renderer.root.findDescendantById('omni-bar:commands') as BoxRenderable
  const idleFill = commandsSegment.backgroundColor
  await act(async () => {
    await setup.mockMouse.moveTo(commandsSegment.x + 1, commandsSegment.y)
  })
  await settle()
  assert(!commandsSegment.backgroundColor.equals(idleFill), 'the pointer did not highlight an item')
  assert.deepEqual(borderRow(), borderBefore, 'hovering an item changed the bottom border')
  await act(async () => {
    await setup.mockMouse.moveTo(commandsSegment.x + 1, barNode.y + 1)
  })
  await settle()
  assert.deepEqual(borderRow(), borderBefore, 'hovering the bottom border changed its paint')
  await press('b')
  // Walk to the pin and remove it from this Space only.
  const at = visibleLayout(omniLayoutStore.get('space-1')).findIndex((item) => item.id === 'command:demo:deploy')
  for (let index = 0; index < at; index++) await press('down')
  assert(screen().includes('Pinned: Deploy preview'))
  await press('x')
  assert(!omniLayoutStore.get('space-1').some((item) => item.id === 'command:demo:deploy'))
  assert(
    omniLayoutStore.get().some((item) => item.id === 'command:demo:deploy'),
    "removing a Space's pin changed the shared layout",
  )
  const file = JSON.parse(readFileSync(path.join(process.cwd(), '.brumby-data', 'omni-bar.json'), 'utf8'))
  assert(file.shared && file.spaces['space-1'])
  // Every item, in every icon set: a name with no icon must fall back, not blank the whole bar.
  await open('bar')
  omniLayoutStore.setOwn('space-1', false)
  omniLayoutStore.set(
    togglePin(
      DEFAULT_OMNI_LAYOUT.map((item) => ({ ...item, enabled: true })),
      'demo:deploy',
    ),
  )
  for (const iconSet of ['standard', 'nerd-font', 'powerline', 'diamond', 'slant', 'pixel', 'flame'] as const) {
    await act(async () => {
      useIconSet(iconSet)
    })
    await settle()
    assert(setup.renderer.root.findDescendantById('omni-bar:commands'), `the bar went blank with the ${iconSet} icon set`)
    assert(setup.renderer.root.findDescendantById('omni-bar:stop') && setup.renderer.root.findDescendantById('omni-bar:omni-bar-git'))
    assert(!screen().split('\n')[0]!.includes('undefined'), `${iconSet} drew a missing icon`)
  }
  console.log('Omni bar more: appearance and per-Space layouts, two-click Stop, pins, Git actions, search prefixes and shortcuts passed')
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}
process.exit(0)

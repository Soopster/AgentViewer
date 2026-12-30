/** @jsxImportSource @opentui/react */
import { useCellValue, drawn } from './cell'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
// The layout is saved under the working directory; keep the smoke out of the real one.
process.chdir(mkdtempSync(path.join(tmpdir(), 'omni-bar-smoke-')))
import { useState } from 'react'
import { act, testRender, watchCells } from './testRender'
import { DARK_THEME } from '../theme'
import { OmniActions, OmniBar } from '../../plugins/omni-bar/tui'
import type { TuiPluginKeyHandler } from './shell/pluginTypes'
import { availableActions, createWaitingOrder, nextWaiting, orderWaiting, overviewSegments, runOmniAction } from '../../plugins/omni-bar/model'
import { searchSessions, sessionTrail } from '../../plugins/omni-bar/navigation'
import { DEFAULT_OMNI_LAYOUT, moveLayoutItem, normalizeLayout, toggleLayoutItem } from '../../plugins/omni-bar/layout'
import { omniLayoutStore } from '../../plugins/omni-bar/tui/storage'
import type { PluginShellOverview, ShellOverviewAction } from '../../lib/plugins/shellOverview'
import type { GitSummary } from '../../lib/gitProvider'
import type { ShellOverviewBarItem } from '../../lib/plugins/barItems'
import type { ViewIconSet } from '../viewSpec'
import { NERD_FONT_ICONS } from './icons'
import { SpacesManager } from './SpacesNavigation'
import { SpacesController } from './spacesStore'
import { WorkspaceContext } from './workspaceContext'
import { useWorkspaceContextGroup } from './app/slices/workspaceContext'

// Another plugin's item: watched only while shown, restarted when what it reads from changes.
const itemWatches: string[] = []
const itemRuns: string[] = []
const barItem = (cwd: string): ShellOverviewBarItem => ({
  key: 'demo:status',
  label: 'Demo status',
  glyph: '▲',
  enabled: true,
  id: `demo ${cwd}`,
  watch: (listener) => {
    itemWatches.push(`start ${cwd}`)
    listener({ text: `reading ${cwd}` })
    return () => {
      itemWatches.push(`stop ${cwd}`)
    }
  },
  run: () => itemRuns.push(cwd),
})
let offerItem = false
let update: (cwd: string, width: number, visible?: boolean, iconSet?: ViewIconSet) => void
let setMenu: (open: boolean) => void
let menuKey: TuiPluginKeyHandler | null = null
const actions: ShellOverviewAction[] = []
const reads: string[] = []
const commands: string[] = []
const spaces = new SpacesController()
const firstSpace = spaces.activeSpace()!
const reviewSpace = spaces.addSpace(mkdtempSync(path.join(tmpdir(), 'omni-bar-review-')), 'Review project')
spaces.activate(firstSpace.id)
let spaceKey: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => boolean) | null = null
let resolveOld: (summary: GitSummary) => void
const oldRead = new Promise<GitSummary>((resolve) => {
  resolveOld = resolve
})
const readGit = async (cwd: string) => {
  reads.push(cwd)
  return cwd === '/old-project' ? oldRead : cwd === '/no-git' ? null : { branch: 'fresh-branch', modified: 2, untracked: 1, stashes: 0 }
}
function Harness() {
  const [state, setState] = useState({ cwd: '/old-project', width: 160, visible: true, iconSet: 'standard' as ViewIconSet })
  const [menu, updateMenu] = useState(false)
  const { openSpaces, spacesMenuOpenCell, spacesQuickSwitchCell, setSpacesMenuOpen } = useWorkspaceContextGroup()
  const spacesMenuOpen = useCellValue(spacesMenuOpenCell)
  const spacesQuickSwitch = useCellValue(spacesQuickSwitchCell)
  setMenu = updateMenu
  update = (cwd, width, visible = true, iconSet = 'standard') => setState({ cwd, width, visible, iconSet })
  const overview: PluginShellOverview = {
    terminalIconSet: state.iconSet,
    snapshot: {
      cwd: state.cwd,
      sessionKey: 'codex:instance:session',
      sessionTitle: 'Test',
      provider: 'codex',
      activity: 'Editing reader',
      running: true,
      startedAt: Date.now() - 124_000,
      runningCount: 3,
      attentionCount: 1,
      spaces: { name: 'Client project', workspace: 'Review' },
    },
    barItems: offerItem ? [barItem(state.cwd)] : [],
    readGit,
    run: (action) => {
      actions.push(action)
      if (action === 'spaces') openSpaces(undefined, false, true)
    },
    commands: { ids: ['files', 'processes', 'index-search', 'editor', 'github', 'analytics', 'omni-bar-settings'], run: (id) => commands.push(id) },
  }
  return (
    <box flexDirection="column">
      {state.visible ? <OmniBar slot="top-bar" theme={DARK_THEME} width={state.width} height={1} services={{ 'shell-overview': overview }} /> : null}
      <text>Existing pinned prompt</text>
      {spacesMenuOpen ? (
        <SpacesManager
          controller={spaces}
          theme={DARK_THEME}
          width={state.width}
          height={18}
          quickSwitch={spacesQuickSwitch}
          onClose={() => setSpacesMenuOpen(false)}
          onKeyHandlerReady={(handler) => {
            spaceKey = handler
          }}
        />
      ) : null}
      {menu ? (
        <OmniActions
          pluginId="omni-bar"
          surfaceId="omni-bar-actions"
          instanceId="test"
          placement="overlay"
          target={{ sessionKey: overview.snapshot.sessionKey, cwd: state.cwd }}
          services={{ 'shell-overview': overview }}
          theme={DARK_THEME}
          accent={DARK_THEME.cyan}
          syntaxStyle={null}
          width={state.width}
          height={8}
          focused
          zIndex={100}
          useState={() => {
            throw new Error('Unexpected persistent state request')
          }}
          onDispose={() => () => {}}
          setCapture={() => {}}
          runCommand={() => false}
          registerKeys={(handler) => {
            menuKey = handler
          }}
          close={() => updateMenu(false)}
        />
      ) : null}
    </box>
  )
}
const setup = await testRender(
  <WorkspaceContext.Provider value={{ controller: spaces, runtime: spaces.runtime(spaces.activeWorkspace()!), space: firstSpace }}>
    <Harness />
  </WorkspaceContext.Provider>,
  { width: 220, height: 8 },
)
const settle = async (ms = 80) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await setup.flush()
  })
}
const screen = () => setup.captureCharFrame()
try {
  await settle()
  assert(screen().includes('Editing reader') && screen().includes('3 running') && screen().includes('1 needs input'))
  const ticking = await watchCells(setup, 2300)
  assert.equal(ticking.frames, 0, 'the running time does not redraw the screen')
  assert.ok(
    ticking.runs.length >= 2 && ticking.runs.every((run) => /^2m \ds$/.test(run.text) && screen().split('\n')[run.y]!.slice(run.x).startsWith('2m ')),
    JSON.stringify(ticking.runs),
  )
  await act(async () => {
    update('/new-project', 160)
  })
  // The bar reads Git once the selection stays (lib/plugins/backgroundRead.ts).
  await settle(500)
  assert(screen().includes('fresh-branch') && screen().includes('3 changed'))
  await act(async () => {
    resolveOld({ branch: 'stale-branch', modified: 99, untracked: 0, stashes: 0 })
  })
  await settle()
  assert(!screen().includes('stale-branch'), 'a late result from the previous repository replaced the current context')
  assert(!screen().includes('Editor'), 'an opt-in shortcut was shown by default')
  assert(!setup.renderer.root.findDescendantById('omni-bar:spaces'), 'Spaces was shown before enabling it')
  await act(async () => {
    omniLayoutStore.set(
      DEFAULT_OMNI_LAYOUT.map((item) =>
        ['editor', 'github', 'analytics', 'pull-requests', 'checkpoints'].includes(item.id) ? { ...item, enabled: true } : item,
      ),
    )
  })
  await act(async () => {
    update('/new-project', 220)
  })
  await settle()
  assert(screen().includes('codex · Test') && screen().includes('+ New') && screen().includes('Terminal') && screen().includes('Search'))
  for (const id of ['files', 'processes', 'index-search']) {
    const node = setup.renderer.root.findDescendantById(`omni-bar:${id}`)!
    await act(async () => {
      await setup.mockMouse.click(node.x + 1, node.y)
    })
    await settle()
    assert.equal(commands.at(-1), id)
  }
  for (const [id, text] of [
    ['editor', 'Editor'],
    ['github', 'GitHub'],
    ['analytics', 'Analytics'],
  ] as const) {
    assert(screen().includes(text), `${text} shortcut missing`)
    const node = setup.renderer.root.findDescendantById(`omni-bar:${id}`)!
    await act(async () => {
      await setup.mockMouse.click(node.x + 1, node.y)
    })
    assert.equal(commands.at(-1), id)
  }
  assert(!screen().includes('PRs') && !screen().includes('Checkpoints'), 'a shortcut for a disabled plugin was shown')
  assert(screen().includes('⎇') && screen().includes('✎ Editor') && screen().includes('⌘ Commands'), 'glyphs missing from the bar')
  const editorNode = setup.renderer.root.findDescendantById('omni-bar:editor')!
  await act(async () => {
    await setup.mockMouse.pressDown(editorNode.x + 2, editorNode.y, 2 as never)
  })
  await act(async () => {
    await setup.mockMouse.release(editorNode.x + 2, editorNode.y, 2 as never)
  })
  assert.equal(commands.at(-1), 'omni-bar-settings', 'right click did not open customization')
  await act(async () => {
    await setup.mockMouse.moveTo(editorNode.x + 2, editorNode.y)
  })
  await settle()
  const lit = setup.captureSpans().lines[editorNode.y]!.spans.find((span) => span.text.includes('Editor'))!
  const idle = setup.captureSpans().lines[editorNode.y]!.spans.find((span) => span.text.includes('Files'))!
  assert.notDeepEqual(lit.bg, idle.bg, 'hovering a bar item did not highlight it')
  const newSession = setup.renderer.root.findDescendantById('omni-bar:new-session')!
  await act(async () => {
    await setup.mockMouse.click(newSession.x + 1, newSession.y)
  })
  assert.equal(actions.at(-1), 'new-session')
  await act(async () => {
    omniLayoutStore.set(omniLayoutStore.get().map((item) => (item.id === 'spaces' ? { ...item, enabled: true } : item)))
  })
  await act(async () => {
    spaces.setWorkspacesEnabled(false)
  })
  await settle()
  assert(screen().includes('Client project / Review'), 'the Spaces item should name the active workspace')
  const spaceItem = setup.renderer.root.findDescendantById('omni-bar:spaces')!
  await act(async () => {
    await setup.mockMouse.click(spaceItem.x + 1, spaceItem.y)
  })
  assert.equal(actions.at(-1), 'spaces')
  await settle()
  assert(screen().includes('Switch Space'), 'the Spaces item opens the quick picker with workspaces hidden')
  await act(async () => {
    spaceKey?.({ name: 'down', sequence: '', ctrl: false, shift: false })
  })
  await settle()
  await act(async () => {
    spaceKey?.({ name: 'return', sequence: '', ctrl: false, shift: false })
  })
  assert.equal(spaces.activeSpace()?.id, reviewSpace.id, 'a single arrow key reaches the next Space')
  assert.equal(spaces.workspacesEnabled, false, 'switching does not re-enable the standalone workspace controls')
  await settle()
  assert(!setup.renderer.root.findDescendantById('spaces-manager'), 'switching closes the picker')
  await act(async () => {
    omniLayoutStore.set(omniLayoutStore.get().map((item) => (item.id === 'spaces' ? { ...item, enabled: false } : item)))
  })
  const snapshot = { cwd: '/repo', sessionKey: null, sessionTitle: null, activity: 'Idle', running: false, startedAt: null, runningCount: 0, attentionCount: 0 }
  assert(
    !availableActions({ snapshot, readGit, run: () => {} }).some((action) =>
      ['files', 'processes', 'index-search', 'editor', 'github', 'session', 'spaces'].includes(action.id),
    ),
    'unavailable actions were offered',
  )
  const clean = overviewSegments(snapshot, { branch: 'main', modified: 0, untracked: 0, stashes: 2 }, 220, Date.now())
  assert(clean[0]!.text.includes('clean · 2 stashed'))
  assert(!overviewSegments(snapshot, null, 220, 0).some((segment) => segment.action === 'attention'), 'zero counters still asked for attention')
  assert(!overviewSegments(snapshot, null, 40, 0).some((segment) => segment.action === 'attention'))
  for (const action of ['repository', 'session', 'attention', 'commands'] as const) {
    const node = setup.renderer.root.findDescendantById(`omni-bar:${action}`)!
    await act(async () => {
      await setup.mockMouse.click(node.x + 1, node.y)
    })
    await settle()
    assert.equal(actions.at(-1), action)
  }
  await act(async () => {
    update('/new-project', 220, true, 'nerd-font')
  })
  await settle()
  assert(screen().includes(`${NERD_FONT_ICONS.editor} Editor`))
  assert(!screen().includes(NERD_FONT_ICONS['powerline-end']))
  for (const width of [220, 80, 38, 12]) {
    await act(async () => {
      update('/new-project', width, true, 'powerline')
    })
    await settle()
    const bar = setup.renderer.root.findDescendantById('omni-bar')!
    assert.equal(bar.height, 1)
    assert.equal(bar.width, width)
    assert(screen().includes(`${NERD_FONT_ICONS.commands} ${width < 40 ? 'Cmds' : 'Commands…'}`))
    assert(screen().includes(NERD_FONT_ICONS['powerline-end']), 'Powerline did not paint a segment boundary')
    const commandTarget = setup.renderer.root.findDescendantById('omni-bar:commands')!
    assert(commandTarget.x + commandTarget.width <= width, 'narrow layout pushed command access outside its row')
    await act(async () => {
      await setup.mockMouse.click(commandTarget.x + 1, commandTarget.y)
    })
    assert.equal(actions.at(-1), 'commands')
    assert.equal(
      screen()
        .split('\n')
        .findIndex((row) => row.includes('Existing pinned prompt')),
      1,
    )
  }
  for (const [iconSet, glyph] of [
    ['diamond', 'bubble-end'],
    ['slant', 'slant-end'],
    ['pixel', 'pixel-end'],
    ['flame', 'flame-end'],
  ] as const) {
    await act(async () => {
      update('/new-project', 160, true, iconSet)
    })
    await settle()
    assert(screen().includes(NERD_FONT_ICONS[glyph]), `${iconSet} did not paint its segment boundary`)
    assert(screen().includes(`${NERD_FONT_ICONS.commands} Commands…`), `${iconSet} did not use Nerd Font icons`)
  }
  offerItem = true
  await act(async () => {
    update('/item-a', 200)
  })
  await settle()
  assert(screen().includes('▲ reading /item-a'), "another plugin's item was not drawn")
  const itemNode = setup.renderer.root.findDescendantById('omni-bar:bar:demo:status')!
  await act(async () => {
    await setup.mockMouse.click(itemNode.x + 1, itemNode.y)
  })
  assert.deepEqual(itemRuns, ['/item-a'])
  await act(async () => {
    update('/item-a', 199)
  })
  await settle()
  assert.deepEqual(itemWatches, ['start /item-a'], 'a re-render restarted an item')
  await act(async () => {
    update('/item-b', 200)
  })
  await settle()
  assert.deepEqual(itemWatches, ['start /item-a', 'stop /item-a', 'start /item-b'])
  assert(screen().includes('reading /item-b') && !screen().includes('reading /item-a'))
  const before = omniLayoutStore.get()
  await act(async () => {
    omniLayoutStore.set([...before, { id: 'demo:status', enabled: false }])
  })
  await settle()
  assert.equal(itemWatches.at(-1), 'stop /item-b', 'a switched-off item was still watched')
  assert(!screen().includes('reading /item-b'))
  await act(async () => {
    omniLayoutStore.set(before)
  })
  offerItem = false
  await act(async () => {
    update('/no-git', 160)
  })
  await settle()
  assert(screen().includes('no-git') && !screen().includes('fresh-branch'), 'non-Git workspace retained another repository status')
  await act(async () => {
    update('/no-git', 160, false)
  })
  await settle()
  const count = reads.length
  await settle(5_100)
  assert.equal(reads.length, count, 'unmount left Git polling running')
  assert.equal(
    screen()
      .split('\n')
      .findIndex((row) => row.includes('Existing pinned prompt')),
    0,
  )
  await act(async () => {
    setMenu(true)
  })
  await settle()
  assert(screen().includes('Open Git status'))
  // The menu is taller than this terminal: wrap to the last action and reveal it.
  await act(async () => {
    menuKey?.({ name: 'up', sequence: '', ctrl: false, shift: false })
  })
  await settle()
  assert(screen().includes('Customize omni bar'))
  await act(async () => {
    menuKey?.({ name: 'return', sequence: '', ctrl: false, shift: false })
  })
  assert.equal(commands.at(-1), 'omni-bar-settings')
  await act(async () => {
    setMenu(true)
  })
  await settle()
  for (let index = 0; index < 7; index++) {
    await act(async () => {
      menuKey?.({ name: 'up', sequence: '', ctrl: false, shift: false })
    })
    await settle()
  }
  await act(async () => {
    menuKey?.({ name: 'return', sequence: '', ctrl: false, shift: false })
  })
  assert.equal(commands.at(-1), 'files', 'keyboard action did not dispatch the selected plugin command')
  // Layout: normalise, reorder, disable; the bar follows, and Commands stays last.
  const newIndex = DEFAULT_OMNI_LAYOUT.findIndex((item) => item.id === 'new-session')
  const reordered = moveLayoutItem(
    toggleLayoutItem(
      DEFAULT_OMNI_LAYOUT,
      DEFAULT_OMNI_LAYOUT.findIndex((item) => item.id === 'files'),
    ),
    newIndex,
    -newIndex,
  )
  assert.equal(reordered[0]!.id, 'new-session')
  const ids = (layout: typeof reordered) =>
    overviewSegments({ ...snapshot, runningCount: 1 }, null, 220, 0, ['files', 'editor'], layout).map((segment) => segment.action)
  assert.deepEqual(ids(reordered), ['new-session', 'repository', 'session', 'attention', 'commands'], 'disabled or reordered items did not follow the layout')
  assert.deepEqual(
    normalizeLayout([{ id: 'editor' }, { id: 'nope' }, { id: 'editor' }])
      .slice(0, 4)
      .map((item) => item.id),
    ['history', 'search-box', 'editor', 'repository'],
  )
  assert.equal(normalizeLayout('garbage').length, DEFAULT_OMNI_LAYOUT.length)
  omniLayoutStore.set(reordered)
  // One history across workspaces and lists: a step reopens what was seen, listed or not.
  const entry = (key: string, workspaceId: string) => ({ key, title: `Title ${key}`, project: key === 'c' ? 'other' : 'repo', workspaceId })
  sessionTrail.reset()
  sessionTrail.visit(entry('a', 'w1'))
  sessionTrail.visit(entry('b', 'w2'))
  assert(sessionTrail.can(-1, 'b') && !sessionTrail.can(1, 'b'))
  assert.equal(sessionTrail.step(-1, entry('b', 'w2'))?.workspaceId, 'w1')
  assert.equal(sessionTrail.step(1, entry('a', 'w1'))?.key, 'b')
  // An unsettled selection is recorded on the way back, and drops what was ahead.
  assert.equal(sessionTrail.step(-1, entry('c', 'w3'))?.key, 'b')
  assert.equal(sessionTrail.step(1, entry('b', 'w2'))?.key, 'c')
  assert.deepEqual(
    sessionTrail.recent().map((item) => item.key),
    ['c', 'b', 'a'],
  )
  assert.deepEqual(
    searchSessions([entry('a', 'w1')], 'other', sessionTrail.recent()).map((item) => item.key),
    ['c'],
    'a recent session outside the list was not found',
  )
  assert.equal(searchSessions([entry('a', 'w1'), entry('b', 'w1')], '', sessionTrail.recent(), 'c')[0]!.key, 'b')
  const navigation = DEFAULT_OMNI_LAYOUT.map((item) => (['history', 'search-box'].includes(item.id) ? { ...item, enabled: true } : item))
  const bar = overviewSegments(snapshot, null, 220, 0, [], navigation, undefined, { back: true, forward: false })
  assert.deepEqual(
    bar.slice(0, 3).map((segment) => [segment.action, Boolean(segment.disabled)]),
    [
      ['back', false],
      ['forward', true],
      ['search', false],
    ],
  )
  assert(!overviewSegments(snapshot, null, 220, 0).some((segment) => ['back', 'search'].includes(segment.action)), 'an opt-in item was on by default')
  assert.equal(omniLayoutStore.get()[0]!.id, 'new-session')
  // Needs you: a place is set when a session first asks, and the jump skips the one on screen.
  const ask = (key: string) => ({ key, title: `Title ${key}` })
  const order = createWaitingOrder()
  order([ask('a')])
  assert.deepEqual(
    order([ask('b'), ask('a')]).map((entry) => entry.key),
    ['a', 'b'],
    'the longest wait does not lead',
  )
  order([ask('b')])
  assert.deepEqual(
    order([ask('a'), ask('b')]).map((entry) => entry.key),
    ['b', 'a'],
    'a session that asked again kept its old place',
  )
  assert.equal(nextWaiting([ask('a'), ask('b')], 'a')?.key, 'b')
  assert.equal(nextWaiting([ask('a')], 'a')?.key, 'a')
  const opened: string[] = []
  const ran: string[] = []
  const waitingOverview: PluginShellOverview = {
    snapshot: { ...snapshot, sessionKey: 'one', attentionCount: 2, waiting: [ask('one'), ask('two')] },
    readGit,
    run: (action) => ran.push(action),
    openWaiting: (key) => opened.push(key),
    commands: { ids: ['omni-bar-waiting'], run: (id) => ran.push(id) },
  }
  orderWaiting([])
  runOmniAction(waitingOverview, 'attention')
  assert.deepEqual([opened, ran], [['two'], []], 'the count did not jump to a waiting session')
  runOmniAction(waitingOverview, 'waiting')
  assert.deepEqual(ran, ['omni-bar-waiting'])
  runOmniAction({ ...waitingOverview, snapshot: { ...snapshot, waiting: [] } }, 'attention')
  assert.equal(ran.at(-1), 'attention', 'with nobody waiting the count opens the inbox')
  const listed = (waiting: ReturnType<typeof ask>[]) =>
    overviewSegments({ ...snapshot, attentionCount: waiting.length, waiting }, null, 220, 0, ['omni-bar-waiting']).map((segment) => segment.action)
  assert(listed([ask('a'), ask('b')]).includes('waiting') && !listed([ask('a')]).includes('waiting'), 'the list is offered only past one')
  // Readings: nothing without data, more with room, and warnings keep their tone.
  const pr = {
    number: 7,
    state: 'OPEN' as const,
    isDraft: false,
    mergeable: 'CONFLICTING' as const,
    mergeStateStatus: 'DIRTY',
    reviewDecision: '',
    checkRuns: [],
    threads: [],
    baseRefName: 'main',
  }
  const used = { ...snapshot, usage: { contextPercent: 42, costUsd: 1.2, limit: { label: '5h', percent: 40 } } }
  const reading = (width: number, from = used, action = 'usage') =>
    overviewSegments(from, null, width, 0, [], DEFAULT_OMNI_LAYOUT, undefined, undefined, { pr: pr as never }).find((segment) => segment.action === action)
  assert.equal(reading(220)?.text, '◔ ctx 42% · ~$1.20 · 5h 40%')
  assert.equal(reading(120)?.text, '◔ ctx 42%')
  assert.equal(reading(120, { ...used, usage: { ...used.usage, limit: { label: '5h', percent: 91 } } })?.tone, 'bad')
  assert(
    reading(120, { ...used, usage: { ...used.usage, limit: { label: '5h', percent: 91 } } })?.text.includes('5h 91%'),
    'a limit near its cap was dropped for width',
  )
  assert.equal(reading(69), undefined)
  assert.equal(reading(99, { ...snapshot, usage: { costUsd: 0.2 } } as never)?.text, '◔ ~$0.20', 'a cost with no context reading was hidden')
  assert.equal(reading(99)?.text, '◔ ctx 42%')
  assert.equal(reading(220, snapshot as typeof used), undefined, 'usage was drawn with no reading')
  assert(reading(220, used, 'linked-pr')?.text.startsWith('⇄ PR #7 Conflicts') && reading(220, used, 'linked-pr')!.text.includes('▸'))
  assert(!reading(120, used, 'linked-pr')!.text.includes('▸'))
  console.log('Omni bar: one row, narrow widths, mouse actions, stale Git isolation, non-Git context and polling cleanup passed')
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}
process.exit(0)

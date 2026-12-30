/** @jsxImportSource @opentui/react */
// Many spaces: the manager, the overview and the rail scroll to every one, by key and by wheel, and
// making a space or workspace says what it will do before it does it.
import React from 'react'
import assert from 'node:assert/strict'
import { fitText, textWidth } from './textLayout'
import { stackedPlaces } from './windowPlaces'
import { firstAsked, tileHeading } from '../../lib/spaces/cards'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DARK_THEME } from '../theme'
import { testRender, act } from './testRender'
import { SpacesController } from './spacesStore'
import { NEW_SPACE_ID, SpacesManager, SpacesRail } from './SpacesNavigation'
import { WorkspaceOverview } from './WorkspaceOverview'
import { WorkspaceContext } from './workspaceContext'
import { firstMatch, folderChoices, newWorkspaceIn, shortPath, spacesRows } from '../../lib/spaces/list'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'brumby-spaces-list-')))
const folder = (name: string) => {
  const made = path.join(root, name)
  mkdirSync(made, { recursive: true })
  return made
}
const controller = new SpacesController(folder('home'))
const names = Array.from({ length: 30 }, (_, index) => `project-${String(index + 1).padStart(2, '0')}`)
for (const name of names) controller.addSpace(folder(name))
const target = controller.getSnapshot().spaces.find((space) => space.name === 'project-20')!
const review = controller.addWorkspace(target.id, 'Review')!
assert.equal(review.name, 'Review', 'a workspace takes the name it was given')
assert.equal(controller.addWorkspace(target.id, '  ')!.name, '2', 'without one it takes the next number')
assert.throws(() => controller.addWorkspace(target.id, 'x'.repeat(61)), /60 characters/)
const runtime = controller.runtime(review)
runtime.persistent.add('openTabSessions')
runtime.set('openTabSessions', [{ sessionId: 'a', provider: 'claude', cwd: root, summary: 'Fix the login page' }])

// The list both apps draw.
const spaces = controller.getSnapshot().spaces
assert.deepEqual(
  spacesRows(spaces, 'review').map((row) => row.workspace?.name ?? row.space.name),
  ['project-20', 'Review'],
  'a workspace found keeps its space above it',
)
assert.equal(firstMatch(spacesRows(spaces, 'review'), 'review'), 1, 'the search lands on the workspace')
assert.equal(firstMatch(spacesRows(spaces, 'project-07'), 'project-07'), 0)
assert.equal(shortPath('/Users/someone/work/app'), '~/work/app')
assert.equal(shortPath('/Users'), '/Users')
assert.deepEqual(
  folderChoices('api', ['/w/web', '/w/api', '/api/docs', '/x/api'], [], [{ id: 's', name: 'api', cwd: '/w/api', workspaces: [] }]).map((choice) => [
    choice.path,
    choice.note,
  ]),
  [
    ['/x/api', 'project'],
    ['/api/docs', 'project'],
    ['/w/api', 'has a space'],
  ],
  'a project by name first, one that already has a space last',
)

type Handler = (key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => boolean
let handler: Handler = () => false
let closed = 0,
  created: string | null | undefined
const show = async (node: React.ReactNode, width = 110, height = 30) => {
  const setup = await testRender(node, { width, height })
  const settle = async (ms = 40) => {
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, ms))
      await setup.flush()
    })
  }
  await settle()
  return {
    setup,
    settle,
    screen: () => setup.captureCharFrame(),
    key: async (name: string, extra: { sequence?: string; ctrl?: boolean; shift?: boolean } = {}) => {
      await act(async () => {
        handler({ name, sequence: extra.sequence ?? '', ctrl: !!extra.ctrl, shift: !!extra.shift })
      })
      await settle()
    },
    find: (id: string) =>
      setup.renderer.root.findDescendantById(id) as unknown as { x: number; y: number; width: number; height: number; value?: string } | undefined,
    wheel: async (id: string, direction: 'up' | 'down', times: number) => {
      const box = setup.renderer.root.findDescendantById(id)!
      for (let turn = 0; turn < times; turn++)
        await act(async () => {
          await setup.mockMouse.scroll(box.x + 2, box.y + 1, direction)
        })
      await settle()
    },
    type: async (text: string) => {
      await act(async () => {
        await setup.mockInput.typeText(text)
      })
      await settle(120)
    },
    done: () => act(() => setup.renderer.destroy()),
  }
}
const print = (label: string, frame: string) => {
  if (process.env.SHOW) console.log(`\n== ${label}\n${frame}`)
}
const manager = (extra: Partial<React.ComponentProps<typeof SpacesManager>> = {}, width = 110, height = 30) => (
  <SpacesManager
    controller={controller}
    theme={DARK_THEME}
    width={width}
    height={height}
    onClose={() => {
      closed++
    }}
    onKeyHandlerReady={(next) => {
      handler = next as Handler
    }}
    {...extra}
  />
)
try {
  {
    // Text is cut and padded by the columns it takes, or one Chinese title moves everything after it on its row.
    for (const [text, width] of [
      ['修复登录页面的问题', 10],
      ['修复登录', 10],
      ['● plain', 10],
      ['日', 1],
    ] as const)
      assert.equal(textWidth(fitText(text, width)), width, text)
    const places = ['a', 'b', 'c'].map((key, index) => ({ key, left: index / 3, top: 0, right: (index + 1) / 3, bottom: 1 }))
    const stack = stackedPlaces(places, (key) => (key === 'a' ? 2 : 1))
    assert(stack.every((place) => place.right - place.left === 1) && stack[0]!.bottom === 0.5 && Math.abs(stack[2]!.bottom - 1) < 1e-9)
    const long = 'Look at the parser and tell me which of the two is faster on large files'
    assert.equal(firstAsked(long, long, 30), long, 'a title that is cut short is given in full')
    assert.equal(firstAsked('Fix it', 'Fix it', 30), '', 'one that fits is not said twice')
    assert.equal(firstAsked('Fix the <b>login</b> page', 'Login', 30), 'Fix the login page')
    assert.deepEqual(tileHeading('api', '1', 1, 1), { space: 'api', name: null })
    assert.deepEqual(tileHeading('api', '2', 3, 1), { space: null, name: 'Workspace 2' })
    assert.deepEqual(tileHeading('api · work/', 'Payments', 2, 4), { space: 'api · work', name: 'Payments' })
  }
  {
    // A few spaces, as most people have: the window is no bigger than what it holds.
    const few = new SpacesController(folder('few'))
    few.addSpace(folder('few'))
    const [first, second] = few.getSnapshot().spaces
    const busy = few.addWorkspace(first!.id, 'Release')!
    few.addWorkspace(first!.id, 'Docs')
    const held = few.runtime(busy)
    held.set(
      'openTabSessions',
      ['Fix the login page', 'Compare the two parsers', 'Native app rebuild', 'Greeting', 'Upgrade packages'].map((summary, index) => ({
        sessionId: `few-${index}`,
        provider: 'claude',
        cwd: root,
        summary,
        firstPrompt: `First asked about ${summary.toLowerCase()}`,
      })),
    )
    held.set('windowStacks', [['claude:few-0', 'claude:few-3']])
    few.runtime(second!.workspaces[0]!).set('web:tabs', [{ sessionId: 'w1' }, { sessionId: 'w2' }])
    few.setAttention(second!.workspaces[0]!.id, '?')
    let managed = ''
    held.set('windowOverviewPlaces', [
      { key: 'claude:few-0', left: 0, top: 0, right: 0.6, bottom: 1 },
      { key: 'claude:few-1', left: 0.6, top: 0, right: 1, bottom: 0.5 },
      { key: 'claude:few-2', left: 0.6, top: 0.5, right: 1, bottom: 1 },
    ])
    few.activate(first!.id, busy.id)
    const view = await show(
      <SpacesManager
        controller={few}
        theme={DARK_THEME}
        width={140}
        height={40}
        onClose={() => {}}
        onKeyHandlerReady={(next) => {
          handler = next as Handler
        }}
      />,
      140,
      40,
    )
    print('a few, cards', view.screen())
    assert(view.find('spaces-manager')!.height < 26, 'the window is no taller than its cards need')
    assert.match(view.screen(), /few 1/, 'two spaces on one folder are told apart')
    assert.match(view.screen(), /\+2 more/)
    await view.key('down')
    await view.key('return')
    assert.equal(few.activeSpace()!.id, second!.id, 'down goes from the cards to the next space')
    view.done()
    few.activate(first!.id, busy.id)
    const map = await show(
      <WorkspaceOverview
        controller={few}
        theme={DARK_THEME}
        width={140}
        height={40}
        onManage={(id) => {
          managed = id
        }}
        onPick={() => {}}
        onClose={() => {}}
        onKeyHandlerReady={(next) => {
          handler = next
        }}
      />,
      140,
      40,
    )
    print('a few, overview', map.screen())
    const [left, right, below] = [0, 1, 2].map((index) => map.find(`overview-node:${busy.id}:window:claude:few-${index}`)!)
    assert(left!.x < right!.x && left!.y === right!.y && below!.x === right!.x && below!.y > right!.y, 'windows are drawn where they are')
    assert(map.find(`overview-node:${busy.id}:window:claude:few-4`)!.y > below!.y, 'one that is not on the screen is listed under them')
    assert(map.find(`overview-node:workspace:${second!.workspaces[0]!.id}`), 'every workspace has a tile')
    assert(!map.find(`overview-node:${busy.id}:tab:claude:few-0`), 'the tab in front is its window, not a second line')
    assert(map.find(`overview-node:${busy.id}:tab:claude:few-3`), 'the tab behind it is listed')
    assert.match(map.screen(), /Nothing open here · 2 on the web/)
    assert.match(map.screen(), /1 needs you/)
    assert.match(map.screen(), /First asked about upgrade packages/, 'a listed session says what it was asked')
    // Down goes through a workspace's windows and on to the workspace below, left and right to its neighbours.
    const said = () =>
      map
        .screen()
        .split('\n')
        .find((line) => / · (CLAUDE|empty|\d+ windows?)/.test(line) && !line.includes('┃')) ?? ''
    assert(!map.find(`overview-tabs:${busy.id}:window:claude:few-0:bar`), 'one tab needs no scroll bar')
    await map.key('down')
    assert.match(said(), /Fix the login page/)
    for (let press = 0; press < 4; press++) await map.key('down')
    assert.match(said(), /Upgrade packages/)
    await map.key('left')
    assert.match(said(), /empty/)
    await map.key('right')
    assert.match(said(), /4 windows/)
    await map.key('e', { sequence: 'e' })
    assert.equal(managed, busy.id, 'E manages the workspace chosen')
    await map.key('/', { sequence: '/' })
    const from = said()
    await map.key('left')
    assert.notEqual(said(), from, 'the arrows still go between workspaces while searching')
    for (const letter of 'greet') await map.key(letter, { sequence: letter })
    assert.match(said(), /Greeting/, 'a search is on the window it found')
    assert(!map.find(`overview-node:workspace:${second!.workspaces[0]!.id}`), 'and leaves the other workspaces out')
    map.done()
    // A window with more tabs than fit scrolls them, and so does the list of those not on the screen.
    held.set('windowStacks', [['claude:few-0', ...Array.from({ length: 20 }, (_, index) => `claude:tab-${index}`)]])
    held.set('openTabSessions', [
      ...(held.get('openTabSessions', [] as unknown[], true) as unknown[]),
      ...Array.from({ length: 20 }, (_, index) => ({ sessionId: `tab-${index}`, provider: 'claude', cwd: root, summary: `Tab ${index}` })),
      ...Array.from({ length: 9 }, (_, index) => ({ sessionId: `more-${index}`, provider: 'claude', cwd: root, summary: `More ${index}` })),
    ])
    const full = await show(
      <WorkspaceOverview
        controller={few}
        theme={DARK_THEME}
        width={140}
        height={40}
        onPick={() => {}}
        onClose={() => {}}
        onKeyHandlerReady={(next) => {
          handler = next
        }}
      />,
      140,
      40,
    )
    print('full windows, overview', full.screen())
    assert(full.find(`overview-tabs:${busy.id}:window:claude:few-0:bar`), 'a window full of tabs has a scroll bar')
    assert(full.find(`overview-listed:${busy.id}:bar`), 'and so has a long list of windows')
    assert.doesNotMatch(full.screen(), /Tab 19/)
    for (let press = 0; press < 21; press++) await full.key('down')
    assert.match(full.screen(), /Tab 19/, 'the arrows scroll to the last tab')
    full.done()
  }
  {
    controller.activate(target.id, review.id)
    const view = await show(manager())
    print('manager', view.screen())
    assert.match(view.screen(), /31 spaces · 33 workspaces/)
    assert(view.find(`spaces-manager:row:${review.id}`), 'it opens showing the workspace you are in, wherever that is in the list')
    assert.match(view.screen(), /Review · here/)
    assert.match(view.screen(), /· Fix the login page/, 'a workspace says what it has open')
    assert(!view.screen().includes('project-01'), 'the first space is out of view')
    await view.wheel('spaces-manager:list', 'up', 60)
    assert(view.find(`spaces-manager:row:${spaces[0]!.id}`), 'the wheel reaches the first space')
    await view.wheel('spaces-manager:list', 'down', 90)
    print('manager, bottom', view.screen())
    assert(view.find(`spaces-manager:row:${spaces.at(-1)!.workspaces[0]!.id}`), 'and the last')
    await view.key('down')
    assert(view.find(`spaces-manager:row:${target.workspaces[2]!.id}`), 'a key brings the choice back into view')
    await view.type('login')
    assert.match(view.screen(), /project-20/)
    assert(!view.screen().includes('project-21'), 'search looks at what is open')
    await view.key('return')
    assert.equal(controller.activeWorkspace()!.id, review.id)
    view.done()
  }
  {
    const view = await show(manager({ initialId: newWorkspaceIn(target.id) }))
    print('new workspace', view.screen())
    assert.match(view.screen(), /New workspace in project-20/)
    assert.match(view.screen(), /leave empty for 3/)
    await view.type('Spike')
    closed = 0
    await view.key('return')
    assert.equal(controller.activeWorkspace()!.name, 'Spike')
    assert.equal(closed, 1)
    view.done()
  }
  {
    const outside = folder('work/new-api')
    folder('work/new-web')
    const view = await show(manager({ initialId: NEW_SPACE_ID, loadProjects: async () => [outside, path.join(root, 'project-03')], onBrowseFolder: () => {} }))
    print('new space', view.screen())
    assert.match(view.screen(), /New space · project directory/)
    assert.match(view.screen(), /new-api/)
    assert.match(view.screen(), /has a space/)
    await view.type('api')
    assert.match(view.screen(), /Enter makes “new-api”/, 'it says what Enter will do')
    await act(async () => {
      view.find('spaces-manager:edit')!.value = `${root}/work/new-w`
    })
    await view.settle(150)
    print('typing a path', view.screen())
    assert.match(view.screen(), /No such folder yet/)
    assert(view.find('spaces-manager:folder:0'), 'folders that begin that way are offered')
    const before = controller.getSnapshot().spaces.length
    await view.key('return')
    assert.match(view.screen(), /existing project directory/, 'a folder that is not there is refused')
    assert.equal(controller.getSnapshot().spaces.length, before)
    await view.key('down')
    await view.key('return')
    assert.equal(controller.activeSpace()!.cwd, path.join(root, 'work/new-web'))
    view.done()
  }
  {
    controller.activate(target.id, review.id)
    const view = await show(
      <WorkspaceOverview
        controller={controller}
        theme={DARK_THEME}
        width={110}
        height={30}
        onPick={() => {}}
        onClose={() => {}}
        onCreate={(id) => {
          created = id
        }}
        onKeyHandlerReady={(next) => {
          handler = next
        }}
      />,
    )
    print('overview', view.screen())
    assert(view.find(`overview-node:workspace:${review.id}`), 'the overview opens on the workspace you are in')
    assert.match(view.screen(), /Review +here/)
    await view.wheel('overview-list', 'up', 120)
    assert(view.find(`overview-node:workspace:${spaces[0]!.workspaces[0]!.id}`)!.y > 0, 'the wheel reaches the first workspace')
    await view.key('end')
    assert.match(view.screen(), /new-web/, 'End reaches the last')
    await view.key('home')
    await view.key('n', { sequence: 'n' })
    assert.equal(created, spaces[0]!.id, 'N makes a workspace in the space chosen')
    await view.key('n', { sequence: 'N', shift: true })
    assert.equal(created, null)
    view.done()
  }
  for (const expanded of [false, true]) {
    const space = controller.activeSpace()!
    const view = await show(
      <WorkspaceContext.Provider value={{ controller, space, runtime: controller.runtime(controller.activeWorkspace()!) }}>
        <box width={40} height={16} flexDirection="column">
          <SpacesRail theme={DARK_THEME} width={40} onManage={() => {}} expanded={expanded} />
        </box>
      </WorkspaceContext.Provider>,
      60,
      20,
    )
    print(`rail ${expanded}`, view.screen())
    assert(view.find(`space:${space.id}`) || view.find(`rail-workspace:${space.activeWorkspaceId}`), 'the rail shows the space you are in')
    await view.wheel('spaces-list', 'down', 120)
    assert(
      view.find(
        expanded ? `rail-workspace:${controller.getSnapshot().spaces.at(-1)!.workspaces[0]!.id}` : `space:${controller.getSnapshot().spaces.at(-1)!.id}`,
      ),
      'the wheel reaches the last space',
    )
    view.done()
  }
  {
    const view = await show(manager({ initialId: review.id }, 40, 14), 40, 14)
    print('narrow', view.screen())
    assert(view.find(`spaces-manager:row:${review.id}`))
    view.done()
  }
  console.log('Spaces lists smoke passed (scrolling, search, new workspace, new space, overview, rail, narrow)')
} finally {
  rmSync(root, { recursive: true, force: true })
}
process.exit(0)

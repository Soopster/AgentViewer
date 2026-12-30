// The terminal app and the Web server both write .brumby-data/spaces.json. A running
// TUI holds the whole state in memory, so without merging it would write over every change
// the Web made. This drives a real SpacesController and the Web route against one directory.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SpacesController } from '../tui/opentui/spacesStore'
import { mergeSpacesState, parseSpacesState, spacesFile, type SpacesState } from '../lib/spaces/state'

const root = mkdtempSync(path.join(tmpdir(), 'brumby-spaces-shared-'))
const other = path.join(root, 'other-project')
mkdirSync(other)
process.chdir(root)
const route = await import('../app/api/spaces/route')
const post = async (body: unknown) => {
  const response = await route.POST(new Request('http://localhost/api/spaces', { method: 'POST', body: JSON.stringify(body) }) as never)
  return { status: response.status, body: (await response.json()) as any }
}
const get = async () => (await (await route.GET()).json()) as any
const disk = (): SpacesState => parseSpacesState(readFileSync(spacesFile(root), 'utf8'))!
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A first launch that never wrote, then the Web's first read made the file: one space, the TUI's.
const tui = new SpacesController(root)
const home = tui.activeSpace()!
const first = tui.activeWorkspace()!
assert.equal((await get()).spaces.length, 1)
await tui.checkDisk()
tui.flush()
assert.equal(disk().spaces.length, 1, 'two first launches on one folder make one space')
assert.equal(disk().spaces[0]!.id, home.id)

// A space made on the Web appears in the TUI, which stays where it was.
const added = await post({ action: 'add-space', cwd: other })
assert.equal(added.status, 200)
const otherSpaceId = added.body.result.spaceId as string
await tui.checkDisk()
assert.deepEqual(
  tui.getSnapshot().spaces.map((space) => space.id),
  [home.id, otherSpaceId],
)
assert.equal(tui.activeWorkspace()?.id, first.id, 'a Web change never moves the TUI')

// Unsaved TUI changes and a Web change to the same workspace both survive the TUI's save.
const runtime = tui.runtime(first)
runtime.get('draft:claude:a', '', true)
runtime.set('draft:claude:a', 'typed in the terminal')
runtime.get('openTabSessions', [] as unknown[], true)
runtime.set('openTabSessions', [{ sessionId: 'in-tui', provider: 'codex', summary: 'In the terminal', lastModified: 1 }])
tui.rename(home.id, 'Home')
const tabs = [{ sessionId: 's1', provider: 'claude', cwd: root }]
assert.equal(
  (
    await post({
      action: 'set-web',
      workspaceId: first.id,
      web: { tabs, pinned: ['claude:s1'], location: { kind: 'session', key: 'claude:s1' }, scope: 'project' },
    })
  ).status,
  200,
)
assert.equal((await post({ action: 'rename', id: otherSpaceId, name: 'Other' })).status, 200)
tui.flush()
const saved = disk()
assert.equal(saved.spaces[0]!.name, 'Home')
assert.equal(saved.spaces[1]!.name, 'Other')
assert.equal(saved.spaces[0]!.workspaces[0]!.values['draft:claude:a'], 'typed in the terminal')
assert.deepEqual(saved.spaces[0]!.workspaces[0]!.values['web:tabs'], tabs, 'the TUI save keeps the Web tabs')
assert.equal(tui.getSnapshot().spaces[1]!.name, 'Other')
const web = (await get()).spaces[0].workspaces[0].web
assert.deepEqual(web.pinned, ['claude:s1'])
assert.equal(web.scope, 'project')
assert.deepEqual((await get()).spaces[0].workspaces[0].terminal, [{ sessionId: 'in-tui', provider: 'codex', summary: 'In the terminal' }])

// The timed (async) save merges too.
assert.equal((await post({ action: 'set-web', workspaceId: first.id, web: { tabs: [] } })).status, 200)
const checking = tui.checkDisk()
runtime.set('draft:claude:a', 'second draft')
await checking
assert.equal(runtime.get('draft:claude:a', '', true), 'second draft', 'an in-flight poll cannot undo a local edit')
await wait(800)
assert.equal(disk().spaces[0]!.workspaces[0]!.values['draft:claude:a'], 'second draft')
assert.deepEqual(disk().spaces[0]!.workspaces[0]!.values['web:tabs'], [], 'the timed save keeps the Web change')

// A value the Web changed reaches the TUI's runtime; one the TUI changed is not reverted.
const second = tui.addWorkspace(home.id)!
tui.flush()
tui.activate(home.id, first.id)
tui.flush()
assert.equal((await post({ action: 'move', id: second.id, delta: -1 })).status, 200)
await tui.checkDisk()
assert.deepEqual(
  tui.getSnapshot().spaces[0]!.workspaces.map((workspace) => workspace.id),
  [second.id, first.id],
  'a Web reorder reaches the TUI',
)
assert.equal(runtime.get('draft:claude:a', '', true), 'second draft')

// Closing the TUI's active workspace on the Web moves the TUI to its neighbour.
assert.equal((await post({ action: 'close', id: first.id })).status, 200)
await tui.checkDisk()
assert.equal(tui.activeWorkspace()?.id, second.id)
assert.equal(runtime.disposed, true)
tui.flush()
assert.ok(!disk().spaces[0]!.workspaces.some((workspace) => workspace.id === first.id), 'the TUI does not resurrect a workspace the Web closed')

// The Web cannot write anything but its own keys, and refuses a file it cannot read.
assert.equal((await post({ action: 'set-web', workspaceId: second.id, web: { tabs: 'nope' } })).status, 400)
assert.equal((await post({ action: 'rename', id: second.id, name: '' })).status, 400)
assert.equal((await post({ action: 'add-space', cwd: path.join(root, 'missing') })).status, 400)
writeFileSync(spacesFile(root), '{broken')
writeFileSync(`${spacesFile(root)}.bak`, '{broken')
assert.equal((await post({ action: 'add-workspace', spaceId: home.id })).status, 400)
assert.equal(readFileSync(spacesFile(root), 'utf8'), '{broken', 'an unreadable file is never overwritten by the Web')
assert.ok((await get()).warning, 'the Web says the file could not be read')

// The merge itself: removals on either side win, additions from both are kept.
const base: SpacesState = {
  version: 1,
  activeSpaceId: 'a',
  spaces: [
    {
      id: 'a',
      name: 'A',
      cwd: '/a',
      activeWorkspaceId: 'a1',
      workspaces: [
        { id: 'a1', name: '1', values: {} },
        { id: 'a2', name: '2', values: {} },
      ],
    },
  ],
}
const mine = structuredClone(base)
mine.spaces[0]!.workspaces.push({ id: 'a3', name: '3', values: { x: 1 } })
const theirs = structuredClone(base)
theirs.spaces[0]!.workspaces.splice(1, 1)
theirs.spaces[0]!.workspaces.unshift({ id: 'a0', name: '0', values: {} })
assert.deepEqual(
  mergeSpacesState(base, mine, theirs).spaces[0]!.workspaces.map((workspace) => workspace.id),
  ['a0', 'a1', 'a3'],
)

console.log('spacesSharedSmoke: ok (first launch, Web add/rename/move/close, unsaved TUI changes, timed save, Web-only keys, unreadable file, merge)')
process.exit(0)

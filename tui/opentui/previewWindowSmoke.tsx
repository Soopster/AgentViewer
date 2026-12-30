/** @jsxImportSource @opentui/react */
// Browsing the rail hands one window from session to session.
//
// The window that previewed the last session used to be dropped as soon as the selection moved and
// built again when the next session opened. Its tab went with it, so the tab strip closed and
// reopened: the transcript jumped two rows up and back, and every selection rendered the root about
// ten times. The settled frame is the same either way, so this samples every frame between.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import type { Session } from '../../lib/types'
import { waitingPreview } from './previewWindow'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const session = (index: number): Session => ({
  sessionId: `preview-window-${index}`,
  provider: 'claude',
  cwd: root,
  summary: `Preview fixture ${index}`,
  firstPrompt: `Preview fixture ${index}`,
  lastModified: Date.now() - index * 1_000,
})
const root = mkdtempSync(path.join(tmpdir(), 'brumby-preview-window-'))
mkdirSync(path.join(root, '.brumby-data'), { recursive: true })
writeFileSync(path.join(root, '.brumby-data', 'provider.json'), JSON.stringify({ provider: 'claude', providerInstanceId: 'claude' }))
process.chdir(root)
const sessions = Array.from({ length: 8 }, (_, index) => session(index))

const { sessionIdentityKey } = await import('./sessionIdentity')
const [one, two] = sessions.map(sessionIdentityKey) as [string, string]
const parked = new Set<string>()
if (waitingPreview(sessions[0]!, { pins: [one], selectedKey: two, parked }) !== sessions[0]) fail('the last preview did not wait for the next session')
if (waitingPreview(sessions[0]!, { pins: [one, two], selectedKey: two, parked })) fail('a preview was kept beside a window that already shows the selection')
if (waitingPreview(sessions[0]!, { pins: [one], selectedKey: two, parked: new Set([two]) })) fail('a preview was kept although the selection is behind a tab')
if (waitingPreview(sessions[0]!, { pins: [one], selectedKey: null, parked })) fail('a preview outlived the selection')
if (waitingPreview(sessions[0]!, { pins: [], selectedKey: two, parked })) fail('a closed preview came back')

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
const detailClient = await import('./sessionDetailWorkerClient')
const { buildThreadedMessages } = await import('../../lib/threading')
const { formatTranscriptCards } = await import('../format')
const detailOf = (target: Session) => {
  const rawMessages = Array.from({ length: 12 }, (_, index) => ({
    type: index % 2 ? ('assistant' as const) : ('user' as const),
    uuid: `${target.sessionId}-${index}`,
    session_id: target.sessionId,
    message: { role: index % 2 ? ('assistant' as const) : ('user' as const), content: `${target.sessionId} says ${index}` },
    parent_tool_use_id: null,
    timestamp: new Date(1_700_000_000_000 + index * 1000).toISOString(),
  }))
  const threadedMessages = buildThreadedMessages(rawMessages as never)
  return { info: target, rawMessages, threadedMessages, transcriptCards: formatTranscriptCards(threadedMessages), contextUsage: null }
}
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => sessions,
  readTuiSessionDetailAsync: async (target: Session) => detailOf(target),
  warmTranscriptAsync: async () => {},
  readTuiComposerAffordancesAsync: async () => ({ commands: [], options: { permissionModes: [], currentPermissionMode: null } }),
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))

const spacesStore = await import('./spacesStore')
let spacesController: InstanceType<typeof spacesStore.SpacesController> | null = null
mock.module('./spacesStore', () => ({
  ...spacesStore,
  SpacesController: class extends spacesStore.SpacesController {
    constructor() {
      super()
      spacesController = this
    }
  },
}))
const { default: OpenTuiApp, readRootRenderCount } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 140, height: 44, kittyKeyboard: true })
const settle = async (ms: number, sample?: () => void) => {
  const until = Date.now() + ms
  while (Date.now() < until) {
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 8))
    })
    sample?.()
  }
}
await settle(2500)
// Two selections first: the second is the first to follow a preview.
for (let step = 0; step < 2; step += 1) {
  act(() => {
    setup.mockInput.pressKey('j')
  })
  await settle(900)
}

const areaTops = new Set<number>()
let framesWithoutStrip = 0
const sample = () => {
  const area = setup.renderer.root.findDescendantById('window-area')
  if (area) areaTops.add(area.y)
  if (!setup.renderer.root.findDescendantById('session-tab-strip')) framesWithoutStrip += 1
}
const STEPS = 4
const before = readRootRenderCount()
for (let step = 0; step < STEPS; step += 1) {
  act(() => {
    setup.mockInput.pressKey('j')
  })
  await settle(900, sample)
}
const perSelection = (readRootRenderCount() - before) / STEPS
const frame = setup.captureCharFrame()

if (!/preview-window-\d says 11/.test(frame)) fail(`the selected transcript never opened:\n${frame}`)
const shown = frame.match(/preview-window-(\d) says 11/)![1]
if (new RegExp(`preview-window-(?!${shown})\\d says`).test(frame)) fail(`more than one session has a window:\n${frame}`)
if (framesWithoutStrip) fail(`the tab strip closed for ${framesWithoutStrip} frames while browsing`)
if (areaTops.size !== 1) fail(`the transcript moved between rows ${[...areaTops].join(', ')} while browsing`)
if (perSelection > 3) fail(`the root rendered ${perSelection} times per selection`)

// Coming back to a workspace draws its transcript in the first render. It used to draw an empty
// window and render the whole root again to fill it.
const controller = spacesController!
const home = controller.activeWorkspace()!
const railBefore = setup.renderer.root.findDescendantById('session-tab-strip')
if (!railBefore) fail('no tab strip to compare')
await act(async () => {
  controller.addWorkspace(controller.activeSpace()!.id)
})
await settle(900)
if (controller.activeWorkspace()!.id === home.id) fail('the second workspace did not open')
const beforeReturn = readRootRenderCount()
await act(async () => {
  controller.activate(controller.activeSpace()!.id, home.id)
})
await settle(900)
const returnRenders = readRootRenderCount() - beforeReturn
if (!/preview-window-\d says 11/.test(setup.captureCharFrame())) fail(`the transcript did not come back with its workspace:\n${setup.captureCharFrame()}`)
if (returnRenders !== 1) fail(`returning to a workspace rendered the root ${returnRenders} times`)
if (setup.renderer.root.findDescendantById('session-tab-strip') !== railBefore) fail('returning to a workspace built it again')

// Left with a menu open, it comes back without the menu.
const second = controller.activeSpace()!.workspaces.find((workspace) => workspace.id !== home.id)!
act(() => {
  setup.mockInput.pressKey('v')
})
await settle(300)
if (!setup.captureCharFrame().includes('SCROLLBACK')) fail(`the view menu did not open:\n${setup.captureCharFrame()}`)
await act(async () => {
  controller.activate(controller.activeSpace()!.id, second.id)
})
await settle(500)
await act(async () => {
  controller.activate(controller.activeSpace()!.id, home.id)
})
await settle(900)
if (setup.captureCharFrame().includes('SCROLLBACK')) fail('a workspace came back with the menu it was left with')
if (!/preview-window-\d says 11/.test(setup.captureCharFrame())) fail('the rebuilt workspace lost its transcript')

// With a tool window focused last, the preview's own window still takes the next session, in its place.
const runtime = spacesController!.runtime(spacesController!.activeWorkspace()!)
const { arrangePaneTree } = await import('./windowSplitTree')
const previewed = String(runtime.values.get('selectedSessionKey'))
const beside = [previewed, 'surface:files']
await act(async () => {
  runtime.set('windowSurfaces', ['files'])
  runtime.set('windowOrder', beside)
  runtime.set('windowSplitTree', arrangePaneTree(beside, false, 'columns'))
})
await settle(500)
const windowKeys = () => (runtime.values.get('windowSplitTree') as { keys: string[] }).keys
if (windowKeys().join() !== beside.join()) fail(`the two windows did not open: ${windowKeys().join()}`)
const tool = setup.renderer.root.findDescendantById('surface-frame:files')!
await act(async () => {
  await setup.mockMouse.click(tool.x + 5, tool.y + tool.height - 3)
})
await settle(300)
if (runtime.values.get('splitFocusIndex') !== 1) fail('the tool window did not take the focus')
await act(async () => {
  runtime.set('splitFocusIndex', null)
  runtime.set('focusedPane', 'sessions')
})
await settle(300)
act(() => {
  setup.mockInput.pressKey('j')
})
await settle(900)
const next = String(runtime.values.get('selectedSessionKey'))
if (next === previewed) fail('the selection did not move to another session')
if (windowKeys().join() !== [next, 'surface:files'].join()) fail(`the preview's window did not take the next session in place: ${windowKeys().join()}`)
console.log(
  `Preview window smoke passed (one window handed from session to session, in place beside a tool window, strip steady, ${perSelection} root renders per selection)`,
)
process.exit(0)

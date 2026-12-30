/** @jsxImportSource @opentui/react */
// A window opened from the rail mounts two screens of cards; reading it (focus or the wheel) brings the rest.
//
// Six screens per session passed was most of what browsing built, and all of it was off screen. The painted frame is
// the same either way, so this counts the mounted cards, and holds what the smaller window could cost: the text moving
// when the rest arrives, and the wheel running out of cards.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import type { Session } from '../../lib/types'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const session = (index: number): Session => ({
  sessionId: `opened-window-${index}`,
  provider: 'claude',
  cwd: root,
  summary: `Opened fixture ${index}`,
  firstPrompt: `Opened fixture ${index}`,
  lastModified: Date.now() - index * 1_000,
})
const root = mkdtempSync(path.join(tmpdir(), 'brumby-opened-window-'))
mkdirSync(path.join(root, '.brumby-data'), { recursive: true })
writeFileSync(path.join(root, '.brumby-data', 'provider.json'), JSON.stringify({ provider: 'claude', providerInstanceId: 'claude' }))
process.chdir(root)
const sessions = Array.from({ length: 8 }, (_, index) => session(index))

const { sessionIdentityKey } = await import('./sessionIdentity')
const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
const detailClient = await import('./sessionDetailWorkerClient')
const { buildThreadedMessages } = await import('../../lib/threading')
const { formatTranscriptCards } = await import('../format')
const detailOf = (target: Session) => {
  const rawMessages = Array.from({ length: 240 }, (_, index) => ({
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
const { default: OpenTuiApp } = await import('./App')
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

const runtime = spacesController!.runtime(spacesController!.activeWorkspace()!)
const selected = () => Number(/opened-window-(\d)/.exec(String(runtime.values.get('selectedSessionKey')))?.[1])
const scrollbox = () =>
  setup.renderer.root.findDescendantById('transcript-scroll') as unknown as {
    scrollTop: number
    scrollHeight: number
    x: number
    y: number
    viewport: { height: number }
    content: { getChildren(): unknown[] }
  }
const mounted = () => scrollbox().content.getChildren().length
const says = () => [...setup.captureCharFrame().matchAll(/says (\d+)/g)].map((match) => Number(match[1]))
const press = (key: string) =>
  act(() => {
    setup.mockInput.pressKey(key)
  })

press('j')
await settle(1200)
const opened = selected(),
  glance = mounted(),
  rows = scrollbox().viewport.height
if (!says().includes(239)) fail(`the newest message is not on screen\n${setup.captureCharFrame()}`)
if (scrollbox().scrollHeight < rows * 1.3) fail(`only ${scrollbox().scrollHeight} rows are mounted for a viewport of ${rows}`)
await settle(600)
if (mounted() !== glance) fail(`the window went on growing unread: ${glance} to ${mounted()} cards`)

// Focus brings the rest, above a view that does not move.
const shown = says().join()
const moved = new Set<string>()
act(() => {
  setup.mockInput.pressTab()
})
await settle(1200, () => {
  moved.add(says().at(-1) + '')
})
if (mounted() < glance * 1.8) fail(`focus left ${mounted()} cards mounted, from ${glance}`)
if ([...moved].join() !== '239' || says().at(-1) !== 239) fail(`focus moved the text: ${[...moved].join()} then ${says().join()}, from ${shown}`)

// So does the wheel over a window that was never focused, and it never runs out of cards.
act(() => {
  setup.mockInput.pressTab()
})
await settle(300)
await act(async () => {
  runtime.set('splitFocusIndex', null)
  runtime.set('focusedPane', 'sessions')
})
await settle(300)
press('j')
await settle(1200)
if (selected() === opened) fail('the rail did not take the keys back')
if (mounted() > glance + 2) fail(`the next session opened with ${mounted()} cards, not ${glance}`)
const { x, y } = scrollbox()
await act(async () => {
  await setup.mockMouse.scroll(x + 10, y + 5, 'up')
})
await settle(500)
if (mounted() < glance * 1.8) fail(`one wheel tick left ${mounted()} cards mounted, from ${glance}`)
let last = says()[0]!
for (let tick = 0; tick < 60; tick += 1) {
  await act(async () => {
    await setup.mockMouse.scroll(x + 10, y + 5, 'up')
  })
  await settle(16)
  const now = says()[0]
  if (now === undefined || now > last || last - now > 12) fail(`tick ${tick} moved the text from message ${last} to ${now}`)
  last = now!
}
if (last > 200) fail(`60 wheel ticks only reached message ${last}`)
console.log(`opened window smoke passed (${glance} cards until read)`)
process.exit(0)

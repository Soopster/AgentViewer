/** @jsxImportSource @opentui/react */
// Moving along the rail moves a highlight; the session it rests on is selected (app/railBrowse.ts).
//
// The selection is the root's, so a step that changes it renders the whole app. The settled frame is the same either way,
// so this counts root renders, and holds what could go wrong with a highlight ahead of the selection: a key acting on
// the session left behind, a slow read holding the selection back, and a click undone by the step before it.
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
let gate: Promise<void> = Promise.resolve()

const session = (index: number): Session => ({
  sessionId: `rail-browse-${index}`,
  provider: 'claude',
  cwd: root,
  summary: `Browse fixture ${index}`,
  firstPrompt: `Browse fixture ${index}`,
  lastModified: Date.now() - index * 1_000,
})
const root = mkdtempSync(path.join(tmpdir(), 'brumby-rail-browse-'))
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
  readTuiSessionDetailAsync: async (target: Session) => {
    await gate
    return detailOf(target)
  },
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

const runtime = spacesController!.runtime(spacesController!.activeWorkspace()!)
const selected = () => Number(/rail-browse-(\d)/.exec(String(runtime.values.get('selectedSessionKey')))?.[1])
const press = (key: string) =>
  act(() => {
    setup.mockInput.pressKey(key)
  })
const transcript = () => [...new Set([...setup.captureCharFrame().matchAll(/rail-browse-(\d) says/g)].map((match) => Number(match[1])))].join()
/** The row the rail has highlighted, by its background: the only one of them that differs from its neighbours. */
const highlighted = () => {
  const { lines } = setup.captureSpans()
  const rows = lines.flatMap((line) => {
    const cells = line.spans.flatMap((span) => [...span.text].map((char) => ({ char, bg: span.bg.toString() }))).slice(0, 38)
    const index = /Browse fixture (\d)/.exec(cells.map((cell) => cell.char).join(''))?.[1]
    return index === undefined ? [] : [{ index: Number(index), bg: cells[6]!.bg }]
  })
  const odd = rows.filter((row) => rows.filter((other) => other.bg === row.bg).length === 1)
  return odd.length ? odd[0]!.index : -1
}

press('j')
await settle(900)
const start = selected()
if (!(start >= 0) || highlighted() !== start) fail(`the rail did not start on its selection: ${highlighted()} for ${start}\n${setup.captureCharFrame()}`)

// A step on its own opens at once. The steps right behind it are passing by: they render the rail and never the root,
// and resting opens the last one, and nothing in between.
press('j')
await settle(60)
if (selected() !== start + 1) fail(`a step on its own waited: ${selected()} is selected`)
let before: number
const seen = new Set<number>()
await settle(900)
press('k')
await settle(900)
press('j')
before = readRootRenderCount()
for (let step = 2; step <= 4; step += 1) {
  press('j')
  if (highlighted() < 0) fail('the highlight is gone')
  if (selected() !== start) fail('a step selected the session it was passing')
}
await act(async () => {
  await setup.flush()
})
if (highlighted() !== start + 4) fail(`the highlight is on ${highlighted()} after four steps from ${start}`)
if (readRootRenderCount() !== before) fail(`passing three sessions rendered the root ${readRootRenderCount() - before} times`)
await settle(900, () => {
  seen.add(highlighted())
})
if (selected() !== start + 4 || transcript() !== String(start + 4)) fail(`resting on ${start + 4} selected ${selected()} and shows ${transcript()}`)
if (seen.size !== 1) fail(`the highlight jumped while the session opened: ${[...seen].join()}`)
press('k')
await settle(900)

// A session already read is selected, placed and drawn in one render.
press('k')
await settle(900)
press('j')
await settle(900)
before = readRootRenderCount()
press('k')
await settle(900)
if (transcript() !== String(start + 2)) fail(`going back shows ${transcript()}`)
if (readRootRenderCount() - before > 1) fail(`opening a session already read rendered the root ${readRootRenderCount() - before} times`)

// A key that acts on the session acts on the highlighted one, however soon it comes.
press('j')
press('w')
if (selected() !== start + 3) fail(`a key pressed right after a step found ${selected()} selected`)
await settle(900)

// A slow read does not hold the selection back.
let release!: () => void
gate = new Promise((resolve) => {
  release = resolve
})
press('j')
await settle(600)
if (selected() !== start + 4) fail('the selection waited for a slow read')
release()
await settle(600)
if (transcript() !== String(start + 4)) fail(`the slow session shows ${transcript()}`)

// A click wins over the step before it, on another row or on the one still selected.
const click = async (index: number) => {
  const row = setup
    .captureCharFrame()
    .split('\n')
    .findIndex((line) => line.slice(0, 38).includes(`Browse fixture ${index}`))
  press('k')
  await act(async () => {
    await setup.mockMouse.click(8, row)
  })
  await settle(900)
  await act(async () => {
    runtime.set('splitFocusIndex', null)
    runtime.set('focusedPane', 'sessions')
  })
  await settle(300)
  if (selected() !== index || highlighted() !== index) fail(`a click on ${index} left ${selected()} selected and ${highlighted()} highlighted`)
}
await click(start + 4)
await click(start)
console.log('rail browse smoke passed')
process.exit(0)

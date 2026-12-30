/** @jsxImportSource @opentui/react */
// The Omni bar's Back/Forward and inline search in the real App: one history
// across workspaces, where a step returns to the workspace a session was seen in.
import React from 'react'
import { testRender, act } from './testRender'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'

const CWD = mkdtempSync(path.join(tmpdir(), 'brumby-omni-history-smoke-'))
process.chdir(CWD)
mkdirSync('.brumby-data', { recursive: true })
writeFileSync(
  '.brumby-data/omni-bar.json',
  JSON.stringify([
    { id: 'history', enabled: true },
    { id: 'search-box', enabled: true },
  ]),
)
execFileSync('git', ['init', '-q'])
writeFileSync('README.md', 'fixture\n')
execFileSync('git', ['add', '.'])
execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.test', 'commit', '-qm', 'fixture'])

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }

const NAMES = ['alpha', 'bravo', 'charlie', 'delta']
const SESSIONS: Session[] = NAMES.map((name, index) => ({
  sessionId: `win-${name}`,
  provider: 'claude',
  cwd: CWD,
  summary: `Win ${name}`,
  firstPrompt: `Win ${name}`,
  lastModified: 1_700_000_000_000 - index * 1000,
}))
const marker = (session: Session | string) => `${(typeof session === 'string' ? session : session.sessionId).toUpperCase()}-BODY`
const card = (session: Session): TuiTranscriptCard => ({
  key: `${session.sessionId}-card`,
  role: 'assistant',
  provider: 'claude',
  label: 'Assistant',
  category: 'conversation',
  autoFold: false,
  compactSummary: marker(session),
  lines: [{ text: marker(session), tone: 'default' }],
  expandedLines: [{ text: marker(session), tone: 'default' }],
  searchText: marker(session),
  searchHaystackLower: marker(session).toLowerCase(),
})
const detailFor = (session: Session) => ({
  info: { sessionId: session.sessionId, provider: 'claude' as const, cwd: CWD },
  rawMessages: [],
  threadedMessages: [],
  transcriptCards: [card(session)],
  transcriptCardsDensity: 'balanced' as const,
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
})
const detailClient = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => SESSIONS,
  readTuiSessionDetailAsync: async (session: Session) => detailFor(session),
}))
const threadingClient = await import('./threadingWorkerClient')
mock.module('./threadingWorkerClient', () => ({
  ...threadingClient,
  getTranscriptCardsSync: (session: Session) => [card(session)],
  formatTranscriptCardsAsync: async (session: Session) => [card(session)],
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiSessions: async () => SESSIONS,
  readTuiSessionDetail: async (session: Session) => detailFor(session),
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
}))

const spacesStore = await import('./spacesStore')
let controller: InstanceType<typeof spacesStore.SpacesController> | null = null
mock.module('./spacesStore', () => ({
  ...spacesStore,
  SpacesController: class extends spacesStore.SpacesController {
    constructor() {
      super()
      controller = this
    }
  },
}))
const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 260, height: 46, kittyKeyboard: true })
const settle = async (ms = 150) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
const fail = (message: string): never => {
  console.error(`${message}\n${setup.captureCharFrame()}`)
  process.exit(1)
}
const check = (condition: unknown, message: string) => {
  if (!condition) fail(message)
}
const waitFor = async (label: string, test: () => boolean) => {
  const deadline = Date.now() + 6_000
  while (Date.now() < deadline) {
    if (test()) return
    await settle(80)
  }
  fail(`Timed out: ${label}`)
}
const screen = () => setup.captureCharFrame()
const node = (id: string) => setup.renderer.root.findDescendantById(id) as unknown as { x: number; y: number; width: number } | undefined
const press = async (id: string) => {
  const target = node(id) ?? fail(`missing ${id}`)
  await act(async () => {
    await setup.mockMouse.click(target.x + 1, target.y)
  })
  await settle(300)
}
const selected = () => controller!.runtime(controller!.activeWorkspace()!).values.get('selectedSessionKey') as string | undefined
const openFromRail = async (name: string) => {
  await waitFor(`${name} in the rail`, () => screen().includes(`Win ${name}`))
  const lines = screen().split('\n')
  // The bar's own box repeats the selected title, so look below it.
  const y = lines.findIndex((line, row) => row > 0 && line.slice(0, 40).includes(`Win ${name}`))
  await act(async () => {
    await setup.mockMouse.click(lines[y]!.indexOf(`Win ${name}`) + 1, y)
  })
  await waitFor(`${name} selected`, () => Boolean(selected()?.includes(`win-${name}`)))
  await settle(1_000)
}
if (!controller!.activeWorkspace()) {
  await act(async () => {
    controller!.addSpace(CWD)
  })
  await settle(600)
}
await waitFor('bar', () => Boolean(node('omni-bar:back') && node('omni-bar:search')))
const first = controller!.activeWorkspace()!.id
await openFromRail('alpha')
await openFromRail('bravo')
await press('omni-bar:back')
check(selected()?.includes('win-alpha'), `Back did not reopen alpha: ${selected()}`)
await press('omni-bar:forward')
check(selected()?.includes('win-bravo'), `Forward did not reopen bravo: ${selected()}`)

const spaceId = controller!.activeSpace()!.id
await act(async () => {
  controller!.addWorkspace(spaceId)
})
await settle(1_200)
const second = controller!.activeWorkspace()!.id
check(second !== first, 'no second workspace')
await openFromRail('charlie')
await press('omni-bar:back')
await settle(600)
check(controller!.activeWorkspace()!.id === first && selected()?.includes('win-bravo'), `Back did not return to bravo's workspace: ${selected()}`)
await press('omni-bar:forward')
await settle(600)
check(controller!.activeWorkspace()!.id === second && selected()?.includes('win-charlie'), `Forward did not return to charlie's workspace: ${selected()}`)

await press('omni-bar:search')
await waitFor('search field', () => Boolean(node('omni-bar-search')))
await act(async () => {
  await setup.mockInput.typeText('delta')
})
await settle(300)
check(screen().includes('⌕ delta') && node('omni-bar-search:result:0') && !node('omni-bar-search:result:1'), 'search did not filter to delta')
await act(async () => {
  setup.mockInput.pressEnter()
})
await settle(600)
check(!node('omni-bar-search') && selected()?.includes('win-delta'), `Enter did not open delta: ${selected()}`)
console.log('Omni bar history: back/forward across workspaces and inline search passed')
await act(async () => {
  setup.renderer.destroy()
})
process.exit(0)

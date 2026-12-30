/** @jsxImportSource @opentui/react */
// The rail split into sections with an activity bar (`railSections`) in the real App.
import React from 'react'
import { testRender, act } from './testRender'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'

const CWD = mkdtempSync(path.join(tmpdir(), 'brumby-rail-sections-smoke-'))
process.chdir(CWD)
mkdirSync('.brumby-data', { recursive: true })
writeFileSync('.brumby-data/tui.json', JSON.stringify({ transcriptView: 'conversation', builtinViewEdits: { conversation: { railSections: 'bottom' } } }))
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
  readTuiRuntimeActivity: async () => ({
    running: [{ sessionId: 'win-charlie', provider: 'claude', pendingPermissions: [], pendingPrompts: [], startedAt: 1 }],
    waiting: [],
    attention: [],
  }),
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
const node = (id: string) =>
  setup.renderer.root.findDescendantById(id) as unknown as { x: number; y: number; width: number; height: number; visible?: boolean } | undefined
const rail = () =>
  screen()
    .split('\n')
    .map((line) => line.slice(0, 40))
    .join('\n')
const listed = () => NAMES.filter((name) => rail().includes(`Win ${name}`))
const press = async (id: string) => {
  const target = node(id) ?? fail(`missing ${id}`)
  await act(async () => {
    await setup.mockMouse.click(target.x + 1, target.y)
  })
  await settle(600)
}
// Every section keeps the bar inside the rail's frame, as its last rows.
const barInPlace = (where: string) => {
  const bar = node('rail-activity-bar'),
    frame = node('session-rail')!
  check(
    bar && bar.y + bar.height === frame.y + frame.height - 1,
    `the bar left the bottom of the rail in ${where}: ${bar?.y}+${bar?.height} in ${frame.y}+${frame.height}`,
  )
  check(screen().split('\n')[bar!.y + 1]!.slice(0, 40).includes('▤'), `the bar is not drawn in ${where}`)
}
const section = async (id: string) => {
  await press(`rail-section:${id}`)
  await settle(300)
  barInPlace(id)
}
const heading = () =>
  rail()
    .split('\n')
    .find((line) => /SESSIONS|SEARCH|OPEN SESSIONS|NEEDS YOU · RUNNING|SPACES|COORDINATOR/.test(line) && !line.includes('SESSIONS ·')) ?? ''
if (!controller!.activeWorkspace()) {
  await act(async () => {
    controller!.addSpace(CWD)
  })
  await settle(600)
}
await waitFor('all sessions listed', () => listed().length === 4)
await settle(2_500)
const bar = node('rail-activity-bar') ?? fail('no activity bar')
check(bar.y > node('sidebar-list')!.y, 'the bar is not under the list')
check(!node('sidebar-tab:coordinator') && !node('spaces-rail') && !node('sidebar-input:search'), 'tabs, spaces or search stayed on the Sessions section')
check(Boolean(node('sidebar-activity')), 'Sessions lost its filter chips')
check(!rail().includes('RUNNING ─'), 'a running session was lifted out of Sessions')
await waitFor('the running count', () => /1/.test(screen().split('\n')[node('rail-activity-bar')!.y + 1]!.slice(0, 40)))
// Needs you and running: only what is busy.
await section('active')
await waitFor('busy only', () => listed().join() === 'charlie')
check(rail().includes('NEEDS YOU · RUNNING') && !node('sidebar-activity'), 'the busy section kept filters or lost its heading')
// Open: the tabs and the transcript on screen.
await section('sessions')
await waitFor('all back', () => listed().length === 4)
const lines = () => screen().split('\n')
const y = lines().findIndex((line) => line.slice(0, 40).includes('Win bravo'))
await act(async () => {
  await setup.mockMouse.click(lines()[y]!.indexOf('Win bravo') + 1, y)
})
await settle(900)
await act(async () => {
  setup.mockInput.pressEnter()
})
await settle(900)
await act(async () => {
  setup.mockInput.pressEscape()
})
await settle(300)
await section('open')
await waitFor('open only', () => listed().includes('bravo') && !listed().includes('delta'))
check(rail().includes('OPEN SESSIONS') && !node('sidebar-activity'), 'Open kept filters or lost its heading')
// Search has the field and narrows; leaving it shows everything again.
await section('search')
check(Boolean(node('sidebar-input:search')), 'Search has no field')
await act(async () => {
  await setup.mockInput.typeText('delta')
})
await settle(900)
await waitFor('search narrows', () => listed().join() === 'delta')
await section('sessions')
await waitFor('the query does not follow', () => listed().length === 4)
// Spaces has the spaces and their workspaces in place of the list.
await section('spaces')
const workspaceId = controller!.activeWorkspace()!.id
check(Boolean(node(`rail-workspace:${workspaceId}`)) && listed().length === 0, `Spaces did not replace the list: ${listed()}`)
await act(async () => {
  controller!.addWorkspace(controller!.activeSpace()!.id)
})
await settle(1_200)
await waitFor('a second workspace row or its own section', () => Boolean(node('rail-activity-bar')))
await act(async () => {
  controller!.activate(controller!.activeSpace()!.id, workspaceId)
})
await settle(1_200)
await section('spaces')
const other = controller!.activeSpace()!.workspaces.find((item) => item.id !== workspaceId)!.id
await press(`rail-workspace:${other}`)
check(controller!.activeWorkspace()!.id === other, 'clicking a workspace did not show it')
await act(async () => {
  controller!.activate(controller!.activeSpace()!.id, workspaceId)
})
await settle(1_200)
await section('coordinator')
check(rail().split('COORDINATOR').length === 2, 'the coordinator heading appeared twice')
check(node('coordinator-filter') && node('coordinator-input:search')?.y === node('coordinator-filter')?.y, 'coordinator controls used separate rows')
check(heading().includes('COORDINATOR') && !node('sidebar-new-session'), 'no coordinator section')
await section('sessions')
await waitFor('sessions again', () => listed().length === 4)
// The keyboard: / opens Search, and a steps through the sections.
await act(async () => {
  setup.mockInput.pressKey('/')
})
await settle(600)
check(Boolean(node('sidebar-input:search')), '/ did not open the Search section')
await act(async () => {
  setup.mockInput.pressEscape()
})
await settle(300)
await act(async () => {
  setup.mockInput.pressKey('a')
})
await settle(600)
check(rail().includes('OPEN SESSIONS'), `a did not step to the next section: ${heading()}`)
console.log(
  screen()
    .split('\n')
    .map((line) => line.slice(0, 40))
    .join('\n'),
)
await settle(1_500)
barInPlace('open, after the keyboard')
// View Studio previews a view with the bar (its preview once crashed on exactly this).
await act(async () => {
  setup.mockInput.pressTab()
})
await settle(600)
await act(async () => {
  setup.mockInput.pressKey('v')
})
await settle(600)
await act(async () => {
  setup.mockInput.pressKey('e')
})
await settle(1_200)
check(screen().includes('VIEW STUDIO'), 'View Studio did not open')
check(!screen().includes('View Studio stopped') && screen().includes('▤ ⌕ ▣ ●'), 'View Studio did not preview the bar')
console.log('Rail sections passed')
await act(async () => {
  setup.renderer.destroy()
})
process.exit(0)

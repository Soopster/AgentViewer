/** @jsxImportSource @opentui/react */
// The rail drawn as an explorer (View Studio's "Rail style") in the real App.
import React from 'react'
import { testRender, act } from './testRender'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'

const CWD = mkdtempSync(path.join(tmpdir(), 'brumby-explorer-rail-smoke-'))
process.chdir(CWD)
mkdirSync('.brumby-data', { recursive: true })
mkdirSync('other-project')
writeFileSync(
  '.brumby-data/tui.json',
  JSON.stringify({ transcriptView: 'conversation', sidebarSort: 'time', builtinViewEdits: { conversation: { railStyle: 'explorer' } } }),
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
  cwd: name === 'charlie' ? path.join(CWD, 'other-project') : CWD,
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
  readTuiSessionsAsync: async () => [...SESSIONS],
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
  readTuiSessions: async () => [...SESSIONS],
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
  const deadline = Date.now() + 13_000
  while (Date.now() < deadline) {
    if (test()) return
    await settle(80)
  }
  fail(`Timed out: ${label}`)
}
const screen = () => setup.captureCharFrame()
const node = (id: string) => setup.renderer.root.findDescendantById(id) as unknown as { x: number; y: number; width: number } | undefined
const railLines = () =>
  screen()
    .split('\n')
    .map((line) => line.slice(0, 40))
const row = (text: string, after = 0) => railLines().findIndex((line, index) => index > after && line.includes(text))
const clickAt = async (x: number, y: number) => {
  await act(async () => {
    await setup.mockMouse.click(x, y)
  })
  await settle(500)
}
if (!controller!.activeWorkspace()) {
  await act(async () => {
    controller!.addSpace(CWD)
  })
  await settle(600)
}
await waitFor('sessions listed', () => NAMES.every((name) => row(`Win ${name}`) >= 0))
const folder = CWD.split('/').at(-1)!.slice(0, 20)
const folderRow = row(folder.slice(0, 16), 6)
check(folderRow >= 0, 'the project is not a folder spelled as its directory')
check(!railLines()[folderRow]!.includes('──'), 'a folder drew a section rule')
check(railLines().filter((line) => /▾ other-project/.test(line)).length === 1, 'a project split by recency drew its folder more than once')
check(!screen().includes('by project') && !screen().includes('↕ recent'), 'the explorer offered a sort it does not use')
check(railLines()[row('Win alpha')]!.includes('│ Win alpha'), 'a session has no indent guide and badge')
check(row('Win bravo') === row('Win alpha') + 1, 'sessions are not one row each')
// A folder folds and unfolds.
await clickAt(8, folderRow)
check(row('Win alpha') < 0, 'clicking the folder did not fold it')
await clickAt(8, row(folder.slice(0, 16), 6))
await waitFor('unfolded', () => row('Win alpha') >= 0)
// Open Sessions lists the tabs; a row selects one and × closes it.
for (const name of ['bravo', 'delta']) {
  await clickAt(10, row(`Win ${name}`, row(folder.slice(0, 16), 6)))
  await settle(900)
  await act(async () => {
    setup.mockInput.pressEnter()
  })
  await settle(900)
  await act(async () => {
    setup.mockInput.pressEscape()
  })
  await settle(200)
}
const tabs = () =>
  ((controller!.runtime(controller!.activeWorkspace()!).values.get('openTabSessions') as Session[] | undefined) ?? []).map((session) => session.sessionId)
await waitFor('open sessions section', () => Boolean(node('explorer-open:claude:win-bravo') ?? node('explorer-open:win-bravo')))
const openRow = (name: string) => node(`explorer-open:claude:win-${name}`) ?? node(`explorer-open:claude:claude:win-${name}`)
const selection = () => String(controller!.runtime(controller!.activeWorkspace()!).values.get('selectedSessionKey'))
check(row('Open Sessions') >= 0 && row('Open Sessions') < row(folder.slice(0, 16), 6), 'Open Sessions is not above the tree')
const bravo = openRow('bravo') ?? fail('no open row for bravo')
await clickAt(bravo.x + 10, bravo.y)
check(selection().includes('win-bravo'), `an open row did not select its tab: ${selection()}`)
console.log(
  screen()
    .split('\n')
    .slice(0, 24)
    .map((line) => line.slice(0, 40))
    .join('\n'),
)
const again = openRow('bravo')!
await clickAt(again.x + 1, again.y)
check(!tabs().includes('win-bravo') && !openRow('bravo'), `× did not close the tab: ${tabs()}`)
const heading = node('explorer-open-sessions-heading') ?? fail('no heading')
await clickAt(heading.x + 3, heading.y)
check(!openRow('delta'), 'the section did not fold')
check(!/\b(CC|CX) Win/.test(screen()), 'a single-provider list was badged')
SESSIONS.push({
  ...SESSIONS[0]!,
  sessionId: 'win-echo',
  provider: 'codex',
  summary: 'Win echo',
  firstPrompt: 'Win echo',
  lastModified: 1_700_000_000_000 - 9_000,
})
await waitFor('badges once providers mix', () => row('CX Win echo') >= 0 && row('CC Win alpha') >= 0)
// Ages of different widths ("3m", "12h") leave the marks before them in one column.
SESSIONS.push(
  { ...SESSIONS[0]!, sessionId: 'win-fresh', summary: 'Win fresh', firstPrompt: 'Win fresh', lastModified: Date.now() - 3 * 60_000 },
  { ...SESSIONS[0]!, sessionId: 'win-older', summary: 'Win older', firstPrompt: 'Win older', lastModified: Date.now() - 12 * 3_600_000 },
)
await waitFor('the recent rows', () => row('Win fresh') >= 0)
const underTree = () => row(folder.slice(0, 16), 6)
for (const name of ['fresh', 'older']) {
  if (row(`Win ${name}`, underTree()) < 0) await clickAt(10, row('▸ ', underTree()))
  await clickAt(10, row(`Win ${name}`, underTree()))
  await settle(900)
  await act(async () => {
    setup.mockInput.pressEnter()
  })
  await settle(900)
  await act(async () => {
    setup.mockInput.pressEscape()
  })
  await settle(900)
}
const markColumns = () =>
  ['fresh', 'older'].map((name) => {
    const line = railLines()[row(`Win ${name}`, underTree())] ?? ''
    return line.indexOf('▣')
  })
await waitFor('both recent rows marked', () => markColumns().every((column) => column > 0))
check(markColumns()[0] === markColumns()[1], `open marks are not in one column: ${markColumns()}`)
console.log('Explorer rail passed')
await act(async () => {
  setup.renderer.destroy()
})
process.exit(0)

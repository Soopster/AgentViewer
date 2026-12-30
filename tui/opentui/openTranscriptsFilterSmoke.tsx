/** @jsxImportSource @opentui/react */
// The rail's "Open transcripts" filter in the real App.
import React from 'react'
import { testRender, act } from './testRender'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'

const CWD = mkdtempSync(path.join(tmpdir(), 'brumby-open-filter-smoke-'))
process.chdir(CWD)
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
const rail = () =>
  screen()
    .split('\n')
    .map((line) => line.slice(0, 40))
    .join('\n')
const listed = () => NAMES.filter((name) => rail().includes(`Win ${name}`))
const clickText = async (text: string) => {
  const lines = screen().split('\n')
  const y = lines.findIndex((line) => line.includes(text))
  check(y >= 0, `could not find ${text}`)
  await act(async () => {
    await setup.mockMouse.click(lines[y]!.indexOf(text) + 1, y)
  })
  await settle(400)
}
const chooseFilter = async (value: string) => {
  const lines = screen().split('\n')
  const y = lines.findIndex((line) => /(All projects|This project|Open tabs) ▾/.test(line))
  check(y >= 0, 'no filter chips')
  const x = lines[y]!.slice(0, 40).search(/(?<=▾\s+)\S/)
  const chip = { x, y }
  await act(async () => {
    await setup.mockMouse.click(chip.x + 1, chip.y)
  })
  await settle(300)
  await clickText(value)
}
if (!controller!.activeWorkspace()) {
  await act(async () => {
    controller!.addSpace(CWD)
  })
  await settle(600)
}
await waitFor('all sessions listed', () => listed().length === 4)
for (const name of ['bravo', 'delta']) {
  await clickText(`Win ${name}`)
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
const selectedKey = String(controller!.runtime(controller!.activeWorkspace()!).values.get('selectedSessionKey'))
await chooseFilter('Open transcripts')
const open = listed()
const tabs = ((controller!.runtime(controller!.activeWorkspace()!).values.get('openTabSessions') as Session[] | undefined) ?? []).map((session) =>
  session.sessionId.slice(4),
)
const expected = NAMES.filter((name) => tabs.includes(name) || selectedKey.includes(`win-${name}`))
check(expected.includes('delta') && expected.length < 4, `fixture opened ${expected}`)
check(open.join() === expected.join(), `Open transcripts listed ${open}, expected ${expected}`)
await chooseFilter('All sessions')
await waitFor('all sessions back', () => listed().length === 4)
// "…from all Spaces" brings another workspace's open transcripts into this rail.
const toggleAllSpaces = async () => {
  const lines = screen().split('\n')
  const y = lines.findIndex((line) => /(All projects|This project) ▾/.test(line.slice(0, 40)))
  check(y >= 0, 'no scope chip')
  await act(async () => {
    await setup.mockMouse.click(3, y)
  })
  await settle(300)
  await clickText('open · needs you from all Spaces')
}
const first = controller!.activeWorkspace()!.id
await act(async () => {
  controller!.addWorkspace(controller!.activeSpace()!.id)
})
await settle(1_200)
check(controller!.activeWorkspace()!.id !== first, 'no second workspace')
await waitFor('second workspace lists all', () => listed().length === 4)
await chooseFilter('Open transcripts')
const alone = listed()
check(!alone.includes('bravo'), `another workspace's tab was listed without the option: ${alone}`)
await toggleAllSpaces()
await waitFor("every Space's open transcripts", () => expected.every((name) => listed().includes(name)))
const current = () => controller!.activeWorkspace()!.id
const selection = () => String(controller!.runtime(controller!.activeWorkspace()!).values.get('selectedSessionKey'))
const tabsOf = (id: string) =>
  (
    (controller!.runtime(controller!.activeSpace()!.workspaces.find((item) => item.id === id)!).values.get('openTabSessions') as Session[] | undefined) ?? []
  ).map((session) => session.sessionId)
const second = current()
const goTo = async (id: string) => {
  await act(async () => {
    controller!.activate(controller!.activeSpace()!.id, id)
  })
  await settle(1_200)
}
// Open only in the other workspace: a click goes there instead of opening it twice.
await clickText('Win bravo')
await settle(1_200)
check(current() === first && selection().includes('win-bravo'), `a transcript open elsewhere was not shown there: ${selection()}`)
check(screen().includes(marker('win-bravo')), 'its transcript did not show')
check(!tabsOf(second).includes('win-bravo'), 'it was opened a second time')
// The same without the all-Spaces option, from the full list.
await goTo(second)
await toggleAllSpaces()
await settle(400)
await chooseFilter('All sessions')
await waitFor('full list in the second workspace', () => listed().length === 4)
await clickText('Win delta')
await settle(1_200)
check(current() === first && selection().includes('win-delta'), `delta was not shown where it is open: ${selection()}`)
// Open here (a tab): it stays here, even when another workspace has it too.
await goTo(second)
await clickText('Win charlie')
await settle(900)
check(current() === second, 'a session open nowhere left this workspace')
await act(async () => {
  setup.mockInput.pressEnter()
})
await settle(900)
await act(async () => {
  setup.mockInput.pressEscape()
})
await settle(200)
await act(async () => {
  const runtime = controller!.runtime(controller!.activeSpace()!.workspaces.find((item) => item.id === first)!)
  runtime.set('openTabSessions', (tabs: Session[]) => [...tabs, SESSIONS[2]!])
})
await clickText('Win alpha')
await settle(900)
await clickText('Win charlie')
await settle(900)
check(current() === second && selection().includes('win-charlie'), `a tab open here was not shown here: ${selection()}`)
// Rows say what is open: here, only in another workspace, or not at all.
await clickText('Win alpha')
await settle(1_200)
await goTo(second)
await waitFor('rail back', () => listed().length === 4)
const markOf = (name: string) =>
  ['here', 'elsewhere'].find(
    (kind) =>
      setup.renderer.root.findDescendantById(`sidebar-open:${kind}:claude:win-${name}`) ??
      setup.renderer.root.findDescendantById(`sidebar-open:${kind}:claude:claude:win-${name}`),
  ) ?? 'closed'
const marks = NAMES.map(markOf).join()
check(markOf('charlie') === 'here' && markOf('bravo') === 'elsewhere' && markOf('delta') === 'elsewhere', `open marks: ${marks}`)
check(rail().includes('▣') && rail().includes('▢'), 'the marks were not drawn')
console.log(`Open transcripts filter passed (open: ${expected.join(', ')})`)
await act(async () => {
  setup.renderer.destroy()
})
process.exit(0)

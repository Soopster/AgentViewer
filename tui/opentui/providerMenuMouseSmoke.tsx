/** @jsxImportSource @opentui/react */
// The provider menu under the rail's chip, driven with the mouse in the real App.
import React from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { testRender, act } from './testRender'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'

const CWD = mkdtempSync(path.join(tmpdir(), 'brumby-provider-menu-smoke-'))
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
const node = (id: string) => setup.renderer.root.findDescendantById(id)
const menuScroll = () => node('provider-picker-scroll') as ScrollBoxRenderable
const clickAt = async (x: number, y: number) => {
  await act(async () => {
    await setup.mockMouse.click(x, y)
  })
  await settle(600)
}
const openMenu = async () => {
  const badge = node('sidebar-provider-badge') ?? fail('no provider chip')
  await clickAt(badge.x + 2, badge.y)
  await waitFor('the menu', () => Boolean(node('provider-picker')))
}
const rowOf = (label: string) => {
  const list = node('provider-picker-list')!
  const viewport = menuScroll().viewport
  const lines = screen().split('\n')
  for (let y = viewport.y; y < viewport.y + viewport.height; y += 1)
    if (
      lines[y]!.slice(list.x, list.x + list.width)
        .trim()
        .replace(/^▶\s*/, '') === label
    )
      return { x: list.x + 4, y }
  return fail(`no ${label} row`)
}
const chip = () =>
  screen()
    .split('\n')
    .find((line) => line.includes('SESSIONS ·'))!
    .slice(0, 40)
if (!controller!.activeWorkspace()) {
  await act(async () => {
    controller!.addSpace(CWD)
  })
  await settle(600)
}
await waitFor('rail', () => Boolean(node('sidebar-provider-badge')))
// The first frames after boot are still moving; a press before they settle lands on nothing.
await settle(2_500)
// A press outside closes it, leaving the provider alone.
await openMenu()
const before = chip()
await clickAt(150, 30)
check(!node('provider-picker') && chip() === before, `a press outside did not just close the menu: ${chip()}`)
// A press on a provider's name chooses it.
await openMenu()
const codex = rowOf('CODEX')
await clickAt(codex.x, codex.y)
await waitFor('codex chosen', () => !node('provider-picker') && chip().includes('CODEX'))
// So does a press on its description line.
await openMenu()
const claude = rowOf('CLAUDE')
await clickAt(claude.x, claude.y + 1)
await waitFor('claude chosen', () => !node('provider-picker') && chip().includes('CLAUDE'))
// Overflow shows a draggable scrollbar and keeps the menu open during the drag.
await openMenu()
const scroll = menuScroll()
const bar = scroll.verticalScrollBar
check(bar.visible, 'the provider scrollbar was hidden despite overflow')
await act(async () => {
  await setup.mockMouse.drag(bar.x, bar.y + 1, bar.x, bar.y + bar.height - 1)
})
await settle()
check(node('provider-picker') && scroll.scrollTop > 0, 'dragging the scrollbar did not scroll the provider list')
// Arrow keys still follow the highlighted provider after the scrollbar moves.
await act(async () => {
  setup.mockInput.pressArrow('down')
})
await settle()
await act(async () => {
  setup.mockInput.pressArrow('up')
})
await settle()
check(scroll.scrollTop === 0, 'the highlighted provider was not brought into view')
// The wheel can scroll to the last provider, where a click selects it.
const viewport = scroll.viewport
const bottom = scroll.scrollHeight - viewport.height
for (let step = 0; step < bottom && scroll.scrollTop < bottom; step += 1) {
  await act(async () => {
    await setup.mockMouse.scroll(viewport.x + 4, viewport.y + 2, 'down')
  })
  await settle(80)
}
check(scroll.scrollTop === bottom, 'the wheel did not reach the end of the list')
const last = rowOf('ALL')
await clickAt(last.x, last.y)
await waitFor('all chosen', () => !node('provider-picker') && chip().includes('ALL'))
console.log('Provider menu mouse passed')
await act(async () => {
  setup.renderer.destroy()
})
process.exit(0)

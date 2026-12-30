/** @jsxImportSource @opentui/react */
// Chat-card border regression: OpenTUI reuses a technical card when moving
// between Agents and Chat. The native box must clear the Agents border when
// that same keyed card returns to Chat.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { TuiTranscriptCard } from '../format'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-chat-border-smoke-')))

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as {
  mock: { module(specifier: string, factory: () => unknown): void }
}

const SESSION = {
  sessionId: 'chat-border-smoke-session',
  provider: 'claude' as const,
  cwd: process.cwd(),
  summary: 'Chat border smoke',
  firstPrompt: 'Chat border smoke',
  lastModified: 1_700_000_000_000,
}
const CARD: TuiTranscriptCard = {
  key: 'chat-border-tool',
  role: 'assistant',
  provider: 'claude',
  label: 'Bash',
  category: 'technical',
  autoFold: true,
  compactSummary: 'tool Bash: pwd',
  lines: [{ text: 'tool Bash: pwd', tone: 'tool' }],
  expandedLines: [{ text: 'tool Bash: pwd', tone: 'tool' }],
  searchText: 'pwd',
  searchHaystackLower: 'pwd',
}
const PROSE_CARD: TuiTranscriptCard = {
  key: 'chat-border-prose',
  role: 'assistant',
  provider: 'claude',
  label: 'Assistant',
  category: 'conversation',
  autoFold: false,
  compactSummary: 'Done.',
  lines: [{ text: 'Done.', tone: 'default' }],
  expandedLines: [{ text: 'Done.', tone: 'default' }],
  searchText: 'Done.',
  searchHaystackLower: 'done.',
}
const promptLines = ['[local image] /private/tmp/codex-clipboard-sample.png', 'Hello world'].map((text) => ({ text, tone: 'default' as const }))
const DETAIL = {
  info: null,
  rawMessages: [],
  threadedMessages: [],
  transcriptCards: [{ ...PROSE_CARD, key: 'question', role: 'user' as const, lines: promptLines, expandedLines: promptLines }, CARD, PROSE_CARD],
  transcriptCardsDensity: 'balanced' as const,
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
}

const detailClient = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => [SESSION],
  readTuiSessionDetailAsync: async () => DETAIL,
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({
  ...metadataClient,
  readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }),
}))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiTranscriptView: async () => 'chat',
  writeTuiTranscriptView: async () => {},
  readTuiSessions: async () => [SESSION],
  readTuiSessionDetail: async () => DETAIL,
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
}))

const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 120, height: 40, kittyKeyboard: true })
const settle = async (ms = 100) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
type CardBox = {
  border: boolean | string[]
  x: number
  y: number
}
const cardBox = (key: string) => setup.renderer.root.findDescendantById(`card:${key}`) as unknown as CardBox | null
const cardOrigin = (card: { x: number; y: number }) => setup.captureCharFrame().split('\n')[card.y]?.[card.x]
const isBorderCorner = (value: string | undefined) => value === '┌' || value === '┏'
const assertBorderless = (key: string, phase: string) => {
  const card = cardBox(key)
  if (!card || !Array.isArray(card.border) || card.border.length !== 0) {
    throw new Error(`${phase} retained a card border for ${key}:\n${setup.captureCharFrame()}`)
  }
}
const assertBordered = (key: string) => {
  const card = cardBox(key)
  if (!card || !Array.isArray(card.border) || card.border.length !== 1 || card.border[0] !== 'top') {
    throw new Error(`Agents did not render the expected top separator for ${key}:\n${setup.captureCharFrame()}`)
  }
}

try {
  await settle(2500)
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(500)
  assertBorderless(CARD.key, 'Initial Chat')
  assertBorderless(PROSE_CARD.key, 'Initial Chat')

  // In the view menu, Agents is immediately above it. Both reuse
  // this technical card's key, which exercises the native prop transition.
  act(() => {
    setup.mockInput.pressKey('v')
  })
  await settle()
  act(() => {
    setup.mockInput.pressArrow('up')
  })
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle()
  assertBordered(CARD.key)
  assertBordered(PROSE_CARD.key)
  const agentsToolCard = cardBox(CARD.key)
  if (!agentsToolCard || !['─', '━'].includes(cardOrigin(agentsToolCard) ?? '')) {
    throw new Error(`Agents separator was not painted:\n${setup.captureCharFrame()}`)
  }

  act(() => {
    setup.mockInput.pressKey('v')
  })
  await settle()
  act(() => {
    setup.mockInput.pressArrow('down')
  })
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle()
  assertBorderless(CARD.key, 'Returned Chat')
  assertBorderless(PROSE_CARD.key, 'Returned Chat')
  const returnedToolCard = cardBox(CARD.key)
  if (!returnedToolCard || isBorderCorner(cardOrigin(returnedToolCard))) {
    throw new Error(`Returned Chat still painted the Agents card border:\n${setup.captureCharFrame()}`)
  }

  act(() => {
    setup.mockInput.pressKey('v')
  })
  await settle()
  act(() => {
    setup.mockInput.pressArrow('down')
  })
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(350)
  for (const width of [120, 180, 90]) {
    act(() => {
      setup.resize(width, 40)
    })
    await settle(300)
    const frame = setup.captureCharFrame()
    const lines = frame.split('\n')
    const column = (label: string) => lines.find((line) => line.includes(label))?.indexOf(label) ?? -1
    const dock = setup.renderer.root.findDescendantById('composer-dock')
    if (
      !dock ||
      dock.width > 84 ||
      column('Done.') < 0 ||
      column('Hello world') <= column('Done.') ||
      !frame.includes('Ran 1 shell command') ||
      !frame.includes('[Image attachment]') ||
      frame.includes('codex-clipboard')
    ) {
      throw new Error(`Quiet layout at ${width}:\n${frame}`)
    }
  }
  act(() => {
    setup.resize(180, 40)
  })
  await settle()
  const toggleWidth = async () => {
    act(() => {
      setup.mockInput.pressKey('W', { shift: true })
    })
    await settle()
    const dock = setup.renderer.root.findDescendantById('composer-dock')
    const prompt = setup
      .captureCharFrame()
      .split('\n')
      .find((line) => line.includes('Hello world'))
    if (!dock || !prompt) throw new Error(setup.captureCharFrame())
    return { width: dock.width, prompt: prompt.indexOf('Hello world') }
  }
  const centered = await toggleWidth()
  const full = await toggleWidth()
  if (centered.width !== 84 || full.width <= centered.width || full.prompt <= centered.prompt) {
    throw new Error(JSON.stringify({ centered, full }))
  }
  console.log('OpenTUI chat view border smoke passed')
} finally {
  act(() => {
    setup.renderer.destroy()
  })
}

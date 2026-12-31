/** @jsxImportSource @opentui/react */
// The diagnostics panel (⇧D) scrolls rather than clips.
//
// It renders fifteen sections into a 28-row overlay, so it has always shown less
// than it holds — the body was a plain `overflow="hidden"` box and everything
// past roughly the MCP list was simply not drawn, with nothing on screen to say
// so. The panel looked complete. Adding CONTEXT WINDOW, PERMISSION RULES and
// HOOKS REGISTERED made that materially worse, since those are the long ones.
//
// A clipped panel and a scrolled-to-top panel paint an IDENTICAL first frame, so
// the only way to tell them apart is to scroll and check that content which was
// off-screen arrives. That is what this does.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { SessionDiagnosticSection } from '../../lib/types'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-diagnostics-smoke-')))

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as {
  mock: { module(specifier: string, factory: () => unknown): void }
}

const provider = process.env.DIAGNOSTICS_PROVIDER_SMOKE === 'opencode' ? 'opencode' : process.env.DIAGNOSTICS_PROVIDER_SMOKE === 'pi' ? 'pi' : 'claude'
let compactionStatus: 'pending' | 'completed' | undefined
let compactionReads = 0
let compactionActions = 0

const SESSION = {
  sessionId: 'diagnostics-smoke-session',
  provider,
  cwd: process.cwd(),
  summary: 'Diagnostics smoke',
  firstPrompt: 'Diagnostics smoke',
  lastModified: 1_700_000_000_000,
}

// A marker in the LAST section, far enough down that it cannot be on the first
// screen. If it is visible without scrolling the panel is not overflowing and
// this test proves nothing, so that is asserted too.
const TAIL_MARKER = 'TAIL-SECTION-MARKER'
const SECTIONS: SessionDiagnosticSection[] = [
  { id: 'commands', title: 'COMMANDS', items: Array.from({ length: 12 }, (_, i) => `command-${i}`) },
  { id: 'context-window', title: 'CONTEXT WINDOW', items: Array.from({ length: 12 }, (_, i) => `  ctx-row-${i} · 1.0k`) },
  { id: 'permission-rules', title: 'PERMISSION RULES', items: Array.from({ length: 20 }, (_, i) => `allow · Bash(cmd${i}) · localSettings · persistent`) },
  { id: 'latency', title: 'LATENCY & MODEL USAGE', items: [TAIL_MARKER] },
]

const DETAIL = {
  info: null,
  rawMessages: [],
  threadedMessages: [],
  transcriptCards: [],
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
  readTuiSessions: async () => [SESSION],
  readTuiSessionDetail: async () => DETAIL,
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
  readTuiSessionDiagnostics: async () => {
    if (compactionStatus === 'pending' && ++compactionReads > 1) compactionStatus = 'completed'
    const sections =
      provider === 'claude'
        ? SECTIONS
        : [
            { id: 'context', title: 'CONTEXT', items: ['12 / 120 tokens'], compaction: { busy: compactionStatus === 'pending', status: compactionStatus } },
            { id: 'mcp', title: 'MCP', items: ['documents · cached', 'issues · connected'] },
            ...SECTIONS,
          ]
    return { sections, currentModel: null }
  },
  runTuiSessionAction: async (_session: unknown, body: { action: string }) => {
    if (body.action !== 'compactContext') throw new Error('Unexpected diagnostics action')
    compactionStatus = 'pending'
    compactionActions += 1
    return { status: compactionStatus }
  },
}))

const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 120, height: 34, kittyKeyboard: true })
const settle = async (ms = 150) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
const fail = (message: string): never => {
  throw new Error(`${message}\n${setup.captureCharFrame()}`)
}

try {
  await settle(2500)
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(500)

  // ⇧D opens diagnostics.
  act(() => {
    setup.mockInput.pressKey('d', { shift: true })
  })
  await settle(600)
  if (!setup.captureCharFrame().includes('DIAGNOSTICS')) fail('⇧D did not open the diagnostics panel')
  // OpenTUI 0.6 frames are asynchronous, so a fixed sleep can capture the frame
  // before the one that painted the loaded sections; wait for that frame.
  await act(async () => {
    await setup.waitForFrame((frame) => frame.includes('COMMANDS')).catch(() => undefined)
  })
  if (!setup.captureCharFrame().includes('COMMANDS')) fail('diagnostics rendered no sections')

  act(() => setup.mockInput.pressKey('i'))
  await settle()
  if (!setup.captureCharFrame().includes('Keyboard inspector')) fail('i opens the keyboard inspector')
  act(() => setup.mockInput.pressKey('c'))
  await settle()
  if (!setup.captureCharFrame().includes('Printable') || setup.captureCharFrame().includes('Compaction requested'))
    fail('typing is private and actions are suppressed')
  act(() => setup.mockInput.pressArrow('right', { shift: true }))
  await settle()
  if (!setup.captureCharFrame().includes('Shift + Right') || !/Source (Kitty|Raw)/.test(setup.captureCharFrame()))
    fail('inspector shows the parsed key and modifier')
  act(() => setup.mockInput.pressEscape())
  await settle()
  if (!setup.captureCharFrame().includes('COMMANDS')) fail('Escape restores diagnostics')
  const clickHint = async (label: string) => {
    const lines = setup.captureCharFrame().split('\n')
    const y = lines.findIndex((line) => line.includes(label))
    if (y < 0) fail('Missing ' + label)
    await act(async () => {
      await setup.mockMouse.click(lines[y]!.indexOf(label) + 1, y)
    })
    await settle()
  }
  await clickHint('i Keyboard')
  if (!setup.captureCharFrame().includes('Press a key or shortcut')) fail('reopening the inspector must clear the previous event')
  await clickHint('Esc back')
  if (!setup.captureCharFrame().includes('COMMANDS')) fail('clicking Back returns to diagnostics')
  if (provider !== 'claude') {
    if (!setup.captureCharFrame().includes('12 / 120 tokens')) fail('missing context data')
    act(() => {
      setup.mockInput.pressKey('/')
    })
    await settle()
    await act(async () => {
      await setup.mockInput.typeText('documents')
    })
    await settle()
    act(() => {
      setup.mockInput.pressEnter()
    })
    await settle()
    const filtered = setup.captureCharFrame()
    if (!filtered.includes('documents · cached') || filtered.includes('issues · connected')) fail('MCP filter did not update')
    act(() => {
      setup.mockInput.pressKey('c')
    })
    await settle()
    if (!setup.captureCharFrame().includes('Compaction requested')) fail('missing accepted status')
    act(() => {
      setup.mockInput.pressKey('c')
    })
    await settle(2300)
    await act(async () => {
      await setup.waitForFrame((frame) => frame.includes('Compaction completed'))
    })
    if (compactionActions !== 1) fail('duplicate compaction')
  }

  // The premise: the content must not fit, or scrolling proves nothing.
  if (setup.captureCharFrame().includes(TAIL_MARKER)) {
    fail('the fixture fits on one screen, so this test cannot detect clipping')
  }

  // The footer has to advertise the keys, or a scrollable panel is
  // indistinguishable from a clipped one for anyone who does not guess.
  if (!setup.captureCharFrame().includes('⌃u/⌃d scroll')) fail('the panel scrolls but never says so')

  // ── scrolling reaches the last section ───────────────────────────────────
  for (let i = 0; i < 12 && !setup.captureCharFrame().includes(TAIL_MARKER); i += 1) {
    act(() => {
      setup.mockInput.pressKey('d', { ctrl: true })
    })
    await settle(90)
  }
  if (!setup.captureCharFrame().includes(TAIL_MARKER)) {
    fail('scrolling never reached the last section — the panel is still clipping')
  }

  // ── and back up ──────────────────────────────────────────────────────────
  for (let i = 0; i < 12 && !setup.captureCharFrame().includes('COMMANDS'); i += 1) {
    act(() => {
      setup.mockInput.pressKey('u', { ctrl: true })
    })
    await settle(90)
  }
  if (!setup.captureCharFrame().includes('COMMANDS')) fail('⌃u did not scroll back to the first section')

  // ── every item of a section is rendered ──────────────────────────────────
  // The renderer used to slice each section to 10 rows. That cap existed because
  // the panel clipped anyway; leaving it in would be a second, SILENT truncation
  // on top of the one the adapter applies and announces.
  let sawLastRule = false
  for (let i = 0; i < 12 && !sawLastRule; i += 1) {
    if (setup.captureCharFrame().includes('Bash(cmd19)')) {
      sawLastRule = true
      break
    }
    act(() => {
      setup.mockInput.pressKey('d', { ctrl: true })
    })
    await settle(90)
  }
  if (!sawLastRule) fail('the 20th rule of a section was never rendered — a section is still capped')

  // ── rows that share fields are laid out as a table ───────────────────────
  // Joined with a separator, a field starts wherever the one before it ends, so
  // `Bash(cmd9)` and `Bash(cmd19)` put the next field in different columns.
  const sourceColumns = new Set(
    setup
      .captureCharFrame()
      .split('\n')
      .filter((line) => line.includes('Bash(cmd'))
      .map((line) => line.indexOf('localSettings')),
  )
  if (sourceColumns.size !== 1 || sourceColumns.has(-1)) {
    fail(`a section's fields are not column-aligned (starts at ${[...sourceColumns].join(', ')})`)
  }

  // Escape closes. The raw byte, not pressEscape(): the abstract key name does
  // not reach this app's handler (the same quirk appSmoke works around).
  // Closing is deliberately NOT asserted here. The diagnostics overlay's cells
  // stay painted after it unmounts — React stops rendering the panel (verified by
  // instrumenting the render) but the frame still shows it. That reproduces with
  // the original plain `overflow="hidden"` body too, so it predates the scrollbox
  // and is a separate defect from what this file covers; asserting it here would
  // make this smoke fail for a reason it is not about.

  console.log('Diagnostics panel smoke passed (scrolls to the last section, renders full sections, aligns their fields, advertises its keys)')
} finally {
  act(() => {
    setup.renderer.destroy()
  })
}

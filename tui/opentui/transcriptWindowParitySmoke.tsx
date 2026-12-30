/** @jsxImportSource @opentui/react */
// Active transcript controls work in every tiled and floating window.
import React from 'react'
import { testRender, act } from './testRender'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'
import { TranscriptSoak } from './transcriptSoak'
import { sourcePagePool } from './transcriptSourceStore'
import { mainTranscriptBudget } from './sessionCacheBudget'
import { threadDocumentMetrics } from './threadDocument'
import { rawDocumentMetrics } from './rawTranscript'
import { sourcePageMetrics } from './transcriptSourcePages'
import type { WindowSplitNode } from './windowSplitTree'
import { TranscriptPages, type PageQuery } from './transcriptPages'

const CWD = mkdtempSync(path.join(tmpdir(), 'brumby-transcript-parity-'))
process.env.SHELL = '/bin/sh'
process.chdir(CWD)
execFileSync('git', ['init', '-q'])
writeFileSync('README.md', 'fixture\n')
execFileSync('git', ['add', '.'])
execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.test', 'commit', '-qm', 'fixture'])

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }

const realWorker = process.env.TUI_PARITY_WORKER === '1'
// Benchmark control: retain foreground paging but use the previous full
// display delivery for every ordinary background Scrollback pane.
const fullDisplay = realWorker && process.env.TUI_PARITY_FULL_DISPLAY === '1'
const grid = !realWorker && process.env.TUI_PARITY_GRID === '1'
const paneCount = grid ? 4 : realWorker ? Number(process.env.TUI_MEMORY_SESSIONS ?? 2) : 2
if (!Number.isInteger(paneCount) || paneCount < 2 || paneCount > 10) throw new Error('Expected 2 to 10 panes')
const delivered = new Map<string, TuiTranscriptCard[]>()
const testPages = new TranscriptPages()
const windows: { requested: number; count: number; total: number; start: number }[] = []
if (realWorker) {
  const { tuiWorkerUrl } = await import('./workerUrl')
  mock.module('./workerUrl', () => ({
    tuiWorkerUrl: (name: string) =>
      name === 'tui/opentui/threadingWorker' ? new URL('./pinnedTranscriptWorker.ts', import.meta.url).href : tuiWorkerUrl(name),
  }))
}
const paging = process.env.TUI_PARITY_LIGHTWEIGHT === '1'
const displayEnabled = process.env.BRUMBY_TUI_PAGED_TRANSCRIPTS !== '0'
const pageReads: string[] = []
const fullReads: string[] = []
const NAMES = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']
while (NAMES.length < paneCount) NAMES.push('session-' + NAMES.length)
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
const cardsFor = (session: Session) =>
  Array.from({ length: paging ? 160 : 320 }, (_, index) => ({
    ...card(session),
    key: `${session.sessionId}-card-${index}`,
    ...(grid ? { expandedLines: [{ text: `${marker(session)} ${index} row 0`, tone: 'default' as const }] } : {}),
    role: index === 0 ? ('user' as const) : ('assistant' as const),
    lines: Array.from({ length: 4 }, (_, row) => ({ text: `${marker(session)} ${index} row ${row}`, tone: 'default' as const })),
  }))
const detailFor = (session: Session) => ({
  info: { sessionId: session.sessionId, provider: 'claude' as const, cwd: CWD },
  rawMessages: [],
  threadedMessages: [],
  transcriptCards: cardsFor(session),
  transcriptCardsDensity: 'balanced' as const,
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
})
let detailReads = 0
const detailClient = await import('./sessionDetailWorkerClient')
const workerDetail = detailClient.readTuiSessionDetailAsync
const readDetail = async (...args: Parameters<typeof workerDetail>) => {
  const [session] = args
  detailReads++
  fullReads.push(session.sessionId)
  if (realWorker) {
    const result = await workerDetail(...args)
    delivered.set(session.sessionId, result.transcriptCards ?? [])
    return result
  }
  return detailFor(session)
}
readDetail.readRange = async (query: PageQuery, signal?: AbortSignal) => {
  const { session, count } = query
  pageReads.push(session.sessionId + ':' + count)
  if (realWorker) {
    const request = fullDisplay && query.scrollback ? { ...query, count: 'all' as const, scrollback: undefined, offset: undefined } : query
    const result = await workerDetail.readRange(request, signal).catch((error) => {
      console.error('Worker range failed', error)
      throw error
    })
    delivered.set(session.sessionId, result.cards)
    if (result.directoryId) windows.push({ requested: Number(count), count: result.cards.length, start: result.start, total: result.total })
    return result
  }
  const { rows, ...summary } = await testPages.read(session.sessionId, query, async () => cardsFor(session).map((card) => ({ card })), signal)
  if (summary.directoryId) windows.push({ requested: Number(count), count: rows.length, start: summary.start, total: summary.total })
  return { ...summary, cards: rows.map((row) => row.card) }
}
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => SESSIONS.map((session) => ({ ...session })),
  readTuiSessionDetailAsync: readDetail,
}))
const threadingClient = await import('./threadingWorkerClient')
if (!realWorker)
  mock.module('./threadingWorkerClient', () => ({
    ...threadingClient,
    getTranscriptCardsSync: (session: Session) => cardsFor(session),
    formatTranscriptCardsAsync: async (session: Session) => cardsFor(session),
  }))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiTranscriptView: async () => (paging ? 'conversation' : 'scrollback'),
  readTuiLightweightWindows: async () => paging,
  readTuiStickyHeaders: async () => true,
  readTuiSessions: async () => SESSIONS.map((session) => ({ ...session })),
  readTuiSessionDetail: async (session: Session) => detailFor(session),
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
}))

const store = await import('./spacesStore')
let controller: InstanceType<typeof store.SpacesController> | null = null
mock.module('./spacesStore', () => ({
  ...store,
  SpacesController: class extends store.SpacesController {
    constructor() {
      super()
      controller = this
    }
  },
}))
const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, {
  width: paneCount > 2 ? 480 : 220,
  height: paneCount > 2 && !grid ? 96 : 46,
  kittyKeyboard: process.env.AV_WINDOW_CONTROLS_LEGACY !== '1',
})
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
  const deadline = Date.now() + (realWorker ? 30_000 : 10_000)
  while (Date.now() < deadline) {
    if (test()) return
    await settle(80)
  }
  fail(`Timed out: ${label}`)
}
type Frame = { x: number; y: number; width: number; height: number }
const frame = (id: string): Frame | null => {
  const box = setup.renderer.root.findDescendantById(id) as unknown as Frame | null
  return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
}
// Visible panes only: a zoom hides the others but keeps them mounted.
const panes = () =>
  Array.from({ length: 31 }, (_, index) => index)
    .map((index) => {
      const box = setup.renderer.root.findDescendantById(`split-pane:${index}`) as unknown as (Frame & { visible?: boolean }) | null
      return box && box.visible !== false ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
    })
    .filter((box): box is Frame => box !== null)
const chordKey = async (key: string) => {
  await act(async () => {
    setup.mockInput.pressKey('b', { ctrl: true })
  })
  await settle(60)
  await act(async () => {
    setup.mockInput.pressKey(key)
  })
  await settle(200)
}
const paneHas = (index: number, text: string) => {
  // Index 64 is the floating window, whichever kind it holds.
  const pane = frame(index === 64 ? 'floating-window' : `split-pane:${index}`)
  if (!pane) return false
  return setup
    .captureCharFrame()
    .split('\n')
    .slice(pane.y, pane.y + pane.height)
    .some((line) => line.slice(pane.x, pane.x + pane.width).includes(text))
}
const press = async (value: string) => {
  await act(async () => {
    setup.mockInput.pressKey(value)
  })
  await settle(250)
}
const sessionKey = (session: Session) => `${session.provider}:${session.sessionId}`
const escape = async () => {
  await act(async () => {
    setup.mockInput.pressEscape()
  })
  await settle(200)
}
const search = async (name: string) => {
  await press('/')
  check(setup.captureCharFrame().includes('SEARCH  '), `${name} did not expose the full transcript search`)
  await act(async () => {
    for (let i = 0; i < 4; i++) setup.mockInput.pressBackspace()
  })
  await settle(80)
  await act(async () => {
    await setup.mockInput.typeText('BODY')
  })
  await settle(200)
  check(setup.captureCharFrame().includes(paging ? '160 matches' : '320 matches'), `${name} search did not include its complete transcript`)
  await escape()
}
const contains = (outer: Frame, inner: Frame) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
try {
  await settle(2500)
  const runtime = controller!.runtime(controller!.activeWorkspace()!)
  const keys = SESSIONS.slice(0, paneCount).map(sessionKey)
  const tile = (start: number, count: number): WindowSplitNode => {
    if (count === 1) return { slot: start }
    const left = Math.floor(count / 2)
    return { axis: count > 5 ? 'y' : 'x', ratio: left / count, first: tile(start, left), second: tile(start + left, count - left) }
  }
  if (realWorker) {
    await waitFor('foreground worker detail', () => delivered.has(SESSIONS[0]!.sessionId))
    console.log(JSON.stringify({ stage: 'foreground', sourcePageMetrics, rss: process.memoryUsage.rss() }))
  }
  await act(async () => {
    runtime.set('openTabSessions', SESSIONS.slice(0, paneCount))
    runtime.set('splitPinnedKeys', keys)
    runtime.set('splitPaneCount', paneCount)
    runtime.set('windowOrder', keys)
    runtime.set('windowSplitTree', { primary: false, keys, root: tile(0, paneCount) })
  })
  await settle(600)
  const background = SESSIONS[1]!
  if (realWorker) {
    await waitFor('worker display cards', () => delivered.size === paneCount && panes().length === paneCount && paneHas(1, 'turn'))
    await settle(1500)
    check(setup.renderer.listenerCount('frame') <= 10, 'per-pane frame listeners accumulated')
    check(setup.renderer.root.listenerCount('layout-changed') <= 10, 'per-pane layout listeners accumulated')
    if (displayEnabled) {
      if (!paging && !fullDisplay)
        check(
          windows.length >= paneCount - 1 && windows.every((page) => page.requested <= 120 && page.start === Math.max(0, page.total - page.requested)),
          'unbounded Scrollback delivery',
        )
      if (fullDisplay) check(windows.length === 0, 'benchmark control unexpectedly paged')
      check(
        fullReads.every((id) => id === SESSIONS[0]!.sessionId),
        'worker display also fetched full history',
      )
      check(new Set(pageReads).size === paneCount - 1, 'missing background display read')
    } else check(!pageReads.length, 'opt-out still requested display reads')
    console.log(JSON.stringify({ stage: 'rendered', paneCount, displayEnabled, paging, fullDisplay, windows, rss: process.memoryUsage.rss() }))
    await settle(3000)
    console.log(JSON.stringify({ stage: 'idle', threadDocumentMetrics, rawDocumentMetrics, sourcePageMetrics, ...process.memoryUsage() }))
    const soakMs = Number(process.env.TUI_MEMORY_SOAK_MS ?? 0)
    if (!Number.isSafeInteger(soakMs) || soakMs < 0) throw new Error('Invalid TUI_MEMORY_SOAK_MS')
    if (soakMs) {
      const interval = Number(process.env.TUI_MEMORY_SAMPLE_MS ?? 60000)
      if (!Number.isSafeInteger(interval) || interval < 1000) throw new Error('Invalid TUI_MEMORY_SAMPLE_MS')
      const soak = new TranscriptSoak(Number(process.env.TUI_MEMORY_MAX_GROWTH_MIB ?? 64))
      const started = performance.now()
      // Keep the long idle wait outside act so React can commit normal timer
      // updates instead of queueing a minute of work in the test harness.
      do {
        const remaining = Math.ceil(soakMs - (performance.now() - started))
        await new Promise((resolve) => setTimeout(resolve, Math.min(interval, remaining)))
        await settle(0)
        check(panes().length === paneCount && paneHas(1, 'turn'), 'lost a pane while idle')
        check(setup.renderer.listenerCount('frame') <= 10, 'frame listeners grew while idle')
        check(setup.renderer.root.listenerCount('layout-changed') <= 10, 'layout listeners grew while idle')
        const usage = process.memoryUsage()
        soak.record(usage.rss)
        console.log(
          JSON.stringify({
            stage: 'soak',
            elapsedMs: Math.round(performance.now() - started),
            sourcePageMetrics,
            sourceBytes: sourcePagePool.usage(),
            rendererCacheBytes: mainTranscriptBudget.bytes,
            fullReads: fullReads.length,
            pageReads: pageReads.length,
            ...usage,
          }),
        )
      } while (performance.now() - started < soakMs)
      const result = soak.result()
      console.log(JSON.stringify({ stage: 'soak-result', ...result }))
      if (result.status === 'regressed') throw new Error('Sustained transcript RSS growth exceeded budget')
      if (result.status === 'insufficient' && soakMs >= interval * 10) throw new Error('Too few idle samples')
      if (displayEnabled)
        check(
          fullReads.every((id) => id === SESSIONS[0]!.sessionId),
          'background pane fetched full history during soak',
        )
    }
    if (displayEnabled && !process.env.TUI_MEMORY_MESSAGES) {
      check(threadDocumentMetrics.compatibilityViews === 0, 'idle foreground requested a full thread')
      check(rawDocumentMetrics.compatibilityViews === 0, 'idle foreground requested a full raw array')
      for (const field of ['content', 'blocks', 'body'] as const) {
        check(sourcePageMetrics.installed[field] > 0, 'foreground did not page ' + field)
        check(sourcePageMetrics.decoded[field] === 0, 'idle foreground opened cold ' + field)
      }
    }
    console.log('Worker split render passed')
    setup.renderer.destroy()
    process.exit(0)
  }
  await waitFor('background transcript', () => paneHas(1, marker(background)))
  if (displayEnabled) {
    if (grid && !paging) {
      check(
        windows.some((page) => page.total === 320 && page.requested <= 48 && page.start === 320 - page.requested),
        'grid loaded more than a tile tail',
      )
      await waitFor('last grid message', () => paneHas(1, marker(background) + ' 319 row'))
    } else {
      check(pageReads.includes(background.sessionId + (paging ? ':80' : ':120')), 'background pane did not use its display projection')
      if (!paging)
        check(
          windows.some((page) => page.total === 320 && page.count === 120 && page.start === 200),
          'wrong Scrollback window',
        )
    }
    check(!fullReads.includes(background.sessionId), 'background pane also fetched full history')
  } else {
    check(!pageReads.length && fullReads.includes(background.sessionId), 'opt-out did not restore the full reader')
  }
  if (paging) {
    await chordKey('2')
    await waitFor('promotion to full history', () => fullReads.includes(background.sessionId))
    await search('Promoted background pane')
    console.log('Lightweight split smoke passed (delivery mode, focus, full-history search)')
    setup.renderer.destroy()
    process.exit(0)
  }
  if (displayEnabled) {
    // A wheel can park an unfocused split. Cross the original 120-card
    // boundary and verify a real older body without focus or a source read.
    const scroll = setup.renderer.root.findDescendantById('split-scroll:1') as unknown as {
      scrollTop: number
      scrollHeight: number
      viewport: { height: number }
    }
    await settle(450)
    if (grid) await waitFor('short rows to fill the tile and allow scrolling', () => scroll.scrollHeight > scroll.viewport.height)
    if (grid)
      check(
        windows.every((page) => page.requested <= 48),
        'idle grid requested parked history',
      )
    for (let step = 0; step < (grid ? 180 : 65) && !windows.some((page) => page.start === 0); step++) {
      await act(async () => {
        scroll.scrollTop = 0
      })
      await settle(100)
    }
    await waitFor('older Scrollback range', () => windows.some((page) => page.start === 0))
    for (let step = 0; step < (grid ? 120 : 45) && !paneHas(1, marker(background) + ' 0 row 0'); step++) {
      await act(async () => {
        scroll.scrollTop = 0
      })
      await settle(100)
    }
    check(paneHas(1, marker(background) + ' 0 row 0'), 'oldest Scrollback message was not hydrated')
    check(!fullReads.includes(background.sessionId), 'scrolling an unfocused pane fetched the full source')
  }
  if (grid) {
    console.log('Grid tail and unfocused Scrollback navigation passed')
    setup.renderer.destroy()
    process.exit(0)
  }
  for (const number of ['1', '2']) {
    await chordKey(number)
    await waitFor(`window ${number} transcript ready`, () => paneHas(Number(number) - 1, marker(SESSIONS[Number(number) - 1]!)))
    await search(`Tiled window ${number}`)
  }
  const readsBeforeFocus = detailReads
  for (const number of ['1', '2', '1', '2']) await chordKey(number)
  check(detailReads === readsBeforeFocus, `focusing unchanged loaded windows triggered ${detailReads - readsBeforeFocus} redundant session reads`)
  await chordKey('f')
  await waitFor('second transcript floating', () => !!frame('floating-window') && paneHas(64, marker(SESSIONS[1]!)))
  await search('Floating window')
  check(
    contains(frame('floating-window')!, frame('transcript-scroll')!),
    `floating transcript viewport escaped its frame: ${JSON.stringify([frame('floating-window'), frame('transcript-scroll')])}`,
  )
  await press('g')
  check(
    runtime.values.get('transcriptCursorKey') === `${SESSIONS[1]!.sessionId}-card-0`,
    `floating window did not use full transcript navigation: ${JSON.stringify({ cursor: runtime.values.get('transcriptCursorKey'), selected: runtime.values.get('selectedSessionKey'), focus: runtime.values.get('splitFocusIndex') })}`,
  )
  await press('G')
  check(runtime.values.get('transcriptCursorKey') === `${SESSIONS[1]!.sessionId}-card-319`, 'floating window could not jump to the newest message')
  // Native title drag and resize still work when the full transcript owns the frame.
  const initial = frame('floating-window')!
  await act(async () => {
    await setup.mockMouse.pressDown(initial.x + 4, initial.y)
  })
  await settle(50)
  await act(async () => {
    await setup.mockMouse.emitMouseEvent('drag', initial.x + 7, initial.y + 2)
  })
  await settle(100)
  const duringMove = frame('floating-window')!
  check(duringMove && (duringMove.x !== initial.x || duringMove.y !== initial.y), 'shared transcript title no longer moves its floating window')
  await escape()
  await act(async () => {
    await setup.mockMouse.release(initial.x + 7, initial.y + 2)
  })
  await settle(250)
  const moved = frame('floating-window')!
  check(moved && moved.x === initial.x && moved.y === initial.y, 'cancelled title drag did not restore the floating frame')
  const { dismissAllToasts } = await import('./toastStore')
  await act(async () => {
    dismissAllToasts()
  })
  await settle(100)
  await act(async () => {
    await setup.renderOnce()
  })
  const handle = frame('floating-resize')!
  await act(async () => {
    await setup.mockMouse.pressDown(handle.x, handle.y)
  })
  await settle(50)
  await act(async () => {
    await setup.mockMouse.emitMouseEvent('drag', handle.x - 5, handle.y - 2)
  })
  await settle(100)
  await act(async () => {
    await setup.mockMouse.release(handle.x - 5, handle.y - 2)
  })
  await settle(250)
  check(frame('floating-window')!.width < moved.width, 'shared floating transcript could not resize')
  check(contains(frame('floating-window')!, frame('transcript-scroll')!), 'resized transcript viewport escaped its frame')
  await chordKey('1')
  await search('Tiled window beside floating window')
  // Full screen from a tiled window: no window is laid out then, and the keys
  // must still reach the one full screen draws. From the newest message, k
  // scrolls it back and g goes to the top.
  const fullscreenScroll = () => setup.renderer.root.findDescendantById('transcript-scroll') as unknown as { scrollTop: number; scrollHeight: number }
  await press('Z')
  check((runtime.values.get('windowPresentation') as { mode?: string } | null)?.mode === 'fullscreen', 'a tiled transcript could not enter full screen')
  await press('G')
  await settle(300)
  // Sliding the mounted window adds rows above the viewport. Measure
  // distance from the tail, rather than the local scrollTop alone.
  const tailDistance = () => fullscreenScroll().scrollHeight - fullscreenScroll().scrollTop
  const atBottom = tailDistance()
  for (let step = 0; step < 6; step++) await press('k')
  await settle(300)
  check(tailDistance() > atBottom, `full screen did not take k: tail distance ${tailDistance()} from ${atBottom}`)
  await press('g')
  await settle(300)
  check(fullscreenScroll().scrollTop === 0, `full screen did not take g: scrollTop ${fullscreenScroll().scrollTop}`)
  await press('Z')
  check(runtime.values.get('windowPresentation') == null, 'a tiled transcript could not leave full screen')
  await settle(300)
  check(runtime.values.get('splitFocusIndex') === 0, `leaving full screen did not hand the keys back to the window: ${runtime.values.get('splitFocusIndex')}`)
  await chordKey('2')
  await search('Refocused floating window')
  await press('Z')
  check((runtime.values.get('windowPresentation') as { mode?: string } | null)?.mode === 'fullscreen', 'floating transcript could not enter full screen')
  check(frame('floating-window')?.width === frame('window-area')?.width, 'full screen did not enlarge the existing floating transcript')
  check(runtime.values.get('selectedSessionKey') === keys[1], 'full screen switched to a different transcript')
  check(!!frame('transcript-scroll'), 'full screen lost the floating transcript')
  await press('Z')
  await waitFor(
    'floating transcript restored from full screen',
    () => !!frame('floating-window') && paneHas(64, marker(SESSIONS[1]!)) && !!frame('reader-window-close'),
  )
  check(runtime.values.get('selectedSessionKey') === keys[1], 'leaving full screen changed transcript identity')
  const close = frame('reader-window-close')!
  await act(async () => {
    await setup.mockMouse.click(close.x + 1, close.y)
  })
  await settle(300)
  await waitFor('floating title close preserves the other transcript', () => !frame('floating-window') && paneHas(0, marker(SESSIONS[0]!)))
  // A workspace containing only a floating transcript has the same controls.
  await chordKey('1')
  await chordKey('f')
  await waitFor('sole transcript floating', () => !!frame('floating-window') && paneHas(64, marker(SESSIONS[0]!)))
  await search('Sole floating transcript')
  await chordKey('o')
  check(runtime.values.get('splitFocusIndex') === 64, 'focus cycle skipped the sole floating transcript')
  await press('Z')
  check(
    (runtime.values.get('windowPresentation') as { mode?: string } | null)?.mode === 'fullscreen' && runtime.values.get('selectedSessionKey') === keys[0],
    'sole floating transcript lost identity in full screen',
  )
  await press('Z')
  await waitFor('sole floating transcript restored', () => !!frame('floating-window') && !!frame('reader-window-close'))
  const dock = frame('floating-dock')!
  await act(async () => {
    await setup.mockMouse.click(dock.x + 1, dock.y)
  })
  await settle(300)
  await waitFor('shared transcript docked', () => !frame('floating-window') && paneHas(0, marker(SESSIONS[0]!)))
  await chordKey('1')
  await chordKey('f')
  await waitFor('sole transcript refloated', () => !!frame('floating-window') && !!frame('reader-window-close'))
  const finalClose = frame('reader-window-close')!
  await act(async () => {
    await setup.mockMouse.click(finalClose.x + 1, finalClose.y)
  })
  await settle(300)
  await waitFor(
    'sole floating transcript title close',
    () => !frame('floating-window') && panes().length === 0 && setup.captureCharFrame().includes('No panes open'),
  )
  // An open tool tab must not downgrade a neighbouring transcript's controls.
  await act(async () => {
    runtime.set('openTabSessions', SESSIONS.slice(0, 2))
    runtime.set('selectedSessionKey', keys[0])
    runtime.set('workspaceHasSession', true)
    runtime.set('splitPinnedKeys', keys)
    runtime.set('splitPaneCount', 2)
    runtime.set('windowOrder', keys)
    runtime.set('windowSplitTree', { primary: false, keys, root: { axis: 'x', ratio: 0.5, first: { slot: 0 }, second: { slot: 1 } } })
    runtime.set('popoverTabs', ['browser'])
    runtime.set('activePopoverTab', 'browser')
  })
  await settle(600)
  // The tool tab takes over the selected transcript's window (window 1); the
  // other transcript is window 2 beside it.
  await chordKey('2')
  await waitFor('transcript alongside tool tab', () => !!frame('popover-tab-frame') && paneHas(1, marker(SESSIONS[1]!)))
  check(!paneHas(0, marker(SESSIONS[0]!)), 'the tool tab did not take over its window')
  check(
    setup
      .captureCharFrame()
      .split('\n')
      [frame('split-pane:1')!.y]?.slice(frame('split-pane:1')!.x, frame('split-pane:1')!.x + frame('split-pane:1')!.width)
      .includes('2 ·'),
    'focused transcript title does not match its focus shortcut number beside a tool tab',
  )
  await search('Second transcript beside a tool tab')
  check(!!frame('popover-tab-frame'), 'transcript focus closed the tool tab')
  await chordKey('f')
  await waitFor('floating transcript alongside tool tab', () => !!frame('floating-window') && paneHas(64, marker(SESSIONS[1]!)))
  await search('Floating transcript beside a tool tab')
  check(!!frame('popover-tab-frame'), 'floating transcript took the tool tab frame')
  check(contains(frame('floating-window')!, frame('transcript-scroll')!), 'tool tab changed floating viewport bounds')
  await chordKey('1')
  check(runtime.values.get('splitFocusIndex') === null, 'tool tab did not receive focus')
  // The window behind the tab is not a stop of its own.
  await chordKey('o')
  check(runtime.values.get('splitFocusIndex') === 64, 'focus cycle skipped the floating transcript')
  await chordKey('o')
  check(runtime.values.get('splitFocusIndex') === null, 'focus cycle did not return to the tool tab')
  await chordKey('2')
  await act(async () => {
    setup.mockInput.pressTab()
  })
  await settle(200)
  check(runtime.values.get('focusedPane') === 'sessions', 'Tab from a floating transcript did not reach the rail')
  await act(async () => {
    setup.mockInput.pressTab()
  })
  await settle(200)
  check(runtime.values.get('splitFocusIndex') === 64 && runtime.values.get('focusedPane') === 'messages', 'rail Tab did not return to the floating transcript')
  // Older layouts can still use the preset geometry instead of a split tree.
  await act(async () => {
    runtime.set('floatingWindow', null)
    runtime.set('splitPinnedKeys', keys)
    runtime.set('splitPaneCount', 2)
    runtime.set('windowOrder', keys)
    runtime.set('windowSplitTree', null)
  })
  await settle(500)
  await chordKey('2')
  await waitFor('legacy layout transcript beside tool tab', () => !!frame('popover-tab-frame') && paneHas(1, marker(SESSIONS[1]!)))
  await search('Second transcript in a legacy layout with a tool tab')
  check(
    contains(frame('split-pane:1')!, frame('transcript-scroll')!),
    `legacy transcript viewport escaped its frame: ${JSON.stringify({ frame: frame('split-pane:1'), scroll: frame('transcript-scroll') })}`,
  )
  await chordKey('1')
  await chordKey('m')
  check(!setup.captureCharFrame().includes(marker(SESSIONS[1]!)), 'zooming the tool tab painted a transcript over it')
  check(frame('popover-tab-frame')!.width === frame('window-area')!.width, 'zoomed tool tab did not fill the workspace')
  await chordKey('m')
  await chordKey('2')
  await waitFor('transcript restored after tool tab zoom', () => paneHas(1, marker(SESSIONS[1]!)))
  // With one transcript, the tool tab takes its window, and is window 1.
  await act(async () => {
    runtime.set('openTabSessions', SESSIONS.slice(0, 1))
    runtime.set('splitPinnedKeys', keys.slice(0, 1))
    runtime.set('splitPaneCount', 1)
    runtime.set('windowOrder', keys.slice(0, 1))
    runtime.set('windowSplitTree', null)
  })
  await settle(500)
  await waitFor('the tool tab in the only window', () => !!frame('popover-tab-frame') && frame('popover-tab-frame')!.width === frame('window-area')!.width)
  check(!setup.captureCharFrame().includes(marker(SESSIONS[0]!)), 'the transcript behind the tool tab is painted')
  await chordKey('1')
  check(runtime.values.get('splitFocusIndex') === null, 'window 1 is not the tool tab')
  console.log(
    'Transcript window parity smoke passed (search, navigation, geometry, gestures, full screen, close, tool tabs, focus cycle, legacy layouts, zoom)',
  )
} finally {
  setup.renderer.destroy()
}
process.exit(0)

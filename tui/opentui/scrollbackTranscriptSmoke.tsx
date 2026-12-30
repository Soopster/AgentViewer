/** @jsxImportSource @opentui/react */
// SCROLLBACK view: STREAM's rows read as a terminal scrollback. No card is ever
// highlighted, j/k move the text by rows rather than a cursor by cards, and
// scrolling back to the bottom follows the tail again.
//
// None of that is visible to a type-checker, and most of it is not visible in
// a single frame either — a cursor-less view and a view whose cursor happens to
// be off screen paint the same thing — so this drives the real root and reads
// the scroll position back.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { TuiTranscriptCard } from '../format'
import type { TuiDensity } from '../theme'
import { applyPluginSettings, readPluginSettings, withPluginEnabled } from '../../lib/plugins/enablement'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-scrollback-smoke-')))

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as {
  mock: { module(specifier: string, factory: () => unknown): void }
}

const view =
  process.env.SCROLLBACK_VIEW === 'antigravity'
    ? 'antigravity'
    : process.env.SCROLLBACK_VIEW === 'claude-code'
      ? 'claude-code'
      : process.env.SCROLLBACK_VIEW === 'codex'
        ? 'codex'
        : 'scrollback'
const viewLabel = view === 'claude-code' ? 'CLAUDE' : view.toUpperCase()

const SESSION = {
  sessionId: 'scrollback-smoke-session',
  provider: 'claude' as const,
  cwd: process.cwd(),
  summary: 'Scrollback transcript smoke',
  firstPrompt: 'Scrollback transcript smoke',
  lastModified: 1_700_000_000_000,
}
const card = (key: string, role: 'user' | 'assistant', lines: string[]): TuiTranscriptCard => ({
  key,
  role,
  provider: 'claude',
  label: role === 'user' ? 'You' : 'Assistant',
  category: 'conversation',
  autoFold: false,
  compactSummary: lines[0] ?? '',
  lines: lines.map((text) => ({ text, tone: 'default' as const })),
  expandedLines: lines.map((text) => ({ text, tone: 'default' as const })),
  searchText: lines.join('\n'),
  searchHaystackLower: lines.join('\n').toLowerCase(),
})

// Replies of seven rows: a card cursor can only move in steps of a whole
// reply, and a reply cut off by the viewport's top edge is what a stray
// scroll-into-view would visibly pull back down.
const REPLY_ROWS = 7
const REPLIES = Array.from({ length: 20 }, (_, reply) =>
  card(
    `scrollback-reply-${reply}`,
    'assistant',
    Array.from({ length: REPLY_ROWS }, (_, row) => `reply ${String(reply).padStart(2, '0')} row ${row}`),
  ),
)
if (view === 'scrollback') {
  const lines = ['Memory report', '', '### Latest measurements', '', '| View | Optimized |', '|---|---:|', '| Scrollback | **738 MiB** |']
  REPLIES[18] = { ...card('memory-report', 'assistant', lines), markdownContent: lines.join('\n') }
}
const USER = { ...card('scrollback-user', 'user', ['Explain the pool.']), timestampMs: SESSION.lastModified }
const lastReply = ['That is the whole pool.']
// Keep the clicked command high enough to show its expanded lines without
// moving the click anchor, even with Claude's extra completion row.
if (view !== 'scrollback') lastReply.push('A few final notes.', 'Workers are shared.', 'Idle workers return to the pool.', 'Done.')
const LAST = { ...card('scrollback-last', 'assistant', lastReply), timestampMs: SESSION.lastModified + 18_000 }
// A tool row folds to its first line of output; only an expanded card shows
// the second.
const PREVIEW_LINES = view === 'codex' ? ['preview row two', 'preview row three'] : []
const TOOL: TuiTranscriptCard = {
  ...card('scrollback-tool', 'assistant', ['tool Bash: pwd']),
  label: 'Bash',
  category: 'technical',
  autoFold: true,
  lines: [{ text: 'tool Bash: pwd', tone: 'tool' }],
  expandedLines: [
    { text: 'tool Bash: pwd', tone: 'tool' },
    { text: '/srv/pool-checkout', tone: 'result_ok' },
    ...PREVIEW_LINES.map((text) => ({ text, tone: 'muted' as const })),
    { text: 'second-output-row', tone: 'result_ok' },
  ],
}

const FAILED: TuiTranscriptCard = {
  ...TOOL,
  key: 'failed-command',
  lines: [
    { text: 'tool Bash: false', tone: 'tool' },
    { text: 'exit code 1', tone: 'result_error' },
  ],
  expandedLines: [
    { text: 'tool Bash: false', tone: 'tool' },
    { text: 'exit code 1', tone: 'result_error' },
  ],
}

const REASONING: TuiTranscriptCard = {
  ...card('scrollback-reasoning', 'assistant', ['Reasoning fixture']),
  category: 'technical',
  thinkingTranscript: true,
  autoFold: true,
  lines: [{ text: 'Thought for 2s', tone: 'thinking' }],
  expandedLines: [
    { text: 'Thought for 2s', tone: 'thinking' },
    { text: 'Reasoning fixture', tone: 'thinking' },
  ],
}

const EDIT: TuiTranscriptCard = {
  ...card('scrollback-edit', 'assistant', ['tool Edit: pool.ts']),
  category: 'diff',
  autoFold: true,
  editDiff: [
    'diff --git a/pool.ts b/pool.ts',
    '--- a/pool.ts',
    '+++ b/pool.ts',
    '@@ -62,6 +62,10 @@',
    ' before1',
    ' before2',
    ' before3',
    '-old',
    '+one',
    '+two',
    '+three',
    '+four',
    '+five',
    ' after1',
    ' after2',
    '',
  ].join('\n'),
}

const DETAIL = {
  info: null,
  rawMessages: [],
  threadedMessages: [],
  transcriptCards: [
    USER,
    ...(view === 'claude-code' ? [EDIT] : []),
    ...REPLIES,
    ...(view === 'codex' || view === 'antigravity' ? [REASONING] : []),
    TOOL,
    ...(view === 'claude-code' ? [FAILED] : []),
    LAST,
  ],
  transcriptCardsDensity: view !== 'scrollback' ? ('dense' as const) : ('balanced' as const),
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
}

const detailClient = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => [SESSION],
  readTuiSessionDetailAsync: async (_session: typeof SESSION, density: TuiDensity) => ({ ...DETAIL, transcriptCardsDensity: density }),
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({
  ...metadataClient,
  readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }),
}))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiTranscriptView: async () => view,
  readTuiLightweightWindows: async () => false,
  writeTuiLightweightWindows: async () => {},
  readTuiStickyHeaders: async () => true,
  writeTuiTranscriptView: async () => {},
  readTuiSessions: async () => [SESSION],
  readTuiSessionDetail: async () => DETAIL,
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
}))

// A four-row dock saved in another view must still leave room for the prompt.
if (view === 'claude-code') {
  const workspace = await import('./workspaceContext')
  const useState = workspace.useWorkspaceState
  mock.module('./workspaceContext', () => ({
    ...workspace,
    useWorkspaceState: (key: string, initial: unknown, persist?: boolean) => useState(key, key === 'composerHeightPreference' ? 4 : initial, persist),
  }))
}
const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 120, height: 40, kittyKeyboard: true })
const settle = async (ms = 200) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

type Scroll = { scrollTop: number; scrollHeight: number; viewport: { height: number } }
const scroll = () => {
  const sb = setup.renderer.root.findDescendantById('transcript-scroll') as unknown as Scroll | null
  if (!sb) throw new Error(`no transcript scrollbox:\n${setup.captureCharFrame()}`)
  return sb
}
const limit = () => Math.max(scroll().scrollHeight - scroll().viewport.height, 0)
// The pane title says READING for as long as the tail is not being followed;
// being scrolled to the bottom is not the same thing.
// A window that follows the tail stays pinned to the bottom of its scrollbox;
// its tab chip no longer carries a `paused` state, so the position is the evidence.
const followsTail = () => scroll().scrollTop >= limit() - 1
const rowWith = (needle: string) =>
  setup
    .captureCharFrame()
    .split('\n')
    .find((row) => row.includes(needle))

const fail = (message: string): never => {
  throw new Error(`${message}\n${setup.captureCharFrame()}`)
}
// Each press is its own tap: velocity scroll (off by default) would otherwise
// be free to turn a held key into more than a row.
const press = async (key: string, times = 1) => {
  for (let i = 0; i < times; i += 1) {
    act(() => {
      setup.mockInput.pressKey(key)
    })
    await settle()
  }
}

try {
  await settle(2500)
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(600)

  if (process.env.DUMP_FRAME) console.log(setup.captureCharFrame())
  if (!rowWith('That is the whole pool.')) fail('SCROLLBACK did not open on the tail of the transcript')
  if (limit() < 60) fail('The fixture no longer overflows the viewport; scrolling would prove nothing')
  if (scroll().scrollTop !== limit()) fail('SCROLLBACK did not start at the bottom')
  if (view !== 'scrollback') {
    const root = setup.renderer.root
    if (!rowWith('SESSIONS') || !root.findDescendantById('session-tab-strip')) fail(`${viewLabel} lost navigation`)
    if (!root.findDescendantById('omni-bar') || rowWith('▌ PROMPT')) fail(`${viewLabel} must retain the Omni Bar without a sticky prompt`)
    if (view === 'antigravity' && !rowWith('? for shortcuts')?.includes('auto · auto ·')) fail('Missing left shortcuts and right settings')
    const dock = root.findDescendantById('composer-dock')
    if (!dock || dock.x < 1 || !rowWith(view === 'antigravity' ? 'auto · auto ·' : '▶▶ auto'))
      fail(`${viewLabel} must keep the prompt and permission status beside the rail`)
  } else {
    const rows = setup.captureCharFrame().split('\n')
    // The window's top border is its title row.
    const titleRow = (setup.renderer.root.findDescendantById('transcript-reader') as unknown as { y: number }).y
    const headerRow = rows.findIndex((row) => row.includes('▌ PROMPT  Explain the pool.'))
    if (headerRow !== titleRow + 1) fail('The sticky header leaves a spare row below the pane title')
    const borderTitle = rows[titleRow] ?? ''
    // The title is a tab chip on the border; its padding must not swallow the rule after it.
    if (!/╰─{3,}/.test(borderTitle)) fail('Trailing title padding hides the top border')
    // The shell bar adds a row above the workspace, never over its sticky prompt.
    const omni = setup.renderer.root.findDescendantById('omni-bar')
    if (!omni || omni.y !== 0 || omni.height !== 1) fail('Omni bar did not reserve exactly the top row')
    const enabledViewport = scroll().viewport.height
    const { omniLayoutStore } = await import('../../plugins/omni-bar/tui/storage')
    await act(async () => {
      omniLayoutStore.setAppearance({ border: true })
    })
    await settle()
    if (setup.renderer.root.findDescendantById('omni-bar')?.height !== 2 || !setup.captureCharFrame().split('\n')[1]?.includes('────'))
      fail('Omni bar did not paint its bottom border')
    if (scroll().viewport.height !== enabledViewport - 1) fail('Omni bar border did not reserve one extra row')
    await act(async () => {
      omniLayoutStore.setAppearance({ border: false })
    })
    await settle()
    if (scroll().viewport.height !== enabledViewport) fail('Hiding the Omni bar border did not give the row back')
    const enabledSettings = readPluginSettings()
    await act(async () => {
      applyPluginSettings(withPluginEnabled(enabledSettings, 'omni-bar', false))
    })
    await settle()
    if (setup.renderer.root.findDescendantById('omni-bar')) fail('Disabled omni bar remained mounted')
    if (scroll().viewport.height !== enabledViewport + 1)
      fail(`Disabling omni bar did not return its row to the transcript (${enabledViewport} → ${scroll().viewport.height})`)
    if (!rowWith('▌ PROMPT  Explain the pool.')) fail('Disabling omni bar lost the sticky prompt')
    if (!followsTail()) fail('Disabling omni bar lost follow-tail')
    await act(async () => {
      applyPluginSettings(enabledSettings)
    })
    await settle(300)
    if (scroll().viewport.height !== enabledViewport) fail('Re-enabling omni bar did not reserve exactly one row')
    if (!rowWith('▌ PROMPT  Explain the pool.') || !followsTail()) fail('Re-enabling omni bar lost prompt or follow-tail')
    // Mouse opens the real palette; the plugin command opens its keyboard action menu.
    const commands = setup.renderer.root.findDescendantById('omni-bar:commands')!
    await act(async () => {
      await setup.mockMouse.click(commands.x + 1, commands.y)
    })
    await settle()
    if (!setup.renderer.root.findDescendantById('command-palette')) fail('Omni commands did not open the palette')
    await act(async () => {
      await setup.mockInput.typeText('Omni bar actions')
    })
    await settle()
    await act(async () => {
      setup.mockInput.pressEnter()
    })
    await settle(400)
    if (!setup.renderer.root.findDescendantById('omni-bar-actions')) fail('Omni action command did not open its plugin surface')
    // Walk to the Attention row wherever the list puts it: plugins add actions to it.
    const actionsBox = setup.renderer.root.findDescendantById('omni-bar-actions') as unknown as { x: number; y: number; width: number; height: number }
    const actionRows = setup
      .captureCharFrame()
      .split('\n')
      .slice(actionsBox.y + 1, actionsBox.y + actionsBox.height - 1)
      .map((row) => row.slice(actionsBox.x, actionsBox.x + actionsBox.width))
    // Its label names the jump; with nobody waiting it opens the inbox.
    const attentionIndex = actionRows.findIndex((row) => /waited longest|Attention/i.test(row))
    if (attentionIndex < 0) fail('Omni bar actions do not list Attention')
    for (let step = 0; step < attentionIndex; step += 1) {
      await act(async () => {
        setup.mockInput.pressArrow('down')
      })
      await settle()
    }
    await act(async () => {
      setup.mockInput.pressEnter()
    })
    await settle()
    if (!rowWith('Attention')) fail('Keyboard action did not open attention inbox')
    await act(async () => {
      setup.mockInput.pressEscape()
    })
    await settle()
    await act(async () => {
      setup.mockInput.pressKey('Z', { shift: true })
    })
    await settle()
    if (setup.renderer.root.findDescendantById('omni-bar')) fail('Fullscreen kept the omni bar visible')
    await act(async () => {
      setup.mockInput.pressKey('Z', { shift: true })
    })
    await settle(600)
    if (!setup.renderer.root.findDescendantById('omni-bar')) fail('Leaving fullscreen did not restore the omni bar')
    if (process.env.STICKY_HEADER_SMOKE_ONLY) {
      console.log('Sticky header and omni bar smoke passed (prompt preserved, one row reclaimed, mouse/palette/keyboard actions, fullscreen restore)')
      setup.renderer.destroy()
      process.exit(0)
    }
  }

  // ── the pane is the transcript ───────────────────────────────────────────
  // The stream views draw no reader header, context row or idle ticker; the
  // rows budgeted for them belong to the text. At 40 rows that is the pane's
  // frame, the dock and the status bar away from the whole screen.
  // A Claude session defaults to `auto` mode, whose banner takes two more rows above the dock. The
  // seven rows of reader chrome this guards against would leave 22, so 27 still tells them apart.
  if (scroll().viewport.height < 27) {
    fail(`SCROLLBACK shows ${scroll().viewport.height} transcript rows of 40; chrome is holding the rest`)
  }
  {
    const { IDLE_TICKER_PHRASES } = await import('./App')
    const frame = setup.captureCharFrame()
    if (IDLE_TICKER_PHRASES.some((phrase) => frame.includes(phrase))) fail('SCROLLBACK painted the idle ticker')
    const title = frame.split('\n')[(setup.renderer.root.findDescendantById('transcript-reader') as unknown as { y: number }).y] ?? ''
    if (/\d+\/\d+/.test(title)) fail('SCROLLBACK titled the pane with a card position it has no cursor for')
  }

  // ── frames meet the edges and each other ─────────────────────────────────
  // No padding around the panes and no gutter between them: the sidebar's
  // frame starts in the top-left cell, the reader's left border sits right
  // against the sidebar's right border, and the reader ends on the last column.
  if (view === 'scrollback') {
    // Below the spaces bar, which spans the top row.
    const rows = setup.captureCharFrame().split('\n')
    const top = rows.findIndex((row) => row.includes('SESSIONS'))
    if (!rows[top]?.startsWith('┌')) fail('The sidebar frame does not start in the top-left cell')
    // The reader's tab chip rows sit above its frame; any body row below shows the shared border.
    const body = rows.slice(top + 2, top + 8).find((row) => row.includes('││')) ?? ''
    if (!body.includes('││')) fail('A gutter separates the sidebar and reader frames')
    if (!body.trimEnd().endsWith('│') || body.trimEnd().length !== body.length) fail('The reader frame stops short of the right edge')
  }
  // The permission mode is a setting in the dock's border, not a row of its
  // own between the transcript and the dock (a Claude session starts in auto).
  if (view === 'scrollback') {
    const rows = setup.captureCharFrame().split('\n')
    if (rows.some((row) => row.includes('shift+tab to cycle'))) fail('The permission mode took a row of its own')
    if (!rows.some((row) => (row.trimStart().startsWith('└') || row.trimStart().startsWith('╰')) && row.includes('▶▶ auto')))
      fail('The dock border does not show the permission mode')
  }

  // ── nothing is highlighted ───────────────────────────────────────────────
  // A stream-like view marks its cursor card with ❯; the tail card is where
  // the cursor sits on open, so it is the one that would carry it.
  if (rowWith('That is the whole pool.')!.includes('❯')) fail('SCROLLBACK painted a card cursor')

  // ── j/k move the text by rows ────────────────────────────────────────────
  // A card cursor moving up from the tail would reveal a whole seven-row
  // reply; three rows is only reachable by scrolling the text.
  // The first manual scroll measures grouped commands and can adjust scrollHeight.
  // Check the actual painted row as well as its distance from the settled tail.
  // A row well above the tail, which three rows of scrolling cannot push off the pane.
  const markerRow = () =>
    setup
      .captureCharFrame()
      .split('\n')
      .findIndex((row) => row.includes('reply 19 row 0'))
  const initialMarkerRow = markerRow()
  if (initialMarkerRow < 0) fail('The row used to measure scrolling is not on screen')
  const paneTop = (scroll() as unknown as { y: number }).y
  await press('k', 3)
  // Leaving the tail must not shift the pane: the text would jump by more
  // than the rows that were asked for.
  if ((scroll() as unknown as { y: number }).y !== paneTop) fail('SCROLLBACK shifted the transcript pane on leaving the tail')
  const bottom = limit()
  if (markerRow() !== initialMarkerRow + 3) fail('Three k presses did not move the visible reply by three rows')
  if (scroll().scrollTop !== bottom - 3) {
    fail(`SCROLLBACK k×3 moved ${bottom - scroll().scrollTop} rows; expected 3`)
  }
  if (rowWith('That is the whole pool.')?.includes('❯')) fail('SCROLLBACK painted a card cursor after scrolling')
  await press('j', 1)
  if (scroll().scrollTop !== bottom - 2) fail('SCROLLBACK j did not move the text down one row')

  // ── and every row of a walk is one row ───────────────────────────────────
  // Scrolling drags the hidden cursor onto whichever reply the top edge now
  // cuts through. Revealing that cursor would pull the reply fully into view,
  // so a walk long enough to cross reply boundaries has to stay exact.
  for (let step = 1; step <= REPLY_ROWS * 2 + 2; step += 1) {
    await press('k')
    if (scroll().scrollTop !== bottom - 2 - step) {
      fail(`SCROLLBACK k moved ${bottom - 2 - scroll().scrollTop} rows after ${step} presses`)
    }
  }
  await press('j', REPLY_ROWS * 2 + 2)
  if (scroll().scrollTop !== bottom - 2) fail('SCROLLBACK did not walk back down row for row')

  // ── paging, and the position holds ───────────────────────────────────────
  // Leaving the tail parks the hidden cursor on a visible message; revealing
  // that cursor would pull a reply cut by the top edge fully into view.
  act(() => {
    setup.mockInput.pressKey('u', { ctrl: true })
  })
  await settle(500)
  const halfPage = Math.ceil((scroll().viewport.height - 2) / 2)
  if (scroll().scrollTop !== bottom - 2 - halfPage) {
    fail(`SCROLLBACK ⌃u moved ${bottom - 2 - scroll().scrollTop} rows; expected ${halfPage}`)
  }
  if (rowWith('That is the whole pool.')) fail('SCROLLBACK still shows the tail after paging up')
  // A page is far enough that the hidden cursor's reply leaves the viewport
  // and the cursor is re-parked on the reply the top edge cuts through — the
  // one case where revealing it would move the text.
  for (let pages = 1; pages <= 2; pages += 1) {
    const before = scroll().scrollTop
    // No mock name for PageUp; pressKey would type the letters.
    act(() => {
      setup.renderer.stdin.emit('data', Buffer.from('\x1b[5~'))
    })
    await settle(500)
    const expected = Math.max(before - (scroll().viewport.height - 2), 0)
    if (scroll().scrollTop !== expected) {
      fail(`SCROLLBACK PgUp ${pages} landed on row ${scroll().scrollTop}; expected ${expected}`)
    }
  }
  if (followsTail()) fail('SCROLLBACK still claims to follow the tail after paging up')

  // ── the bottom follows the tail again ────────────────────────────────────
  for (let i = 0; i < 12 && scroll().scrollTop < limit(); i += 1) {
    act(() => {
      setup.mockInput.pressKey('d', { ctrl: true })
    })
    await settle()
  }
  if (scroll().scrollTop !== limit()) fail('SCROLLBACK could not scroll back to the bottom')
  if (!rowWith('That is the whole pool.')) fail('SCROLLBACK lost the tail after scrolling back down')
  // Being at the bottom is not following it: without this a reply arriving
  // now would land below the fold.
  if (!followsTail()) fail('SCROLLBACK reached the bottom without following the tail again')

  // ── a click focuses, it does not select ──────────────────────────────────
  // Click a reply the top edge cuts through: selecting it would reveal it,
  // which is the scroll a click must not cause.
  const topReplyRow = () => {
    const rows = setup.captureCharFrame().split('\n')
    const index = rows.findIndex((row) => /reply \d\d row \d/.test(row))
    return { index, cut: index >= 0 && !rows[index]!.includes('row 0') }
  }
  await press('k', 2)
  for (let i = 0; i < REPLY_ROWS && !topReplyRow().cut; i += 1) await press('k')
  const { index: target, cut } = topReplyRow()
  if (!cut) fail('No reply is cut by the top edge; the click would prove nothing')
  const beforeClick = scroll().scrollTop
  // The dense/full-width Claude pane puts the initial row inside the scrollbox
  // selection edge. Use the same reply's interior to isolate focus behavior.
  const clickRow = view !== 'scrollback' ? target + 2 : target
  await act(async () => {
    await setup.mockMouse.click(60, clickRow)
  })
  await settle(400)
  if (scroll().scrollTop !== beforeClick) fail(`A click in SCROLLBACK moved the transcript: ${beforeClick} → ${scroll().scrollTop}`)

  // ── e unfolds the whole transcript, and folds it again ───────────────────
  // There is no cursor card for `e` to act on, so it acts on all of them.
  await press('G')
  await settle(400)
  if (rowWith('second-output-row')) fail('SCROLLBACK showed full tool output before anything was expanded')
  if (view === 'antigravity') {
    if (!rowWith('● Ran (pwd)') || !rowWith('○ Thought')) fail('Expected compact command and reasoning')
  }
  if (view === 'codex') {
    if (rowWith('Thought for 2s')) fail('Codex showed collapsed reasoning')
    if (!rowWith('▸ Ran pwd') || rowWith('preview row three')) fail('Codex did not collapse the command to a single line')
    const completion = rowWith('Worked for 18s •')
    if (setup.captureCharFrame().indexOf('Worked for 18s •') > setup.captureCharFrame().indexOf('That is the whole pool.'))
      fail('Timing should precede the final reply')
    if (!completion || completion.includes('done') || completion.includes('tool calls')) fail('Codex did not render the duration and clock line')
    act(() => {
      setup.mockInput.pressKey('o', { ctrl: true })
    })
    await settle(600)
    if (!rowWith('second-output-row') || !rowWith('Reasoning fixture')) fail('Ctrl+O did not reveal the Codex command and reasoning')
    act(() => {
      setup.mockInput.pressKey('o', { ctrl: true })
    })
    await settle(600)
    if (rowWith('second-output-row') || rowWith('Reasoning fixture')) fail('Ctrl+O did not restore the Codex command preview')
  }
  if (view === 'claude-code') {
    if (!rowWith('Ran 2 shell commands · 1 failed') || rowWith('✓ Ran 2 shell commands · 1 failed')) fail('Claude did not summarize a folded shell call')
    const checkRuledInput = () => {
      const dock = setup.renderer.root.findDescendantById('composer-dock')!
      const rows = setup.captureCharFrame().split('\n')
      for (const y of [dock.y, dock.y + dock.height - 1]) {
        if (rows[y]?.slice(dock.x, dock.x + dock.width) !== '─'.repeat(dock.width)) fail('Incomplete composer rule')
      }
      if (dock.height < 3 || !/^[ │]❯/.test(rows[dock.y + 1]?.slice(dock.x) ?? '')) fail('Prompt must sit between the rules')
      if (!/\d\d:\d\d:\d\d/.test(rows[dock.y + dock.height] ?? '')) fail('Missing terminal clock')
    }
    checkRuledInput()
    await press('c')
    await settle(400)
    const input = setup.renderer.root.findDescendantById('composer-textarea') as unknown as { focused: boolean }
    if (!input?.focused) fail('Composer did not take focus')
    await press('x')
    checkRuledInput()
    act(() => {
      setup.mockInput.pressBackspace()
    })
    await settle()
    act(() => {
      setup.mockInput.pressEscape()
    })
    await settle()
    if (!rowWith('for 18s · done')?.includes('✻')) fail('Claude did not show the settled turn summary')
    act(() => {
      setup.mockInput.pressKey('o', { ctrl: true })
    })
    await settle(600)
    if (!rowWith('second-output-row') || !rowWith('exit code 1')) fail('Ctrl+O did not expand the Claude transcript')
    act(() => {
      setup.mockInput.pressKey('o', { ctrl: true })
    })
    await settle(600)
    if (rowWith('second-output-row')) fail('Ctrl+O did not refold the Claude transcript')
  }
  await press('e')
  await settle(600)
  if (process.env.DUMP_FRAME) console.log(setup.captureCharFrame())
  if (!rowWith('second-output-row')) fail('SCROLLBACK e did not expand the transcript')
  await press('e')
  await settle(600)
  if (rowWith('second-output-row')) fail('SCROLLBACK e did not fold the transcript again')

  // ── a click unfolds one item, and only a click ───────────────────────────
  const rowIndex = (needle: string) =>
    setup
      .captureCharFrame()
      .split('\n')
      .findIndex((row) => row.includes(needle))
  const column = (needle: string) => setup.captureCharFrame().split('\n')[rowIndex(needle)]!.indexOf(needle)
  {
    const foldedToolLabel = view === 'antigravity' ? 'Ran (pwd)' : view === 'claude-code' ? 'Ran 2 shell commands · 1 failed' : 'Ran pwd'
    // A drag that starts on the row is a text selection.
    const dragRow = rowIndex(foldedToolLabel)
    if (dragRow < 0) fail('No folded tool row on screen to click')
    const x = column(foldedToolLabel)
    await act(async () => {
      await setup.mockMouse.drag(x, dragRow, x + 6, dragRow)
    })
    await settle(400)
    if (rowWith('second-output-row')) fail('A drag across a folded tool row expanded it')

    // Selection can scroll the native viewport. Click where the heading is now.
    const y = rowIndex(foldedToolLabel)
    if (y < 0) fail('Selection scrolled away the folded command')
    await act(async () => {
      await setup.mockMouse.click(column(foldedToolLabel), y)
    })
    await settle(600)
    if (!rowWith('second-output-row')) fail('A click on a folded tool row did not expand it')
    // Sticking to the bottom would push the clicked item up by what it grew.
    const expandedLabel = view === 'antigravity' ? '● Bash' : view === 'claude-code' ? '2 tool calls' : '1 tool call'
    if (rowIndex(expandedLabel) !== y) fail('The clicked item moved when it expanded')
    if (!rowWith('reply 19 row 6')) fail('Expanding one item disturbed its neighbours')

    // Its output is selectable text, not a fold button.
    await act(async () => {
      await setup.mockMouse.click(column('second-output-row'), rowIndex('second-output-row'))
    })
    await settle(400)
    if (!rowWith('second-output-row')) fail('A click inside an expanded item folded it')

    await act(async () => {
      await setup.mockMouse.click(column(expandedLabel), rowIndex(expandedLabel))
    })
    await settle(600)
    if (rowWith('second-output-row')) fail("A click on an expanded item's first row did not fold it")

    // And `e` still means everything, whatever was clicked before.
    await act(async () => {
      await setup.mockMouse.click(column(foldedToolLabel), rowIndex(foldedToolLabel))
    })
    await settle(600)
    await press('e')
    await settle(600)
    // Expanding everything makes the transcript longer and the view may move off the row; look for it.
    act(() => {
      scroll().scrollTop = scroll().scrollHeight
    })
    await settle(400)
    if (!rowWith('second-output-row')) fail('Expand-all folded an item a click had opened')
    await press('e')
    await settle(600)
    act(() => {
      scroll().scrollTop = scroll().scrollHeight
    })
    await settle(400)
    if (rowWith('second-output-row')) fail('Fold-all left an item a click had opened')
  }

  if (view !== 'scrollback') {
    act(() => {
      scroll().scrollTop = 0
    })
    await settle(400)
    if (view === 'claude-code' && (!rowWith('Updated pool.ts +5 -1') || !rowWith('before1')?.includes('62') || !rowWith('after2')?.includes('71')))
      fail('Incomplete detailed edit preview')
    if (view === 'claude-code') {
      const clickRow = async (text: string) => {
        await act(async () => {
          await setup.mockMouse.click(column(text), rowIndex(text))
        })
        await settle(400)
      }
      await clickRow('Updated pool.ts')
      if (!rowWith('▾ pool.ts')) fail('Claude edit did not expand')
      await press('n')
      if (!rowWith('n no#') || rowWith('before1')?.includes('62')) fail('Claude diff shortcut did not hide the gutter')
      await press('n')
      await clickRow('▾ pool.ts')
      if (!rowWith('Updated pool.ts')) fail('Claude diff did not refold')
    }
    const expectedMarker = view === 'antigravity' ? '>' : view === 'claude-code' ? '❯' : '›'
    const prompt = rowWith(`${expectedMarker} Explain the pool.`)
    if (!prompt?.includes(`${expectedMarker} Explain the pool.`)) fail(`${viewLabel} lost its CLI prompt marker`)
    if (prompt?.includes('┃') || prompt?.includes('▌')) fail(`${viewLabel} painted an accent rail on the prompt`)
    if (view === 'antigravity') {
      if (!rowWith('─'.repeat(60)) || rowWith('reply 00 row 0')?.includes('blank')) fail('Missing short rule or unexpected reply marker')
    } else if (!rowWith('reply 00 row 0')?.includes(view === 'claude-code' ? '●' : '•')) fail(`${viewLabel} lost its assistant bullet`)
  }

  if (view === 'scrollback') {
    await press('v')
    act(() => {
      setup.mockInput.pressTab()
    })
    await settle()
    if (!rowWith('● lightweight')) fail('Lightweight mode did not turn on')
    act(() => {
      setup.mockInput.pressEscape()
    })
    await settle(500)
    await press('G')
    if (!rowWith('Latest measurements') || rowWith('### Latest measurements') || !rowWith('738 MiB')?.includes('│Scrollback│') || rowWith('|---|')) {
      fail('Lightweight Scrollback lost the heading or table on a folded reply')
    }
    if (rowWith('second-output-row')) fail('Rendering Markdown expanded the tool output')
  }

  if (view !== 'scrollback') {
    const root = setup.renderer.root
    await press('h')
    if (rowWith('SESSIONS') || !root.findDescendantById('session-tab-strip')) fail('h did not hide just the session rail')
    await press('h')
    if (!rowWith('SESSIONS')) fail('h did not restore the session rail')
  }

  // ── the neighbouring STREAM view still has its cursor ────────────────────
  // SCROLLBACK shares STREAM's render path and its chrome flag; STREAM sits
  // six rows above it in the view menu.
  act(() => {
    setup.mockInput.pressKey('v')
  })
  await settle()
  for (let i = 0; i < (view === 'antigravity' ? 9 : view === 'claude-code' ? 8 : view === 'codex' ? 7 : 6); i += 1)
    act(() => {
      setup.mockInput.pressArrow('up')
    })
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(400)
  await press('G')
  await settle(400)
  const streamRow = rowWith('That is the whole pool.')
  if (!streamRow) fail('STREAM did not render the tail')
  if (!streamRow!.includes('❯')) fail('STREAM lost its card cursor; SCROLLBACK must not redefine it')

  console.log(
    `${viewLabel} transcript smoke passed (no cursor, row scrolling, stable position, tail re-follow, click does not select, expand all, click to expand, STREAM unchanged)`,
  )
} finally {
  setup.renderer.destroy?.()
}
process.exit(0)

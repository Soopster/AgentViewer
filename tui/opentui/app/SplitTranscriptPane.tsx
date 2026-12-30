/** @jsxImportSource @opentui/react */
import { DiffFooterContext } from './DiffFooter'
import { useTranscriptDiffControls, type TranscriptDiffSource } from './transcriptDiffState'
import { useCellValue, type Cell, drawn, type ReadableCell, useDerived } from '../cell'
import { useLiveContent } from '../liveTurn'
import { useDistinctState } from '../useDistinctState'
import { LiveReplyLine } from './overlays/LiveTurnPreviews'
import { scrollbackPositions } from '../scrollbackPositions'
import { scrollbackCards } from '../scrollbackDocument'
import { projectedPrefix } from './liveProjection'
import { subscribeTranscriptEvent } from '../transcriptEvents'
import { compactStableFingerprint } from '../../../lib/compactFingerprint'
import { searchHaystack, createLazyTranscriptIndexLookup, firstCardIndex, promptAt, promptIndex, transcriptSearchMatches } from './transcriptIndex'
import { earlierMessagesText } from './chromeText'
import { SessionPrStrip } from './SessionPrStrip'
import { viewPlainTurnSummary, type ViewSpec } from '../../viewSpec'
import { getComposerHistoryIndex } from '../composerHistoryIndex'
import { indexComposerMessages, visibleComposerMessages } from '../../../lib/composerTranscript'
import { foldTurnActivity } from './turnActivity'
import { toggleFullToolOutput } from './fullToolOutput'
import { reportCardToolInteraction } from './reportCardInteraction'
import { transcriptMeasure } from '../engineeringLayout'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { WindowButton } from '../WindowButton'
import { PromptNavigation, promptNavigationPreview, promptNavigationRows, promptNavigationState, FULLSCREEN_EXIT_WIDTH } from './PromptNavigation'
import { latestTurnSubagents, type SubagentStripEntry } from './subagentCards'
import { SubagentStrip } from './SubagentStrip'
import { WaitingForAgents } from './SubagentRoster'
import { subagentSessionOf, type LiveSubagentSession } from '../../../lib/subagentActivity'
import { closeTurnOutline, openTurnOutline, turnOutlineRows } from './turnOutline'
import { TurnOutlinePanel } from './TurnOutlinePanel'
import { useSinceYouLeft } from './useSinceYouLeft'
import { openSubagent, registerTranscriptWindow } from './windowCardActions'
import { rememberTranscriptWindowPosition, transcriptViewportPosition, useTranscriptWindowPositions } from '../transcriptWindowState'
import { useWorkspaceContext } from '../workspaceContext'
import { registerTuiMetricsGauge } from '../metricsLogger'
import { type SelectedLineRange } from '@pierre/diffs'
import { LayoutEvents, SyntaxStyle, TextAttributes, type BoxRenderable, type Renderable, type MouseEvent, type ScrollBoxRenderable } from '@opentui/core'
import { createReaderWindowStore } from '../readerWindowStore'
import { useRenderer } from '@opentui/react'
import { formatSessionTitle, type TuiTranscriptCard } from '../../format'
import { type ThreadedMessage } from '../../../lib/threading'
import { type TuiDensity, type TuiThemePalette, type TuiTranscriptView } from '../../theme'
import {
  readTuiSessionBookmarkIds,
  toggleTuiSessionBookmark,
  type TuiSessionDetail,
  type TuiDiffLayout,
  type TuiTranscriptWidth,
} from '../../../lib/tui/service'
import { useWindowVisible } from '../windowActivity'
import { type TranscriptBlockRestore } from '../VirtualTranscriptRows'
import { useTranscriptWindowChrome, useWindowChromeRows, type WindowChromeStore } from '../windowChrome'
import { usePinnedSessionDetail } from '../usePinnedSessionDetail'
import { useTranscriptCards } from '../useTranscriptCards'
import { type Session } from '../../../lib/types'
import { fitText, joinMeta } from '../textLayout'
import { calculateSplitPaneBodyRows } from '../splitPaneState'
import { useDisabledPlugins } from '../../../lib/plugins/useDisabledPlugins'
import { TaskStrip } from './TaskStrip'
import { latestTaskStrip, taskStripRows } from './todoStripModel'
import { TranscriptScrollbar } from './ScrollMarkers'
import { useStableEvent } from '../useStableEvent'
import { type CardLandmark, type AgentToolGroupCard, type DensityState } from './types'
import { EMPTY_EXPANDED_KEYS } from './timing'
import { doubleClickMs } from './behavior'
import {
  scrollbackTailSize,
  READER_CARD_WINDOW,
  SPLIT_PANE_CARD_WINDOW,
  READER_FIXUP_RETRY_MS,
  FLOATING_PANE_INDEX,
  messageScrollAccel,
} from './layoutConstants'
import { clamp } from './util'
import { liveHookStatus } from './derived/composerStatus'
import { ComposerWaitingStatus, Spinner, TuiErrorBoundary } from './chrome'
import { createLiveCardFormatter, mergeLiveCards } from './liveCards'
import { sessionKey } from './sessionList'
import { transcriptAccent, mixHexColor, diffHoverBackground, turnSummaryMouseProps, streamLandmarkText, streamCompletedTurnHint } from './transcriptStyle'
import { readerRowCard, findReaderCard, findToolRow, paintReaderHover } from './readerRows'
import {
  isFinalReply,
  groupStreamToolCards,
  agentToolCardsFor,
  stickyPromptText,
  lightweightTranscriptRows,
  visibleCardsForTranscriptView,
  resolveExpandedCardKeys,
  cardFoldsByDefault,
  scrollbackParkedCursorKey,
} from './transcriptRows'
import {
  cardRevealTop,
  type ReaderScrollFixup,
  type ReaderWindowGauge,
  type ReaderWindowOutput,
  type TranscriptWindowInputs,
  useReaderWindowSliding,
  TranscriptWindowBody,
} from './TranscriptWindowBody'
import { SectionFrame } from './borders'
import { EarlierHistoryStrip } from './EarlierHistoryStrip'
import { HISTORY_GAP, type HistoryDirection } from '../../../lib/earlierHistory'
import { hasUnloadedEarlierHistory, wantedTuiEarlierHistory } from '../../../lib/tui/reads'
import { rawDocument } from '../rawTranscript'

// A side-panel surface, or a popover broken out into a window (popoverWindows.ts).
// A surface window's id is its kind, or `kind#n` for a further one of a kind
// that can have several (shells, browsers, file views).
export type WindowSurfaceId = string
export function isDoubleClick(last: { current: { x: number; y: number; at: number } | null }, event: { x: number; y: number }): boolean {
  const now = Date.now()
  const previous = last.current
  const double = previous !== null && now - previous.at < doubleClickMs() && Math.abs(previous.x - event.x) <= 1 && previous.y === event.y
  last.current = double ? null : { x: event.x, y: event.y, at: now }
  return double
}
// Transcript refreshes are owned by TranscriptSessionLoader. Views acquire
// one observer while visible; the broker orders foreground reads and shares
// updates across transcript and pinned-tool views of the same variant.
export const SPLIT_PANE_EMPTY_LIVE: ThreadedMessage[] = []
export const noopSelectCard = () => {}

// A pinned session's detail handed to whatever renders it, or why there is none.
export function PinnedSessionDetail({
  session,
  density,
  showToolCalls,
  shouldYield,
  theme,
  children,
}: {
  session: Session | null
  density: TuiDensity
  showToolCalls: boolean
  shouldYield: () => boolean
  theme: TuiThemePalette
  children: (detail: TuiSessionDetail, session: Session) => React.ReactNode
}) {
  const { detail, status } = usePinnedSessionDetail(session, density, showToolCalls, shouldYield)
  if (status === 'gone' || !session) return <text fg={theme.dim}>{'  That session is no longer available.'}</text>
  if (!detail) return <text fg={theme.dim}>{status === 'error' ? '  Could not read the session.' : '  Loading…'}</text>
  return <>{children(detail, session)}</>
}

export function shouldPollSplitPaneDetail(
  previous: { key: string; variant: string; lastModified: number } | null,
  key: string,
  variant: string,
  lastModified: number | undefined,
  active: boolean,
): boolean {
  return (
    active || previous === null || previous.key !== key || previous.variant !== variant || lastModified === undefined || previous.lastModified < lastModified
  )
}

const liveCard = createLiveCardFormatter()

const WindowChromeOutlet = React.memo(function WindowChromeOutlet({ store, width }: { store: WindowChromeStore; width: number }) {
  const chrome = useSyncExternalStore(store.subscribe, store.get)
  return chrome ? (
    <box flexDirection="column" flexShrink={0}>
      {chrome.render(width)}
    </box>
  ) : null
})

// Imperative scroll surface a focused pane hands to the root key dispatcher.
// The pane keeps its own tail-follow flag inside these methods, so scrolling up
// detaches from the live tail and G re-attaches — the root never has to know.
// Keys the reader binds to its transcript (cursor, scroll, folds, marks,
// jumps, search, the selected card's diff); a focused window keeps them.
export type SplitPaneHandle = {
  frame: () => BoxRenderable | null
  scrollByRows: (rows: number) => void
  scrollToTop: () => void
  scrollToBottom: () => void
  // Card-level reader controls. The root dispatcher owns the keymap; the pane
  // owns the state, so both readers behave identically without the pane having
  // to re-implement clipboard, bookmarks or the composer.
  moveCursor: (delta: number) => void
  cursorToEdge: (edge: 'first' | 'last') => void
  /** `selected` is the tool picked inside an expanded group when there is one; `parent` is always the card. */
  toggleExpandedAtCursor: (scope?: 'selected' | 'parent') => void
  /** Shows or clips the full tool output of the cursor card, or of the tool selected inside an expanded group. */
  toggleFullOutputAtCursor: () => void
  collapseAll: () => void
  getCursorCard: () => TuiTranscriptCard | null
  getSession: () => Session
  toggleBookmarkAtCursor: () => Promise<boolean>
  /**
   * Move the cursor to the next card containing `query`: older for -1, newer
   * for 1. Older history outside the loaded window is paged in first, so the
   * whole transcript is searched. 'loading' means it is being paged in.
   */
  search: (query: string, direction: 1 | -1) => 'found' | 'loading' | 'none'
  /** What the window has mounted: the root's diff keys act on the cursor card's display. */
  mountedOutput: () => ReaderWindowOutput
  visibleDiff?: () => { card: TuiTranscriptCard; display: ReaderWindowOutput['cardDisplayData'][number] } | null
  /** A jump made elsewhere (search, bookmarks, markers) lands on this card. */
  jumpToKey: (cardKey: string, follow: boolean) => void
  /** SCROLLBACK: the text scrolls by rows and has no visible cursor. */
  isScrollback: () => boolean
  /** A page of this window's own viewport: two rows of overlap, as a pager keeps. */
  pageRows: () => number
  /** SCROLLBACK's e / Enter: expand or fold everything. */
  toggleScrollbackAll: () => void
}

// Sticky prompt header: the last user prompt whose card has scrolled above the
// viewport's top edge. Read after paint because scroll position is not React
// state; it sets state only on a change, so an idle window does not re-render.
export function useStickyPromptKey(
  scrollRef: React.RefObject<ScrollBoxRenderable | null>,
  cards: TuiTranscriptCard[],
  enabled: boolean,
  includeContainingTurn = false,
  preferredKey: string | null = null,
): string | null {
  const renderer = useRenderer()
  const [stickyKey, setStickyKey] = useDistinctState<string | null>(null)
  useEffect(() => {
    if (!enabled) {
      setStickyKey(null)
      return undefined
    }
    const prompts = promptIndex(cards)
    if (!prompts.prompts.length) {
      setStickyKey(null)
      return undefined
    }
    const positions = createLazyTranscriptIndexLookup(includeContainingTurn ? cards : prompts.prompts)
    let lastTop = -1
    let lastHeight = -1
    let lastViewport = -1
    let firstChild: string | undefined
    let childCount = -1
    const read = () => {
      const sb = scrollRef.current
      if (!sb || sb.isDestroyed) return
      const scrollTop = sb.scrollTop
      const children = sb.content.getChildren()
      if (
        lastTop === scrollTop &&
        lastHeight === sb.scrollHeight &&
        lastViewport === sb.viewport.height &&
        childCount === children.length &&
        firstChild === children[0]?.id
      )
        return
      lastTop = scrollTop
      lastHeight = sb.scrollHeight
      lastViewport = sb.viewport.height
      childCount = children.length
      firstChild = children[0]?.id
      const viewportBottom = scrollTop + sb.viewport.height
      // The newest prompt that has scrolled above the top edge — unless a
      // newer one is already on screen, which then takes over: near the tail
      // the header names the question being answered, not the one before it.
      let next: string | null = null
      let reachedTop = false
      const contentTop = sb.content.y
      for (const child of children) {
        const row = readerRowCard(child as Renderable) ?? child
        const top = child.y - contentTop
        if (top >= viewportBottom) break
        const key = row.id?.startsWith('card:') ? row.id.slice(5) : null
        const index = key === null ? undefined : positions.get(key)
        // A jump can select an older prompt without moving the viewport at
        // all. Keep that turn selected until its row scrolls out of sight.
        if (key && key === preferredKey && index !== undefined && cards[index]?.role === 'user' && top + child.height > scrollTop) {
          next = key
          break
        }
        if (includeContainingTurn && next === null && index !== undefined) {
          next = prompts.prompts[promptAt(prompts.offsets, index)]?.key ?? null
        }
        if (top >= scrollTop) reachedTop = true
        if (index !== undefined && (!includeContainingTurn || cards[index]?.role === 'user') && (!reachedTop || next !== null)) next = key
      }
      setStickyKey(next)
    }
    read()
    return subscribeTranscriptEvent(renderer, 'frame', read)
  }, [renderer, enabled, cards, scrollRef, includeContainingTurn, preferredKey])
  return stickyKey
}

export function StickyPromptHeader({
  card,
  theme,
  accent,
  width,
  label = 'prompt',
}: {
  card: TuiTranscriptCard
  theme: TuiThemePalette
  accent: string
  width: number
  label?: 'prompt' | 'bar' | 'none'
}) {
  const mark = label === 'prompt' ? '▌ PROMPT  ' : label === 'bar' ? '▌ ' : ''
  // A prompt's first line can be a single word ("Do") with the request on the
  // lines below it; the header reads them as one.
  return (
    <box
      id="sticky-header"
      position="absolute"
      top={0}
      left={1}
      width={Math.max(width - 4, 12)}
      height={1}
      flexDirection="row"
      zIndex={5}
      backgroundColor={theme.userBg}
      overflow="hidden"
    >
      <text fg={accent} attributes={TextAttributes.BOLD} wrapMode="none" width={mark.length} flexShrink={0}>
        {mark}
      </text>
      <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
        {fitText(stickyPromptText(card), Math.max(width - 4 - mark.length, 2))}
      </text>
    </box>
  )
}

// The rule under a finished turn at the tail of a stream view: the closing
// "Worked for … · n files" summary, clickable like the ones between turns.
export function StreamTurnFooter({
  landmark,
  theme,
  densityState,
  transcriptWidth,
  width,
  plainTurnSummary,
  ruleGlyph,
}: {
  landmark: CardLandmark
  theme: TuiThemePalette
  densityState: DensityState
  transcriptWidth: TuiTranscriptWidth
  width: number
  plainTurnSummary?: boolean | 'clock' | 'varied'
  ruleGlyph?: string
}) {
  // The same box a stream card draws its own turn rule in, so the closing rule
  // shares the column's edge instead of hugging the pane's while the text
  // above it is centered.
  const footerWidth =
    transcriptWidth === 'full'
      ? Math.max(width - 5, 12)
      : Math.max(transcriptMeasure(Math.max(width - 4, 16) - densityState.bodyIndent, transcriptWidth), 16) + densityState.bodyIndent
  return (
    <box
      key="stream-turn-footer"
      paddingX={transcriptWidth === 'full' ? 1 : 0}
      marginBottom={densityState.cardGap}
      width={transcriptWidth === 'full' ? undefined : footerWidth}
      alignSelf={transcriptWidth === 'centered' ? 'center' : undefined}
    >
      <text fg={theme.dim} width={footerWidth} wrapMode="none" selectable {...turnSummaryMouseProps(landmark)}>
        {streamLandmarkText(landmark, footerWidth, plainTurnSummary, ruleGlyph)}
      </text>
    </box>
  )
}

export type TranscriptDiffControls = Pick<
  TranscriptWindowInputs,
  | 'diffNotes'
  | 'diffDraft'
  | 'hoveredDiffAnchor'
  | 'diffPlainCardKeys'
  | 'diffHiddenLineNumberCardKeys'
  | 'diffHiddenHunkHeaderCardKeys'
  | 'diffRowCursorByCardKey'
  | 'diffSelectionAnchorByCardKey'
  | 'setDiffRowCursor'
  | 'setDiffSelectionAnchor'
> & {
  footer?: React.ContextType<typeof DiffFooterContext>
  activateDiffHover: (anchor: string, position?: { namespace: string; scrollTop: number | null }, active?: boolean) => void
  openDiffNote: (namespace: string, selection: SelectedLineRange, cardKey?: string) => void
  sendDiffNoteToComposer: (namespace: string, ...args: Parameters<TranscriptWindowInputs['sendDiffNoteToComposer']>) => void
}

export type SplitTranscriptPaneProps = {
  session: Session
  theme: TuiThemePalette
  densityState: DensityState
  density: TuiDensity
  showToolCalls: boolean
  syntaxStyle: SyntaxStyle | null
  shouldEnableSyntaxHighlighting: boolean
  thinkingMode: Cell<boolean>
  diffLayout: TuiDiffLayout
  imessageStyle: boolean
  transcriptWidth: TuiTranscriptWidth
  transcriptView: TuiTranscriptView
  viewSpec: ViewSpec
  width: number
  height: number
  paneIndex: number
  paneNumber: number
  /** Total mounted panes — drives the ⌃B <digit> hint in the frame title. */
  paneCount: number
  focused: boolean
  /** Shows the selected session: the transcript being read, under the reader's ids. */
  selected: boolean
  /** The selected transcript's cursor is the reader's: jumps and search start from it. */
  onCursorChange?: (cardKey: string | null) => void
  /** …and so is whether it follows the tail: the banner and idle ticker read it. */
  onFollowChange?: (follow: boolean) => void
  /** Draws the reader's chrome (header, banners, composer bar): the window showing the selected session, else the focused one. */
  chromeHost: boolean
  /** Full screen: no frame, title or key hints; the transcript takes the edges. */
  tabbed?: boolean
  frameless?: boolean
  /** The transcript search, highlighted in the window showing the selected session. */
  /** What the selected window's transcript is being searched for. */
  searchQueryCell: ReadableCell<string> | null
  activeSearchKeyCell: ReadableCell<string | null>
  // Live overlay for THIS pane's session, sliced from the app-wide live stream.
  liveMessages: ThreadedMessage[]
  liveBaselineCount?: number
  running: boolean
  attentionBadge: string | null
  coordinatorLabel?: string
  diffControls: TranscriptDiffSource
  agentToolCursors: Cell<Record<string, string>>
  onSelectAgentTool: (groupKey: string, toolKey: string) => void
  onActivity: (key: string, version: string, errorVersion: string | null) => void
  liveSubagentsCell: ReadableCell<LiveSubagentSession[]>
  /** The composer's running turn answers here and its text has no live card yet. */
  hasLiveText: boolean
  registerHandle: (paneIndex: number, handle: SplitPaneHandle | null, expected?: SplitPaneHandle) => void
  onActivate: (paneIndex: number) => void
  /** Title bar actions target this window. */
  onClosePane: (paneIndex: number) => void
  onPromotePane: (session: Session) => void
  /** The title bar's ⊞ layout: the window layout menu. */
  onOpenLayout: () => void
  /** Loads what a compaction dropped; settles when it is shown or has failed. */
  onLoadEarlier: (session: Session, direction?: HistoryDirection) => Promise<void>
  onContextMenu: (session: Session, source: 'pane', point: { x: number; y: number }, paneIndex: number) => void
  stickyHeaders: boolean
  /** Lightweight windows: the current view drawn the old pane's way (see `lightView`). */
  lightweight: boolean
  /** Links in the transcript: noted on press, followed on an unmoved release (`renderer.getLinkAt`). True when one was. */
  onTranscriptPress: (event: MouseEvent) => void
  onTranscriptRelease: (event: MouseEvent, source: Session) => boolean
  /** A card's follow-up questions, opened by clicking it in SCROLLBACK. */
  onOpenAsyncQuestions: (session: Session, card: TuiTranscriptCard) => void
  /** A floating window moves by its title (App's float gesture). */
  floatGesture: {
    start: (event: { x: number; y: number }) => void
    move: (event: { x: number; y: number }) => void
    end: (event: { x: number; y: number }) => void
  }
  /** Dragging the pane by its title onto the window area (App's shared press/move/release). */
  sessionDrag: {
    press: (session: Session, fromPane: number | null, event: { x: number; y: number }, onClick?: () => void) => void
    move: (event: { x: number; y: number }) => void
    release: (event: { x: number; y: number }) => void
  }
  // True while the reader is opening a session. The threading worker is
  // serial, and a pane's poll is a FULL detail read — the same shape the
  // neighbour prefetch was reshaped to avoid — so a pane posted ahead of a
  // real open delays the thing the user is actually waiting for. With two
  // panes it delays it twice.
  shouldYieldToForeground: () => boolean
}

const lastErrorByCards = new WeakMap<readonly TuiTranscriptCard[], TuiTranscriptCard | null>()
function lastPersistedError(cards: readonly TuiTranscriptCard[]) {
  const cached = lastErrorByCards.get(cards)
  if (cached !== undefined) return cached
  const error = cards.findLast((card) => card.lines.some((line) => line.tone === 'result_error')) ?? null
  lastErrorByCards.set(cards, error)
  return error
}

export function SplitTranscriptPaneInner({
  session,
  theme,
  densityState,
  density,
  showToolCalls,
  syntaxStyle,
  shouldEnableSyntaxHighlighting,
  thinkingMode: thinkingModeCell,
  diffLayout,
  imessageStyle,
  transcriptWidth,
  transcriptView,
  viewSpec,
  width,
  height,
  paneIndex,
  paneNumber,
  paneCount,
  focused,
  selected,
  onCursorChange,
  onFollowChange,
  chromeHost,
  tabbed = false,
  frameless = false,
  searchQueryCell,
  activeSearchKeyCell,
  liveMessages: liveShape,
  liveBaselineCount,
  running,
  attentionBadge,
  coordinatorLabel,
  onActivity,
  diffControls: diffSource,
  agentToolCursors,
  onSelectAgentTool,
  liveSubagentsCell,
  hasLiveText,
  registerHandle,
  onActivate,
  onClosePane,
  onPromotePane,
  onOpenLayout,
  onLoadEarlier,
  onContextMenu,
  stickyHeaders,
  lightweight,
  onTranscriptPress,
  onTranscriptRelease,
  onOpenAsyncQuestions,
  floatGesture,
  sessionDrag,
  shouldYieldToForeground,
}: SplitTranscriptPaneProps) {
  const diffControls = useTranscriptDiffControls(diffSource)
  const agentToolCursorByGroupKey = useCellValue(agentToolCursors)
  const thinkingMode = useCellValue(thinkingModeCell)
  const key = sessionKey(session)
  const { header: selectedWindowHeader, footer: selectedWindowFooter } = useTranscriptWindowChrome()
  const positions = useTranscriptWindowPositions()
  const paneWorkspace = useWorkspaceContext()
  const [initialPosition] = useState(() => positions.current.get(key))
  const legacy = paneWorkspace?.runtime.values
  const paneFrameRef = useRef<BoxRenderable | null>(null)
  const titleClickRef = useRef<{ x: number; y: number; at: number } | null>(null)
  const promoteThisPane = useCallback(() => onPromotePane(session), [onPromotePane, session])
  const closeThisPane = useCallback(() => onClosePane(paneIndex), [onClosePane, paneIndex])
  const [followTail, setFollowTail] = useState(initialPosition?.state.followTail ?? (legacy?.get(`pane:${key}:followTail`) as boolean | undefined) ?? true)
  const [loadedCount, setLoadedCount] = useState(initialPosition?.loadedCount ?? SPLIT_PANE_CARD_WINDOW)
  const streamGrouping = lightweight && !['activity-log', 'compact-counts', 'command-previews', 'tree-previews'].includes(viewSpec.toolRows)
  // The mounted card window slides like the reader's, from this window's own
  // store, starting where the transcript was last read.
  const [windowStore] = useState(() => {
    const store = createReaderWindowStore()
    store.prime(initialPosition && initialPosition.state.followTail === false ? initialPosition.windowStart : null)
    return store
  })

  const [foldedTurns, setFoldedTurns] = useState<ReadonlySet<string>>(() => new Set())
  const active = running || liveShape.length > 0 || hasLiveText
  const searchQuery = useDerived(searchQueryCell ? [searchQueryCell] : [], () => searchQueryCell?.get() ?? '')
  const activeSearchKey = useCellValue(activeSearchKeyCell)
  const background = process.env.BRUMBY_TUI_PAGED_TRANSCRIPTS !== '0' && !selected && !searchQuery && !focused && !active
  const indexed =
    background &&
    !lightweight &&
    !foldedTurns.size &&
    viewSpec.flow === 'stream' &&
    viewSpec.cursor === 'none' &&
    viewSpec.cardFilter === 'no-system' &&
    viewSpec.toolGrouping === 'stream' &&
    !['activity-log', 'compact-counts', 'command-previews', 'tree-previews'].includes(viewSpec.toolRows)
  // Ask for overlapping windows at half-window intervals, not on every
  // wheel tick. The settled tail only needs one reader window.
  const pageOffset = useSyncExternalStore(windowStore.subscribe, () => {
    const start = windowStore.get()
    if (!indexed || followTail || start === null) return undefined
    const step = Math.max(1, READER_CARD_WINDOW >> 1)
    return Math.max(0, Math.floor(start / step) * step - step)
  })
  const {
    cards,
    status,
    error,
    range,
    detail: persistedPaneDetail,
  } = useTranscriptCards({
    session,
    density,
    showToolCalls,
    focused,
    active,
    shouldYield: shouldYieldToForeground,
    scrollback: indexed
      ? {
          showThinking: viewSpec.showThinking,
          showSubagents: viewSpec.showSubagents,
          showClaudeSummaries: viewSpec.showClaudeSummaries,
          showBackgroundNotifications: viewSpec.showBackgroundNotifications,
        }
      : undefined,
    offset: pageOffset,
    pageSize: !background
      ? undefined
      : indexed
        ? pageOffset === undefined
          ? scrollbackTailSize(height, paneCount)
          : READER_CARD_WINDOW * 2
        : streamGrouping && followTail && loadedCount === SPLIT_PANE_CARD_WINDOW
          ? loadedCount
          : 'all',
  })
  const scrollRef = useRef<ScrollBoxRenderable>(null)
  const pointedDiffKey = useRef<string | null>(null)
  const [initialScrollTop] = useState(
    () => initialPosition?.scrollTop ?? (legacy?.get(`ref:pane:${key}:scroll`) as { current: number | null } | undefined)?.current ?? null,
  )
  const capturePanePositionRef = useRef(() => {})
  useLayoutEffect(() => {
    const capture = () => capturePanePositionRef.current()
    paneWorkspace?.runtime.flushers.add(capture)
    return () => {
      capture()
      paneWorkspace?.runtime.flushers.delete(capture)
    }
  }, [key, paneWorkspace?.runtime])
  const visible = useWindowVisible()
  // An idle pane has no provider echoes to reconcile. Building this index
  // otherwise scans every persisted message and block on every tab open.
  const hasLiveMessages = visible && liveShape.length > 0
  const liveMessages = useLiveContent(liveShape, visible)
  const paneMessageIndex = useMemo(() => {
    if (!hasLiveMessages) return null
    return persistedPaneDetail ? getComposerHistoryIndex(persistedPaneDetail, liveBaselineCount) : indexComposerMessages([])
  }, [persistedPaneDetail, liveBaselineCount, hasLiveMessages])
  // Live overlay: the pane polls persisted state every few seconds, but a
  // running turn streams through the app-wide live list — formatting that here
  // is what makes a pane a real-time window instead of a stale snapshot. Live
  // cards win over persisted ones with the same key, so the poll that finally
  // lands the message doesn't render it twice.
  const liveCards = useMemo(
    () => (!paneMessageIndex ? [] : visibleComposerMessages(liveMessages, paneMessageIndex).map((message) => liveCard(message, density))),
    [liveMessages, density, paneMessageIndex],
  )
  const liveOrder = useMemo(() => liveMessages.map((message) => message.uuid), [liveMessages])
  // A pane reads in the reader's own view. For the stream views that means the
  // reader's shaping too: bookkeeping rows dropped, tool calls grouped into
  // activity rows, and no "No visible content" stop for every tool-only
  // message — otherwise the two halves of a split are two different apps.
  const paneStreamLike = viewSpec.flow === 'stream'
  // Lightweight windows draw the current view the way the old pane did:
  // bookkeeping rows dropped, tool calls grouped into activity rows and no
  // empty streaming placeholders, whatever the view; every card starts folded;
  // and only the tail is mounted, loading a page at a time as the cursor walks
  // back, so a long transcript costs nothing it is not showing.
  const lightView = lightweight
  const runningRef = useRef(running)
  runningRef.current = running
  const foldedTurnsRef = useRef(foldedTurns)
  foldedTurnsRef.current = foldedTurns
  useEffect(() => setFoldedTurns((previous) => (previous.size ? new Set() : previous)), [session.sessionId, session.provider, session.providerInstanceId])
  const scrollbackPage = useMemo(() => {
    if (!range?.directory) return null
    const grouped = groupStreamToolCards(range.cards)
    return {
      cards: scrollbackCards(range.directory, range.start, grouped),
      resident: { start: range.start, end: range.start + grouped.length },
    }
  }, [range])
  const fullPaneCards = useMemo(() => {
    // Keep the last complete frame while promotion to a live/source reader is in flight.
    if (scrollbackPage) return scrollbackPage.cards
    const merged = mergeLiveCards(cards, liveCards, liveOrder)
    return streamGrouping ? lightweightTranscriptRows(merged, viewSpec) : visibleCardsForTranscriptView(merged, viewSpec)
  }, [cards, liveCards, liveOrder, viewSpec, streamGrouping, scrollbackPage])
  // Counted against the persisted cards: live cards are additions and must not
  // push history out of the window while a turn streams. Kept with the
  // window's position, so a remount does not drop the pages already loaded.
  const lightStart = lightView && !scrollbackPage ? Math.max(0, fullPaneCards.length - liveCards.length - loadedCount) : 0
  const allPaneCards = useMemo(
    () => scrollbackPage?.cards ?? foldTurnActivity(lightStart > 0 ? fullPaneCards.slice(lightStart) : fullPaneCards, foldedTurns, running),
    [scrollbackPage, fullPaneCards, lightStart, foldedTurns, running],
  )
  const indexedRef = useRef(false)
  indexedRef.current = Boolean(scrollbackPage)
  const fullCardsRef = useRef(fullPaneCards)
  fullCardsRef.current = fullPaneCards
  const hiddenCount = lightStart + (scrollbackPage ? 0 : (range?.start ?? 0))
  const lightRef = useRef({ light: lightView, start: hiddenCount })
  lightRef.current = { light: lightView, start: hiddenCount }

  const persistedError = lastPersistedError(cards)
  const activityReport = useMemo(() => {
    if (range && !liveCards.length && !hasLiveText && status === 'ready') return { version: range.version, errorVersion: range.errorVersion }
    const last = liveCards.at(-1) ?? cards.at(-1)
    const errorCard = liveCards.findLast((card) => card.lines.some((line) => line.tone === 'result_error')) ?? persistedError
    return {
      version: compactStableFingerprint([cards.length, last?.key, last?.searchText, hasLiveText]),
      errorVersion:
        status === 'error' ? `load:${compactStableFingerprint(error)}` : errorCard ? compactStableFingerprint([errorCard.key, errorCard.searchText]) : null,
    }
    // Keyed on the turn's shape, not its text: a badge does not need every flush, and each report is a commit.
  }, [cards, range, persistedError, liveShape, hasLiveText, status, error])
  useEffect(() => {
    if (status !== 'loading') onActivity(key, activityReport.version, activityReport.errorVersion)
  }, [onActivity, key, status, activityReport])

  // Cursor: null means "following the tail". Set once the reader focuses this
  // pane and moves, which is also what detaches tail-follow.
  const [cursorKey, setCursorKey] = useState<string | null>(
    initialPosition?.state.cursorKey ?? (legacy?.get(`pane:${key}:cursorKey`) as string | null | undefined) ?? null,
  )
  // Expansion as the reader keeps it: per-card overrides of the view's
  // default, so cards that arrive later fold or open by that default.
  const [expandedCardKeys, setExpandedCardKeys] = useState<ReadonlySet<string>>(() => new Set(initialPosition?.state.expandedKeys))
  const [collapsedCardKeys, setCollapsedCardKeys] = useState<ReadonlySet<string>>(() => new Set(initialPosition?.state.collapsedKeys))
  const compactToolFailures =
    paneStreamLike &&
    (['compact-counts', 'command-previews', 'tree-previews'].includes(viewSpec.toolRows) ||
      (viewSpec.agentCards !== 'none' && viewSpec.toolRows === 'activity-log'))
  const prefix = projectedPrefix(allPaneCards)
  const prefixKeys = useMemo(
    () => prefix && resolveExpandedCardKeys(prefix, transcriptView, paneStreamLike, expandedCardKeys, collapsedCardKeys, lightView, compactToolFailures),
    [prefix, transcriptView, paneStreamLike, expandedCardKeys, collapsedCardKeys, lightView, compactToolFailures],
  )
  const expandedKeys = useMemo(() => {
    // A directory with unique keys can answer a fold query directly.
    // Duplicate keys still need the ordinary union across all occurrences.
    const positions = scrollbackPositions(allPaneCards)
    if (positions?.unique) {
      const hasCard = (card: TuiTranscriptCard) =>
        cardFoldsByDefault(card, transcriptView, paneStreamLike, lightView, compactToolFailures)
          ? expandedCardKeys.has(card.key)
          : !collapsedCardKeys.has(card.key)
      return {
        hasCard,
        has: (key: string) => {
          const index = positions.first(key)
          return index !== undefined && hasCard(allPaneCards[index]!)
        },
      }
    }
    const tail = prefix ? allPaneCards.slice(prefix.length) : allPaneCards
    const keys = resolveExpandedCardKeys(tail, transcriptView, paneStreamLike, expandedCardKeys, collapsedCardKeys, lightView, compactToolFailures)
    if (!prefixKeys || !prefix) return keys
    // A duplicate in the tail can open an earlier card with the same key.
    // Keep set-union semantics and rebuild geometry in that case.
    const shared = !tail.some((card) => keys.has(card.key) && !prefixKeys.has(card.key) && firstCardIndex(prefix, card.key) >= 0)
    return { has: (key: string) => keys.has(key) || prefixKeys.has(key), prefixKeys: shared ? prefixKeys : undefined }
  }, [prefix, prefixKeys, allPaneCards, transcriptView, paneStreamLike, expandedCardKeys, collapsedCardKeys, lightView, compactToolFailures])
  // SCROLLBACK folds everything or nothing (e), with clicked exceptions.
  // Both belong to the view they were chosen in: another view starts folded the way it ships.
  const keepsExpansion = initialPosition?.expansionView === transcriptView
  const [expansionView, setExpansionView] = useState(transcriptView)
  const [scrollbackExpanded, setScrollbackExpanded] = useState(keepsExpansion && (initialPosition?.scrollbackExpanded ?? false))
  const [scrollbackToggledKeys, setScrollbackToggledKeys] = useState<ReadonlySet<string>>(
    () => new Set(keepsExpansion ? initialPosition?.scrollbackToggledKeys : undefined),
  )
  if (expansionView !== transcriptView) {
    setExpansionView(transcriptView)
    setScrollbackExpanded(false)
    setScrollbackToggledKeys(new Set())
  }
  const scrollbackSyncedCursorKeyRef = useRef<string | null>(null)
  const expansionRef = useRef({ expandedKeys, view: transcriptView, chatLike: paneStreamLike, foldAll: lightView, compactToolFailures })
  expansionRef.current = { expandedKeys, view: transcriptView, chatLike: paneStreamLike, foldAll: lightView, compactToolFailures }
  const cardsRef = useRef(allPaneCards)
  const nestedToolRef = useRef({ expanded: expandedKeys, cursors: agentToolCursorByGroupKey, select: onSelectAgentTool })
  nestedToolRef.current = { expanded: expandedKeys, cursors: agentToolCursorByGroupKey, select: onSelectAgentTool }
  const cursorKeyRef = useRef<string | null>(cursorKey)

  const paneScrollbackLike = viewSpec.cursor === 'none'
  const scrollbackRef = useRef(paneScrollbackLike)
  scrollbackRef.current = paneScrollbackLike
  const sessionRef = useRef(session)

  // Bookmarks are per session, so a pane loads its own set rather than
  // borrowing the reader's — and owns the toggle so the state stays local.
  const [bookmarkedKeys, setBookmarkedKeys] = useState<ReadonlySet<string>>(EMPTY_EXPANDED_KEYS)
  const bookmarkedKeysRef = useRef<ReadonlySet<string>>(bookmarkedKeys)
  useLayoutEffect(() => {
    cardsRef.current = allPaneCards
    cursorKeyRef.current = cursorKey
    sessionRef.current = session
    bookmarkedKeysRef.current = bookmarkedKeys
  }, [bookmarkedKeys, allPaneCards, cursorKey, session])
  useEffect(() => {
    let cancelled = false
    void readTuiSessionBookmarkIds({ sessionId: session.sessionId, provider: session.provider } as Session)
      .then((ids) => {
        if (!cancelled) setBookmarkedKeys(ids.length ? new Set(ids) : EMPTY_EXPANDED_KEYS)
      })
      .catch(() => {
        if (!cancelled) setBookmarkedKeys(EMPTY_EXPANDED_KEYS)
      })
    return () => {
      cancelled = true
    }
  }, [key, session.provider, session.sessionId])

  const navigationHandle = useRef<SplitPaneHandle | null>(null)
  // A cursor reveal can land at the bottom when the next prompt has a
  // short reply. That layout scroll must not be interpreted as a wheel
  // gesture that resumes following and skips to the newest prompt.
  const promptJumpRef = useRef<string | null>(null)
  const selectPaneCard = useCallback(
    (cardKey: string) => {
      setCursorKey(cardKey)
      onActivate(paneIndex)
    },
    [onActivate, paneIndex],
  )

  // A search hit can sit inside a grouped tool row; the row is what the cursor lands on.
  const cardMatches = (card: TuiTranscriptCard, query: string): boolean =>
    searchHaystack(card).includes(query) || ((card as AgentToolGroupCard).agentToolCards ?? []).some((tool) => searchHaystack(tool).includes(query))
  // The handle is registered once per pane index; every method reads through a
  // ref so it never goes stale as cards stream in.
  useEffect(() => {
    const maxScroll = (sb: ScrollBoxRenderable): number => Math.max(sb.scrollHeight - sb.viewport.height, 0)
    const scrollTo = (position: number, follow: boolean) => {
      const sb = scrollRef.current
      if (!sb) return
      sb.scrollTop = position
      setFollowTail(follow)
    }
    const cursorIndexNow = (): number => {
      const list = cardsRef.current
      const current = cursorKeyRef.current
      if (!current) return list.length - 1
      const found = firstCardIndex(list, current)
      return found >= 0 ? found : list.length - 1
    }
    // An explicit move is revealed, even onto the card scrolling parked it on.
    const jumpCursor = (cardKey: string) => {
      promptJumpRef.current = null
      scrollbackSyncedCursorKeyRef.current = null
      // Lightweight: a card older than what is loaded pages in, with a little above it.
      const { light, start } = lightRef.current
      if (light && start > 0) {
        const index = firstCardIndex(fullCardsRef.current, cardKey)
        if (index >= 0 && index < start) setLoadedCount((count) => count + start - index + 4)
      }
      setCursorKey(cardKey)
    }
    const loadEarlier = () => {
      if (lightRef.current.light && lightRef.current.start > 0) setLoadedCount((count) => count + SPLIT_PANE_CARD_WINDOW)
    }
    const handle: SplitPaneHandle = {
      frame: () => paneFrameRef.current,
      search: (rawQuery, direction) => {
        const query = rawQuery.trim().toLowerCase()
        if (!query) return 'none'
        if (indexedRef.current) return 'loading'
        // The whole transcript: a match outside the mounted window recenters it.
        const list = fullCardsRef.current
        const cursorAt = cursorKeyRef.current ? firstCardIndex(list, cursorKeyRef.current) : -1
        const from = cursorAt >= 0 ? cursorAt : list.length - 1
        for (let index = from + direction; index >= 0 && index < list.length; index += direction) {
          if (cardMatches(list[index]!, query)) {
            jumpCursor(list[index]!.key)
            setFollowTail(index === list.length - 1)
            return 'found'
          }
        }
        return 'none'
      },
      pageRows: () => Math.max((scrollRef.current?.viewport.height ?? 3) - 2, 1),
      scrollByRows: (rows) => {
        promptJumpRef.current = null
        const sb = scrollRef.current
        if (!sb) return
        const limit = maxScroll(sb)
        const next = clamp(sb.scrollTop + rows, 0, limit)
        sb.scrollTop = next
        settleScrollRef.current(sb, next, limit)
      },
      scrollToTop: () => {
        const sb = scrollRef.current
        if (!sb) return
        scrollTo(0, maxScroll(sb) === 0)
      },
      scrollToBottom: () => {
        const sb = scrollRef.current
        if (!sb) return
        scrollTo(maxScroll(sb), true)
      },
      moveCursor: (delta) => {
        const list = cardsRef.current
        if (list.length === 0) return
        // j/k step through the tools of an expanded group before leaving it.
        if (delta === 1 || delta === -1) {
          const group = list[cursorIndexNow()]
          const nested = nestedToolRef.current
          const tools = group && nested.expanded.has(group.key) ? agentToolCardsFor(group) : []
          if (tools.length > 0) {
            const at = tools.findIndex((tool) => tool.key === nested.cursors[group!.key])
            const target = at === -1 ? (delta > 0 ? 0 : -1) : at + delta
            if (target >= 0 && target < tools.length) {
              nested.select(group!.key, tools[target]!.key)
              return
            }
          }
        }
        const next = clamp(cursorIndexNow() + delta, 0, list.length - 1)
        const nextCard = list[next]
        if (!nextCard) return
        jumpCursor(nextCard.key)
        // Cursor at the last card means the reader is watching the tail again.
        setFollowTail(next === list.length - 1)
        // Walking onto the first loaded card loads the page before it.
        if (next === 0) loadEarlier()
      },
      cursorToEdge: (edge) => {
        const list = cardsRef.current
        if (list.length === 0) return
        const target = edge === 'first' ? list[0] : list[list.length - 1]
        if (!target) return
        jumpCursor(target.key)
        setFollowTail(edge === 'last')
        const sb = scrollRef.current
        if (sb) scrollTo(edge === 'first' ? 0 : maxScroll(sb), edge === 'last')
        if (edge === 'first') loadEarlier()
      },
      toggleFullOutputAtCursor: () => {
        const card = cardsRef.current[cursorIndexNow()]
        if (!card) return
        const nested = nestedToolRef.current
        const tools = nested.expanded.has(card.key) ? agentToolCardsFor(card) : []
        const selected = tools.find((tool) => tool.key === nested.cursors[card.key])
        toggleFullToolOutput((selected ?? card).key)
      },
      toggleExpandedAtCursor: (scope = 'selected') => {
        const list = cardsRef.current
        const card = list[cursorIndexNow()]
        if (!card) return
        const summaryPrefix = 'activity-summary:'
        if (card.key.startsWith(summaryPrefix)) {
          // The folded-activity row stands in for its turn: e on it unfolds the turn.
          const promptKey = card.key.slice(summaryPrefix.length)
          setFoldedTurns((previous) => {
            const next = new Set(previous)
            next.delete(promptKey)
            return next
          })
          return
        }
        if (card.role === 'user') {
          const index = list.indexOf(card)
          const liveTurn = runningRef.current && !list.slice(index + 1).some((item) => item.role === 'user')
          const hasActivity = list.slice(index + 1).findIndex((item) => item.role === 'user') !== 0
          // A live turn is never folded, and a prompt with no activity has nothing to fold:
          // e then keeps its old job of expanding the prompt card itself.
          if (
            !liveTurn &&
            hasActivity &&
            (foldedTurnsRef.current.has(card.key) || list.slice(index + 1).some((item) => item.category === 'technical' || item.thinkingTranscript))
          ) {
            setFollowTail(false)
            setFoldedTurns((previous) => {
              const next = new Set(previous)
              if (!next.delete(card.key)) next.add(card.key)
              return next
            })
            return
          }
        }
        jumpCursor(card.key)
        const { expandedKeys: open, view, chatLike, foldAll, compactToolFailures } = expansionRef.current
        const isExpanded = open.has(card.key)
        const toggle = (current: ReadonlySet<string>, add: boolean) => {
          if (current.has(card.key) === add) return current
          const next = new Set(current)
          if (add) next.add(card.key)
          else next.delete(card.key)
          return next
        }
        const nested = nestedToolRef.current
        const tool = scope === 'selected' && isExpanded ? agentToolCardsFor(card).find((item) => item.key === nested.cursors[card.key]) : undefined
        if (tool) {
          // A tool in an expanded group is open unless it was folded by name.
          setCollapsedCardKeys((current) => {
            const next = new Set(current)
            if (!next.delete(tool.key)) next.add(tool.key)
            return next
          })
          return
        }
        reportCardToolInteraction(card, !isExpanded, sessionRef.current)
        if (cardFoldsByDefault(card, view, chatLike, foldAll, compactToolFailures)) {
          setCollapsedCardKeys((current) => toggle(current, false))
          setExpandedCardKeys((current) => toggle(current, !isExpanded))
        } else {
          setExpandedCardKeys((current) => toggle(current, false))
          setCollapsedCardKeys((current) => toggle(current, isExpanded))
        }
      },
      isScrollback: () => scrollbackRef.current,
      mountedOutput: () => windowOutputRef.current,
      // Scrollback parks its hidden cursor on prose. Resolve review shortcuts
      // against the actual expanded cards in this pane, only on a diff key.
      visibleDiff: () => {
        const sb = scrollRef.current
        if (!sb) return null
        const { start, cardDisplayData } = windowOutputRef.current
        let best = null
        let bestHeight = 0
        for (const row of sb.content.getChildren()) {
          const node = readerRowCard(row as Renderable)
          if (!node) continue
          const height = Math.min(node.y + node.height, sb.viewport.y + sb.viewport.height) - Math.max(node.y, sb.viewport.y)
          if (height <= 0) continue
          const key = node.id.slice('card:'.length)
          const index = firstCardIndex(cardsRef.current, key)
          const card = cardsRef.current[index]
          const display = cardDisplayData[index - start]
          if (card?.category !== 'diff' || !display?.diffView || !node.findDescendantById(`expanded-diff-header:${key}`)) continue
          if (key === pointedDiffKey.current) return { card, display }
          if (key === cursorKeyRef.current || height > bestHeight) {
            best = { card, display }
            bestHeight = key === cursorKeyRef.current ? Infinity : height
          }
        }
        return best
      },
      jumpToKey: (cardKey, follow) => {
        jumpCursor(cardKey)
        setFollowTail(follow)
      },
      toggleScrollbackAll: () => {
        setScrollbackExpanded((current) => !current)
        setScrollbackToggledKeys(EMPTY_EXPANDED_KEYS)
      },
      collapseAll: () => {
        setExpandedCardKeys(EMPTY_EXPANDED_KEYS)
        setCollapsedCardKeys(new Set(cardsRef.current.map((card) => card.key)))
      },
      getCursorCard: () => cardsRef.current[cursorIndexNow()] ?? null,
      getSession: () => sessionRef.current,
      toggleBookmarkAtCursor: async () => {
        const card = cardsRef.current[cursorIndexNow()]
        if (!card) throw new Error('No message selected')
        if (card.key.startsWith('live-')) throw new Error('Cannot bookmark a streaming message')
        const target = sessionRef.current
        const adding = !bookmarkedKeysRef.current.has(card.key)
        setBookmarkedKeys((current) => {
          const next = new Set(current)
          if (adding) next.add(card.key)
          else next.delete(card.key)
          return next
        })
        try {
          const ids = await toggleTuiSessionBookmark(
            { sessionId: target.sessionId, provider: target.provider } as Session,
            card.key,
            adding,
            adding
              ? {
                  role: card.role,
                  label: card.role === 'user' ? 'user' : 'assistant',
                  preview: (card.compactSummary || card.searchText || '').replace(/\s+/g, ' ').trim().slice(0, 200) || undefined,
                  sessionTitle: formatSessionTitle(target) || undefined,
                  messageTimestamp: card.timestamp,
                }
              : undefined,
          )
          setBookmarkedKeys(new Set(ids))
        } catch (err) {
          // Roll the optimistic flip back so the gutter never lies.
          setBookmarkedKeys((current) => {
            const next = new Set(current)
            if (adding) next.delete(card.key)
            else next.add(card.key)
            return next
          })
          throw err
        }
        return adding
      },
    }
    navigationHandle.current = handle
    registerHandle(paneIndex, handle)
    return () => {
      navigationHandle.current = null
      registerHandle(paneIndex, null, handle)
    }
  }, [paneIndex, registerHandle])

  // Following the tail pins the bottom once the tail window has mounted — on
  // starting to follow and as cards arrive — as the reader does. Scrolling in
  // the key handler alone lands in the window that was mounted before.
  const prevFollowTailRef = useRef(followTail)
  const prevCardCountRef = useRef(allPaneCards.length)
  useLayoutEffect(() => {
    if (followTail && allPaneCards.length > 0 && (prevCardCountRef.current !== allPaneCards.length || !prevFollowTailRef.current)) {
      const sb = scrollRef.current
      sb?.scrollTo(sb.scrollHeight)
    }
    prevFollowTailRef.current = followTail
    prevCardCountRef.current = allPaneCards.length
  }, [followTail, allPaneCards.length])

  // Keep the cursor card in view as the cursor moves or new cards arrive.
  const paneRenderer = useRenderer()
  useEffect(() => {
    // Following, the bottom is pinned; a card not laid out yet would scroll to
    // where it was last measured, which for a freshly mounted tail is the top.
    if (!visible || !cursorKey || followTail || restoreHold.current) return
    // A cursor the scroll parked must not be revealed: that undoes the scroll.
    if (cursorKey === scrollbackSyncedCursorKeyRef.current) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const reveal = () => {
      // A pending correction moves the scroll at the next layout, and the rows are not where they will be.
      const pending = scrollFixupRef.current
      const sb = scrollRef.current
      if (!sb || (pending && pending.kind !== 'slide')) return false
      const top = cardRevealTop(sb, cursorKey)
      if (top !== null && top !== sb.scrollTop) sb.scrollTo(top)
      return true
    }
    const scroll = () => {
      unsubscribe()
      if (!reveal()) timer = setTimeout(scroll, 16)
    }
    const afterLayout = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(scroll, 0)
    }
    const unsubscribe = subscribeTranscriptEvent(paneRenderer.root, LayoutEvents.LAYOUT_CHANGED, afterLayout)
    reveal()
    timer = setTimeout(scroll, 50)
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [visible, cursorKey, allPaneCards, paneRenderer, followTail])

  // The viewport is restored from the store as it is when this runs, not as
  // it was at mount: a window that moved (floated, docked) remounts before
  // its previous instance has written where it was.
  const paneRestored = useRef(false)
  const restoreHold = useRef(Boolean(initialPosition && !followTail))
  const blockRestore = useRef<TranscriptBlockRestore | null>(
    initialPosition?.blockAnchorKey ? { id: initialPosition.blockAnchorKey, offset: initialPosition.blockAnchorOffset ?? 0 } : null,
  )
  useEffect(() => {
    if (!visible || status === 'loading' || paneRestored.current || !allPaneCards.length) return
    if (followTail) {
      paneRestored.current = true
      restoreHold.current = false
      blockRestore.current = null
      return
    }
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const restore = () => {
      const sb = scrollRef.current
      const position = positions.current.get(key) ?? initialPosition
      const saved = position?.scrollTop ?? initialScrollTop
      if (!sb || saved == null) {
        restoreHold.current = false
        blockRestore.current = null
        return
      }
      let anchor = position?.anchorKey ? findReaderCard(sb.content, `card:${position.anchorKey}`) : undefined
      if (!anchor && position?.anchorKey && tries++ < 120) {
        const index = firstCardIndex(allPaneCards, position.anchorKey)
        if (index >= 0) {
          windowStore.set(Math.max(0, index - 2))
          timer = setTimeout(restore, READER_FIXUP_RETRY_MS)
          return
        }
      }
      const block = anchor && blockRestore.current ? anchor.findDescendantById(blockRestore.current.id) : undefined
      const loading = anchor?.findDescendantById('transcript-block-loading')
      if (((blockRestore.current && !block) || loading || !windowGaugeRef.current.settled) && tries++ < 120) {
        timer = setTimeout(restore, READER_FIXUP_RETRY_MS)
        return
      }
      const target =
        block && block.height > 0
          ? block.y - sb.content.y - (blockRestore.current?.offset ?? 0)
          : anchor && anchor.height > 0
            ? anchor.y - sb.content.y - position!.anchorOffset
            : saved
      sb.scrollTo(Math.max(0, target))
      blockRestore.current = null
      paneRestored.current = true
      restoreHold.current = false
    }
    timer = setTimeout(restore, READER_FIXUP_RETRY_MS)
    return () => clearTimeout(timer)
  }, [visible, status, allPaneCards, followTail])
  // What the reader keeps about a transcript is written through as it
  // changes, so a remount (a window moving) starts from it.
  useEffect(() => {
    const sb = scrollRef.current
    const previous =
      positions.current.get(key) ??
      (sb
        ? {
            ...transcriptViewportPosition(sb),
            windowStart: windowGaugeRef.current.start,
            state: { followTail, cursorKey, topKey: null, expandedKeys: [], collapsedKeys: [] },
          }
        : null)
    if (!previous) return
    rememberTranscriptWindowPosition(positions.current, key, {
      ...previous,
      state: { ...previous.state, followTail, cursorKey, expandedKeys: [...expandedCardKeys], collapsedKeys: [...collapsedCardKeys] },
      scrollbackExpanded,
      expansionView: transcriptView,
      scrollbackToggledKeys: [...scrollbackToggledKeys],
      loadedCount,
    })
  }, [followTail, cursorKey, expandedCardKeys, collapsedCardKeys, scrollbackExpanded, scrollbackToggledKeys, transcriptView, loadedCount])

  useLayoutEffect(() => {
    const hasCards = cards.length > 0
    capturePanePositionRef.current = () => {
      const sb = scrollRef.current
      if (
        !visible ||
        !sb ||
        sb.viewport.height <= 0 ||
        sb.viewport.width <= 0 ||
        status === 'loading' ||
        !hasCards ||
        (!followTail && !paneRestored.current && initialScrollTop !== null)
      )
        return
      const viewport = transcriptViewportPosition(sb)
      const previous = positions.current.get(key)
      rememberTranscriptWindowPosition(positions.current, key, {
        ...previous,
        ...viewport,
        state: {
          followTail: followTail && sb.scrollTop >= Math.max(0, sb.scrollHeight - sb.viewport.height) - 1,
          cursorKey,
          topKey: viewport.anchorKey,
          expandedKeys: [...expandedCardKeys],
          collapsedKeys: [...collapsedCardKeys],
        },
        windowStart: windowGaugeRef.current.start,
        scrollbackExpanded,
        expansionView: transcriptView,
        scrollbackToggledKeys: [...scrollbackToggledKeys],
        loadedCount,
      })
    }
  })

  // Keep the last *visible commit*, not the closure from the first mount:
  // follow-tail and folding may have changed many times before this hides.
  const lastVisibleCaptureRef = useRef(() => {})
  useLayoutEffect(() => {
    if (visible) lastVisibleCaptureRef.current = capturePanePositionRef.current
  })
  useLayoutEffect(() => {
    if (!visible) return
    return () => {
      lastVisibleCaptureRef.current()
      lastVisibleCaptureRef.current = () => {}
      // A retained window keeps its bookmark while its cards are released.
      const saved = positions.current.get(key)
      paneRestored.current = false
      restoreHold.current = Boolean(saved && !saved.state.followTail)
      blockRestore.current = saved?.blockAnchorKey ? { id: saved.blockAnchorKey, offset: saved.blockAnchorOffset ?? 0 } : null
    }
  }, [visible])

  // SCROLLBACK folds with the mouse: a click on a folded tool row or group
  // expands it. Like a link it acts on mouse UP with the pointer unmoved, so a
  // drag is still a text selection. Folding again takes a click on the item's
  // first row only — an expanded diff has its own click targets below it.
  const transcriptCardAtMouse = (event: MouseEvent): Renderable | undefined => {
    const sb = scrollRef.current
    if (!sb) return undefined
    // Native hit testing already resolves overlap at zero-height and clipped
    // rows. Walk out to the group card so nested tool folding still works.
    let target: Renderable | undefined
    for (let node = event.target; node && node !== sb; node = node.parent) {
      if (node.id?.startsWith('card:')) target = node
    }
    if (target) return target
    for (const row of sb.content.getChildren()) {
      const card = readerRowCard(row as Renderable)
      if (card && event.y >= card.y && event.y < card.y + card.height) return card
    }
    return undefined
  }
  const transcriptPressRef = useRef<{ x: number; y: number; card?: Renderable } | null>(null)
  const pressTranscript = (event: MouseEvent) => {
    clearTranscriptHover()
    transcriptPressRef.current = event.button === 0 ? { x: event.x, y: event.y, card: transcriptCardAtMouse(event) } : null
    if (transcriptPressRef.current?.card) pointedDiffKey.current = transcriptPressRef.current.card.id.slice('card:'.length)
    onTranscriptPress(event)
  }
  // Hover marks what a click would fold or open. It paints the renderable
  // directly: a React state here would re-render the window per pointer move.
  const hoveredRowRef = useRef<ReturnType<typeof paintReaderHover>>(null)
  const clearTranscriptHover = () => {
    const hovered = hoveredRowRef.current
    hoveredRowRef.current = null
    hovered?.restore()
  }
  useEffect(() => clearTranscriptHover, [])
  const expandedDiffHeaderAt = (event: MouseEvent) => {
    for (let node = event.target; node; node = node.parent) {
      if (node.id?.startsWith('expanded-diff-header:')) return node
      if (node === scrollRef.current) break
    }
    return null
  }
  const hoverTranscript = (event: MouseEvent) => {
    if ((!paneScrollbackLike && !paneStreamLike) || event.isDragging) return clearTranscriptHover()
    const expandedHeader = expandedDiffHeaderAt(event)
    if (expandedHeader) pointedDiffKey.current = expandedHeader.id.slice('expanded-diff-header:'.length)
    if (!paneScrollbackLike && !expandedHeader) return clearTranscriptHover()
    const hit = transcriptCardAtMouse(event)
    let target: Renderable | undefined
    if (hit) {
      const cardKey = hit.id.slice('card:'.length)
      const card = allPaneCards[firstCardIndex(allPaneCards, cardKey)]
      if (card?.category === 'diff') {
        if (event.y === hit.y) {
          const header = hit.findDescendantById(`expanded-diff-header:${cardKey}`)
          if (header && event.y === header.y && event.x >= header.x && event.x < header.x + header.width) target = header
        }
        if (!target && paneScrollbackLike && !windowOutputRef.current.scrollbackExpandedKeys?.has(cardKey)) {
          target = hit.findDescendantById(`collapsed-diff-header:${cardKey}`) ?? undefined
        }
      } else if (card && paneScrollbackLike) {
        const toolRow = findToolRow(hit, event.y)
        if (toolRow && toolRow.key !== cardKey) target = toolRow.open && event.y !== toolRow.y ? undefined : toolRow.node
        else if (card.asyncQuestions?.length || card.autoFold || agentToolCardsFor(card).length > 0) target = hit
      }
    }
    if (hoveredRowRef.current?.node === target) return
    clearTranscriptHover()
    if (!target) return
    const color =
      target.id.startsWith('collapsed-diff-header:') || target.id.startsWith('expanded-diff-header:')
        ? diffHoverBackground(theme.surface, theme)
        : (mixHexColor(theme.cyan, theme.surface, 0.14) ?? theme.surface3)
    hoveredRowRef.current = paintReaderHover(target, color)
  }
  const releaseTranscript = (event: MouseEvent) => {
    const press = transcriptPressRef.current
    transcriptPressRef.current = null
    if (onTranscriptRelease(event, session)) return
    if ((!paneScrollbackLike && !paneStreamLike) || event.button !== 0 || !press || press.x !== event.x || press.y !== event.y) return
    if (!paneScrollbackLike && !expandedDiffHeaderAt(event)) return
    const hit = press.card ?? transcriptCardAtMouse(event)
    if (!hit) return
    const cardKey = hit.id.slice('card:'.length)
    const card = allPaneCards[firstCardIndex(allPaneCards, cardKey)]
    if (!paneScrollbackLike) {
      if (card?.category !== 'diff' || event.y !== hit.y) return
      const header = hit.findDescendantById(`expanded-diff-header:${cardKey}`)
      if (!header || event.y !== header.y || event.x < header.x || event.x >= header.x + header.width) return
      setFollowTail(false)
      setExpandedCardKeys((current) => {
        const next = new Set(current)
        next.delete(cardKey)
        return next
      })
      setCollapsedCardKeys((current) => new Set(current).add(cardKey))
      return
    }
    // One tool row of a group folds or opens on its own; a click on its body, below the first row, is left alone.
    const toolRow = findToolRow(hit, event.y)
    if (toolRow && card && toolRow.key !== cardKey) {
      if (toolRow.open && event.y !== toolRow.y) return
      if (followTail) {
        scrollbackSyncedCursorKeyRef.current = cardKey
        setCursorKey(cardKey)
        setFollowTail(false)
      }
      setScrollbackToggledKeys((current) => {
        const next = new Set(current)
        if (!next.delete(toolRow.key)) next.add(toolRow.key)
        return next
      })
      return
    }
    if (card?.asyncQuestions?.length) {
      onOpenAsyncQuestions(session, card)
      return
    }
    if (!card || !(card.autoFold || agentToolCardsFor(card).length > 0)) return
    if (windowOutputRef.current.scrollbackExpandedKeys?.has(cardKey)) {
      const header = card.category === 'diff' ? hit.findDescendantById(`expanded-diff-header:${cardKey}`) : null
      if (header ? event.y !== header.y || event.x < header.x || event.x >= header.x + header.width : event.y !== hit.y) return
    }
    // At the tail the view sticks to the bottom, so the rows a click unfolds
    // would push the clicked row up and away. Let go of the tail first.
    if (followTail) {
      scrollbackSyncedCursorKeyRef.current = cardKey
      setCursorKey(cardKey)
      setFollowTail(false)
    }
    setScrollbackToggledKeys((current) => {
      const next = new Set(current)
      if (!next.delete(cardKey)) next.add(cardKey)
      return next
    })
  }
  // Lightweight panes mount a suffix. Navigate the whole loaded history so
  // jumpCursor can page older turns in, even if the suffix has no prompt.
  const navigationCards = lightStart > 0 ? fullPaneCards : allPaneCards
  const stickyKey = useStickyPromptKey(
    scrollRef,
    allPaneCards,
    visible && (viewSpec.promptNavigation || (stickyHeaders && !lightView)),
    viewSpec.promptNavigation,
    viewSpec.promptNavigation && !followTail ? cursorKey : null,
  )
  const navigationKey = viewSpec.promptNavigation ? (stickyKey ?? cursorKey) : cursorKey
  const turnFooter = useMemo(
    () =>
      !running && viewSpec.completedTurnHint && !(viewSpec.timingBeforeReply && viewPlainTurnSummary(viewSpec) && isFinalReply(allPaneCards.at(-1)))
        ? streamCompletedTurnHint(allPaneCards, viewPlainTurnSummary(viewSpec), viewSpec.timeFormat)
        : null,
    [running, viewSpec.timingBeforeReply, viewSpec.completedTurnHint, viewSpec.turnBoundaries, viewSpec.timeFormat, viewSpec.wording, allPaneCards],
  )
  const stickyCard = stickyKey ? (allPaneCards[firstCardIndex(allPaneCards, stickyKey)] ?? null) : null

  // Focus changes intentionally do not touch cursorKey, followTail, or the
  // scrollbox. Each pane owns its viewport, so cycling reader → pane → pane
  // returns to the exact card and offset that pane had before losing focus.

  // The view may hide the scrollbar (and with it the markers drawn on its track).
  const scrollbarVisible = viewSpec.scrollbar !== 'hidden'
  const scrollbarOptions = useMemo(
    // Clear the visibility override when the view allows the bar to follow overflow again.
    // Its thumb is painted in the track's colour: the scrollbox measures only the mounted card window,
    // so TranscriptScrollbar draws the thumb over the gutter on the whole transcript's scale instead.
    () => ({ visible: scrollbarVisible ? undefined : false, trackOptions: { foregroundColor: theme.surface2, backgroundColor: theme.surface2 } }),
    [theme.surface2, scrollbarVisible],
  )

  const accent = transcriptAccent('assistant', session.provider ?? undefined)
  // A frameless window lends its border's two columns and rows to the transcript.
  const frameExtent = frameless ? 0 : 2
  const innerWidth = Math.max(width - 2 - frameExtent, 12)
  const showRunningRow = running && allPaneCards.length > 0 && !(selected && viewSpec.workingAnimation === 'status-text')
  const waitingAgents = useDerived([liveSubagentsCell], () => {
    if (!viewSpec.agentWaiting || running || hasLiveText) return 0
    const entry = subagentSessionOf(liveSubagentsCell.get(), session)
    // A turn another program runs is over once its transcript ends in a reply.
    return !entry || (entry.external && !isFinalReply(allPaneCards.findLast((card) => !card.subagentDepth))) ? 0 : entry.agents.length
  })
  const statusRowCount = hasLiveText || showRunningRow || waitingAgents ? 1 : 0
  // Exact row budget, or the frame shrinks: border (2) + meta row (1) + the
  // body box's own paddingBottom (1) + the optional live row + one action row.
  // The action row is reserved in every pane so focus never changes viewport
  // height or the meaning of its stored scrollTop.
  // The reader's trailing chrome (CHAT's composer bar), in the window showing the selected transcript.
  // Lightweight windows draw no view header: the title already names the session.
  const header = visible && chromeHost && !lightView ? selectedWindowHeader : null
  const footer = visible && chromeHost ? selectedWindowFooter : null
  const headerRows = useWindowChromeRows(header)
  const footerRows = useWindowChromeRows(footer)
  // The Session insights plugin owns the track markers and the task strip.
  const insightsOn = !useDisabledPlugins().has('session-insights')
  const markersOn = insightsOn && viewSpec.scrollbar === 'markers'
  const taskStrip = useMemo(
    () => (!insightsOn ? null : range?.directory ? range.directory.task : latestTaskStrip(allPaneCards)),
    [insightsOn, allPaneCards, range],
  )
  const [taskStripOpen, setTaskStripOpen] = useState(false)
  const stripRows = taskStripRows(taskStrip, taskStripOpen)
  const navigationRows =
    viewSpec.promptNavigation && allPaneCards.length ? promptNavigationRows(Math.max(20, innerWidth - (frameless ? FULLSCREEN_EXIT_WIDTH : 0))) : 0
  const subagents = useMemo(
    () => (viewSpec.agentList === 'strip' ? latestTurnSubagents(allPaneCards, running) : []),
    [allPaneCards, running, viewSpec.agentList],
  )
  const subagentRows = subagents.length ? 1 : 0
  const [earlierLoading, setEarlierLoading] = useState(false)
  const earlierSource = persistedPaneDetail && rawDocument(persistedPaneDetail)
  const canLoadEarlier = useMemo(
    () => range?.earlierHidden || (earlierSource && hasUnloadedEarlierHistory(session, () => earlierSource.compacted)),
    [range, earlierSource, session, earlierLoading],
  )
  const laterParts = useMemo(() => wantedTuiEarlierHistory(session)?.from ?? 0, [session, range, persistedPaneDetail, earlierLoading])
  const earlierRows = canLoadEarlier || laterParts || earlierLoading ? 1 : 0
  const gapLeft = useRef<{ gap: string; above: string } | null>(null)
  const moveHistory = useStableEvent((direction: HistoryDirection) => {
    // From the row that stands for what was put away, reading goes on with what takes its place.
    const gap = direction === 'later' ? allPaneCards.findIndex((card) => card.key.startsWith(`${HISTORY_GAP}:`)) : -1
    const row = gap > 0 ? scrollRef.current && findReaderCard(scrollRef.current.content, `card:${allPaneCards[gap]!.key}`) : undefined
    const view = scrollRef.current?.viewport
    gapLeft.current =
      row && view && row.y < view.y + view.height && row.y + row.height > view.y ? { gap: allPaneCards[gap]!.key, above: allPaneCards[gap - 1]!.key } : null
    setEarlierLoading(true)
    void onLoadEarlier(session, direction).finally(() => setEarlierLoading(false))
  })
  const bodyRows = Math.max(
    calculateSplitPaneBodyRows(height + 2 - frameExtent, statusRowCount) - headerRows - footerRows - stripRows - navigationRows - subagentRows - earlierRows,
    1,
  )
  const windowGaugeRef = useRef<ReaderWindowGauge>({ start: 0, end: 0, total: 0, settled: true })
  // The window holding the selected transcript reports its card window, which
  // is what `tui:inputperf`'s cards column reads.
  useEffect(
    () =>
      visible && chromeHost
        ? registerTuiMetricsGauge(() => ({
            readerWindowStart: windowGaugeRef.current.start,
            readerWindowEnd: windowGaugeRef.current.end,
            readerWindowTotal: windowGaugeRef.current.total,
          }))
        : undefined,
    [visible, chromeHost],
  )
  const windowOutputRef = useRef<ReaderWindowOutput>({ start: 0, cardDisplayData: [], scrollbackExpandedKeys: null })
  const scrollFixupRef = useRef<ReaderScrollFixup | null>(null)
  const cursorIndex = useMemo(() => (cursorKey ? firstCardIndex(allPaneCards, cursorKey) : allPaneCards.length - 1), [allPaneCards, cursorKey])
  useEffect(() => {
    onCursorChange?.(cursorKey)
  }, [onCursorChange, cursorKey])
  useEffect(() => {
    onFollowChange?.(followTail)
  }, [onFollowChange, followTail])
  const searchMatchIndexes = useMemo(() => transcriptSearchMatches(allPaneCards, searchQuery), [allPaneCards, searchQuery])
  const activeMatch = activeSearchKey ? searchMatchIndexes.findIndex((index) => allPaneCards[index]?.key === activeSearchKey) : -1
  // A scroll is the reading position: at the bottom it follows the tail again,
  // elsewhere it parks the invisible cursor on what is on screen.
  const settleScrollRef = useRef((_sb: ScrollBoxRenderable, _top: number, _limit: number) => {})
  settleScrollRef.current = (sb, scrollTop, limit) => {
    if (scrollTop >= limit && windowGaugeRef.current.end >= allPaneCards.length) {
      setFollowTail(true)
      return
    }
    setFollowTail(false)
    if (!paneScrollbackLike) return
    const parked = scrollbackParkedCursorKey(sb, scrollTop, cursorKey)
    if (parked) {
      scrollbackSyncedCursorKeyRef.current = parked
      setCursorKey(parked)
    }
  }
  // SCROLLBACK wheel: the scrollbox emits no scroll events, so observe frames for a
  // scroll the keys did not make. While following, only scrollTop going DOWN
  // in value under content that did not shrink is the user — a growing reply
  // sits above the bottom for a frame before sticky scroll catches up.
  useEffect(() => {
    if (!visible || !paneScrollbackLike) return undefined
    let lastTop = -1
    let lastHeight = 0
    const read = () => {
      if (scrollFixupRef.current || restoreHold.current) return
      const sb = scrollRef.current
      if (!sb) return
      const { scrollTop, scrollHeight } = sb
      // A newly detached pane may still have the old bottom geometry until layout.
      const moved = lastTop >= 0 && (followTail ? scrollTop < lastTop && scrollHeight >= lastHeight : scrollTop !== lastTop)
      lastTop = scrollTop
      lastHeight = scrollHeight
      if (moved && (!promptJumpRef.current || promptJumpRef.current !== cursorKeyRef.current))
        settleScrollRef.current(sb, scrollTop, Math.max(scrollHeight - sb.viewport.height, 0))
    }
    read()
    return subscribeTranscriptEvent(paneRenderer, 'frame', read)
  }, [visible, paneScrollbackLike, followTail, paneRenderer])
  // Focused or scrolled since it opened. Until then only what is on screen, and a screen above it, is worth mounting.
  const [read, setRead] = useState(focused)
  if (focused && !read) setRead(true)
  const onRead = useStableEvent(() => setRead(true))
  useReaderWindowSliding({
    onRead,
    store: windowStore,
    scrollRef,
    gaugeRef: windowGaugeRef,
    fixupRef: scrollFixupRef,
    cards: allPaneCards,
    cursorKey,
    cursorIndex,
    followTail,
    setFollowTail,
    active: visible,
    holdRef: restoreHold,
    scrollbackSyncedKeyRef: paneScrollbackLike ? scrollbackSyncedCursorKeyRef : undefined,
  })
  useEffect(() => {
    const left = gapLeft.current
    if (!left || firstCardIndex(allPaneCards, left.gap) >= 0) return
    gapLeft.current = null
    const next = allPaneCards[firstCardIndex(allPaneCards, left.above) + 1]
    if (next) navigationHandle.current?.jumpToKey(next.key, false)
  }, [allPaneCards])
  const jumpToMarker = useStableEvent((cardKey: string) => {
    onActivate(paneIndex)
    navigationHandle.current?.jumpToKey(cardKey, false)
  })
  const jumpToPrompt = useStableEvent((cardKey: string) => {
    jumpToMarker(cardKey)
    promptJumpRef.current = cardKey
    // Re-selecting the cursor after a manual scroll won't fire its effect.
    if (cursorKeyRef.current === cardKey) scrollRef.current?.scrollChildIntoView(`card:${cardKey}`)
  })
  // A scrollbar press or drag: scroll straight to a mounted card's row; an unmounted one is jumped to
  // (the window slides to it), and the drag's next move lands precisely once it is mounted.
  const seekScrollbar = useStableEvent((index: number, offset: number) => {
    onActivate(paneIndex)
    promptJumpRef.current = null
    const card = allPaneCards[index]
    const sb = scrollRef.current
    if (!card || !sb) return
    const row = findReaderCard(sb.content, `card:${card.key}`)
    if (!row) {
      navigationHandle.current?.jumpToKey(card.key, false)
      return
    }
    const top = row.y - sb.content.y + offset
    const limit = Math.max(sb.scrollHeight - sb.viewport.height, 0)
    sb.scrollTo(Math.max(0, Math.min(top, limit)))
    settleScrollRef.current(sb, sb.scrollTop, limit)
  })
  const thinkingFullKeys = useMemo(
    () =>
      thinkingMode ? new Set(allPaneCards.filter((card) => card.lines.some((line) => line.tone === 'thinking')).map((card) => card.key)) : EMPTY_EXPANDED_KEYS,
    [allPaneCards, thinkingMode],
  )
  const since = useSinceYouLeft({
    sessionKey: key,
    cards: allPaneCards,
    ready: status !== 'loading' && status !== 'error',
    reading: visible && followTail,
    seenAt: session.inbox?.seenAt ?? 0,
  })
  const sinceIndex = useMemo(() => (since ? firstCardIndex(allPaneCards, since.cardKey) : -1), [allPaneCards, since])
  const openOutline = useStableEvent(() => {
    const rows = turnOutlineRows(navigationCards, promptNavigationPreview)
    if (!rows.length) return
    const { current } = promptNavigationState(navigationCards, navigationKey, followTail)
    openTurnOutline({
      owner: key,
      rows,
      index: current,
      partial: hiddenCount > lightStart,
      onJump: jumpToPrompt,
    })
  })
  const selectedWindow = useStableEvent(() => selected)
  useEffect(
    () =>
      visible
        ? registerTranscriptWindow({
            selected: selectedWindow,
            has: (cardKey) => cardsRef.current.some((card) => card.key === cardKey),
            jumpToKey: (cardKey) => navigationHandle.current?.jumpToKey(cardKey, false),
            session: () => sessionRef.current,
            openOutline,
          })
        : undefined,
    [visible, selectedWindow, openOutline],
  )
  useEffect(() => () => closeTurnOutline(key), [key, visible])
  const openStripEntry = useStableEvent((entry: SubagentStripEntry) => {
    if (entry.threadId) openSubagent(sessionRef.current, { path: entry.name, threadId: entry.threadId, kind: 'interacted' })
  })
  const activatePaneDiffHover = useCallback(
    (anchor: string, active?: boolean) => diffControls.activateDiffHover(anchor, { namespace: key, scrollTop: scrollRef.current?.scrollTop ?? null }, active),
    [diffControls.activateDiffHover, key],
  )
  const openPaneDiffNote = useCallback(
    (selection: SelectedLineRange, cardKey?: string) => diffControls.openDiffNote(key, selection, cardKey),
    [diffControls.openDiffNote, key],
  )
  const sendPaneDiffNote = useCallback(
    (...args: Parameters<TranscriptWindowInputs['sendDiffNoteToComposer']>) => diffControls.sendDiffNoteToComposer(key, ...args),
    [diffControls.sendDiffNoteToComposer, key],
  )
  const windowInputs: TranscriptWindowInputs = {
    // In a grid, focus alone: what each pane was read for once is most of what the grid mounts.
    viewportRows: bodyRows,
    read: read && (paneCount <= 2 || focused),
    resident: scrollbackPage?.resident,
    paneCount,
    blockRestore,
    visibleTranscriptCards: allPaneCards,
    windowStore,
    followTail,
    isScrollbackView: paneScrollbackLike,
    scrollbackExpanded,
    scrollbackToggledKeys,
    resolvedExpandedKeys: expandedKeys,
    thinkingFullKeys,
    expandedCardKeys,
    collapsedCardKeys,
    transcriptView,
    viewSpec,
    focused,
    isPreviewMode: false,
    isChatLikeView: paneStreamLike,
    isContinuousView: viewSpec.messageLayout === 'continuous',
    groupedToolView: viewSpec.toolGrouping !== 'none' || viewSpec.toolRows === 'compact-counts',
    liveCardCount: liveCards.length,
    turnRunning: running,
    resumeMarkerIndex: -1,
    unreadBoundaryIndex: sinceIndex,
    pendingNewCount: 0,
    unreadLabel: since?.label,
    provider: session.provider ?? 'claude',
    shouldEnableSyntaxHighlighting,
    searchMatches: searchMatchIndexes,
    searchMatchIndex: Math.max(activeMatch, 0),
    bookmarkKeys: bookmarkedKeys,
    agentToolCursorByGroupKey,
    transcriptCursorKey: cursorKey,
    cursorIndex,
    sessionKey: key,
    readerWindowGaugeRef: windowGaugeRef,
    readerWindowOutputRef: windowOutputRef,
    readerScrollFixupRef: scrollFixupRef,
    transcriptScrollRef: scrollRef,
    theme,
    densityState,
    syntaxStyle,
    rightPaneWidth: width + 2 - frameExtent,
    onSelectCard: selectPaneCard,
    thinkingMode,
    diffLayout,
    imessageStyle,
    transcriptWidth,
    onSelectAgentTool,
    ...diffControls,
    noteNamespace: key,
    activateDiffHover: activatePaneDiffHover,
    openDiffNote: openPaneDiffNote,
    sendDiffNoteToComposer: sendPaneDiffNote,
    linkCwd: session.cwd ?? undefined,
  }

  return (
    <SectionFrame
      theme={theme}
      width={width}
      height={height}
      border={frameless ? [] : ['top', 'left', 'right', 'bottom']}
      borderStyle="single"
      // Focused frame lights in the provider accent, exactly like the reader
      // and sidebar — one visual language for "this pane has the keyboard".
      borderColor={focused ? theme.cyan : theme.border}
      focused={focused}
      backgroundColor={theme.surface}
      flexDirection="column"
      // Number the frame whenever more than one is mounted: ⌃B 1/⌃B 2 jump
      // straight to a pane, and nothing else on screen says which is which.
      // The title carries what the pane's own header row used to: which
      // session, and the state worth knowing without focusing it.
      title={
        frameless
          ? undefined
          : fitText(
              joinMeta([
                attentionBadge,
                coordinatorLabel,
                paneCount > 1 ? `${paneNumber} · ${formatSessionTitle(session)}` : viewSpec.singlePaneTitle || !tabbed ? formatSessionTitle(session) : null,
                running ? 'running' : null,
                followTail ? null : 'paused',
              ]),
              Math.max(width - 4, 8),
              // fitText pads to width; padding would paint over the border.
            ).trimEnd()
      }
      titleColor={
        attentionBadge?.includes('?')
          ? theme.amber
          : attentionBadge?.includes('! error')
            ? theme.red
            : attentionBadge
              ? theme.cyan
              : running
                ? theme.green
                : accent
      }
      ref={paneFrameRef}
      id={selected && visible ? 'transcript-reader' : undefined}
      onMouseDown={(event) => {
        if (event.button === 2) {
          onActivate(paneIndex)
          onContextMenu(session, 'pane', event, paneIndex)
          return
        }
        if (event.button !== 0) return
        onActivate(paneIndex)
        // The title row drags a window; a double-click zooms a tiled frame.
        if (paneFrameRef.current && event.y === paneFrameRef.current.y) {
          // A floating window's title moves it.
          if (paneIndex === FLOATING_PANE_INDEX) {
            floatGesture.start(event)
            return
          }
          if (isDoubleClick(titleClickRef, event)) {
            onPromotePane(session)
            return
          }
          sessionDrag.press(session, paneIndex, event)
        }
      }}
      onMouseDrag={(event) => (paneIndex === FLOATING_PANE_INDEX ? floatGesture.move(event) : sessionDrag.move(event))}
      onMouseUp={(event) => (paneIndex === FLOATING_PANE_INDEX ? floatGesture.end(event) : sessionDrag.release(event))}
    >
      <box position="absolute" top={-1} right={1} height={1} flexDirection="row" zIndex={3} visible={!frameless}>
        <WindowButton
          id={selected ? 'reader-window-menu' : `split-pane-menu:${paneIndex}`}
          label=" ≡ "
          theme={theme}
          onPress={(point) => onContextMenu(session, 'pane', point, paneIndex)}
        />
        <WindowButton id={selected ? 'reader-window-layout' : `split-pane-layout:${paneIndex}`} label=" ⊞ layout " theme={theme} onPress={onOpenLayout} />
        <WindowButton id={selected ? 'reader-window-fullscreen' : `split-pane-promote:${paneIndex}`} label=" ⤢ " theme={theme} onPress={promoteThisPane} />
        <WindowButton id={selected ? 'reader-window-close' : `split-pane-close:${paneIndex}`} label=" × " theme={theme} tone="danger" onPress={closeThisPane} />
      </box>
      {header ? <WindowChromeOutlet store={header} width={width} /> : null}
      {navigationRows ? (
        <PromptNavigation
          cards={navigationCards}
          currentKey={navigationKey}
          following={followTail}
          width={innerWidth}
          reserveRight={frameless ? FULLSCREEN_EXIT_WIDTH : 0}
          theme={theme}
          onOutline={openOutline}
          onJump={jumpToPrompt}
          onLatest={() => {
            onActivate(paneIndex)
            navigationHandle.current?.cursorToEdge('last')
          }}
        />
      ) : null}
      {earlierRows ? (
        <EarlierHistoryStrip
          width={innerWidth}
          theme={theme}
          loading={earlierLoading}
          earlier={!!canLoadEarlier}
          laterParts={laterParts}
          onMove={moveHistory}
        />
      ) : null}
      {subagentRows ? (
        <SubagentStrip
          entries={subagents}
          width={innerWidth}
          theme={theme}
          onOpen={openStripEntry}
          glyphs={viewSpec.subagentGlyphs}
          iconSet={viewSpec.transcriptIconSet ?? viewSpec.iconSet}
        />
      ) : null}
      <box flexGrow={1} paddingX={1} overflow="hidden">
        {status === 'error' ? (
          <text fg={theme.red} wrapMode="none">
            {fitText(error ?? 'Failed to load transcript', innerWidth)}
          </text>
        ) : status === 'loading' && allPaneCards.length === 0 ? (
          <Spinner label={fitText('Loading…', innerWidth)} fg={theme.dim} />
        ) : allPaneCards.length === 0 && viewSpec.centerWelcome ? (
          <box width="100%" height={bodyRows} alignItems="center" justifyContent="center">
            <text fg={theme.text} wrapMode="none">
              {fitText(`What should we build in ${session.cwd?.split(/[\/]/).filter(Boolean).at(-1) || 'this project'}?`, innerWidth)}
            </text>
          </box>
        ) : allPaneCards.length === 0 ? (
          <text fg={theme.dim} wrapMode="none">
            {fitText('No messages yet', innerWidth)}
          </text>
        ) : (
          <scrollbox
            ref={scrollRef}
            id={selected && visible ? 'transcript-scroll' : `split-scroll:${paneIndex}`}
            style={{ height: bodyRows }}
            backgroundColor={theme.surface}
            // Sticky only while the pane is still following: once the reader
            // scrolls it up, new cards must not yank the view back down.
            stickyScroll={followTail && viewSpec.followOutput === 'follow'}
            stickyStart="bottom"
            scrollY
            scrollAcceleration={messageScrollAccel(viewSpec.wheelScroll)}
            viewportCulling
            scrollbarOptions={scrollbarOptions}
            onMouseScroll={() => {
              promptJumpRef.current = null
            }}
            onMouseDown={pressTranscript}
            onMouseUp={releaseTranscript}
            onMouseOver={hoverTranscript}
            onMouseMove={hoverTranscript}
            onMouseOut={clearTranscriptHover}
          >
            <TuiErrorBoundary>
              {hiddenCount > 0 ? (
                <box key="split-earlier-hint" paddingX={1}>
                  <text fg={theme.dim} wrapMode="none">
                    {fitText(earlierMessagesText(hiddenCount, 'k/g to load'), Math.max(innerWidth - 2, 8))}
                  </text>
                </box>
              ) : null}
              <DiffFooterContext.Provider value={diffControls.footer ?? null}>
                <TranscriptWindowBody inputs={windowInputs} />
              </DiffFooterContext.Provider>
              {turnFooter ? (
                <StreamTurnFooter
                  landmark={turnFooter}
                  theme={theme}
                  densityState={densityState}
                  transcriptWidth={transcriptWidth}
                  width={width}
                  ruleGlyph={viewSpec.turnRuleGlyph}
                  plainTurnSummary={viewPlainTurnSummary(viewSpec)}
                />
              ) : null}
            </TuiErrorBoundary>
          </scrollbox>
        )}
        {scrollbarVisible && visible && allPaneCards.length > 0 ? (
          <TranscriptScrollbar
            scrollRef={scrollRef}
            heightsRef={windowGaugeRef}
            cards={allPaneCards}
            rows={bodyRows}
            theme={theme}
            focused={focused}
            markers={markersOn && allPaneCards.length > 1}
            style={viewSpec.scrollbarStyle}
            iconSet={viewSpec.scrollbarIconSet ?? viewSpec.iconSet}
            onJump={viewSpec.scrollMarkerJump ? jumpToMarker : undefined}
            onSeek={seekScrollbar}
          />
        ) : null}
        {stickyCard && !viewSpec.promptNavigation ? (
          <StickyPromptHeader card={stickyCard} theme={theme} accent={accent} width={width} label={viewSpec.stickyPromptLabel} />
        ) : null}
        <TurnOutlinePanel owner={key} width={innerWidth} rows={bodyRows} theme={theme} />
      </box>
      {taskStrip ? (
        <TaskStrip
          state={taskStrip}
          open={taskStripOpen}
          onToggle={() => setTaskStripOpen((value) => !value)}
          theme={theme}
          accent={accent}
          width={innerWidth}
        />
      ) : null}
      {hasLiveText ? (
        <box paddingX={1} height={1}>
          <LiveReplyLine accent={accent} width={innerWidth} />
        </box>
      ) : showRunningRow ? (
        <box paddingX={1} height={1}>
          {viewSpec.workingAnimation === 'spinner' ? (
            <Spinner label={fitText('working…', Math.max(innerWidth - 2, 8))} fg={theme.dim} />
          ) : (
            <ComposerWaitingStatus
              startedAt={null}
              seed={key}
              suffix={liveHookStatus(liveMessages, key)}
              theme={theme}
              width={Math.max(innerWidth - 2, 8)}
              animation={viewSpec.workingAnimation}
              message={attentionBadge?.includes('? input') ? 'Waiting for your input' : null}
            />
          )}
        </box>
      ) : waitingAgents ? (
        <WaitingForAgents count={waitingAgents} theme={theme} />
      ) : null}
      {footer ? <WindowChromeOutlet store={footer} width={width} /> : null}
      {frameless ? null : (
        <SessionPrStrip session={session} theme={theme} windowId={selected ? 'reader' : `split-pane-${paneIndex}`} width={focused ? width - 4 : width - 38} />
      )}
      {/* Key hints sit in the bottom border, as the composer's status does. */}
      <box position="absolute" bottom={-1} left={1} height={1} backgroundColor={theme.surface} visible={!frameless && !focused}>
        <text fg={theme.dim} wrapMode="none">
          {` ${(focused
            ? fitText(
                running
                  ? 'j/k card  e fold  o output  y copy  b mark  c send  ⌃C stop  x zoom  esc focus'
                  : 'j/k card  e fold  o output  y copy  b mark  Q reply  c send  x zoom  esc focus',
                innerWidth - 2,
              )
            : // An unfocused pane says how to reach it.
              fitText(`⌃B ${paneNumber} focus  ·  ⌃B n next session`, innerWidth - 2)
          ).trimEnd()} `}
        </text>
      </box>
    </SectionFrame>
  )
}

export const SplitTranscriptPane = React.memo(SplitTranscriptPaneInner)

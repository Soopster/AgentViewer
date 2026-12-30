import { WaitingForAgents } from './SubagentRoster'
import { HistoryButton } from './HistoryGap'
import type { EarlierHistoryControl } from '@/lib/earlierHistory'
import { GithubRepoProvider } from '../github/repoContext'
import type { Session } from '../../lib/types'
import { findStickyPromptIndex, getVirtualTimelineWindow, resolveTimelineRenderedHeight, type TimelineRowLayout } from '@/lib/timelineVirtualizer'
import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { SessionMessage } from '../../lib/types'
import type { RefObject } from 'react'
import type { ProviderComposerConfig } from '../../lib/providerComposer'
import type { JSX } from 'react'
import { type ThreadedMessage } from '@/lib/threading'
import type { ContextType } from 'react'
import { LiveSubagentSourceContext } from './liveContent'
import { messageToCopyText } from '@/lib/threadedMessageText'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import dynamic from 'next/dynamic'
import { Filter, LoaderCircle, Minimize2, Search, X } from 'lucide-react'
import { MessageDensityProvider, ViewModeProvider, DiffStyleProvider, DiffOptionsProvider, type MessageDensity, type WebViewMode } from '../MessageItem'
import { type PierreDiffStyle } from '../PierreDiffView'
import { QuestionAnswerComposerContext, DiffCommentComposerContext, TaskActiveFormsContext, type DiffOptions } from '../messageItemShared'
import type { MessageVisualizerRow } from '../MessageSessionVisualizer'
import StreamHistoryRail from '../StreamHistoryRail'
import { type ColorTreatment } from '@/lib/colorTreatment'
import { type TimelineRow, type ActiveTranscriptFilter } from './types'
import { TIMELINE_OVERSCAN_PX, TIMELINE_TARGET_TOP_GUTTER_PX, TRANSCRIPT_FILTERS, TRANSCRIPT_FILTER_LABELS } from './constants'
import { LiveSpinner } from './composerUi'
import { DiffReviewMode } from './lazyPanels'
import { useWebViewStyle } from './webViewStyle'

// Only the visualizer view mode draws it.
const MessageSessionVisualizer = dynamic(() => import('../MessageSessionVisualizer'), { ssr: false })

type TimelineBodyProps = {
  maximized: boolean
  onToggleMaximized: (() => void) | undefined
  showReviewMode: boolean
  session: Session | null
  isProject: boolean
  threadedFull: ThreadedMessage[]
  diffStyle: PierreDiffStyle
  diffOptions: DiffOptions
  handleReviewJumpToMessage: (messageId: string) => void
  setShowReviewMode: Dispatch<SetStateAction<boolean>>
  showVisualizer: boolean
  visualizerRows: MessageVisualizerRow[]
  messages: SessionMessage[]
  loading: boolean
  transcriptError?: string
  onRetryTranscript?: () => void
  earlierHistory?: EarlierHistoryControl
  handleVisualizerSelectMessage: (messageId: string) => void
  hasLiveTimeline: boolean
  transcriptSearch: string
  filtersOpen: boolean
  setFiltersOpen: Dispatch<SetStateAction<boolean>>
  setTranscriptSearch: Dispatch<SetStateAction<string>>
  transcriptFilters: ActiveTranscriptFilter[]
  setTranscriptFilters: Dispatch<SetStateAction<ActiveTranscriptFilter[]>>
  bookmarksOnly: boolean
  bookmarkIds: Set<string>
  setBookmarksOnly: Dispatch<SetStateAction<boolean>>
  renderedTimelineRows: TimelineRow[]
  hasTranscriptFocus: boolean
  timelineRows: TimelineRow[]
  viewMode: WebViewMode
  timelineRef: RefObject<HTMLDivElement | null>
  attachTimeline: (node: HTMLDivElement | null) => void
  timelineContentRef: RefObject<HTMLDivElement | null>
  handleJumpToMessage: (messageId: string) => void
  stickyHeaders: boolean
  rowLayout: TimelineRowLayout
  scrollPosition: { subscribe: (notify: () => void) => () => void; getSnapshot: () => number }
  timelineViewportHeight: number
  alignTimelineTarget: () => void
  handleTimelineScroll: () => void
  composerConfig: ProviderComposerConfig
  colorTreatment: ColorTreatment
  handleReusePrompt: (text: string) => void
  hasTranscriptTimeline: boolean
  timelineHeightOverride: number | null
  timelineWidth: 'full' | 'centered'
  density: MessageDensity
  onOpenSession: ((session: Session) => void) | undefined
  turnDurations: Map<string, number>
  handleQuestionAnswerToComposer: (answer: string) => void
  handleDiffCommentToComposer: (prompt: string) => void
  liveSubagentSource: ContextType<typeof LiveSubagentSourceContext>
  taskActiveForms: Map<string, string>
  renderTimelineRows: (start: number, end: number) => JSX.Element[]
  runningTurnLabel: string | null
  autoFollow: boolean
  setAutoFollow: Dispatch<SetStateAction<boolean>>
  scrollTimelineToBottom: (behavior?: ScrollBehavior) => void
  readerAccessories: import('react').ReactNode
}

export function TimelineBody(props: TimelineBodyProps) {
  const {
    maximized,
    onToggleMaximized,
    showReviewMode,
    session,
    isProject,
    threadedFull,
    diffStyle,
    diffOptions,
    handleReviewJumpToMessage,
    setShowReviewMode,
    showVisualizer,
    visualizerRows,
    messages,
    loading,
    transcriptError,
    onRetryTranscript,
    earlierHistory,
    handleVisualizerSelectMessage,
    hasLiveTimeline,
    transcriptSearch,
    setTranscriptSearch,
    filtersOpen,
    setFiltersOpen,
    transcriptFilters,
    setTranscriptFilters,
    bookmarksOnly,
    bookmarkIds,
    setBookmarksOnly,
    renderedTimelineRows,
    hasTranscriptFocus,
    timelineRows,
    viewMode,
    timelineRef,
    attachTimeline,
    timelineContentRef,
    handleJumpToMessage,
    stickyHeaders,
    rowLayout,
    scrollPosition,
    timelineViewportHeight,
    alignTimelineTarget,
    handleTimelineScroll,
    composerConfig,
    colorTreatment,
    handleReusePrompt,
    hasTranscriptTimeline,
    timelineHeightOverride,
    timelineWidth,
    density,
    onOpenSession,
    turnDurations,
    handleQuestionAnswerToComposer,
    handleDiffCommentToComposer,
    liveSubagentSource,
    taskActiveForms,
    renderTimelineRows,
    runningTurnLabel,
    autoFollow,
    setAutoFollow,
    scrollTimelineToBottom,
    readerAccessories,
  } = props
  const scrollTop = useSyncExternalStore(scrollPosition.subscribe, scrollPosition.getSnapshot, scrollPosition.getSnapshot)
  const { startIndex, endIndex, totalHeight } = getVirtualTimelineWindow({
    layout: rowLayout,
    rowCount: renderedTimelineRows.length,
    // While following, the rows at the end of this layout, whatever position was committed last. One card that settles
    // can move the estimate of every unmeasured row by more than the overscan; the rows on screen then fell outside
    // the window, were built again, settled again, and so on for as long as the session was open.
    scrollTop: autoFollow ? Infinity : scrollTop,
    viewportHeight: timelineViewportHeight || 800,
    overscanPx: TIMELINE_OVERSCAN_PX,
  })
  // Padding already supplies the bottom gutter. Keep the spacer stable during gestures.
  const timelineRenderedHeight = resolveTimelineRenderedHeight({
    measuredTotalHeight: totalHeight,
    activeScrollHeight: timelineHeightOverride,
    visibleBottom: endIndex > startIndex ? rowLayout.tops[endIndex - 1] + rowLayout.heights[endIndex - 1] : 0,
  })
  const timelineRowElements = useMemo(() => renderTimelineRows(startIndex, endIndex), [renderTimelineRows, startIndex, endIndex])
  useLayoutEffect(alignTimelineTarget, [alignTimelineTarget, scrollTop, startIndex, endIndex])
  const { workingAnimation, centeredWidth, compactHeader, messageLayout, scrollbar, hideIdleStatus } = useWebViewStyle()
  const showRunningStatus = workingAnimation && ['flash', 'pulse', 'steady', 'status-text'].includes(workingAnimation) && Boolean(runningTurnLabel)
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'row',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {maximized && onToggleMaximized ? (
        <button
          type="button"
          className="brumby-hover-control"
          onClick={onToggleMaximized}
          title="Restore app chrome (Esc)"
          aria-label="Restore app chrome"
          style={{
            position: 'absolute',
            top: 12,
            right: 16,
            zIndex: 20,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 30,
            height: 30,
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 6,
            color: 'var(--text-2)',
            cursor: 'pointer',
            boxShadow: '0 6px 18px rgba(0,0,0,0.22)',
          }}
        >
          <Minimize2 size={14} aria-hidden="true" />
        </button>
      ) : null}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 px-4 text-sm text-[var(--text-2)]" role="status">
            <LoaderCircle size={18} aria-hidden="true" className="motion-safe:animate-spin" />
            {isProject ? 'Loading project messages…' : 'Loading transcript…'}
          </div>
        ) : transcriptError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-[var(--text-2)]">
            <p role="alert">Couldn’t load the transcript. {transcriptError}</p>
            {onRetryTranscript && (
              <Button variant="outline" size="sm" onClick={onRetryTranscript}>
                Retry
              </Button>
            )}
          </div>
        ) : !maximized && showReviewMode && session && !isProject ? (
          <DiffReviewMode
            session={session}
            messages={threadedFull}
            diffStyle={diffStyle}
            diffOptions={diffOptions}
            onJumpToMessage={handleReviewJumpToMessage}
            onClose={() => setShowReviewMode(false)}
          />
        ) : !maximized && showVisualizer ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              padding: '18px 24px',
            }}
          >
            <MessageSessionVisualizer
              rows={visualizerRows}
              rawEventCount={messages.length}
              loading={loading}
              showSession={isProject}
              onSelectMessage={handleVisualizerSelectMessage}
            />
          </div>
        ) : (
          <>
            {!maximized && !loading && hasLiveTimeline && (filtersOpen || hasTranscriptFocus) && (
              <div className="brumby-transcript-filter-panel">
                <label className="brumby-session-viz-search">
                  <Search aria-hidden="true" />
                  <input
                    aria-label="Search transcript"
                    autoFocus={filtersOpen}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && !hasTranscriptFocus) {
                        event.stopPropagation()
                        setFiltersOpen(false)
                      }
                    }}
                    value={transcriptSearch}
                    onChange={(event) => setTranscriptSearch(event.target.value)}
                    placeholder="Search turns, tools, paths, commands…"
                  />
                </label>
                <div className="brumby-session-viz-filterbar" aria-label="Transcript filters">
                  <Filter aria-hidden="true" />
                  {TRANSCRIPT_FILTERS.map((filter) => (
                    <button
                      key={filter.key}
                      type="button"
                      aria-pressed={filter.key === 'all' ? transcriptFilters.length === 0 : transcriptFilters.includes(filter.key)}
                      className={cn(
                        'brumby-hover-control',
                        (filter.key === 'all' ? transcriptFilters.length === 0 : transcriptFilters.includes(filter.key)) && 'brumby-active',
                      )}
                      onClick={() => {
                        if (filter.key === 'all') {
                          setTranscriptFilters([])
                          return
                        }
                        const selectedFilter = filter.key
                        setTranscriptFilters((current) =>
                          current.includes(selectedFilter) ? current.filter((activeFilter) => activeFilter !== selectedFilter) : [...current, selectedFilter],
                        )
                      }}
                    >
                      {filter.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={bookmarksOnly}
                    disabled={bookmarkIds.size === 0 && !bookmarksOnly}
                    className={cn('brumby-hover-control', 'brumby-session-viz-bookmark-filter', bookmarksOnly && 'brumby-active')}
                    title={bookmarkIds.size === 0 ? 'No bookmarks in this session yet' : 'Show only bookmarked messages'}
                    onClick={() => setBookmarksOnly((value) => !value)}
                  >
                    {bookmarksOnly ? '★' : '☆'} Bookmarks{bookmarkIds.size > 0 ? ` (${bookmarkIds.size})` : ''}
                  </button>
                </div>
                <div className="brumby-session-viz-result-count">{renderedTimelineRows.length} shown</div>
                {hasTranscriptFocus && (
                  <div className="brumby-session-viz-focusbar">
                    <span className="brumby-session-viz-focus-count">
                      {renderedTimelineRows.length} of {timelineRows.length} turns
                    </span>
                    {transcriptFilters.map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        className="brumby-session-viz-focus-chip brumby-hover-control"
                        onClick={() => {
                          setTranscriptFilters((current) => current.filter((activeFilter) => activeFilter !== filter))
                        }}
                      >
                        Filter: {TRANSCRIPT_FILTER_LABELS.get(filter) ?? filter}
                        <X aria-hidden="true" />
                      </button>
                    ))}
                    {transcriptSearch.trim() && (
                      <button type="button" className="brumby-session-viz-focus-chip brumby-hover-control" onClick={() => setTranscriptSearch('')}>
                        Search: {transcriptSearch.trim()}
                        <X aria-hidden="true" />
                      </button>
                    )}
                    {bookmarksOnly && (
                      <button type="button" className="brumby-session-viz-focus-chip brumby-hover-control" onClick={() => setBookmarksOnly(false)}>
                        ★ Bookmarks only
                        <X aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="brumby-session-viz-clear-focus brumby-hover-control"
                      onClick={() => {
                        setTranscriptFilters([])
                        setTranscriptSearch('')
                        setBookmarksOnly(false)
                      }}
                    >
                      Clear all
                    </button>
                  </div>
                )}
              </div>
            )}
            <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              {!maximized && scrollbar !== 'hidden' && scrollbar !== 'plain' && viewMode === 'stream' && renderedTimelineRows.length > 1 ? (
                <StreamHistoryRail
                  rows={renderedTimelineRows}
                  layout={rowLayout}
                  scrollRef={timelineRef}
                  contentRef={timelineContentRef}
                  anchorOffset={TIMELINE_TARGET_TOP_GUTTER_PX}
                  onSelect={handleJumpToMessage}
                />
              ) : null}
              {stickyHeaders && (
                <StickyPrompt
                  timelineRef={timelineRef}
                  renderedTimelineRows={renderedTimelineRows}
                  rowLayout={rowLayout}
                  handleJumpToMessage={handleJumpToMessage}
                />
              )}
              <div
                ref={attachTimeline}
                tabIndex={0}
                onScroll={handleTimelineScroll}
                className={cn('brumby-timeline-scroll', viewMode === 'stream' && 'brumby-stream-timeline-scroll')}
                style={{
                  height: '100%',
                  minHeight: 0,
                  overflow: 'auto',
                  overflowAnchor: 'none',
                  padding: viewMode === 'stream' && !maximized ? '28px 32px 72px 94px' : '28px 32px 72px',
                }}
              >
                {!loading &&
                  !hasLiveTimeline &&
                  (session ? (
                    <div
                      className="brumby-session-welcome"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 14,
                        maxWidth: 640,
                        padding: '20px 18px',
                        borderRadius: 10,
                        border: `1px solid rgba(${composerConfig.cssAccentRgb},0.28)`,
                        background:
                          colorTreatment === 'flat'
                            ? `rgba(${composerConfig.cssAccentRgb},0.06)`
                            : `linear-gradient(180deg, rgba(${composerConfig.cssAccentRgb},0.08), transparent 70%)`,
                      }}
                    >
                      <div
                        style={{
                          fontFamily: "'Oxanium', monospace",
                          fontSize: 16,
                          fontWeight: 600,
                          color: `var(${composerConfig.cssAccentVar})`,
                          letterSpacing: '0.04em',
                        }}
                      >
                        {composerConfig.welcomeTitle}
                      </div>
                      <div
                        style={{
                          fontFamily: "'IBM Plex Mono', monospace",
                          fontSize: 11,
                          color: 'var(--text-3)',
                          letterSpacing: '0.04em',
                        }}
                      >
                        {composerConfig.welcomeSubtitle}
                      </div>
                      {session.cwd && (
                        <div
                          style={{
                            fontFamily: "'IBM Plex Mono', monospace",
                            fontSize: 11,
                            color: 'var(--text-3)',
                            letterSpacing: '0.02em',
                          }}
                        >
                          cwd <span style={{ color: 'var(--text-2)' }}>{session.cwd}</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                        {composerConfig.welcomeBullets.map((bullet) => (
                          <button
                            key={bullet}
                            type="button"
                            className="brumby-hover-control"
                            onClick={() => handleReusePrompt(bullet)}
                            style={{
                              display: 'flex',
                              alignItems: 'baseline',
                              gap: 10,
                              textAlign: 'left',
                              background: 'transparent',
                              border: '1px solid var(--border)',
                              borderRadius: 6,
                              padding: '8px 12px',
                              cursor: 'pointer',
                              fontFamily: "'IBM Plex Sans', sans-serif",
                              fontSize: 13,
                              color: 'var(--text)',
                              transition: 'background 0.15s, border-color 0.15s',
                            }}
                            onMouseEnter={(event) => {
                              event.currentTarget.style.background = `rgba(${composerConfig.cssAccentRgb},0.10)`
                              event.currentTarget.style.borderColor = `rgba(${composerConfig.cssAccentRgb},0.45)`
                            }}
                            onMouseLeave={(event) => {
                              event.currentTarget.style.background = 'transparent'
                              event.currentTarget.style.borderColor = 'var(--border)'
                            }}
                          >
                            <span style={{ color: `var(${composerConfig.cssAccentVar})`, fontWeight: 600 }}>{composerConfig.glyph}</span>
                            <span>{bullet}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, color: 'var(--text-3)' }}>No messages.</div>
                  ))}
                {!loading && hasLiveTimeline && !hasTranscriptTimeline && (
                  <div className="brumby-transcript-no-results">No messages match the current filter.</div>
                )}
                {!loading && hasTranscriptTimeline && earlierHistory && (earlierHistory.earlier || earlierHistory.error) && (
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, marginBottom: 16, fontSize: 12 }}>
                    {earlierHistory.earlier && <HistoryButton history={earlierHistory} direction="earlier" />}
                    {earlierHistory.error && (
                      <span role="alert" style={{ color: 'var(--red)' }}>
                        {earlierHistory.error}
                      </span>
                    )}
                  </div>
                )}
                {!loading && hasTranscriptTimeline && (
                  <div style={{ position: 'relative' }}>
                    {messageLayout !== 'bubbles' && viewMode !== 'stream' && viewMode !== 'agents' && (
                      <div
                        className="timeline-line"
                        style={{
                          position: 'absolute',
                          left: 9,
                          top: 10,
                          height: Math.max(timelineRenderedHeight - 10, 0),
                          width: 2,
                          borderRadius: 999,
                          background:
                            'linear-gradient(to bottom, color-mix(in srgb, var(--border-2) 92%, var(--text-2)) 0%, var(--border-2) 70%, transparent 100%)',
                          boxShadow: '0 0 0 1px color-mix(in srgb, var(--bg) 72%, transparent), 0 0 10px color-mix(in srgb, var(--border-2) 38%, transparent)',
                          pointerEvents: 'none',
                        }}
                      />
                    )}
                    <div
                      className="brumby-timeline-content"
                      ref={timelineContentRef}
                      style={{
                        position: 'relative',
                        minHeight: timelineRenderedHeight,
                        height: timelineRenderedHeight,
                        // Centered width caps the measure so lines stay readable on
                        // wide monitors instead of spanning the viewport. Stream is
                        // prose-first and reads best narrower; card views keep more
                        // room for tool cards and diffs.
                        maxWidth:
                          timelineWidth === 'centered'
                            ? centeredWidth && centeredWidth !== 'auto'
                              ? Number(centeredWidth)
                              : viewMode === 'stream'
                                ? 900
                                : 1040
                            : undefined,
                        marginInline: timelineWidth === 'centered' ? 'auto' : undefined,
                      }}
                    >
                      <GithubRepoProvider cwd={session?.cwd}>
                        <MessageDensityProvider session={session ?? undefined} density={density} onOpenSession={onOpenSession} turnDurations={turnDurations}>
                          <ViewModeProvider mode={viewMode}>
                            <DiffStyleProvider diffStyle={diffStyle}>
                              <DiffOptionsProvider options={diffOptions}>
                                <QuestionAnswerComposerContext.Provider value={handleQuestionAnswerToComposer}>
                                  <DiffCommentComposerContext.Provider value={handleDiffCommentToComposer}>
                                    <LiveSubagentSourceContext.Provider value={liveSubagentSource}>
                                      <TaskActiveFormsContext.Provider value={taskActiveForms}>{timelineRowElements}</TaskActiveFormsContext.Provider>
                                    </LiveSubagentSourceContext.Provider>
                                  </DiffCommentComposerContext.Provider>
                                </QuestionAnswerComposerContext.Provider>
                              </DiffOptionsProvider>
                            </DiffStyleProvider>
                          </ViewModeProvider>
                        </MessageDensityProvider>
                      </GithubRepoProvider>
                    </div>
                  </div>
                )}
                {!maximized && hasTranscriptTimeline && !compactHeader && !(hideIdleStatus && autoFollow) && (!autoFollow || !showRunningStatus) && (
                  <div style={{ position: 'sticky', bottom: 12, display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                    {autoFollow ? (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 10px',
                          borderRadius: 999,
                          border: '1px solid var(--border)',
                          background: 'var(--surface-2)',
                          boxShadow: 'none',
                        }}
                      >
                        <LiveSpinner label="waiting for new messages" />
                      </div>
                    ) : (
                      <Button
                        onClick={() => {
                          setAutoFollow(true)
                          scrollTimelineToBottom()
                        }}
                        size="sm"
                        style={{
                          height: 28,
                          padding: '0 10px',
                          borderRadius: 999,
                          border: '1px solid rgba(56,217,245,0.24)',
                          background: 'var(--surface)',
                          color: 'var(--cyan)',
                          fontFamily: "'IBM Plex Mono', monospace",
                          fontSize: 11,
                          cursor: 'pointer',
                          boxShadow: '0 10px 30px var(--cyan-glow)',
                        }}
                      >
                        Follow live
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
        {showRunningStatus ? (
          <div className="brumby-running-turn" role="status">
            {workingAnimation !== 'status-text' && (
              <span className="brumby-running-turn-marker" aria-hidden="true">
                ✦
              </span>
            )}
            {runningTurnLabel}
          </div>
        ) : !runningTurnLabel && !isProject ? (
          <WaitingForAgents session={session} messages={messages} />
        ) : null}
      </div>
      {readerAccessories}
    </div>
  )
}

function StickyPrompt({
  timelineRef,
  renderedTimelineRows,
  rowLayout,
  handleJumpToMessage,
}: Pick<TimelineBodyProps, 'timelineRef' | 'renderedTimelineRows' | 'rowLayout' | 'handleJumpToMessage'>) {
  const prompts = useMemo(() => {
    const indices: number[] = []
    renderedTimelineRows.forEach((row, i) => {
      if (row.message.role === 'user') indices.push(i)
    })
    return indices
  }, [renderedTimelineRows])
  const subscribe = useCallback(
    (notify: () => void) => {
      const node = timelineRef.current
      node?.addEventListener('scroll', notify, { passive: true })
      return () => node?.removeEventListener('scroll', notify)
    },
    [timelineRef],
  )
  const index = useSyncExternalStore(
    subscribe,
    () => findStickyPromptIndex(prompts, rowLayout.tops, (timelineRef.current?.scrollTop ?? 0) - TIMELINE_TARGET_TOP_GUTTER_PX),
    () => null,
  )
  if (index === null) return null
  const stickyMessage = renderedTimelineRows[index].message
  const stickyText = messageToCopyText(stickyMessage).trim().split('\n', 1)[0]
  return (
    <button
      type="button"
      className="brumby-hover-control"
      onClick={() => handleJumpToMessage(stickyMessage.uuid)}
      title="Jump to this prompt"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 5,
        display: 'block',
        width: '100%',
        padding: '6px 32px',
        border: 0,
        borderBottom: '1px solid var(--border)',
        background: 'var(--surface-2)',
        color: 'var(--text)',
        fontSize: 12,
        textAlign: 'left',
        cursor: 'pointer',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ color: 'var(--cyan)', marginRight: 8 }}>▸</span>
      {stickyText}
    </button>
  )
}

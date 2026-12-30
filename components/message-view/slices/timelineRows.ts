import { hasReasoningContent } from '@/lib/reasoningDisplay'
import type { SessionMessage } from '../../../lib/types'
import { useWebViewStyle } from '../webViewStyle'
import { transcriptContentKind } from '../../../lib/transcriptVisibility'
import { useMemo } from 'react'
import { createLiveTimelineMerge } from '../liveTimeline'
import { type WebViewMode } from '../../MessageItem'
import { streamMessageHasContent } from '../../messageItemShared'
import { type MessageVisualizerRow } from '../../MessageSessionVisualizer'
import { type TimelineRow, type ActiveTranscriptFilter } from '../types'
import {
  timelineRowMatchesTranscriptFilters,
  timelineRowSearchText,
  groupAgentsToolRows,
  decorateStreamTurnLandmarks,
  resolveTimelineTargetMessageId,
} from '../timelineRows'

export type UseTimelineRowsGroupContext = {
  persistedTimelineRows: TimelineRow[]
  liveTimelineRows: TimelineRow[]
  deferredTranscriptSearch: string
  maximized: boolean
  transcriptFilters: ActiveTranscriptFilter[]
  bookmarksOnly: boolean
  bookmarkIds: Set<string>
  groupActivity?: boolean
  viewMode: WebViewMode
  showLiveTimelineOverlay: boolean
  transcriptSearch: string
  showVisualizer: boolean
  targetMessageId: string | null | undefined
  messages: SessionMessage[]
}

export function useTimelineRowsGroup(ctx: UseTimelineRowsGroupContext) {
  const {
    persistedTimelineRows,
    liveTimelineRows,
    deferredTranscriptSearch,
    maximized,
    transcriptFilters,
    bookmarksOnly,
    bookmarkIds,
    viewMode,
    showLiveTimelineOverlay,
    transcriptSearch,
    showVisualizer,
    targetMessageId,
    messages,
  } = ctx

  const merge = useMemo(() => createLiveTimelineMerge(persistedTimelineRows), [persistedTimelineRows])
  const timelineRows = useMemo(() => merge(liveTimelineRows), [merge, liveTimelineRows])
  const normalizedTranscriptSearch = deferredTranscriptSearch.trim().toLowerCase()
  const transcriptTimelineRows = useMemo<TimelineRow[]>(() => {
    if (maximized) return timelineRows
    // Preserve referential identity with timelineRows when nothing is focused —
    // the scroll-anchor logic below relies on this equality.
    if (transcriptFilters.length === 0 && normalizedTranscriptSearch === '' && !bookmarksOnly) return timelineRows
    return timelineRows.filter((row) => {
      if (bookmarksOnly && !bookmarkIds.has(row.message.uuid)) return false
      if (!timelineRowMatchesTranscriptFilters(row, transcriptFilters)) return false
      if (!normalizedTranscriptSearch) return true
      return timelineRowSearchText(row).includes(normalizedTranscriptSearch)
    })
  }, [normalizedTranscriptSearch, timelineRows, transcriptFilters, bookmarksOnly, bookmarkIds, maximized])
  const { thinking, toolGrouping, toolRows, noticeMarkers, commandDigest, timingBeforeReply, foldSteps } = useWebViewStyle()
  const renderedTimelineRows = useMemo<TimelineRow[]>(() => {
    if (viewMode === 'agents') return toolGrouping === 'none' ? transcriptTimelineRows : groupAgentsToolRows(transcriptTimelineRows)
    if (viewMode === 'stream') {
      // Rows whose message renders nothing in Stream view (no prose, no tool
      // calls) must be dropped, not just render null: the row wrapper's stream
      // padding and the virtual row's minimum height would otherwise paint
      // empty selectable ghost rows.
      // An injected task result is not a user turn, even when delivered in a user envelope.
      const rows = noticeMarkers
        ? transcriptTimelineRows.map((row) =>
            transcriptContentKind(row.message) === 'notification' ? { ...row, message: { ...row.message, role: 'assistant' as const } } : row,
          )
        : transcriptTimelineRows
      const streamRows = timingBeforeReply ? rows : decorateStreamTurnLandmarks(rows, !showLiveTimelineOverlay)
      const grouping =
        commandDigest || toolRows === 'activity-log' ? 'successfulOnly' : toolRows === 'compact-counts' ? (foldSteps ? 'steps' : 'counts') : 'agents'
      const grouped = toolGrouping === 'none' && !ctx.groupActivity && !commandDigest ? streamRows : groupAgentsToolRows(streamRows, grouping)
      const visible = grouped.filter(
        (row) =>
          streamMessageHasContent(row.message) ||
          (thinking === 'duration' && row.message.blocks.some((block) => block.type === 'thinking')) ||
          (noticeMarkers && transcriptContentKind(row.message) === 'notification'),
      )
      return timingBeforeReply ? decorateStreamTurnLandmarks(visible, !showLiveTimelineOverlay, true) : visible
    }
    // Claude sends some thoughts without their text, a quarter of a long transcript's rows. Only a view of how long it thought has something to say about one.
    const written =
      thinking === 'duration'
        ? transcriptTimelineRows
        : transcriptTimelineRows.filter(
            (row) => !row.message.blocks.length || row.message.blocks.some((block) => block.type !== 'thinking' || hasReasoningContent(block)),
          )
    if ((ctx.groupActivity || toolGrouping === 'stream') && !targetMessageId && !bookmarksOnly && !normalizedTranscriptSearch && !transcriptFilters.length) {
      return groupAgentsToolRows(written, ctx.groupActivity ? (foldSteps ? 'steps' : 'successfulOnly') : 'agents')
    }
    return written
  }, [
    foldSteps,
    thinking,
    toolGrouping,
    toolRows,
    noticeMarkers,
    commandDigest,
    timingBeforeReply,
    showLiveTimelineOverlay,
    transcriptTimelineRows,
    viewMode,
    ctx.groupActivity,
    targetMessageId,
    bookmarksOnly,
    normalizedTranscriptSearch,
    transcriptFilters.length,
  ])
  const hasTranscriptFocus = transcriptFilters.length > 0 || transcriptSearch.trim().length > 0 || bookmarksOnly
  const visualizerRows = useMemo<MessageVisualizerRow[]>(
    () =>
      showVisualizer
        ? timelineRows.map((row) => ({
            key: row.key,
            message: row.message,
            dimmed: row.dimmed,
            previewBadge: row.previewBadge,
            showSession: row.showSession,
          }))
        : [],
    [showVisualizer, timelineRows],
  )
  const timelineTargetMessageId = useMemo(
    () => resolveTimelineTargetMessageId(targetMessageId, messages, timelineRows),
    [messages, targetMessageId, timelineRows],
  )
  const hasLiveTimeline = timelineRows.length > 0
  const hasTranscriptTimeline = renderedTimelineRows.length > 0

  return {
    timelineRows,
    renderedTimelineRows,
    hasTranscriptFocus,
    visualizerRows,
    timelineTargetMessageId,
    hasLiveTimeline,
    hasTranscriptTimeline,
  }
}

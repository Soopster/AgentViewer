'use client'
import { memo, useRef, useEffect } from 'react'
import { observeTimelineRowResize, readResizeObserverHeight } from './heightEstimate'
import { TimelineMessageRow } from './TimelineMessageRow'
import type { TimelineRow } from './types'

export const VirtualTimelineRow = memo(function VirtualTimelineRow({
  row,
  top,
  highlighted,
  forking,
  resumeTarget,
  bookmarked,
  streamMode,
  onMeasure,
  onForkFromMessage,
  onRewindFiles,
  onToggleResume,
  onToggleBookmark,
  onReusePrompt,
  onQuoteMessage,
  onReplyMessage,
  onEditFromMessage,
}: {
  row: TimelineRow
  top: number
  highlighted: boolean
  forking: boolean
  resumeTarget: boolean
  bookmarked: boolean
  streamMode: boolean
  onMeasure: (key: string, height: number) => void
  onForkFromMessage: (messageId: string) => void
  onRewindFiles?: (messageId: string) => void
  onToggleResume: (messageId: string) => void
  onToggleBookmark: (messageId: string) => void
  onReusePrompt: (text: string) => void
  onQuoteMessage: (text: string) => void
  onReplyMessage: (text: string) => void
  onEditFromMessage: (messageId: string, text: string) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = rowRef.current
    if (!node) return

    // The shared observer supplies the initial size before paint as well
    // as resizes. Avoid forcing synchronous layout for each mounted card.

    return observeTimelineRowResize(node, (entry) => {
      onMeasure(row.key, readResizeObserverHeight(entry, node))
    })
  }, [onMeasure, row.key])

  return (
    <div
      className="timeline-row"
      ref={rowRef}
      data-message-id={row.message.uuid}
      data-timeline-key={row.key}
      style={{
        position: 'absolute',
        top: 0,
        transform: `translateY(${top}px)`,
        left: 0,
        right: 0,
      }}
    >
      <TimelineMessageRow
        row={row}
        highlighted={highlighted}
        forking={forking}
        resumeTarget={resumeTarget}
        bookmarked={bookmarked}
        streamMode={streamMode}
        onForkFromMessage={onForkFromMessage}
        onRewindFiles={onRewindFiles}
        onToggleResume={onToggleResume}
        onToggleBookmark={onToggleBookmark}
        onReusePrompt={onReusePrompt}
        onQuoteMessage={onQuoteMessage}
        onReplyMessage={onReplyMessage}
        onEditFromMessage={onEditFromMessage}
      />
    </div>
  )
})

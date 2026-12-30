/** @jsxImportSource @opentui/react */
import { projectedPrefix } from './liveProjection'
import { subscribeTranscriptEvent } from '../transcriptEvents'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { parseColor, StyledText } from '@opentui/core'
import type { BoxRenderable, MouseEvent, Renderable, ScrollBoxRenderable } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import type { TuiTranscriptCard } from '../../format'
import type { TuiThemePalette } from '../../theme'
import type { ViewIconSet, ViewScrollbarStyle } from '../../viewSpec'
import { tuiIcon } from '../icons'
import type { RowHeightIndex } from '../rowHeightIndex'
import { cardHasEdit, cardHasError } from './cardJumpPredicates'
import { createLazyTranscriptIndexLookup, type TranscriptIndexLookup } from './transcriptIndex'
import { readerRowKey } from './readerRows'

export type ScrollMarkerKind = 'error' | 'edit' | 'prompt'
const MARKER_ICONS = { prompt: 'prompt', edit: 'success', error: 'error' } as const

export function scrollMarkerGlyph(kind: ScrollMarkerKind, iconSet: ViewIconSet): string {
  return tuiIcon(iconSet, MARKER_ICONS[kind], kind === 'prompt' ? '·' : '▪')
}

export function ScrollbarThumb({ id, top, size, style, color }: { id?: string; top: number; size: number; style: ViewScrollbarStyle; color: string }) {
  if (size < 1) return null
  let glyphs: string | undefined
  if (style === 'pill') {
    glyphs = size === 1 ? '●' : `╻\n${'┃\n'.repeat(size - 2)}╹`
  } else if (style !== 'solid') {
    const glyph = { thin: '│', dotted: '•', bar: '┃', double: '║', ascii: '|' }[style]
    glyphs = `${glyph}\n`.repeat(size).trimEnd()
  }
  return (
    <box id={id} position="absolute" top={top} left={0} width={1} height={size} backgroundColor={style === 'solid' ? color : undefined}>
      {glyphs ? (
        <text fg={color} wrapMode="none" selectable={false}>
          {glyphs}
        </text>
      ) : null}
    </box>
  )
}

/**
 * The whole transcript as the scrollbar draws it. The scrollbox holds only the mounted card window,
 * so its own scrollbar measured that window: the thumb was sized and placed against a few hundred
 * cards and jumped whenever the window slid. This is the transcript's scale instead — every card's
 * height (measured once mounted, estimated until then) — with the viewport placed on it.
 */
export type TranscriptTrack = {
  /** Rows of content above the first card (the "earlier messages" hint). */
  lead: number
  /** Every card's height, in transcript order. */
  cards: Pick<RowHeightIndex, 'length' | 'total' | 'offset' | 'height'>
  /** Rows of content after the last card. */
  trail: number
  /** Where the viewport's top sits on that scale. */
  top: number
  viewport: number
  /** The card at the viewport's top and the row into it: where the reader is, whatever heights are known. */
  at?: { index: number; row: number }
}

export const trackTotal = (track: TranscriptTrack) => track.lead + track.cards.total + track.trail

/** The thumb's first row and length on a track of `rows` rows. */
export function trackThumb(track: TranscriptTrack, rows: number): { top: number; size: number } {
  const total = trackTotal(track)
  if (rows < 1 || total <= track.viewport) return { top: 0, size: rows }
  const size = Math.max(1, Math.min(rows, Math.round((track.viewport / total) * rows)))
  const range = total - track.viewport
  const top = Math.round((Math.max(0, Math.min(track.top, range)) / range) * (rows - size))
  return { top, size }
}

type Thumb = { top: number; size: number }
/**
 * The thumb after a scroll. Cards are estimated until they mount, so a sliding window can correct the
 * transcript's length by a row or so, often a frame after the scroll, and round the thumb back while
 * the reader is still or moving on. It waits there instead, and the next rows scrolled carry it on.
 * A larger step is the transcript itself changing, and the ends are always exact.
 */
export function steadyThumb(from: { thumb: Thumb; track: TranscriptTrack } | null, track: TranscriptTrack, rows: number): Thumb {
  const thumb = trackThumb(track, rows)
  if (!from?.track.at || !track.at) return thumb
  if (track.top <= 0 || track.top >= trackTotal(track) - track.viewport) return thumb
  const moved = Math.sign(track.at.index - from.track.at.index || track.at.row - from.track.at.row)
  const step = thumb.top - from.thumb.top
  if (Math.abs(step) !== 1 || step === moved || from.thumb.top + thumb.size > rows) return thumb
  return { top: from.thumb.top, size: thumb.size }
}

/** The track offset a press on row `row` asks for, keeping the thumb's grab point under the pointer. */
export function trackOffsetAt(track: TranscriptTrack, rows: number, row: number, grab: number): number {
  const { size } = trackThumb(track, rows)
  const range = trackTotal(track) - track.viewport
  if (rows <= size || range <= 0) return 0
  return Math.max(0, Math.min(range, ((row - grab) / (rows - size)) * range))
}

// Geometry changes as rows are measured. Classification depends only on
// the immutable projection, including tools inside collapsed groups.
type Candidates = Record<ScrollMarkerKind, number[]>
const markerCache = new WeakMap<readonly TuiTranscriptCard[], Candidates>()
function markerCandidates(cards: readonly TuiTranscriptCard[]): Candidates {
  const cached = markerCache.get(cards)
  if (cached) return cached
  const prefix = projectedPrefix(cards)
  const previous = prefix && markerCandidates(prefix)
  const candidates: Candidates = previous ? { ...previous } : { prompt: [], edit: [], error: [] }
  for (let index = prefix?.length ?? 0; index < cards.length; index++) {
    const card = cards[index]!
    const kind = cardHasError(card) ? 'error' : cardHasEdit(card) ? 'edit' : card.role === 'user' ? 'prompt' : null
    if (!kind) continue
    if (previous && previous[kind] === candidates[kind]) candidates[kind] = previous[kind].slice()
    candidates[kind].push(index)
  }
  markerCache.set(cards, candidates)
  return candidates
}

/** Highest priority wins a shared row. Within a kind the first card wins. */
export function scrollMarkerTargets(
  cards: readonly TuiTranscriptCard[],
  track: TranscriptTrack | null,
  rows: number,
): Map<number, { kind: ScrollMarkerKind; key: string }> {
  const markers = new Map<number, { kind: ScrollMarkerKind; key: string }>()
  if (!track || rows < 2) return markers
  const total = trackTotal(track)
  if (total <= 0) return markers
  const candidates = markerCandidates(cards)
  const rowOf = (index: number) => {
    if (index >= track.cards.length) return rows
    const middle = track.lead + track.cards.offset(index) + track.cards.height(index) / 2
    return Math.max(0, Math.min(Math.floor((middle / total) * rows), rows - 1))
  }
  for (const kind of ['error', 'edit', 'prompt'] as const) {
    const indices = candidates[kind]
    for (let i = 0; i < indices.length && markers.size < rows;) {
      const index = indices[i++]!
      const row = rowOf(index)
      if (row === rows) break
      if (!markers.has(row)) markers.set(row, { kind, key: cards[index]!.key })
      // Card midpoints are monotone. In a long history thousands can
      // share a cell. Jump to the first later cell with a binary search.
      if (indices.length <= rows * 16) continue
      let end = indices.length
      while (i < end) {
        const mid = (i + end) >>> 1
        if (rowOf(indices[mid]!) <= row) i = mid + 1
        else end = mid
      }
    }
  }
  // Preserve the original top-to-bottom iteration order.
  return new Map([...markers].sort(([a], [b]) => a - b))
}

export function scrollMarkerRows(cards: readonly TuiTranscriptCard[], track: TranscriptTrack | null, rows: number): Map<number, ScrollMarkerKind> {
  return new Map([...scrollMarkerTargets(cards, track, rows)].map(([row, target]) => [row, target.kind]))
}

/** Place the scrollbox's viewport on the transcript's scale, from the card row at its top: only that
 * card's local offset comes from layout, everything above it from the height index. */
export function readTranscriptTrack(sb: ScrollBoxRenderable, heights: RowHeightIndex | undefined, keyIndex: TranscriptIndexLookup): TranscriptTrack | null {
  const viewport = sb.viewport.height
  const scrollTop = sb.scrollTop
  const scrollHeight = sb.scrollHeight
  const children = sb.content.getChildren() as Renderable[]
  const contentY = sb.content.y
  const indexOf = (row: Renderable) => {
    const key = readerRowKey(row)
    return key == null ? undefined : keyIndex.get(key)
  }
  let first = 0
  while (first < children.length && indexOf(children[first]!) === undefined) first++
  let last = children.length - 1
  while (last > first && indexOf(children[last]!) === undefined) last--
  // No card rows, or no index for them: the scrollbox's own geometry is all there is.
  if (!heights || first >= children.length || heights.length === 0) {
    return { lead: 0, cards: { length: 0, total: 0, offset: () => 0, height: () => 0 }, trail: scrollHeight, top: scrollTop, viewport }
  }
  const firstIndex = indexOf(children[first]!)!
  const lastIndex = indexOf(children[last]!)!
  const firstTop = children[first]!.y - contentY
  // Rows above the first card belong to the transcript only when it is the transcript's first card;
  // otherwise they are the window's own chrome and the unmounted cards stand in for them.
  const lead = firstIndex === 0 ? Math.max(0, firstTop) : 0
  const lastRow = children[last]!
  const trail = lastIndex === heights.length - 1 ? Math.max(0, scrollHeight - (lastRow.y - contentY + lastRow.height)) : 0
  // The card row at the viewport's top: the last whose top is at or above scrollTop.
  let low = first
  let high = last
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (children[mid]!.y - contentY <= scrollTop) low = mid
    else high = mid - 1
  }
  let anchor = low
  while (anchor > first && indexOf(children[anchor]!) === undefined) anchor--
  const anchorTop = children[anchor]!.y - contentY
  const anchorIndex = indexOf(children[anchor]!)!
  const top =
    scrollTop < firstTop
      ? firstIndex === 0
        ? scrollTop
        : heights.offset(firstIndex) - (firstTop - scrollTop)
      : lead + heights.offset(anchorIndex) + (scrollTop - anchorTop)
  const track: TranscriptTrack = { lead, cards: heights, trail, top, viewport, at: { index: anchorIndex, row: scrollTop - anchorTop } }
  // The ends are exact: the window holding the transcript's first or last card at its own edge.
  if (firstIndex === 0 && scrollTop <= 0) track.top = 0
  else if (lastIndex === heights.length - 1 && scrollTop >= scrollHeight - viewport) track.top = trackTotal(track) - viewport
  return track
}

type TrackState = { thumb: { top: number; size: number }; markers: Map<number, { kind: ScrollMarkerKind; key: string }>; track: TranscriptTrack }
const sameMarkers = (a: TrackState['markers'], b: TrackState['markers']) =>
  a.size === b.size && [...a].every(([row, m]) => b.get(row)?.key === m.key && b.get(row)?.kind === m.kind)

/**
 * The transcript's scrollbar, drawn over the scrollbox's own track (whose thumb is painted in the
 * track's colour, so only the gutter remains). The thumb is the viewport on the whole transcript;
 * markers sit in the column beside the track, never on it, so the thumb reads as one piece.
 * Re-read on each painted frame, and set only when what is drawn changed.
 */
export const TranscriptScrollbar = React.memo(function TranscriptScrollbar({
  scrollRef,
  heightsRef,
  cards,
  rows,
  theme,
  focused,
  markers,
  style,
  iconSet,
  onJump,
  onSeek,
}: {
  scrollRef: RefObject<ScrollBoxRenderable | null>
  /** Reads the transcript's height index (the window gauge's), which is mutated in place as cards are measured. */
  heightsRef: RefObject<{ rows?: RowHeightIndex }>
  cards: readonly TuiTranscriptCard[]
  rows: number
  theme: TuiThemePalette
  focused: boolean
  markers: boolean
  style: ViewScrollbarStyle
  iconSet: ViewIconSet
  onJump?: (key: string) => void
  /** Scroll to a card index, `offset` rows into it. */
  onSeek?: (index: number, offset: number) => void
}) {
  const renderer = useRenderer()
  const [state, setState] = useState<TrackState | null>(null)
  const keyIndex = useMemo(() => createLazyTranscriptIndexLookup(cards), [cards])
  const stateRef = useRef(state)
  useLayoutEffect(() => {
    stateRef.current = state
  }, [state])
  useEffect(() => {
    let lastSignature = ''
    let lastHeights: RowHeightIndex | undefined
    let markerSignature = ''
    let targets: TrackState['markers'] = new Map()
    const read = () => {
      const sb = scrollRef.current
      if (!sb || sb.isDestroyed) return
      if (!sb.verticalScrollBar.visible) {
        if (stateRef.current) setState(null)
        lastSignature = ''
        return
      }
      const heights = heightsRef.current?.rows
      const children = sb.content.getChildren()
      // Skip the layout reads when nothing that places the viewport moved.
      const signature = `${sb.scrollTop}:${sb.scrollHeight}:${sb.viewport.height}:${children.length}:${children[0]?.id ?? ''}:${heights?.total ?? -1}:${heights?.revision}:${rows}`
      if (heights !== lastHeights) {
        lastHeights = heights
        markerSignature = lastSignature = ''
      }
      if (signature === lastSignature) return
      lastSignature = signature
      const track = readTranscriptTrack(sb, heights, keyIndex)
      if (!track) return
      const thumb = steadyThumb(stateRef.current, track, rows)
      const total = trackTotal(track)
      const geometry = `${total}:${track.lead}:${track.cards.length}:${heights?.revision}`
      if (markers && markerSignature !== geometry) {
        targets = scrollMarkerTargets(cards, track, rows)
        markerSignature = geometry
      }
      const previous = stateRef.current
      const nextMarkers = targets
      if (
        previous &&
        previous.thumb.top === thumb.top &&
        previous.thumb.size === thumb.size &&
        (previous.markers === nextMarkers || sameMarkers(previous.markers, nextMarkers))
      ) {
        previous.track = track
        return
      }
      setState({ thumb, markers: nextMarkers, track })
    }
    read()
    return subscribeTranscriptEvent(renderer, 'frame', read)
  }, [renderer, scrollRef, heightsRef, keyIndex, cards, rows, markers])

  const grabRef = useRef<number | null>(null)
  const barRef = useRef<BoxRenderable | null>(null)
  const seekTo = (event: MouseEvent) => {
    const track = stateRef.current?.track
    const heights = heightsRef.current?.rows
    if (!onSeek || !track || !heights || heights.length === 0) return
    const offset = trackOffsetAt(track, rows, event.y - (barRef.current?.y ?? 0), grabRef.current ?? 0) - track.lead
    const index = Math.min(heights.length - 1, heights.at(Math.max(0, offset)))
    onSeek(index, Math.max(0, Math.round(offset - heights.offset(index))))
  }
  // The whole column is one text. A box and a text per marked row was a fifth of all an opened session built.
  const markersNow = state?.markers
  const markerText = useMemo(() => {
    if (!markersNow?.size) return null
    const color = { error: parseColor(theme.red), edit: parseColor(theme.green), prompt: parseColor(theme.cyan) }
    return new StyledText(
      Array.from({ length: rows }, (_, row) => {
        const kind = markersNow.get(row)?.kind
        return { __isChunk: true as const, text: `${kind ? scrollMarkerGlyph(kind, iconSet) : ' '}${row < rows - 1 ? '\n' : ''}`, fg: kind && color[kind] }
      }),
    )
  }, [markersNow, rows, theme, iconSet])
  if (!state) return null
  const { thumb } = state
  const thumbColor = focused ? theme.cyan : theme.border
  return (
    <>
      <box
        ref={barRef}
        id="transcript-scrollbar"
        position="absolute"
        top={0}
        right={1}
        width={1}
        height={rows}
        zIndex={2}
        onMouseDown={(event) => {
          if (event.button !== 0 || !onSeek) return
          event.stopPropagation()
          const row = event.y - (barRef.current?.y ?? 0)
          // A press on the thumb keeps its grab point; on the track, the thumb centres on the pointer.
          grabRef.current = row >= thumb.top && row < thumb.top + thumb.size ? row - thumb.top : Math.floor(thumb.size / 2)
          seekTo(event)
        }}
        onMouseDrag={(event) => {
          if (grabRef.current === null) return
          event.stopPropagation()
          seekTo(event)
        }}
        onMouseUp={() => {
          grabRef.current = null
        }}
      >
        <ScrollbarThumb id="transcript-scrollbar-thumb" top={thumb.top} size={thumb.size} style={style} color={thumbColor} />
      </box>
      {markerText ? (
        <text
          id="scroll-markers"
          position="absolute"
          top={0}
          right={0}
          width={1}
          height={rows}
          zIndex={2}
          wrapMode="none"
          selectable={false}
          content={markerText}
          onMouseDown={(event) => {
            const target = event.button === 0 && onJump ? stateRef.current?.markers.get(event.y - (barRef.current?.y ?? 0)) : undefined
            if (!target) return
            event.stopPropagation()
            onJump!(target.key)
          }}
        />
      ) : null}
    </>
  )
})

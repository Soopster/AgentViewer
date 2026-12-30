import type { TuiTranscriptCard } from '../format'
import { RowHeightIndex } from './rowHeightIndex'
import { deriveRowReaderWindow, type ReaderWindow } from './readerWindowStore'
import { scrollbackPositions, type ScrollbackPositions } from './scrollbackPositions'
import { scrollbackSummary } from './scrollbackDocument'
import { packedLineCount, packedMarkdownLength } from './transcriptBodies'

// A cached tab remounts with the same immutable cards and expansion set.
// Keep at most one unmeasured layout per projection. Each pane refines
// its own copy so measurements never leak between windows.
export type KeyLookup = Pick<ReadonlySet<string>, 'has'> & { hasCard?: (card: TuiTranscriptCard) => boolean }
const initialHeights = new WeakMap<
  readonly TuiTranscriptCard[],
  {
    expanded: KeyLookup
    layout: string
    index: RowHeightIndex
  }
>()

export function estimateHeight(
  card: TuiTranscriptCard,
  expanded: boolean,
  measuredHeights: ReadonlyMap<string, { expanded: boolean; height: number }>,
  rightPaneWidth: number,
  gap: number,
) {
  const measured = measuredHeights.get(card.key)
  if (measured && measured.expanded === expanded) return measured.height
  const summary = scrollbackSummary(card)
  const lineCount = expanded ? (summary?.lineCount ?? packedLineCount(card) ?? card.expandedLines.length) : card.lines.length
  const prose = expanded ? Math.ceil((summary?.chars ?? packedMarkdownLength(card) ?? card.markdownContent?.length ?? 0) / Math.max(rightPaneWidth - 8, 20)) : 0
  return 3 + gap + Math.max(lineCount, prose)
}

// A committed page contains no hydrated cards, render callbacks or parent
// snapshot. The directory and override sets are immutable for its lifetime.
export type PageLayout = {
  directory: ScrollbackPositions
  policy: string
  opened: ReadonlySet<string>
  folded: ReadonlySet<string>
  range: ReaderWindow
  rows: RowHeightIndex
}

type LayoutRequest = {
  cards: readonly TuiTranscriptCard[]
  resident?: ReaderWindow
  prefixRows?: RowHeightIndex
  measuredHeights: ReadonlyMap<string, { expanded: boolean; height: number }>
  cardExpanded: (card: TuiTranscriptCard) => boolean
  width: number
  gap: number
  expanded: KeyLookup
  policy: string
  opened: ReadonlySet<string>
  folded: ReadonlySet<string>
  previous: PageLayout | null
}

export function layoutTranscript({
  cards,
  resident,
  prefixRows,
  measuredHeights,
  cardExpanded,
  width,
  gap,
  expanded,
  policy,
  opened,
  folded,
  previous,
}: LayoutRequest) {
  const layout = `${width}:${gap}:${policy}`
  const heightAt = (index: number) => {
    const card = cards[index]!
    return estimateHeight(card, cardExpanded(card), measuredHeights, width, gap)
  }
  if (prefixRows) return { rows: prefixRows.withTail(cards.length, heightAt), page: null }

  const directory = resident && scrollbackPositions(cards)
  if (resident && directory?.unique) {
    const rows =
      previous && previous.directory === directory && previous.policy === layout && previous.opened === opened && previous.folded === folded
        ? previous.rows.withPage(previous.range, resident, heightAt)
        : new RowHeightIndex(cards.length, heightAt)
    return { rows, page: { directory, policy: layout, opened, folded, range: resident, rows } }
  }

  const reusable = !resident && !measuredHeights.size && cards.length >= 512
  const cached = reusable ? initialHeights.get(cards) : undefined
  if (cached && cached.layout === layout && cached.expanded === expanded) {
    return { rows: new RowHeightIndex(cached.index), page: null }
  }
  const rows = new RowHeightIndex(cards.length, heightAt)
  if (reusable) initialHeights.set(cards, { expanded, layout, index: new RowHeightIndex(rows) })
  return { rows, page: null }
}

// If a jump outruns delivery, keep painting hydrated rows. A compact
// resident tail is complete even if the estimated overscan is larger.
export function residentWindow(
  rowIndex: RowHeightIndex,
  maxCards: number,
  rowBudget: number,
  followTail: boolean,
  readerWindowStart: number | null,
  resident?: ReaderWindow,
) {
  const tailLimit =
    resident && resident.end === rowIndex.length && (followTail || readerWindowStart === null)
      ? Math.min(maxCards, Math.max(1, resident.end - resident.start))
      : maxCards
  let targetWindow = deriveRowReaderWindow(rowIndex, tailLimit, rowBudget, followTail, readerWindowStart)
  // A cold jump can outrun the worker. Only mount actual message bodies.
  const waitingForPage = !!resident && (targetWindow.start < resident.start || targetWindow.end > resident.end)
  if (waitingForPage) {
    const start = Math.max(resident.start, Math.min(targetWindow.start, resident.end - maxCards))
    const target = deriveRowReaderWindow(rowIndex, maxCards, rowBudget, false, start)
    targetWindow = { ...target, start, end: Math.min(resident.end, Math.max(start + 1, target.end)) }
  }
  return { targetWindow, waitingForPage }
}

// During initial layout a tile may have only a few scrollable rows. Bound
// the unconditional edge too, or the bottom also qualifies as the top.
export function readerSlideDirection(top: number, maxScroll: number, motion: -1 | 0 | 1, edgeRows: number, aheadRows: number) {
  if (maxScroll <= 0) return 0
  const limit = Math.floor(maxScroll / 3)
  const edge = Math.min(edgeRows, limit)
  const ahead = Math.min(aheadRows, limit)
  if (top <= edge || (motion < 0 && top <= ahead)) return -1
  if (maxScroll - top <= edge || (motion > 0 && maxScroll - top <= ahead)) return 1
  return 0
}

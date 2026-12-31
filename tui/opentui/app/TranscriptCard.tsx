/** @jsxImportSource @opentui/react */
import { SpanText } from '../SpanText'
import { addedLinesOfDiff, useCodeSeen } from '../../../lib/comprehension/useCodeSeen'
import { cardFilePaths } from './cardFiles'
import { nestedViewCardStyle, type ViewCardStyle, type ViewToolWidth } from '../../viewSpec'
import { transcriptMeasure } from '../engineeringLayout'
import { InspectAction, inspectable, useInspect } from '../inspection'
import { TranscriptImages } from '../TranscriptImages'
import { toolOutputPreview } from './toolOutputPreview'
import { toggleFullToolOutput, useFullToolOutput } from './fullToolOutput'
import { displayHighlightClient } from '../displayHighlightClient'
import React, { useMemo, useSyncExternalStore } from 'react'
import { getAssistantDisplayName } from '../../../lib/provider'
import { hasTuiLinkTarget } from '../../../lib/tuiLinkTargets'
import { CardSelectionVariants } from '../cardSelectionVariants'
import { type TuiPierreDiffRow, type TuiPierreSplitRow } from '../pierreDiffView'
import { type SelectedLineRange } from '@pierre/diffs'
import { SyntaxStyle, TextAttributes, type MouseEvent } from '@opentui/core'
import { type TuiTranscriptCard, type TuiTranscriptCardLine } from '../../format'
import { type TuiThemePalette } from '../../theme'
import { type TuiDiffLayout, type TuiTranscriptWidth } from '../../../lib/tui/service'
import { useDiffFileFolds, setDiffFileFold, unfoldedRows } from './diffFileFolds'
import { type RevealRow, VirtualTranscriptRows } from '../VirtualTranscriptRows'
import { NATIVE_MARKDOWN_LIMIT, SelectableMarkdown } from '../SelectableMarkdown'
import { type SelectionColors } from '../selectionTree'
import { fitText, joinMeta } from '../textLayout'
import { type CardDisplayData, type DensityState } from './types'
import { EMPTY_EXPANDED_KEYS, NOOP_SELECT_AGENT_TOOL } from './timing'
import { clamp } from './util'
import {
  type InlineTextSegment,
  paragraphContent,
  renderInlineTextSegments,
  renderInlineMarkdownSpans,
  hasInlineSpans,
  renderInlineMarkdownClipped,
} from './inlineText'
import { highlightedToolOutput, TranscriptTools } from './TranscriptTools'
import { formatCopilotTimestamp } from './format'
import { tuiGlyph } from '../icons'
import { labelPromptImages } from '../../../lib/promptAttachments'
import {
  relabelToolSegments,
  streamCardGap,
  styleGlyph,
  diffIndicatorFor,
  treeConnectors,
  statusDisplayMarker,
  restyleStatusSegments,
  streamStatusColor,
  transcriptColor,
  streamToolGroupMarker,
  diffRowColor,
  formatDiffLineNumber,
  diffRowIndicator,
  terminalSelectionColors,
  turnSummaryMouseProps,
  streamLandmarkText,
  streamLineMarker,
  mixHexColor,
  continuousUserBackground,
  streamUserBackground,
  streamContinuationMarker,
  transcriptBackground,
  diffRowBackground,
  diffGutterBar,
  diffHoverBackground,
  SplitDiffSide,
} from './transcriptStyle'
import { extractDiffText } from './diffCache'
import {
  compactActivitySummary,
  cardDiffText,
  diffMetaFilePath,
  filePathFromDiffText,
  shouldCenterTranscriptCard,
  showsFullProse,
  canRenderMarkdownWithSyntax,
  agentToolCardsFor,
  streamToolSummaryName,
  agentToolCardIsExpanded,
  nestedAgentToolDisplay,
  transcriptToolLineSegments,
  streamToolSummarySegments,
  countCodeBlockLines,
  codeBlockHeight,
  sliceCodeBlockLines,
  codeBlockLabel,
  isCompactSystemCard,
  codeBlockHiddenLineCount,
  hidesOkRow,
  activityLogToolHeader,
} from './transcriptRows'
import { formatDurationMs } from '../../format'
import { subagentMouseProps } from './subagentMouse'
import { DiffFooter, DiffFooterContext, type DiffAction } from './DiffFooter'
import { DiffSection, DiffTotals, diffCode, diffOverview } from './ExpandedDiff'
import { streamDiffPreviewData, StreamDiffPreview } from './StreamDiffPreview'
import { activityLogDiffSummary, isActivityLogCompaction } from './transcriptRows'
import {
  nextTranscriptDiffRowIndex,
  type TranscriptDiffNoteDraft,
  type TranscriptDiffNote,
  type TranscriptDiffSelectionSpan,
  transcriptDiffStackRowAnchor,
  transcriptDiffSplitRowAnchor,
  transcriptDiffSelectionPointForStackRow,
  transcriptDiffSelectionPointForSplitRow,
  transcriptDiffCardNamespace,
  transcriptDiffSelectionKey,
  transcriptDiffSelectionSpanFromRowRange,
  transcriptDiffSelectionSpanFromSelection,
  renderTranscriptDiffNoteDraft,
  renderTranscriptDiffNoteCard,
} from './transcriptDiffSelection'
import { toolOutputContext } from './codeHighlight'
import { ansiRunSegments } from './ansiSegments'
import { codeSyntaxVersion, subscribeCodeSyntax } from './codeSyntax'

const THINKING_FOLD_GLYPHS: Record<ViewCardStyle['thinkingFold'], { open: string; folded: string }> = {
  chevron: { open: '▾', folded: '○' },
  triangle: { open: '▾', folded: '▸' },
  sign: { open: '-', folded: '+' },
  circle: { open: '●', folded: '○' },
}

const noopSubscribe = () => () => {}

// Conversation prose becomes difficult to scan when cards stretch across an
// ultrawide terminal. Keep normal cards at a readable measure while allowing
// diffs to use the full reader width for side-by-side content.
export const MAX_USER_CARD_WIDTH = 112

/** A centred stream view's own column, which tool rows and images share with its prose; null when the view sets none. */
function centredColumn({
  streamMode,
  viewStyle,
  transcriptWidth,
  rightPaneWidth,
  densityState,
}: Pick<TranscriptCardProps, 'streamMode' | 'viewStyle' | 'transcriptWidth' | 'rightPaneWidth' | 'densityState'>): number | null {
  if (!streamMode || transcriptWidth !== 'centered' || viewStyle.proseColumns === 'auto' || viewStyle.textWidth === 'full') return null
  return Math.max(16, Math.min(Math.max(rightPaneWidth - 4, 16) - densityState.bodyIndent, Number(viewStyle.proseColumns))) + densityState.bodyIndent
}

export type TranscriptCardProps = {
  hasExtras?: boolean
  card: TuiTranscriptCard
  display: CardDisplayData
  theme: TuiThemePalette
  densityState: DensityState
  syntaxStyle: SyntaxStyle | null
  rightPaneWidth: number
  isExpanded: boolean
  hasCursor: boolean
  isSelected: boolean
  isSearchHit: boolean
  isActiveMatch: boolean
  bookmarked: boolean
  onSelectCard: (cardKey: string) => void
  thinkingMode: boolean
  diffLayout: TuiDiffLayout
  imessageStyle: boolean
  transcriptWidth: TuiTranscriptWidth
  streamMode: boolean
  /** How the view draws a stream card: markers, prompt band, thinking, tool rows (tui/viewSpec.ts). */
  viewStyle: ViewCardStyle
  pendingToolActive?: boolean
  /**
   * The line under a turn's last reply — who answered and how long it took —
   * set only on that card and only in the continuous view. A card cannot know
   * it ends a turn, so the reader decides.
   */
  turnFooter?: string | null
  agentsMode: boolean
  agentToolCursorKey: string | null
  agentToolExpandedKeys: ReadonlySet<string>
  agentToolCollapsedKeys: ReadonlySet<string>
  onSelectAgentTool: (groupKey: string, toolKey: string) => void
  noteNamespace: string
  diffNotes: Map<string, TranscriptDiffNote>
  diffDraft: TranscriptDiffNoteDraft | null
  hoveredDiffAnchor: string | null
  activateDiffHover: (anchor: string, active?: boolean) => void
  openDiffNote: (selection: SelectedLineRange, cardKey?: string) => void
  sendDiffNoteToComposer: (card: TuiTranscriptCard, note: TranscriptDiffNote, label: string, diffText: string | null) => void
  diffPlain: boolean
  diffShowLineNumbers: boolean
  diffShowHunkHeaders: boolean
  diffRowCursor: number
  diffSelectionAnchor: number | null
  diffPlainCardKeys: ReadonlySet<string>
  diffHiddenLineNumberCardKeys: ReadonlySet<string>
  diffHiddenHunkHeaderCardKeys: ReadonlySet<string>
  diffRowCursorByCardKey: Readonly<Record<string, number>>
  diffSelectionAnchorByCardKey: Readonly<Record<string, number>>
  setDiffRowCursor: (cardKey: string, rowIndex: number, preserveSelection?: boolean) => void
  setDiffSelectionAnchor: (cardKey: string, rowIndex: number) => void
  // The session's working directory, used to resolve a relative path in the
  // transcript into a clickable target. Per card rather than module-level
  // because split panes can show two sessions rooted in different repositories,
  // and a path resolved against the wrong one is a link to nothing.
  linkCwd?: string
}

// Shared block-markdown body for the Stream and Agents views. Mirrors the
// reader card's three-way decision: full <markdown> (tables/headings/lists/
// fenced code) when syntax is on, the raw-source fallback with inline styling
// when it isn't, or null so the caller keeps its own bodyLines rendering.
// Both gated on the same `shouldRenderSyntaxMarkdown`/`markdownFallbackLines`
// the reader computes, so all views agree on when a card is "markdown".
// A body that is one paragraph of plain text, **bold** and `code` renders the
// same through the inline span renderer as through OpenTUI's <markdown> —
// characters, colours and attributes compared — and costs one text instead of
// a markdown renderable, a code renderable and a tree-sitter highlight round
// trip. Most stream cards are exactly that (a prompt, a short reply). Anything
// the two render differently stays on <markdown>: blocks and blank lines,
// _ and single * emphasis, ~~, links and anything linkable, entities, HTML.
export const MARKDOWN_BLOCK_START = /^(?: {4}|\t| {0,3}(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$)|>|```|~~~|\||={2,}\s*$|-{2,}\s*$))/m
export const MARKDOWN_NON_PLAIN = /[_~<>\\[\]&|]|``|(?<!\*)\*(?!\*)|\n\s*\n/
export function isPlainMarkdownParagraph(content: string): boolean {
  if (content.length > 4000) return false
  if (MARKDOWN_NON_PLAIN.test(content) || MARKDOWN_BLOCK_START.test(content)) return false
  if (/\*\*\*/.test(content) || (content.match(/\*\*/g)?.length ?? 0) % 2 !== 0) return false
  if ((content.match(/`/g)?.length ?? 0) % 2 !== 0) return false
  return !hasTuiLinkTarget(content)
}

export function renderCardMarkdownBody(opts: {
  markdownContent: string | null | undefined
  markdownFallbackLines: string[] | null
  shouldRenderSyntaxMarkdown: boolean
  syntaxStyle: SyntaxStyle | null
  theme: TuiThemePalette
  fg: string
  width: number
  selectionColors: SelectionColors
  keyPrefix: string
  linkCwd?: string
  streaming?: boolean
}): React.ReactNode | null {
  const { markdownContent, markdownFallbackLines, shouldRenderSyntaxMarkdown, syntaxStyle, theme, fg, width, selectionColors, keyPrefix, linkCwd, streaming } =
    opts
  if (shouldRenderSyntaxMarkdown && markdownContent && syntaxStyle && !streaming && isPlainMarkdownParagraph(markdownContent)) {
    return <text content={paragraphContent(markdownContent, theme, fg)} fg={fg} width={width} wrapMode="word" selectable {...selectionColors} />
  }
  if (shouldRenderSyntaxMarkdown && markdownContent && syntaxStyle) {
    return (
      <SelectableMarkdown
        documentKey={keyPrefix}
        content={markdownContent}
        syntaxStyle={syntaxStyle}
        fg={fg}
        width={width}
        selectionColors={selectionColors}
        borderColor={theme.border}
        streaming={streaming}
      />
    )
  }
  if (markdownFallbackLines) {
    return (
      <box flexDirection="column">
        {/* One text for every line — see groupLinesByBackground. */}
        <SpanText fg={fg} wrapMode="none" selectable {...selectionColors}>
          {markdownFallbackLines.map((line, index) => (
            <React.Fragment key={index}>
              {index > 0 ? '\n' : null}
              {hasInlineSpans(line) ? renderInlineMarkdownClipped(line, theme, fg, width, `${keyPrefix}:mdf:${index}`, linkCwd) : fitText(line, width)}
            </React.Fragment>
          ))}
        </SpanText>
      </box>
    )
  }
  return null
}

// Consecutive body lines that share a background are one <text>, one line per
// row. A line was a box and a text of its own, so a six-line card mounted twelve
// renderables for its body alone, and mounting is what a reader window slide or
// a tab switch spends its time on (createInstance was a quarter of the samples
// in split-reader scrolling). Spans carry each line's colour, so the rows render
// exactly as before; a line with its own background still gets its own box.
export function groupLinesByBackground<T>(lines: readonly T[], backgroundOf: (line: T) => string): Array<{ start: number; background: string; lines: T[] }> {
  const groups: Array<{ start: number; background: string; lines: T[] }> = []
  for (let index = 0; index < lines.length; index += 1) {
    const background = backgroundOf(lines[index])
    const last = groups[groups.length - 1]
    if (last && last.background === background) last.lines.push(lines[index])
    else groups.push({ start: index, background, lines: [lines[index]] })
  }
  return groups
}

export const EMPTY_STACK_DIFF_ROWS: TuiPierreDiffRow[] = []
export const EMPTY_SPLIT_DIFF_ROWS: TuiPierreSplitRow[] = []
export const EMPTY_DIFF_ROWS: Array<TuiPierreDiffRow | TuiPierreSplitRow> = []

export function TranscriptCardInner({
  hasExtras,
  card,
  display,
  theme,
  densityState,
  syntaxStyle,
  rightPaneWidth,
  isExpanded,
  hasCursor,
  isSelected,
  isSearchHit,
  isActiveMatch,
  bookmarked,
  onSelectCard,
  thinkingMode,
  diffLayout,
  imessageStyle,
  transcriptWidth,
  streamMode,
  viewStyle,
  pendingToolActive = false,
  turnFooter,
  agentsMode,
  agentToolCursorKey,
  agentToolExpandedKeys,
  agentToolCollapsedKeys,
  onSelectAgentTool,
  noteNamespace: sessionNoteNamespace,
  diffNotes,
  diffDraft,
  hoveredDiffAnchor,
  activateDiffHover,
  openDiffNote,
  sendDiffNoteToComposer,
  diffPlain,
  diffShowLineNumbers,
  diffShowHunkHeaders,
  diffRowCursor,
  diffSelectionAnchor,
  diffPlainCardKeys,
  diffHiddenLineNumberCardKeys,
  diffHiddenHunkHeaderCardKeys,
  diffRowCursorByCardKey,
  diffSelectionAnchorByCardKey,
  setDiffRowCursor,
  setDiffSelectionAnchor,
  linkCwd,
}: TranscriptCardProps) {
  const noteNamespace = transcriptDiffCardNamespace(sessionNoteNamespace, card.key)
  const {
    landmarks,
    bodyLines: originalLines,
    diffView,
    codeBlockLineCounts,
    headerMeta,
    accent,
    isThinkingCard,
    categoryEmoji,
    isInsight,
    markdownFallbackLines,
  } = display
  const labelImages = viewStyle.attachmentLabels && card.role === 'user'
  const bodyLines = labelImages
    ? originalLines.map((line) => (line.text.includes('[local image] ') ? { ...line, text: labelPromptImages(line.text) } : line))
    : originalLines

  // A card that shows code redraws when its own parse lands; every other card never subscribes.
  const codeCards = !syntaxStyle ? [] : card.category === 'diff' ? [card] : agentToolCardsFor(card).filter((toolCard) => toolOutputContext(toolCard) !== null)
  useSyncExternalStore(codeCards.length ? subscribeCodeSyntax : noopSubscribe, () => codeCards.reduce((sum, toolCard) => sum + codeSyntaxVersion(toolCard), 0))

  const tree = treeConnectors(viewStyle)
  const diffTextForComposer = card.category === 'diff' ? cardDiffText(card, isExpanded) : null
  const cardOpensFile = hasCursor && cardFilePaths(card).length > 0
  // Comprehension: an expanded edit card kept on screen counts as reading what it added.
  const seenDiffPath =
    card.category === 'diff' && isExpanded && diffTextForComposer ? filePathFromDiffText(diffTextForComposer, diffMetaFilePath(card) ?? '') : null
  const seenDiffLines = useMemo(() => (seenDiffPath && diffTextForComposer ? addedLinesOfDiff(diffTextForComposer) : null), [seenDiffPath, diffTextForComposer])
  useCodeSeen(seenDiffPath, seenDiffLines, Boolean(seenDiffPath))
  const marker = hasCursor
    ? styleGlyph(viewStyle, viewStyle.cardCursorMarker, '>')
    : isSelected
      ? styleGlyph(viewStyle, viewStyle.cardSelectedMarker, ':')
      : card.role === 'user'
        ? styleGlyph(viewStyle, viewStyle.agentUserMarker, '▸')
        : styleGlyph(viewStyle, viewStyle.agentReplyMarker, '●')
  const cardBg = card.role === 'user' ? theme.userBg : hasCursor ? theme.surface3 : isSelected ? theme.surface2 : isInsight ? theme.surface2 : theme.surface
  const borderColor = hasCursor
    ? accent
    : isActiveMatch
      ? theme.amber
      : isSearchHit
        ? theme.cyan
        : isInsight
          ? theme.violet
          : bookmarked
            ? theme.amber
            : isSelected
              ? theme.border2
              : card.role === 'user'
                ? accent
                : theme.border
  const availableCardWidth = Math.max(rightPaneWidth - 4, 20)
  // Native diff review keeps the full reader width. Once a diff is presented
  // as an Agents operation, its outer container should follow the same centered
  // width as every multi-tool group; the nested diff still fills that container.
  const centeredCard = shouldCenterTranscriptCard(card, transcriptWidth, agentsMode)
  // A stream view whose text width is "full" spends the whole pane on its rows, as its prose does.
  const fullWidthStream = Boolean(streamMode) && viewStyle.textWidth === 'full'
  const boundedCard = !fullWidthStream && (centeredCard || (transcriptWidth === 'readable' && card.category === 'conversation' && !card.codeBlocks?.length))
  const readableCardWidth =
    toolCallWidth(card, viewStyle.toolWidth, availableCardWidth, transcriptMeasure(availableCardWidth, transcriptWidth)) ??
    (boundedCard ? transcriptMeasure(availableCardWidth, transcriptWidth) : availableCardWidth)
  const userBubble = centeredCard && card.role === 'user'
  const cardWidth = userBubble ? Math.min(Math.max(Math.floor(readableCardWidth * 0.78), 20), MAX_USER_CARD_WIDTH) : readableCardWidth
  const imessageUserBubble = userBubble && imessageStyle
  const maxTitleWidth = Math.max(cardWidth - 4, 20)
  const titleMeta = joinMeta([
    headerMeta,
    card.category === 'diff' ? `s ${diffLayout}` : null,
    isSearchHit ? 'match' : null,
    hasCursor ? (card.usageSummary ?? null) : null,
    hasCursor && card.durationLabel ? `⏱ ${card.durationLabel}` : null,
    hasCursor ? `y copy  b bookmark  Q reply${cardOpensFile ? '  ⌃E open file' : ''}` : null,
  ])
  const cardTitleColor = hasCursor || isSearchHit ? accent : isActiveMatch || bookmarked ? theme.amber : theme.dim
  const bookmarkGlyph = bookmarked ? '★ ' : ''
  const cardTitleFull = `${marker} ${bookmarkGlyph}${categoryEmoji}${card.label}${titleMeta ? `  ${titleMeta}` : ''}`
  const cardTitle =
    cardTitleFull.length > maxTitleWidth
      ? cardTitleFull.slice(0, Math.max(maxTitleWidth - viewStyle.truncationMarker.length, 0)) + viewStyle.truncationMarker
      : cardTitleFull
  const bubbleTextColor = imessageUserBubble ? '#ffffff' : theme.text
  const bodyInnerWidth = Math.max(cardWidth - densityState.bodyIndent - 8, 16)
  const markdownWidth = Math.max(cardWidth - densityState.bodyIndent - 8, 20)
  const effectiveDiffLayout = diffLayout === 'split' && (diffView?.splitRows.length ?? 0) > 0 ? 'split' : 'stack'
  const rawDiffLines = useMemo(
    () => (diffPlain ? (card.editDiff ?? extractDiffText(card.expandedLines) ?? '').split('\n').filter((line) => line.length > 0) : []),
    [diffPlain, card],
  )
  const activeDiffRows = !diffPlain && diffView ? (effectiveDiffLayout === 'split' ? diffView.splitRows : diffView.rows) : EMPTY_DIFF_ROWS
  const fileFolds = useDiffFileFolds(noteNamespace)
  const revealFile = React.useRef<RevealRow | null>(null)
  const multiFile = streamMode && isExpanded && (diffView?.files?.length ?? 0) > 1
  const renderedDiffRows = useMemo(() => {
    const rows = unfoldedRows(activeDiffRows, multiFile ? fileFolds : undefined)
    return diffShowHunkHeaders ? rows : rows.filter((row) => row.tone !== 'hunk')
  }, [activeDiffRows, multiFile, fileFolds, diffShowHunkHeaders])
  const activateFile = (path: string, fromTree: boolean) => {
    const index = renderedDiffRows.findIndex((row) => row.tone === 'file' && row.filePath === path)
    if (index < 0) return
    const folded = !!fileFolds?.has(path)
    if (!fromTree || folded) setDiffFileFold(noteNamespace, path, !fromTree && !folded)
    setDiffRowCursor(card.key, index)
    if (fromTree) revealFile.current?.(index, false, 'start')
  }
  const diffRows = useMemo(
    () => (isExpanded ? renderedDiffRows : renderedDiffRows.slice(0, densityState.bodyLines)),
    [renderedDiffRows, isExpanded, densityState.bodyLines],
  )
  const hiddenDiffRows = renderedDiffRows.length - diffRows.length
  const stackedDiffRows = !diffPlain && effectiveDiffLayout === 'stack' ? (diffRows as TuiPierreDiffRow[]) : EMPTY_STACK_DIFF_ROWS
  const splitDiffRows = !diffPlain && effectiveDiffLayout === 'split' ? (diffRows as TuiPierreSplitRow[]) : EMPTY_SPLIT_DIFF_ROWS
  const diffGutterWidth = useMemo(() => {
    let max = 1
    if (diffShowLineNumbers) for (const row of stackedDiffRows) max = Math.max(max, row.oldLine ?? 0, row.newLine ?? 0)
    return String(max).length
  }, [diffShowLineNumbers, stackedDiffRows])
  const diffBadgeWidth = 3
  const diffTextWidth = Math.max(bodyInnerWidth - (diffShowLineNumbers ? diffGutterWidth * 2 + 2 : 0) - 5 - diffBadgeWidth - 1, 12)
  const splitGutterWidth = useMemo(() => {
    if (!diffShowLineNumbers) return 0
    let max = 1
    for (const row of splitDiffRows) max = Math.max(max, row.left?.lineNum ?? 0, row.right?.lineNum ?? 0)
    return String(max).length
  }, [diffShowLineNumbers, splitDiffRows])
  const splitDividerWidth = 1
  const splitBadgeWidth = 1
  const splitContentWidth = Math.max(bodyInnerWidth - splitBadgeWidth, 2)
  const splitLeftWidth = Math.floor((splitContentWidth - splitDividerWidth) / 2)
  const splitRightWidth = splitContentWidth - splitDividerWidth - splitLeftWidth
  const diffSelectionRows = renderedDiffRows
  const overview = useMemo(
    () => (streamMode && isExpanded && diffView && !diffPlain ? diffOverview(diffView, linkCwd) : null),
    [streamMode, isExpanded, diffView, diffPlain, linkCwd],
  )
  const diffSelectionCurrentIndex = diffSelectionRows.length > 0 ? clamp(diffRowCursor, 0, diffSelectionRows.length - 1) : 0
  const selectionAnchorIndex = diffSelectionAnchor != null ? clamp(diffSelectionAnchor, 0, Math.max(diffSelectionRows.length - 1, 0)) : null
  const diffSelectionSpan =
    diffSelectionRows.length > 0
      ? selectionAnchorIndex != null
        ? transcriptDiffSelectionSpanFromRowRange(noteNamespace, diffSelectionRows, selectionAnchorIndex, diffSelectionCurrentIndex)
        : transcriptDiffSelectionSpanFromRowRange(noteNamespace, diffSelectionRows, diffSelectionCurrentIndex, diffSelectionCurrentIndex)
      : null
  const diffSelectionKey = diffSelectionSpan?.key ?? null
  const diffSelectionCurrentSelection = diffSelectionSpan?.selection ?? null
  const diffSelectionStartIndex = diffSelectionSpan?.startIndex ?? diffSelectionCurrentIndex
  const diffSelectionEndIndex = diffSelectionSpan?.endIndex ?? diffSelectionCurrentIndex
  const diffSelectionNotesByEndIndex = useMemo(() => {
    const notesByEndIndex = new Map<number, Array<{ key: string; note: TranscriptDiffNote; label: string; span: TranscriptDiffSelectionSpan }>>()
    if (diffPlain || !diffView) return notesByEndIndex
    const rows = diffSelectionRows
    for (const [key, note] of diffNotes) {
      const span = transcriptDiffSelectionSpanFromSelection(noteNamespace, rows, note.range)
      if (!span) continue
      const legacyKey = transcriptDiffSelectionKey(sessionNoteNamespace, note.range)
      if (span.key !== key && (legacyKey !== key || diffNotes.has(span.key))) continue
      const list = notesByEndIndex.get(span.endIndex) ?? []
      list.push({ key, note, label: span.label, span })
      notesByEndIndex.set(span.endIndex, list)
    }
    return notesByEndIndex
  }, [diffNotes, diffPlain, diffView, diffSelectionRows, noteNamespace, sessionNoteNamespace])
  const diffDraftSpan = useMemo(() => {
    if (diffPlain || !diffView || !diffDraft) return null
    const rows = diffSelectionRows
    const span = transcriptDiffSelectionSpanFromSelection(noteNamespace, rows, diffDraft.range)
    return span?.key === diffDraft.anchor ? span : null
  }, [diffDraft, diffPlain, diffView, diffSelectionRows, noteNamespace])
  const shouldRenderSyntaxMarkdown = Boolean(
    (isExpanded || showsFullProse(card, streamMode)) &&
    card.markdownContent &&
    !card.hasMermaidDiagrams &&
    syntaxStyle &&
    canRenderMarkdownWithSyntax(card.markdownContent),
  )
  const review = React.useContext(DiffFooterContext)
  const [syntaxOff, setSyntaxOff] = React.useState(false)
  const onDiffAction = (action: DiffAction) => {
    if (action === 'syntax') return setSyntaxOff((value) => !value)
    if (!review) return
    if (action === 'v' || action === 's' || action === 'n' || action === 'm') return review.toggle(action, card.key)
    if (action === '{' || action === '}') {
      const rows = unfoldedRows(activeDiffRows, multiFile ? fileFolds : undefined)
      const next = nextTranscriptDiffRowIndex(rows, diffSelectionCurrentIndex, action === '{' ? -1 : 1, diffShowHunkHeaders)
      if (next != null) setDiffRowCursor(card.key, next)
      return
    }
    if (action === 'J' || action === 'K') {
      if (!diffSelectionRows.length) return
      if (selectionAnchorIndex == null) setDiffSelectionAnchor(card.key, diffSelectionCurrentIndex)
      setDiffRowCursor(card.key, clamp(diffSelectionCurrentIndex + (action === 'J' ? 1 : -1), 0, diffSelectionRows.length - 1), true)
      return
    }
    if (!diffSelectionSpan) return review.notice('No diff row selected')
    if (action === 'a') return openDiffNote(diffSelectionSpan.selection, card.key)
    const key = diffNotes.has(diffSelectionSpan.key) ? diffSelectionSpan.key : transcriptDiffSelectionKey(sessionNoteNamespace, diffSelectionSpan.selection)
    const note = diffNotes.get(key)
    if (!note) return review.notice('No note on the selected diff row')
    if (action === 'x') return review.remove(key)
    sendDiffNoteToComposer(card, note, diffSelectionSpan.label, diffTextForComposer)
  }
  const diffFooter =
    card.category === 'diff' ? (
      <DiffFooter
        width={bodyInnerWidth}
        theme={theme}
        plain={diffPlain}
        layout={diffLayout}
        numbers={diffShowLineNumbers}
        headers={diffShowHunkHeaders}
        syntax={!syntaxOff}
        onAction={onDiffAction}
      />
    ) : null
  const beginDiffMouseSelection = (event: MouseEvent, rowIndex: number) => {
    if (event.button !== 0) return
    event.stopPropagation()
    if (event.modifiers.shift) {
      setDiffSelectionAnchor(card.key, diffSelectionAnchor ?? diffSelectionCurrentIndex)
    } else {
      setDiffSelectionAnchor(card.key, rowIndex)
    }
    setDiffRowCursor(card.key, rowIndex, true)
  }
  const updateDiffMouseSelection = (event: MouseEvent, rowIndex: number) => {
    if (event.button !== 0 || (!event.isDragging && event.type !== 'drag')) return
    event.stopPropagation()
    setDiffRowCursor(card.key, rowIndex, true)
  }
  const clearDiffRowHover = (event: MouseEvent, anchor: string | null) => {
    const row = event.currentTarget
    if (!anchor || !row) return
    if (event.x < row.x || event.x >= row.x + row.width || event.y < row.y || event.y >= row.y + row.height) {
      activateDiffHover(anchor, false)
    }
  }
  const landmarkWidth = readableCardWidth - 4
  const selectionColors = terminalSelectionColors(theme)

  if (agentsMode) {
    const column =
      toolCallWidth(card, viewStyle.toolWidth, availableCardWidth, availableCardWidth) == null
        ? centredColumn({ streamMode, viewStyle, transcriptWidth, rightPaneWidth, densityState })
        : null
    const agentWidth = Math.max(Math.min(readableCardWidth, column ?? Infinity), 24)
    const landmarkWidth = agentWidth - 4
    const toolCards = agentToolCardsFor(card)
    const operationalCard = toolCards.length > 0
    const streamAskUserCard = streamMode && toolCards.length === 1 && streamToolSummaryName(toolCards[0]) === 'ask user' ? toolCards[0] : null
    const streamAskUserLines = streamAskUserCard ? (isExpanded ? streamAskUserCard.expandedLines : streamAskUserCard.lines) : []
    const streamGroupMarker = operationalCard ? streamToolGroupMarker(toolCards) : '•'
    const operationFailed = operationalCard && streamGroupMarker === '×'
    const operationRunning = operationalCard && toolCards.some((tool) => tool.pending)
    const operationStatus = joinMeta([operationFailed ? 'failed' : null, operationRunning ? 'running' : null])
    const agentAccent = operationFailed ? theme.red : operationalCard ? theme.amber : accent
    const agentBg = hasCursor ? theme.surface3 : isSelected ? theme.surface2 : cardBg
    const streamAgentBg = hasCursor ? (isExpanded && agentToolCursorKey ? theme.surface2 : theme.userBg) : undefined
    const activityLog = streamMode && viewStyle.toolRows === 'activity-log'
    const compactCounts = streamMode && viewStyle.toolRows === 'compact-counts'
    const commandPreviews = streamMode && viewStyle.toolRows === 'command-previews'
    const treePreviews = streamMode && viewStyle.toolRows === 'tree-previews'
    const compactTools = activityLog || compactCounts || commandPreviews || treePreviews
    const contentWidth = compactTools ? agentWidth : Math.max(agentWidth - 2, 16)
    const agentBodyWidth = compactTools ? contentWidth : Math.max(contentWidth - 2, 12)
    const agentMarkdownBody = renderCardMarkdownBody({
      markdownContent: card.markdownContent,
      markdownFallbackLines,
      shouldRenderSyntaxMarkdown,
      syntaxStyle,
      theme,
      fg: theme.text,
      width: agentBodyWidth,
      selectionColors,
      keyPrefix: `${card.key}:agent`,
    })
    const toolCount = toolCards.length || bodyLines.filter((line) => line.tone === 'tool' && /^tool\s+/i.test(line.text.trim())).length || 1
    const headerLabel = operationalCard
      ? `${toolCount} tool ${toolCount === 1 ? 'call' : 'calls'}${!streamMode && operationStatus ? ` · ${operationStatus}` : ''}`
      : card.label
    const agentsMarker = hasCursor
      ? styleGlyph(viewStyle, viewStyle.cardCursorMarker, '>')
      : operationFailed
        ? styleGlyph(viewStyle, viewStyle.agentFailedMarker, '×')
        : operationRunning
          ? styleGlyph(viewStyle, viewStyle.agentRunningMarker, '○')
          : operationalCard
            ? styleGlyph(viewStyle, viewStyle.agentToolMarker, '⚙')
            : card.role === 'user'
              ? styleGlyph(viewStyle, viewStyle.agentUserMarker, '▸')
              : styleGlyph(viewStyle, viewStyle.agentReplyMarker, '●')
    const agentsTitleMeta = joinMeta([
      headerMeta,
      isSearchHit ? 'match' : null,
      bookmarked ? 'bookmarked' : null,
      hasCursor ? (card.usageSummary ?? null) : null,
      hasCursor && card.durationLabel ? `⏱ ${card.durationLabel}` : null,
      hasCursor ? `y copy  b bookmark  Q reply${cardOpensFile ? '  ⌃E open file' : ''}` : null,
    ])
    const agentsMaxTitleWidth = Math.max(agentWidth - 4, 20)
    const agentsCardTitleFull = `${agentsMarker} ${headerLabel}${agentsTitleMeta ? `  ${agentsTitleMeta}` : ''}`
    const agentsCardTitle =
      agentsCardTitleFull.length > agentsMaxTitleWidth
        ? agentsCardTitleFull.slice(0, Math.max(agentsMaxTitleWidth - viewStyle.truncationMarker.length, 0)) + viewStyle.truncationMarker
        : agentsCardTitleFull
    const expandedToolDisplays =
      isExpanded && toolCards.length > 0 && !streamAskUserCard
        ? toolCards.map((toolCard) => {
            const toolExpanded = agentToolCardIsExpanded(toolCard, agentToolExpandedKeys, agentToolCollapsedKeys)
            return {
              card: toolCard,
              display: nestedAgentToolDisplay(toolCard, toolCard.provider, toolExpanded, densityState.bodyLines, Boolean(syntaxStyle), thinkingMode),
              isExpanded: toolExpanded,
              hasCursor: hasCursor && agentToolCursorKey === toolCard.key,
            }
          })
        : []
    const rendersCollapsedStreamTools = streamMode && operationalCard && !isExpanded
    return (
      <box
        flexDirection="column"
        marginBottom={
          streamMode && operationalCard && viewStyle.tightTools
            ? 0
            : streamMode
              ? Math.max(streamCardGap(viewStyle, densityState.streamGap), commandPreviews && operationalCard ? 1 : 0)
              : densityState.cardGap
        }
        width={agentWidth}
        alignSelf={centeredCard ? 'center' : undefined}
      >
        {landmarks.map((landmark, landmarkIndex) => {
          const color = landmark.kind === 'resume' ? theme.cyan : landmark.kind === 'unread' ? theme.amber : landmark.kind === 'day' ? theme.violet : theme.dim
          return (
            <box key={`${card.key}:agent-landmark:${landmarkIndex}`} paddingX={1}>
              <text fg={color} width={landmarkWidth} wrapMode="none" selectable {...selectionColors} {...turnSummaryMouseProps(landmark)}>
                {streamMode
                  ? streamLandmarkText(landmark, landmarkWidth, viewStyle.plainTurnSummary, viewStyle.turnRuleGlyph)
                  : fitText(landmark.text, landmarkWidth)}
              </text>
            </box>
          )
        })}
        <box
          id={`${hasExtras ? 'card-content' : 'card'}:${card.key}`}
          flexDirection="row"
          width={agentWidth}
          // Explicit edges clear native borders when keyed cards change views.
          // A single separator keeps operational groups distinct without boxing
          // every message; cursor emphasis does not change the row geometry.
          border={streamMode ? [] : ['top']}
          borderStyle={streamMode ? undefined : hasCursor ? 'heavy' : viewStyle.cardBorder}
          borderColor={streamMode ? undefined : hasCursor || isSearchHit || operationFailed ? agentAccent : theme.border}
          backgroundColor={streamMode ? streamAgentBg : agentBg}
          title={streamMode ? undefined : agentsCardTitle}
          titleColor={hasCursor || isSearchHit || operationFailed || operationRunning ? agentAccent : theme.dim}
          onMouseDown={(event) => {
            if (event.button !== 0) return
            onSelectCard(card.key)
          }}
        >
          <box flexDirection="column" width={contentWidth} paddingX={compactTools ? 0 : 1} paddingBottom={streamMode ? 0 : densityState.bodyPad}>
            {streamAskUserCard ? (
              <box flexDirection="column">
                {streamAskUserLines.map((line, lineIndex) => (
                  <SpanText key={`${card.key}:stream-ask-user:${lineIndex}`} fg={transcriptColor(line, theme)} wrapMode="none" selectable {...selectionColors}>
                    {line.tone === 'tool'
                      ? renderInlineTextSegments(transcriptToolLineSegments(line.text, theme), agentBodyWidth, theme.dim)
                      : hasInlineSpans(line.text)
                        ? renderInlineMarkdownClipped(
                            line.text,
                            theme,
                            transcriptColor(line, theme),
                            agentBodyWidth,
                            `${card.key}:stream-ask-user-md:${lineIndex}`,
                            linkCwd,
                          )
                        : fitText(line.text, agentBodyWidth)}
                  </SpanText>
                ))}
              </box>
            ) : rendersCollapsedStreamTools ? (
              <TranscriptTools
                card={card}
                toolCards={toolCards}
                theme={theme}
                viewStyle={viewStyle}
                width={agentBodyWidth}
                syntaxStyle={syntaxStyle}
                operationFailed={operationFailed}
                operationRunning={operationRunning}
                pendingToolActive={pendingToolActive}
                hasCursor={hasCursor}
                expanded={agentToolExpandedKeys}
              />
            ) : streamMode && (!activityLog || toolCards.length > 1) ? (
              <SpanText fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
                {renderInlineTextSegments(
                  [
                    {
                      text: hasCursor ? `${styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')} ` : `${statusDisplayMarker(streamGroupMarker, viewStyle)} `,
                      fg: hasCursor ? theme.text : streamStatusColor(streamGroupMarker, theme),
                    },
                    // Key hints belong to the card the cursor is on, like every
                    // other hint in this branch; a cursor-less view shows none.
                    { text: hasCursor && viewStyle.toolHints ? `${headerLabel}  ·  e collapse  ·  j/k select` : headerLabel, fg: theme.dim },
                  ],
                  agentBodyWidth,
                  theme.dim,
                )}
              </SpanText>
            ) : null}
            {expandedToolDisplays.length > 0 ? (
              <box flexDirection="column" marginTop={streamMode ? 0 : 1}>
                {expandedToolDisplays.map((toolEntry, toolIndex) => {
                  const toolCard = toolEntry.card
                  return (
                    <box
                      key={`${card.key}:agent-tool-card:${toolCard.key}:${toolIndex}`}
                      id={`${toolEntry.isExpanded ? 'tool-row-open' : 'tool-row'}:${toolCard.key}`}
                      flexDirection="column"
                    >
                      <TranscriptCard
                        card={toolCard}
                        display={toolEntry.display}
                        theme={theme}
                        densityState={densityState}
                        syntaxStyle={syntaxStyle}
                        rightPaneWidth={agentBodyWidth + 4}
                        isExpanded={toolEntry.isExpanded}
                        hasCursor={toolEntry.hasCursor}
                        isSelected={toolEntry.hasCursor}
                        isSearchHit={false}
                        isActiveMatch={false}
                        bookmarked={false}
                        onSelectCard={() => {
                          onSelectCard(card.key)
                          onSelectAgentTool(card.key, toolCard.key)
                        }}
                        thinkingMode={thinkingMode}
                        diffLayout={diffLayout}
                        imessageStyle={imessageStyle}
                        transcriptWidth="full"
                        streamMode={streamMode}
                        viewStyle={nestedViewCardStyle(viewStyle)}
                        agentsMode={false}
                        agentToolCursorKey={null}
                        agentToolExpandedKeys={EMPTY_EXPANDED_KEYS}
                        agentToolCollapsedKeys={EMPTY_EXPANDED_KEYS}
                        onSelectAgentTool={NOOP_SELECT_AGENT_TOOL}
                        noteNamespace={noteNamespace}
                        diffNotes={diffNotes}
                        diffDraft={diffDraft}
                        hoveredDiffAnchor={hoveredDiffAnchor}
                        activateDiffHover={activateDiffHover}
                        openDiffNote={openDiffNote}
                        sendDiffNoteToComposer={sendDiffNoteToComposer}
                        diffPlain={diffPlainCardKeys.has(toolCard.key)}
                        diffShowLineNumbers={!diffHiddenLineNumberCardKeys.has(toolCard.key)}
                        diffShowHunkHeaders={!diffHiddenHunkHeaderCardKeys.has(toolCard.key)}
                        diffRowCursor={diffRowCursorByCardKey[toolCard.key] ?? 0}
                        diffSelectionAnchor={diffSelectionAnchorByCardKey[toolCard.key] ?? null}
                        diffPlainCardKeys={diffPlainCardKeys}
                        diffHiddenLineNumberCardKeys={diffHiddenLineNumberCardKeys}
                        diffHiddenHunkHeaderCardKeys={diffHiddenHunkHeaderCardKeys}
                        diffRowCursorByCardKey={diffRowCursorByCardKey}
                        diffSelectionAnchorByCardKey={diffSelectionAnchorByCardKey}
                        setDiffRowCursor={setDiffRowCursor}
                        setDiffSelectionAnchor={setDiffSelectionAnchor}
                      />
                    </box>
                  )
                })}
              </box>
            ) : rendersCollapsedStreamTools || streamAskUserCard ? null : agentMarkdownBody ? (
              agentMarkdownBody
            ) : (
              bodyLines.map((line, lineIndex) => {
                const toolLine = operationalCard && line.tone === 'tool'
                const wrapProse = !operationalCard && isExpanded
                const colored = operationalCard && !toolLine ? highlightedToolOutput(card, line, theme, syntaxStyle) : null
                return (
                  <box key={`${card.key}:agent-line:${lineIndex}`} backgroundColor={!streamMode && toolLine ? theme.surface2 : undefined}>
                    <SpanText fg={transcriptColor(line, theme)} width={agentBodyWidth} wrapMode={wrapProse ? 'word' : 'none'} selectable {...selectionColors}>
                      {toolLine
                        ? renderInlineTextSegments(
                            transcriptToolLineSegments(line.text, theme, streamMode ? tree.last : '› ', theme.dim, streamMode),
                            agentBodyWidth,
                            theme.dim,
                          )
                        : colored
                          ? renderInlineTextSegments(colored, agentBodyWidth, theme.dim)
                          : wrapProse
                            ? renderInlineMarkdownSpans(line.text, theme, transcriptColor(line, theme), `${card.key}:agent-md:${lineIndex}`, linkCwd)
                            : hasInlineSpans(line.text)
                              ? renderInlineMarkdownClipped(
                                  line.text,
                                  theme,
                                  transcriptColor(line, theme),
                                  agentBodyWidth,
                                  `${card.key}:agent-md:${lineIndex}`,
                                  linkCwd,
                                )
                              : fitText(line.text, agentBodyWidth)}
                    </SpanText>
                  </box>
                )
              })
            )}
          </box>
        </box>
      </box>
    )
  }

  // Keep collapsed diffs compact in Stream mode, but route expanded diffs
  // through the full card renderer below. That renderer owns the existing
  // split/stack/plain views, hunk navigation, range selection, notes, and
  // composer actions; duplicating it here would make the two views drift.
  if (streamMode && !(card.category === 'diff' && isExpanded)) {
    // Collapsed diff rows stay inside the centered column too (unlike the
    // reader path's diff exemption) — only expanded diffs, routed to the full
    // renderer above, keep the whole pane width.
    const streamCentered = transcriptWidth === 'centered'
    // The transcript pane spends two columns on its border and two more on
    // the surrounding paddingX={1}; bodyIndent is budgeted separately below.
    const streamAvailableWidth = Math.max(rightPaneWidth - 4, 16)
    const streamWidthLimit =
      viewStyle.proseColumns === 'auto' || (viewStyle.messageLayout === 'bubbles' && transcriptWidth === 'full') ? Infinity : Number(viewStyle.proseColumns)
    const streamFullWidth = streamAvailableWidth - densityState.bodyIndent
    const streamProseWidth = Math.min(viewStyle.textWidth === 'full' ? streamFullWidth : transcriptMeasure(streamFullWidth, transcriptWidth), streamWidthLimit)
    const streamWidth = Math.max(
      toolCallWidth(card, viewStyle.toolWidth, streamFullWidth, streamProseWidth) ??
        Math.min(
          viewStyle.textWidth === 'full' || (transcriptWidth === 'readable' && (card.category !== 'conversation' || Boolean(card.codeBlocks?.length)))
            ? streamFullWidth
            : transcriptMeasure(streamFullWidth, transcriptWidth),
          streamWidthLimit,
        ),
      16,
    )
    const streamLandmarkWidth = streamWidth + densityState.bodyIndent
    // Subagent cards prefix the marker with one ↪ per spawn-chain level
    // (`subagent:parent/child` origin), widening the marker gutter to match.
    const streamSubagentArrows = card.subagentDepth ? '↪'.repeat(Math.min(card.subagentDepth, 3)) : ''
    // The continuous view spends no columns on a marker gutter — the left rule
    // already says whose message this is, and a glyph per line is the thing
    // that stops a transcript reading as prose. Subagent arrows stay: they say
    // something the rule cannot, and they are why this is not simply zero.
    const continuousMode = viewStyle.messageLayout === 'continuous'
    // The provider-styled prompts (codex, claude, copilot) drop the rule and the
    // indent: the band alone marks a prompt.
    const flushLeft = !viewStyle.promptRule
    const bubbleLayout = viewStyle.messageLayout === 'bubbles' && card.category === 'conversation' && !(viewStyle.noticeMarkers && card.notice)
    const bubblePrompt = bubbleLayout && card.role === 'user' && viewStyle.promptShape !== 'band'
    const bubbleInset = viewStyle.promptShape === 'compact' ? 1 : 2
    const streamMarkerWidth = (continuousMode || bubbleLayout ? 0 : 2) + streamSubagentArrows.length
    // Every continuous message starts its text in the column a prompt's text
    // does (rule + two), so prompts and replies share one left edge the way
    // opencode's do; only the prompt draws the rule.
    const continuousInset = 3
    const showsTime = Boolean(card.timestampMs) && (card.role === 'user' ? viewStyle.promptTimestamps : viewStyle.replyTimestamps)
    const okRowHidden = hidesOkRow(card, bodyLines)
    // A command that took a while says so beside its time.
    const slowMs = okRowHidden ? (card.toolTimings ?? []).reduce((total, timing) => total + timing.durationMs, 0) : 0
    const timeText =
      showsTime && card.timestampMs
        ? `${slowMs >= 1000 ? `${formatDurationMs(slowMs)} · ` : ''}${formatCopilotTimestamp(card.timestampMs, viewStyle.timeFormat)}`
        : ''
    const copilotTimeWidth = timeText ? Math.max(8, timeText.length + 1) : 0
    // Size the bubble to the longest displayed line in terminal cells.
    const bubbleCap = viewStyle.limitBubbles ? Math.min(streamLandmarkWidth, Math.max(24, Math.floor(streamLandmarkWidth * 0.75))) : streamLandmarkWidth
    const promptWidth =
      bubblePrompt && bodyLines.length && (viewStyle.limitBubbles || bodyLines.length === 1)
        ? bodyLines.reduce(
            (width, line) =>
              width >= bubbleCap || line.text.includes('\n')
                ? bubbleCap
                : Math.max(width, (globalThis as unknown as { Bun: { stringWidth(text: string): number } }).Bun.stringWidth(line.text)),
            0,
          )
        : streamWidth
    const bubbleWidth = Math.min(bubbleCap, Math.max(5, promptWidth + 2 * bubbleInset + streamMarkerWidth + copilotTimeWidth))
    const streamTextWidth = bubblePrompt
      ? Math.max(1, bubbleWidth - 2 * bubbleInset - streamMarkerWidth - copilotTimeWidth)
      : continuousMode
        ? Math.max(streamLandmarkWidth - continuousInset - streamMarkerWidth, 12)
        : Math.max(streamWidth - streamMarkerWidth - copilotTimeWidth, 12)
    const streamChildTextWidth = bubbleLayout ? streamTextWidth : continuousMode ? Math.max(streamTextWidth - 2, 10) : Math.max(streamWidth - 4, 10)
    // Turn separators are the rule the band replaces: a prompt on its own
    // panel already says where a turn starts.
    const streamLandmarks = !viewStyle.turnRules && !viewStyle.plainTurnSummary ? landmarks.filter((landmark) => landmark.kind !== 'turn') : landmarks
    const plainPrompt = card.role === 'user' && (viewStyle.promptBand === 'plain' || viewStyle.promptBand === 'ruled')
    const reasoningInDetails =
      viewStyle.thinking === 'details-only' &&
      !isExpanded &&
      !thinkingMode &&
      (card.thinkingTranscript || (bodyLines.length > 0 && bodyLines.every((line) => line.tone === 'thinking')))
    const firstLine = reasoningInDetails ? undefined : bodyLines[0]
    const activityToolHeader = viewStyle.toolRows === 'activity-log' && firstLine?.tone === 'tool' ? activityLogToolHeader(card, firstLine, theme) : null
    const compactReasoning = viewStyle.thinking === 'compact' && card.thinkingTranscript && !isExpanded
    const durationReasoning =
      viewStyle.thinking === 'duration' &&
      !isExpanded &&
      !thinkingMode &&
      (card.thinkingTranscript || (bodyLines.length > 0 && bodyLines.every((line) => line.tone === 'thinking')))
    const reasoningPreview = (compactReasoning || durationReasoning) && (card.lines[1] ?? card.expandedLines[1])?.text.replace(/\s+/g, ' ').trim()
    // A fixed reply glyph also fixes the prompt's (no cursor ❯); `tone` reads the reply's first line.
    const toneMarkers = viewStyle.replyMarker === 'tone'
    const notice = viewStyle.noticeMarkers ? card.notice : undefined
    const streamBaseMarker =
      continuousMode || bubbleLayout
        ? ''
        : notice
          ? '●'
          : durationReasoning
            ? '○'
            : card.role === 'user' && !(toneMarkers && hasCursor)
              ? viewStyle.promptMarker
              : !toneMarkers
                ? viewStyle.replyMarker === 'blank'
                  ? ' '
                  : viewStyle.replyMarker
                : hasCursor
                  ? styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')
                  : firstLine
                    ? viewStyle.thinking === 'compact' && firstLine.tone === 'thinking'
                      ? tuiGlyph(
                          viewStyle.iconSet,
                          isExpanded ? THINKING_FOLD_GLYPHS[viewStyle.thinkingFold].open : THINKING_FOLD_GLYPHS[viewStyle.thinkingFold].folded,
                        )
                      : streamLineMarker(firstLine, card.role, viewStyle.iconSet, viewStyle)
                    : card.role === 'user'
                      ? styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')
                      : '•'
    const streamMarker = `${streamSubagentArrows}${streamBaseMarker}`
    const streamMarkerColor = notice
      ? theme[notice.tone]
      : plainPrompt
        ? theme.cyan
        : hasCursor
          ? theme.text
          : isSearchHit
            ? theme.cyan
            : durationReasoning
              ? theme.dim
              : viewStyle.neutralEmphasis && viewStyle.markerAccent === 'default' && (card.role === 'user' || card.role === 'assistant')
                ? theme.text
                : viewStyle.terminalText && viewStyle.markerAccent === 'default' && (card.role === 'user' || card.role === 'assistant')
                  ? theme.dim
                  : viewStyle.markerAccent !== 'default' && !(firstLine && ['result_error', 'system'].includes(firstLine.tone))
                    ? theme[viewStyle.markerAccent]
                    : viewStyle.markerColor === 'cyan'
                      ? card.role === 'user'
                        ? theme.text
                        : theme.cyan
                      : card.role === 'user'
                        ? viewStyle.markerColor === 'plain'
                          ? theme.text
                          : accent
                        : okRowHidden
                          ? theme.green
                          : firstLine && ['tool', 'result_ok', 'result_error', 'system'].includes(firstLine.tone)
                            ? transcriptColor(firstLine, theme)
                            : theme.text
    const streamFirstLineColor = plainPrompt
      ? theme.cyan
      : hasCursor && firstLine
        ? theme.text
        : firstLine
          ? (thinkingColor(firstLine, viewStyle, theme) ?? transcriptColor(firstLine, theme))
          : theme.dim
    const remainingLines = compactReasoning || durationReasoning || reasoningInDetails ? [] : bodyLines.slice(1)
    const streamDiffPreview = card.category === 'diff' && viewStyle.diffPreview ? streamDiffPreviewData(card, viewStyle.detailedEdits) : null
    const activityDiff = viewStyle.toolRows === 'activity-log' && card.category === 'diff'
    const compaction = viewStyle.toolRows === 'activity-log' && isActivityLogCompaction(card)
    const compactionLabel = ' Conversation compacted '
    const compactionLeft = Math.max(Math.floor((streamLandmarkWidth - compactionLabel.length) / 2), 0)
    const foldedEdit =
      viewStyle.foldSteps && viewStyle.toolRows === 'compact-counts' && card.category === 'diff' && !isExpanded ? compactActivitySummary([card], true) : null
    const streamDiffHeaderSegments = foldedEdit
      ? [
          { text: `  ${foldedEdit}`, fg: hasCursor ? theme.text : theme.dim },
          ...(streamToolGroupMarker([card]) === '×' ? [{ text: ' · 1 failed', fg: theme.red }] : []),
        ]
      : activityDiff || streamDiffPreview
        ? (() => {
            const segments = relabelToolSegments(
              restyleStatusSegments(
                activityDiff
                  ? activityLogDiffSummary(card, theme)
                  : streamToolSummarySegments(card, theme, viewStyle.detailedEdits, streamDiffPreview ?? undefined),
                viewStyle,
              ),
              viewStyle,
            )
            if (hasCursor && segments[0]) segments[0] = { text: `${styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')} `, fg: theme.text }
            if (viewStyle.toolHints && hasCursor) segments.push({ text: '  ·  e details', fg: theme.dim })
            return segments
          })()
        : null
    // Full block markdown (tables/headings/lists/fenced code) for expanded
    // text cards, same as the reader view — null for everything else, so the
    // per-line stream rendering below still owns tool cards and previews.
    const streamMarkdownBody = renderCardMarkdownBody({
      markdownContent: labelImages && card.markdownContent ? labelPromptImages(card.markdownContent) : card.markdownContent,
      markdownFallbackLines,
      shouldRenderSyntaxMarkdown,
      syntaxStyle,
      theme,
      fg: plainPrompt ? theme.cyan : theme.text,
      width: streamTextWidth,
      selectionColors,
      keyPrefix: `${card.key}:stream`,
      streaming: card.streaming,
    })
    // The band can lay out the marker and body itself. Short Markdown and
    // plain text already own their width; virtual rows and fallback lines
    // still need a column to constrain loading placeholders and child rows.
    const markdownRow = Boolean(streamMarkdownBody && !compaction && !streamDiffHeaderSegments)
    const needsMarkdownColumn = !shouldRenderSyntaxMarkdown || (card.markdownContent?.length ?? 0) > NATIVE_MARKDOWN_LIMIT
    // Turn boundaries and tool-only assistant messages carry no text body. They
    // would otherwise render a "(no output)" row of pure noise in Stream view —
    // drop the body entirely, even when focused. A card with no body and no
    // landmarks collapses to zero height (id anchor preserved for scroll-to).
    const streamHasBody =
      Boolean(streamMarkdownBody) ||
      Boolean(streamDiffHeaderSegments) ||
      Boolean(firstLine) ||
      remainingLines.length > 0 ||
      (isExpanded && (card.codeBlocks?.length ?? 0) > 0)
    const streamRendersSomething = streamHasBody || streamLandmarks.length > 0
    // User prompts get a full-width tinted band plus an accent rail so they
    // remain obvious even in palettes whose base user background is subtle.
    const streamBg =
      card.role === 'user' && !plainPrompt
        ? viewStyle.promptBand === 'raised'
          ? theme.surface3
          : viewStyle.promptBand === 'contrast'
            ? (mixHexColor(theme.text, theme.bg, 0.36) ?? theme.surface3)
            : viewStyle.promptBand === 'faint'
              ? (mixHexColor(theme.text, theme.bg, 0.13) ?? theme.surface2)
              : viewStyle.promptBand === 'soft'
                ? (mixHexColor(theme.text, theme.bg, 0.2) ?? theme.surface2)
                : viewStyle.promptBand === 'surface'
                  ? theme.surface2
                  : viewStyle.promptBand === 'continuous'
                    ? continuousUserBackground(theme)
                    : streamUserBackground(theme)
        : hasCursor
          ? theme.surface2
          : undefined
    return (
      <box
        id={`${hasExtras ? 'card-content' : 'card'}:${card.key}`}
        flexDirection="column"
        // Agents mode uses this same keyed outer card with a top separator.
        // Keep the stream/chat edge set explicit so returning here clears the
        // native frame instead of leaving the previous view's border painted.
        border={[]}
        height={streamRendersSomething ? undefined : 0}
        marginBottom={
          durationReasoning && viewStyle.tightTools
            ? 0
            : streamRendersSomething
              ? // The continuous view never lets two messages touch: the rule is its
                // only separator, and two abutting rules read as one message with a
                // colour change halfway down. Density can still make it roomier.
                Math.max(streamCardGap(viewStyle, card.role === 'user' ? densityState.streamUserGap : densityState.streamGap), continuousMode ? 1 : 0)
              : 0
        }
        alignSelf={streamCentered ? 'center' : undefined}
        width={transcriptWidth !== 'full' || streamWidth < streamFullWidth ? streamWidth + densityState.bodyIndent : undefined}
        onMouseDown={(event) => {
          if (event.button !== 0) return
          onSelectCard(card.key)
        }}
      >
        {streamLandmarks.map((landmark, landmarkIndex) => {
          const lmColor =
            landmark.kind === 'resume' ? theme.cyan : landmark.kind === 'unread' ? theme.amber : landmark.kind === 'day' ? theme.violet : theme.dim
          return (
            <text
              {...selectionColors}
              key={`${card.key}:lm:${landmarkIndex}`}
              fg={lmColor}
              width={streamLandmarkWidth}
              wrapMode="none"
              selectable
              {...turnSummaryMouseProps(landmark)}
            >
              {streamLandmarkText(landmark, streamLandmarkWidth, viewStyle.plainTurnSummary, viewStyle.turnRuleGlyph)}
            </text>
          )
        })}
        {plainPrompt && viewStyle.promptBand === 'ruled' && (
          <text fg={theme.border2} wrapMode="none" selectable={false}>
            {'─'.repeat(Math.min(60, streamLandmarkWidth))}
          </text>
        )}
        {streamHasBody && (
          <box
            flexDirection={markdownRow ? 'row' : 'column'}
            width={bubblePrompt ? bubbleWidth : streamLandmarkWidth}
            alignSelf={bubblePrompt ? 'flex-end' : undefined}
            // A prompt is a ruled band; everything else is unmarked prose indented
            // to the prompt's text column. The band's vertical padding is what
            // makes it read as a panel rather than a highlighted line.
            border={card.role === 'user' && !flushLeft ? ['left'] : []}
            borderStyle={card.role === 'user' ? viewStyle.promptRuleStyle : undefined}
            borderColor={card.role === 'user' ? theme.cyan : undefined}
            paddingLeft={
              bubblePrompt
                ? bubbleInset
                : flushLeft
                  ? 0
                  : continuousMode
                    ? card.role === 'user'
                      ? continuousInset - 1
                      : continuousInset
                    : card.role === 'user'
                      ? Math.max(densityState.bodyIndent - 1, 0)
                      : densityState.bodyIndent
            }
            paddingTop={(continuousMode || viewStyle.paddedPrompts) && card.role === 'user' ? 1 : 0}
            paddingBottom={(continuousMode || viewStyle.paddedPrompts) && card.role === 'user' ? 1 : 0}
            backgroundColor={streamBg}
          >
            {compaction ? (
              <SpanText fg={theme.dim} width={streamLandmarkWidth} wrapMode="none" selectable {...selectionColors}>
                {viewStyle.turnRuleGlyph.repeat(compactionLeft)}
                <span fg={theme.muted}>{compactionLabel}</span>
                {viewStyle.turnRuleGlyph.repeat(Math.max(streamLandmarkWidth - compactionLeft - compactionLabel.length, 0))}
              </SpanText>
            ) : streamDiffHeaderSegments ? (
              <>
                <box id={`collapsed-diff-header:${card.key}`} width={streamTextWidth}>
                  <SpanText fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
                    {renderInlineTextSegments(streamDiffHeaderSegments, streamTextWidth, theme.dim)}
                  </SpanText>
                </box>
                {streamDiffPreview ? (
                  <StreamDiffPreview
                    card={card}
                    theme={theme}
                    syntaxStyle={syntaxStyle}
                    width={streamTextWidth}
                    selectionColors={selectionColors}
                    detailed={viewStyle.detailedEdits}
                    diffMarkers={viewStyle.diffMarkers}
                  />
                ) : null}
              </>
            ) : streamMarkdownBody ? (
              <>
                <text fg={streamMarkerColor} width={streamMarkerWidth} wrapMode="none" selectable {...selectionColors}>
                  {`${streamMarker} `}
                </text>
                {needsMarkdownColumn ? (
                  <box flexDirection="column" width={streamTextWidth}>
                    {streamMarkdownBody}
                  </box>
                ) : (
                  streamMarkdownBody
                )}
              </>
            ) : (
              <>
                {activityToolHeader ? (
                  <SpanText fg={theme.muted} wrapMode="none" selectable {...selectionColors}>
                    {renderInlineTextSegments(activityToolHeader, streamLandmarkWidth, theme.muted)}
                  </SpanText>
                ) : firstLine ? (
                  <box flexDirection="row" {...subagentMouseProps(card.key, firstLine)}>
                    <text fg={streamMarkerColor} width={streamMarkerWidth} wrapMode="none" selectable {...selectionColors}>
                      {`${streamMarker} `}
                    </text>
                    <SpanText
                      fg={streamFirstLineColor}
                      width={streamTextWidth}
                      wrapMode={firstLine.tone === 'tool' || compactReasoning ? 'none' : 'word'}
                      attributes={
                        italicThinking(firstLine, viewStyle)
                          ? TextAttributes.ITALIC
                          : card.role === 'user' && viewStyle.userBold
                            ? TextAttributes.BOLD
                            : undefined
                      }
                      selectable
                      {...selectionColors}
                    >
                      {notice ? (
                        <span fg={theme.text}>{notice.text}</span>
                      ) : durationReasoning ? (
                        fitText(
                          `${card.durationLabel ? `Thought for ${card.durationLabel}` : /^Thought for /.test(firstLine.text) ? firstLine.text : 'Thought'}${reasoningPreview ? ` (${reasoningPreview})` : ''}`,
                          streamTextWidth,
                        )
                      ) : compactReasoning ? (
                        fitText(reasoningPreview ? `${firstLine.text} · ${reasoningPreview}` : firstLine.text, streamTextWidth)
                      ) : firstLine.tone === 'tool' ? (
                        renderInlineTextSegments(transcriptToolLineSegments(firstLine.text, theme, '', theme.dim, true), streamTextWidth, theme.dim)
                      ) : hasInlineSpans(firstLine.text) ? (
                        renderInlineMarkdownSpans(firstLine.text, theme, streamFirstLineColor, `${card.key}:f`, linkCwd)
                      ) : (
                        firstLine.text
                      )}
                    </SpanText>
                    {timeText ? (
                      <text fg={theme.dim} width={copilotTimeWidth} wrapMode="none" selectable {...selectionColors}>
                        {timeText}
                      </text>
                    ) : null}
                  </box>
                ) : (
                  <text fg={theme.dim} selectable {...selectionColors}>{`${streamMarker} (no output)`}</text>
                )}
                {remainingLines.map((line, lineIndex) => {
                  // A line's own leading spaces join the gutter rather than the text,
                  // so a long indented line wraps under itself. Left in the text, the
                  // wrapped part fell back to the block's edge — a teammate's quoted
                  // reply lost its indent halfway through every long sentence.
                  const colored = highlightedToolOutput(card, line, theme, syntaxStyle)
                  const hang =
                    line.tone === 'tool' || colored || !viewStyle.hangIndent
                      ? 0
                      : Math.min(line.text.length - line.text.trimStart().length, 16, Math.max(streamChildTextWidth - 12, 0))
                  const connector = (okRowHidden || activityToolHeader) && lineIndex === 0 ? tree.last : streamContinuationMarker(line, tree.last)
                  const continuationMarker = `${bubbleLayout ? '' : continuousMode ? '  ' : connector}${' '.repeat(hang)}`
                  const lineText = hang > 0 ? line.text.slice(hang) : line.text
                  const lineWidth = streamChildTextWidth - hang
                  const lineColor = thinkingColor(line, viewStyle, theme) ?? transcriptColor(line, theme)
                  return (
                    <box key={`${card.key}:s:${lineIndex}`} flexDirection="row" {...subagentMouseProps(card.key, line)}>
                      <text fg={theme.dim} width={continuationMarker.length} wrapMode="none" selectable {...selectionColors}>
                        {continuationMarker}
                      </text>
                      <SpanText
                        {...selectionColors}
                        fg={plainPrompt ? theme.cyan : lineColor}
                        attributes={italicThinking(line, viewStyle) ? TextAttributes.ITALIC : undefined}
                        width={lineWidth}
                        wrapMode={line.tone === 'tool' ? 'none' : 'word'}
                        selectable
                      >
                        {line.tone === 'tool'
                          ? renderInlineTextSegments(transcriptToolLineSegments(line.text, theme, '', theme.dim, true), lineWidth, theme.dim)
                          : colored
                            ? renderInlineTextSegments(colored, lineWidth, theme.dim)
                            : hasInlineSpans(lineText)
                              ? renderInlineMarkdownSpans(lineText, theme, lineColor, `${card.key}:s:${lineIndex}`, linkCwd)
                              : lineText}
                      </SpanText>
                    </box>
                  )
                })}
                {isExpanded &&
                  card.codeBlocks?.map((codeBlock, codeBlockIndex) => {
                    const lineCount = codeBlockLineCounts[codeBlockIndex] ?? countCodeBlockLines(codeBlock.content)
                    const renderHeight = codeBlockHeight(codeBlock, lineCount)
                    const visibleCode = sliceCodeBlockLines(codeBlock.content, renderHeight)
                    return (
                      <box key={codeBlock.key} flexDirection="column" paddingLeft={2} marginTop={1}>
                        <text fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
                          {fitText(codeBlockLabel(codeBlock), streamTextWidth)}
                        </text>
                        {syntaxStyle ? (
                          <code
                            treeSitterClient={displayHighlightClient}
                            content={visibleCode}
                            filetype={codeBlock.filetype}
                            syntaxStyle={syntaxStyle}
                            drawUnstyledText={true}
                            selectable
                            {...selectionColors}
                            style={{ height: renderHeight }}
                            width={streamTextWidth}
                          />
                        ) : (
                          visibleCode.split('\n').map((codeLine, lineIndex) => (
                            <text {...selectionColors} key={`${codeBlock.key}:stream:${lineIndex}`} fg={theme.text} wrapMode="none" selectable>
                              {fitText(codeLine, streamTextWidth)}
                            </text>
                          ))
                        )}
                      </box>
                    )
                  })}
              </>
            )}
          </box>
        )}
        {turnFooter && streamHasBody ? (
          <box marginTop={1} paddingLeft={continuousInset}>
            <SpanText fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
              {renderInlineTextSegments(
                [
                  { text: getAssistantDisplayName(card.provider), fg: accent },
                  { text: ` · ${turnFooter}`, fg: theme.dim },
                ],
                streamTextWidth,
                theme.dim,
              )}
            </SpanText>
          </box>
        ) : null}
      </box>
    )
  }

  if (isCompactSystemCard(card, isExpanded)) {
    const compactWidth = Math.max(readableCardWidth - 2, 16)
    // The descriptor ("thinking_tokens", "session resumed", …) lives in the body,
    // not the label, so fold the first body line in — minus a redundant leading
    // "system " that the label already conveys.
    const firstBody = bodyLines.length > 0 ? bodyLines[0].text.trim() : ''
    const descriptor = firstBody && firstBody.toLowerCase() !== card.label.toLowerCase() ? firstBody.replace(/^system[\s·:]+/i, '') : ''
    const headLabel = `${marker} ${bookmarkGlyph}${categoryEmoji}${card.label}${descriptor ? ` · ${descriptor}` : ''}`
    const lineColor = hasCursor ? accent : isActiveMatch ? theme.amber : isSearchHit ? theme.cyan : theme.dim
    const compactBg = hasCursor ? theme.surface3 : isSelected ? theme.surface2 : undefined
    const labelWidth = Math.max(compactWidth - (headerMeta ? headerMeta.length + 2 : 0), 8)
    return (
      <box flexDirection="column" marginBottom={densityState.cardGap} width={readableCardWidth}>
        {landmarks.map((landmark, landmarkIndex) => {
          const color = landmark.kind === 'resume' ? theme.cyan : landmark.kind === 'unread' ? theme.amber : landmark.kind === 'day' ? theme.violet : theme.dim
          return (
            <box key={`${card.key}:landmark:${landmarkIndex}`} paddingX={1}>
              <text fg={color} selectable {...selectionColors} {...turnSummaryMouseProps(landmark)}>
                {fitText(landmark.text, landmarkWidth)}
              </text>
            </box>
          )
        })}
        <box
          id={`${hasExtras ? 'card-content' : 'card'}:${card.key}`}
          paddingX={1}
          width={readableCardWidth}
          flexDirection="row"
          justifyContent="space-between"
          backgroundColor={compactBg}
          onMouseDown={(event) => {
            if (event.button !== 0) return
            onSelectCard(card.key)
          }}
        >
          <text fg={lineColor} wrapMode="none" selectable {...selectionColors}>
            {fitText(headLabel, labelWidth)}
          </text>
          {headerMeta ? (
            <text fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
              {fitText(headerMeta, headerMeta.length)}
            </text>
          ) : null}
        </box>
      </box>
    )
  }

  const expandedStreamDiff = streamMode && card.category === 'diff' && isExpanded
  const showDiffCursor = hasCursor || (expandedStreamDiff && diffRowCursorByCardKey[card.key] != null)
  const firstDiffFile = expandedStreamDiff ? diffView?.files?.[0] : undefined
  const syntaxPath = isExpanded && !syntaxOff ? (row: TuiPierreDiffRow | TuiPierreSplitRow) => row.filePath || firstDiffFile?.name : null
  const renderDiffCode = syntaxPath && diffView ? diffCode(card, diffView, theme, syntaxStyle) : null
  const expandedDiffPath = expandedStreamDiff
    ? firstDiffFile?.name || firstDiffFile?.prevName || filePathFromDiffText(diffTextForComposer, diffMetaFilePath(card) ?? card.label)
    : null
  const remainingDiffFiles = (diffView?.files?.length ?? 0) - 1
  const expandedDiffSuffix = remainingDiffFiles > 0 ? `  ·  ${remainingDiffFiles + 1} files` : ''
  const statsWidth = overview ? String(overview.added).length + String(overview.removed).length + 6 : 0
  const expandedPathWidth = Math.max(bodyInnerWidth - 2 - expandedDiffSuffix.length - statsWidth, 1)
  const displayPath = expandedDiffPath && overview ? overview.relative(expandedDiffPath) : expandedDiffPath
  const expandedDiffLabel = displayPath && displayPath.length > expandedPathWidth ? displayPath.split(/[/\\]/).at(-1) || displayPath : displayPath
  const visibleBodyLines = expandedStreamDiff && bodyLines[0]?.tone === 'tool' ? bodyLines.slice(1) : bodyLines
  // What a command printed goes under the diff of what it changed, or it buries the diff.
  const outputBelowDiff = card.category === 'diff' ? visibleBodyLines.filter((line) => line.belowDiff) : []
  const shownBodyLines = outputBelowDiff.length > 0 ? visibleBodyLines.filter((line) => !line.belowDiff) : visibleBodyLines
  const commandPrefix = linkCwd ? `$ cd ${linkCwd}; ` : null
  const summaryLines = overview
    ? shownBodyLines.map((line) => {
        if (!line.text.startsWith('$ ')) return line
        const command = commandPrefix && line.text.startsWith(commandPrefix) ? '$ ' + line.text.slice(commandPrefix.length) : line.text
        return { ...line, text: fitText(command, Math.min(96, bodyInnerWidth)).trimEnd(), runs: undefined }
      })
    : shownBodyLines
  // A line group on the card's own background needs no box of its own: padding is all it would add.
  const renderBodyLines = (lines: TuiTranscriptCardLine[], part: string) =>
    groupLinesByBackground(lines, (line) => transcriptBackground(line, theme) ?? cardBg).map((group) => {
      const key = `${card.key}:${part}:${group.start}`
      const ownBackground = group.background !== cardBg
      const text = (
        <SpanText
          key={ownBackground ? undefined : key}
          marginX={ownBackground ? undefined : 1}
          fg={bubbleTextColor}
          wrapMode="none"
          selectable
          {...selectionColors}
        >
          {group.lines.map((line, offset) => {
            const lineIndex = group.start + offset
            const lineColor = imessageUserBubble ? bubbleTextColor : transcriptColor(line, theme)
            return (
              <React.Fragment key={lineIndex}>
                {offset > 0 ? '\n' : null}
                <span fg={lineColor}>
                  {line.tone === 'tool' && !imessageUserBubble
                    ? renderInlineTextSegments(transcriptToolLineSegments(line.text, theme), bodyInnerWidth, theme.dim)
                    : line.runs && !imessageUserBubble
                      ? renderInlineTextSegments(ansiRunSegments(line.runs, theme), bodyInnerWidth, theme.dim)
                      : hasInlineSpans(line.text)
                        ? renderInlineMarkdownClipped(line.text, theme, lineColor, bodyInnerWidth, `${card.key}:body-md:${lineIndex}`, linkCwd)
                        : fitText(line.text, bodyInnerWidth)}
                </span>
              </React.Fragment>
            )
          })}
        </SpanText>
      )
      return ownBackground ? (
        <box key={`${key}:band`} paddingX={1} backgroundColor={group.background}>
          {text}
        </box>
      ) : (
        text
      )
    })
  // With nothing above it and the row's full width, the card is the row. Keyed apart from the wrapped
  // form: a card that gains a landmark must not hand its border to the wrapper.
  const wrapped = landmarks.length > 0 || Boolean(userBubble) || cardWidth !== readableCardWidth
  const row = { marginBottom: densityState.cardGap, alignSelf: centeredCard ? ('center' as const) : undefined }
  const body = (
    <box
      key="card"
      id={`${hasExtras ? 'card-content' : 'card'}:${card.key}`}
      {...(wrapped ? { alignSelf: userBubble ? ('flex-end' as const) : undefined } : row)}
      width={cardWidth}
      // Use an explicit empty edge set for the borderless stream/chat
      // presentation. The native renderer can retain a prior `border=true`
      // frame when this keyed card is reused across transcript views.
      border={streamMode ? [] : ['top', 'left', 'right', 'bottom']}
      borderStyle={streamMode ? undefined : hasCursor ? 'heavy' : viewStyle.cardBorder}
      borderColor={streamMode ? undefined : borderColor}
      backgroundColor={cardBg}
      flexDirection="column"
      paddingLeft={densityState.bodyIndent}
      paddingBottom={densityState.bodyPad}
      title={streamMode ? undefined : cardTitle}
      titleColor={streamMode ? undefined : cardTitleColor}
      onMouseDown={(event) => {
        if (event.button !== 0) return
        onSelectCard(card.key)
      }}
    >
      {expandedDiffLabel ? (
        <box id={`expanded-diff-header:${card.key}`} width={bodyInnerWidth + 1} paddingLeft={1}>
          <SpanText fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none" selectable {...selectionColors}>
            <span fg={theme.cyan}>{'▾ '}</span>
            {fitText(expandedDiffLabel, expandedPathWidth).trimEnd()}
            {expandedDiffSuffix ? <span fg={theme.muted}>{expandedDiffSuffix}</span> : null}
            {overview ? <DiffTotals added={overview.added} removed={overview.removed} theme={theme} /> : null}
          </SpanText>
        </box>
      ) : null}
      {shouldRenderSyntaxMarkdown && card.markdownContent && syntaxStyle && !card.streaming && isPlainMarkdownParagraph(card.markdownContent) ? (
        // Keyed apart from the fallback branch: both are a box holding one <text>, and a reused
        // text loses its `content` prop when the fallback (children) replaces it, which
        // OpenTUI 0.6.6 resets to undefined and refuses to paint.
        // One plain paragraph: drawn identically without <markdown> — see isPlainMarkdownParagraph.
        <text
          key="md-paragraph"
          marginX={1}
          content={paragraphContent(card.markdownContent, theme, bubbleTextColor)}
          fg={bubbleTextColor}
          width={markdownWidth}
          wrapMode="word"
          selectable
          {...selectionColors}
        />
      ) : shouldRenderSyntaxMarkdown && card.markdownContent && syntaxStyle ? (
        <box paddingX={1}>
          <SelectableMarkdown
            documentKey={card.key}
            content={card.markdownContent}
            syntaxStyle={syntaxStyle}
            fg={bubbleTextColor}
            width={markdownWidth}
            selectionColors={selectionColors}
            borderColor={theme.border}
            streaming={card.streaming}
          />
        </box>
      ) : markdownFallbackLines ? (
        <box key="md-fallback" paddingX={1}>
          <SpanText fg={bubbleTextColor} selectable {...selectionColors}>
            {markdownFallbackLines.map((line, lineIndex) => (
              <React.Fragment key={lineIndex}>
                {lineIndex > 0 ? '\n' : null}
                {hasInlineSpans(line)
                  ? renderInlineMarkdownClipped(line, theme, bubbleTextColor, markdownWidth, `${card.key}:md-fallback:${lineIndex}`, linkCwd)
                  : fitText(line, markdownWidth)}
              </React.Fragment>
            ))}
          </SpanText>
        </box>
      ) : (
        <>
          {renderBodyLines(summaryLines, 'line')}

          {isExpanded && card.codeBlocks && card.codeBlocks.length > 0
            ? card.codeBlocks.map((cb, cbIndex) => {
                const lineCount = codeBlockLineCounts[cbIndex] ?? countCodeBlockLines(cb.content)
                const renderHeight = codeBlockHeight(cb, lineCount)
                const visibleCode = sliceCodeBlockLines(cb.content, renderHeight)
                const hiddenLineCount = codeBlockHiddenLineCount(lineCount, renderHeight)
                const lineNumbers = cb.lineNumbers?.slice(0, renderHeight)
                const gutterWidth = lineNumbers ? Math.max(...lineNumbers.map((num) => num.length), 1) + 1 : 0
                const codeWidth = Math.max(markdownWidth - gutterWidth - (lineNumbers ? 1 : 0), 12)
                return (
                  <box key={cb.key} paddingX={1} marginTop={1}>
                    <text fg={theme.dim} selectable {...selectionColors}>
                      {fitText(codeBlockLabel(cb), markdownWidth)}
                    </text>
                    {syntaxStyle ? (
                      lineNumbers ? (
                        <box flexDirection="row">
                          <box width={gutterWidth} flexDirection="column">
                            {lineNumbers.map((num, lineIndex) => (
                              <text key={`${cb.key}:gutter:${lineIndex}`} fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
                                {fitText(num, gutterWidth)}
                              </text>
                            ))}
                          </box>
                          <code
                            treeSitterClient={displayHighlightClient}
                            content={visibleCode}
                            filetype={cb.filetype}
                            syntaxStyle={syntaxStyle}
                            drawUnstyledText={true}
                            selectable
                            {...selectionColors}
                            style={{ height: renderHeight }}
                            width={codeWidth}
                          />
                        </box>
                      ) : (
                        <code
                          treeSitterClient={displayHighlightClient}
                          content={visibleCode}
                          filetype={cb.filetype}
                          syntaxStyle={syntaxStyle}
                          drawUnstyledText={true}
                          selectable
                          {...selectionColors}
                          style={{ height: renderHeight }}
                          width={markdownWidth}
                        />
                      )
                    ) : (
                      visibleCode.split('\n').map((line, lineIndex) => (
                        <box key={`${cb.key}:fallback:${lineIndex}`} flexDirection="row">
                          {lineNumbers ? (
                            <text fg={theme.dim} selectable {...selectionColors}>
                              {fitText(lineNumbers[lineIndex] ?? '', gutterWidth)}
                            </text>
                          ) : null}
                          <text fg={theme.text} selectable {...selectionColors}>
                            {fitText(line, lineNumbers ? codeWidth : markdownWidth)}
                          </text>
                        </box>
                      ))
                    )}
                    {hiddenLineCount > 0 ? (
                      <text fg={theme.dim} selectable {...selectionColors}>
                        {fitText(`... ${hiddenLineCount} more lines`, markdownWidth)}
                      </text>
                    ) : null}
                  </box>
                )
              })
            : null}
        </>
      )}

      {card.category === 'diff' && diffPlain ? (
        <box paddingX={1} marginTop={1}>
          <SpanText fg={theme.text} wrapMode="none" selectable {...selectionColors}>
            {rawDiffLines.map((line, index) => {
              const fg =
                line.startsWith('+') && !line.startsWith('+++')
                  ? theme.green
                  : line.startsWith('-') && !line.startsWith('---')
                    ? theme.red
                    : line.startsWith('@@')
                      ? theme.cyan
                      : line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('---') || line.startsWith('+++')
                        ? theme.muted
                        : theme.text
              return (
                <React.Fragment key={`${card.key}:raw:${index}`}>
                  {index > 0 ? '\n' : null}
                  <span fg={fg}>{fitText(line, bodyInnerWidth)}</span>
                </React.Fragment>
              )
            })}
          </SpanText>
          {diffFooter}
        </box>
      ) : diffView && effectiveDiffLayout === 'stack' ? (
        <box paddingX={1} marginTop={1}>
          <VirtualTranscriptRows
            revealRef={multiFile ? revealFile : undefined}
            threshold={multiFile ? 0 : expandedStreamDiff ? 24 : undefined}
            documentKey={card.key}
            rows={stackedDiffRows}
            rowKey={(row) => row.key}
            estimateHeight={() => 1}
            geometryKey={`${card.key}:${effectiveDiffLayout}:${bodyInnerWidth}`}
            jumpKey={showDiffCursor ? diffSelectionRows[diffSelectionCurrentIndex]?.key : undefined}
            renderRow={(row, rowIndex) =>
              (() => {
                if (overview && row.oldLine == null && row.newLine == null && row.tone !== 'addition' && row.tone !== 'deletion' && row.tone !== 'context') {
                  return (
                    <DiffSection
                      row={row}
                      width={bodyInnerWidth}
                      overview={overview}
                      onFile={multiFile ? activateFile : undefined}
                      folded={!!row.filePath && fileFolds?.has(row.filePath)}
                      theme={theme}
                      selected={showDiffCursor && rowIndex === diffSelectionCurrentIndex}
                    />
                  )
                }
                const anchor = transcriptDiffStackRowAnchor(noteNamespace, row)
                const point = transcriptDiffSelectionPointForStackRow(row)
                const singleRowSelection = point
                  ? {
                      start: point.lineNumber,
                      side: point.side,
                      end: point.lineNumber,
                      endSide: point.side,
                    }
                  : null
                const currentSelectionRange = diffSelectionCurrentSelection ?? singleRowSelection
                const hasDraft = diffDraftSpan?.endIndex === rowIndex
                const noteCards = (diffSelectionNotesByEndIndex.get(rowIndex) ?? []).filter(
                  ({ key }) => diffDraft?.anchor !== key && diffDraft?.legacyAnchor !== key,
                )
                const isHovered = anchor !== null && hoveredDiffAnchor === anchor
                const isSelectedDiffRow = showDiffCursor && card.category === 'diff' && rowIndex >= diffSelectionStartIndex && rowIndex <= diffSelectionEndIndex
                const patch = diffRowBackground(row, theme)
                const patchBackground = expandedStreamDiff && patch ? (mixHexColor(patch, theme.bg, 0.45) ?? patch) : patch
                const rowBackground = isHovered
                  ? diffHoverBackground(patchBackground ?? (isSelectedDiffRow ? theme.surface3 : cardBg), theme)
                  : isSelectedDiffRow
                    ? theme.surface3
                    : patchBackground
                const rowLabelSelection = currentSelectionRange ?? singleRowSelection
                return (
                  <React.Fragment key={row.key}>
                    <box
                      id={`transcript-diff-row:${card.key}:${rowIndex}`}
                      width={bodyInnerWidth}
                      flexDirection="row"
                      backgroundColor={rowBackground}
                      onMouseDown={(event) => beginDiffMouseSelection(event, rowIndex)}
                      onMouseDrag={(event) => updateDiffMouseSelection(event, rowIndex)}
                      onMouseOver={(event) => {
                        anchor && activateDiffHover(anchor)
                        updateDiffMouseSelection(event, rowIndex)
                      }}
                      onMouseMove={(event) => {
                        anchor && activateDiffHover(anchor)
                        updateDiffMouseSelection(event, rowIndex)
                      }}
                      onMouseOut={(event) => clearDiffRowHover(event, anchor)}
                      onMouseUp={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setDiffRowCursor(card.key, rowIndex, true)
                      }}
                    >
                      <text fg={diffGutterBar(row, theme)} wrapMode="none">
                        ▎
                      </text>
                      {/* Line numbers, indicator and code are one text (spans per part): a
                            row was seven renderables, and a diff card mounts dozens of rows. */}
                      <SpanText fg={diffRowColor(row, theme)} wrapMode="none" selectable {...selectionColors}>
                        {diffShowLineNumbers ? (
                          <span fg={theme.dim}>
                            {`${fitText(formatDiffLineNumber(row.oldLine, diffGutterWidth), diffGutterWidth)} ${fitText(formatDiffLineNumber(row.newLine, diffGutterWidth), diffGutterWidth)}`}
                          </span>
                        ) : null}
                        {`${isSelectedDiffRow ? '▶' : ' '}${diffIndicatorFor(row, viewStyle.diffMarkers)} `}
                        {syntaxPath && renderDiffCode
                          ? renderDiffCode(
                              row.text,
                              diffTextWidth,
                              row.tone === 'deletion'
                                ? { path: syntaxPath(row), side: 'old', line: row.oldLine }
                                : { path: syntaxPath(row), side: 'new', line: row.newLine },
                            )
                          : fitText(row.text, diffTextWidth)}
                      </SpanText>
                      {isHovered ? (
                        <box
                          id={`diff-note-add:${card.key}:${rowIndex}`}
                          width={3}
                          onMouseUp={(event) => {
                            event.stopPropagation()
                            rowLabelSelection && openDiffNote(rowLabelSelection, card.key)
                          }}
                        >
                          <text fg={theme.cyan} bg={theme.surface3} wrapMode="none">
                            [+]
                          </text>
                        </box>
                      ) : noteCards.length > 0 ? (
                        <text fg={theme.violet} wrapMode="none">
                          {' '}
                          ●{' '}
                        </text>
                      ) : (
                        <text fg={theme.dim} wrapMode="none">
                          {'   '}
                        </text>
                      )}
                    </box>
                    {hasDraft && diffDraft ? renderTranscriptDiffNoteDraft(diffDraft, bodyInnerWidth, theme) : null}
                    {noteCards.map(({ key, note, label }) => (
                      <React.Fragment key={key}>
                        {renderTranscriptDiffNoteCard(note, bodyInnerWidth, theme, label, () => sendDiffNoteToComposer(card, note, label, diffTextForComposer))}
                      </React.Fragment>
                    ))}
                  </React.Fragment>
                )
              })()
            }
          />
          {hiddenDiffRows > 0 ? (
            <text fg={theme.dim} selectable {...selectionColors}>
              {fitText(`... ${hiddenDiffRows} more diff lines`, bodyInnerWidth)}
            </text>
          ) : null}
          {diffFooter}
        </box>
      ) : diffView ? (
        <box paddingX={1} marginTop={1}>
          <VirtualTranscriptRows
            revealRef={multiFile ? revealFile : undefined}
            threshold={multiFile ? 0 : expandedStreamDiff ? 24 : undefined}
            documentKey={card.key}
            rows={splitDiffRows}
            rowKey={(row) => row.key}
            estimateHeight={() => 1}
            geometryKey={`${card.key}:${effectiveDiffLayout}:${bodyInnerWidth}`}
            jumpKey={showDiffCursor ? diffSelectionRows[diffSelectionCurrentIndex]?.key : undefined}
            renderRow={(row, rowIndex) => {
              if (row.tone !== 'split-change' && row.tone !== 'split-context') {
                if (overview)
                  return (
                    <DiffSection
                      split
                      row={row}
                      width={bodyInnerWidth}
                      overview={overview}
                      onFile={multiFile ? activateFile : undefined}
                      folded={!!row.filePath && fileFolds?.has(row.filePath)}
                      theme={theme}
                      selected={showDiffCursor && rowIndex === diffSelectionCurrentIndex}
                    />
                  )
                const rowColor = row.tone === 'file' || row.tone === 'hunk' ? theme.cyan : theme.dim
                const rowBackground = row.tone === 'hunk' ? theme.diffMetaBg : row.tone === 'file' ? theme.surface2 : undefined
                return (
                  <box key={row.key} backgroundColor={rowBackground}>
                    <text fg={rowColor} wrapMode="none" selectable {...selectionColors}>
                      {fitText(row.text ?? '', bodyInnerWidth)}
                    </text>
                  </box>
                )
              }

              const renderSide = (side: 'old' | 'new', line?: number) =>
                syntaxPath && renderDiffCode ? (text: string, width: number) => renderDiffCode(text, width, { path: syntaxPath(row), side, line }) : undefined
              const anchor = transcriptDiffSplitRowAnchor(noteNamespace, row)
              const point = transcriptDiffSelectionPointForSplitRow(row)
              const singleRowSelection = point
                ? {
                    start: point.lineNumber,
                    side: point.side,
                    end: point.lineNumber,
                    endSide: point.side,
                  }
                : null
              const currentSelectionRange = diffSelectionCurrentSelection ?? singleRowSelection
              const hasDraft = diffDraftSpan?.endIndex === rowIndex
              const noteCards = (diffSelectionNotesByEndIndex.get(rowIndex) ?? []).filter(
                ({ key }) => diffDraft?.anchor !== key && diffDraft?.legacyAnchor !== key,
              )
              const isHovered = anchor !== null && hoveredDiffAnchor === anchor
              const isSelectedDiffRow = showDiffCursor && card.category === 'diff' && rowIndex >= diffSelectionStartIndex && rowIndex <= diffSelectionEndIndex
              return (
                <React.Fragment key={row.key}>
                  <box
                    id={`transcript-diff-row:${card.key}:${rowIndex}`}
                    width={bodyInnerWidth}
                    flexDirection="row"
                    backgroundColor={
                      isHovered ? diffHoverBackground(isSelectedDiffRow ? theme.surface3 : cardBg, theme) : isSelectedDiffRow ? theme.surface3 : undefined
                    }
                    onMouseDown={(event) => beginDiffMouseSelection(event, rowIndex)}
                    onMouseDrag={(event) => updateDiffMouseSelection(event, rowIndex)}
                    onMouseOver={(event) => {
                      anchor && activateDiffHover(anchor)
                      updateDiffMouseSelection(event, rowIndex)
                    }}
                    onMouseMove={(event) => {
                      anchor && activateDiffHover(anchor)
                      updateDiffMouseSelection(event, rowIndex)
                    }}
                    onMouseOut={(event) => clearDiffRowHover(event, anchor)}
                    onMouseUp={(event) => {
                      if (event.button !== 0) return
                      event.stopPropagation()
                      setDiffRowCursor(card.key, rowIndex, true)
                    }}
                  >
                    <SplitDiffSide
                      diffMarkers={viewStyle.diffMarkers}
                      stream={expandedStreamDiff}
                      side={row.left}
                      renderCode={renderSide('old', row.left?.lineNum)}
                      width={splitLeftWidth}
                      gutterWidth={splitGutterWidth}
                      showLineNumbers={diffShowLineNumbers}
                      theme={theme}
                      selectionColors={selectionColors}
                      hoverBase={isHovered ? (isSelectedDiffRow ? theme.surface3 : cardBg) : undefined}
                    />
                    {isHovered ? (
                      <box
                        id={`diff-note-add:${card.key}:${rowIndex}`}
                        width={1}
                        onMouseUp={(event) => {
                          event.stopPropagation()
                          currentSelectionRange && openDiffNote(currentSelectionRange, card.key)
                        }}
                      >
                        <text fg={theme.cyan} bg={theme.surface3} wrapMode="none">
                          +
                        </text>
                      </box>
                    ) : noteCards.length > 0 ? (
                      <text fg={theme.violet} wrapMode="none">
                        {'●'}
                      </text>
                    ) : (
                      <text fg={isSelectedDiffRow ? theme.cyan : theme.border} wrapMode="none">
                        {isSelectedDiffRow ? '▶' : '│'}
                      </text>
                    )}
                    <SplitDiffSide
                      diffMarkers={viewStyle.diffMarkers}
                      stream={expandedStreamDiff}
                      side={row.right}
                      renderCode={renderSide('new', row.right?.lineNum)}
                      width={splitRightWidth}
                      gutterWidth={splitGutterWidth}
                      showLineNumbers={diffShowLineNumbers}
                      theme={theme}
                      selectionColors={selectionColors}
                      hoverBase={isHovered ? (isSelectedDiffRow ? theme.surface3 : cardBg) : undefined}
                    />
                  </box>
                  {hasDraft && diffDraft ? renderTranscriptDiffNoteDraft(diffDraft, bodyInnerWidth, theme) : null}
                  {noteCards.map(({ key, note, label }) => (
                    <React.Fragment key={key}>
                      {renderTranscriptDiffNoteCard(note, bodyInnerWidth, theme, label, () => sendDiffNoteToComposer(card, note, label, diffTextForComposer))}
                    </React.Fragment>
                  ))}
                </React.Fragment>
              )
            }}
          />
          {hiddenDiffRows > 0 ? (
            <text fg={theme.dim} selectable {...selectionColors}>
              {fitText(`... ${hiddenDiffRows} more diff lines`, bodyInnerWidth)}
            </text>
          ) : null}
          {diffFooter}
        </box>
      ) : null}
      {outputBelowDiff.length > 0 ? (
        <box flexDirection="column" marginTop={1}>
          {renderBodyLines(outputBelowDiff, 'output')}
        </box>
      ) : null}
      {isThinkingCard ? (
        <text marginX={1} marginTop={bodyLines.length > 0 ? 1 : 0} fg={thinkingMode ? theme.cyan : theme.dim}>
          {thinkingMode ? '✦ thinking shown · i to fold' : isExpanded ? 'Enter to collapse thinking transcript' : 'Enter to view thinking transcript'}
        </text>
      ) : null}
    </box>
  )
  return wrapped ? (
    <box key="row" flexDirection="column" {...row} width={readableCardWidth}>
      {landmarks.map((landmark, landmarkIndex) => {
        const color = landmark.kind === 'resume' ? theme.cyan : landmark.kind === 'unread' ? theme.amber : landmark.kind === 'day' ? theme.violet : theme.dim
        return (
          <box key={`${card.key}:landmark:${landmarkIndex}`} paddingX={1}>
            <text fg={color} selectable {...selectionColors} {...turnSummaryMouseProps(landmark)}>
              {fitText(landmark.text, landmarkWidth)}
            </text>
          </box>
        )
      })}
      {body}
    </box>
  ) : (
    body
  )
}

/** A thinking line in a view that recolours reasoning, else null (the line's own tone colour). */
function thinkingColor(line: { tone: string }, style: ViewCardStyle, theme: TuiThemePalette): string | null {
  if (line.tone !== 'thinking' || style.thinking === 'tone') return null
  return style.thinking === 'amber-italic' ? theme.amber : theme.muted
}

function italicThinking(line: TuiTranscriptCardLine, style: ViewCardStyle): boolean {
  return line.tone === 'thinking' && (style.thinking === 'muted-italic' || style.thinking === 'amber-italic')
}

export const TranscriptCard = React.memo(function TranscriptCardWithImages(props: TranscriptCardProps) {
  const preview = useMemo(
    () => (props.isExpanded ? toolOutputPreview(props.card, props.display.bodyLines) : null),
    [props.card, props.display.bodyLines, props.isExpanded],
  )
  const inspect = useInspect()
  const showInspector = useMemo(() => !!inspect && inspectable(props.card), [inspect, props.card])
  if (!props.card.images?.length && !preview && !showInspector) return <TranscriptCardInner {...props} />
  return <CardWithExtras showInspector={showInspector} props={props} preview={preview} />
})

// Ordinary messages never need the full-output store or a clipping pass.
function CardWithExtras({
  props,
  preview,
  showInspector,
}: {
  showInspector: boolean
  props: TranscriptCardProps
  preview: ReturnType<typeof toolOutputPreview>
}) {
  const inspect = useInspect()
  const showAll = useFullToolOutput(props.card.key)
  const column = centredColumn(props)
  const clippedProps = useMemo(
    () =>
      preview && !showAll
        ? {
            ...props,
            ...(props.card.category === 'diff'
              ? { display: { ...props.display, bodyLines: preview.lines } }
              : {
                  card: { ...props.card, markdownContent: undefined, codeBlocks: undefined },
                  display: { ...props.display, bodyLines: preview.lines, markdownFallbackLines: null, codeBlockLineCounts: [] },
                }),
          }
        : props,
    [props, preview, showAll],
  )
  return (
    <box id={`card:${props.card.key}`} flexDirection="column" flexShrink={0}>
      <TranscriptCardInner {...clippedProps} hasExtras />
      {preview ? (
        <box
          id={`tool-output-toggle:${props.card.key}`}
          height={1}
          paddingLeft={2}
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              toggleFullToolOutput(props.card.key)
            }
          }}
        >
          <text fg={props.theme.cyan} wrapMode="none">
            {showAll ? '▴ Show less output · o' : `▸ Show all output (${preview.hidden} more lines) · o`}
          </text>
        </box>
      ) : null}
      {showInspector ? <InspectAction card={props.card} theme={props.theme} /> : null}
      {props.card.images?.length ? (
        <box
          flexDirection="column"
          width={column ?? undefined}
          alignSelf={column ? 'center' : undefined}
          marginBottom={column ? 1 : 0}
          alignItems={column && props.card.role === 'user' && props.viewStyle.messageLayout === 'bubbles' ? 'flex-end' : undefined}
        >
          <TranscriptImages
            onOpen={inspect ? (image) => inspect({ card: props.card, theme: props.theme, image }) : undefined}
            sources={props.card.images}
            width={Math.max(1, column ?? props.rightPaneWidth - 8)}
            muted={props.theme.muted}
          />
        </box>
      ) : null}
    </box>
  )
}

export type TranscriptCardSelectionVariants = {
  cardKey: string
  idle: React.ReactNode
  selected: React.ReactNode
  focused: React.ReactNode
}

export type TranscriptCardVariantProps = Omit<TranscriptCardProps, 'hasCursor' | 'isSelected'>
export type TranscriptCardVariantCacheEntry = {
  props: TranscriptCardVariantProps
  variants: TranscriptCardSelectionVariants
}

export function makeTranscriptCardSelectionVariants(props: TranscriptCardVariantProps): TranscriptCardSelectionVariants {
  const render = (hasCursor: boolean, isSelected: boolean) => <TranscriptCard key={props.card.key} {...props} hasCursor={hasCursor} isSelected={isSelected} />
  return new CardSelectionVariants(props.card.key, render)
}

export function transcriptCardVariantPropsEqual(left: TranscriptCardVariantProps, right: TranscriptCardVariantProps): boolean {
  if (left === right) return true
  // This runs once per mounted card on every root render. Avoid allocating two
  // key arrays per card just to compare the stable prop object we cache in the
  // WeakMap. The props are object literals, so own-key iteration is equivalent
  // while keeping the hot path allocation-free.
  let keyCount = 0
  for (const key in left) {
    if (!Object.prototype.hasOwnProperty.call(left, key)) continue
    keyCount += 1
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false
    if (!Object.is(left[key as keyof TranscriptCardVariantProps], right[key as keyof TranscriptCardVariantProps])) return false
  }
  let rightKeyCount = 0
  for (const key in right) {
    if (Object.prototype.hasOwnProperty.call(right, key)) rightKeyCount += 1
  }
  return keyCount === rightKeyCount
}

export function cachedTranscriptCardSelectionVariants(
  cache: WeakMap<TuiTranscriptCard, TranscriptCardVariantCacheEntry>,
  props: TranscriptCardVariantProps,
): TranscriptCardSelectionVariants {
  const previous = cache.get(props.card)
  if (previous && transcriptCardVariantPropsEqual(previous.props, props)) return previous.variants
  const variants = makeTranscriptCardSelectionVariants(props)
  cache.set(props.card, { props, variants })
  return variants
}

// Cursor movement used to rebuild a fresh React element for every mounted
// card, even though React.memo ultimately rendered only the old and new
// selection. Reuse the exact cached element for every unchanged card so
// React can skip reconciliation by identity. The chosen TranscriptCard and
// its props are identical to the previous implementation; this adds no
// wrapper or native node and cannot change card geometry or scroll offsets.
export function selectTranscriptCardVariants<T extends TranscriptCardSelectionVariants>(
  variants: readonly T[],
  cursorKey: string | null,
  focused: boolean,
): React.ReactNode[] {
  return variants.map((variant) => (variant.cardKey === cursorKey ? (focused ? variant.focused : variant.selected) : variant.idle))
}

/**
 * The width a view's `toolWidth` gives a tool call (a technical or diff card),
 * or null to leave it to the view's own rule. `prose` is the width that
 * view's prose would take at this pane width.
 */
export function toolCallWidth(card: TuiTranscriptCard, toolWidth: ViewToolWidth, fullWidth: number, proseWidth: number): number | null {
  if (toolWidth === 'auto' || (card.category !== 'technical' && card.category !== 'diff')) return null
  if (toolWidth === 'full') return fullWidth
  if (toolWidth === 'prose') return proseWidth
  return Math.min(fullWidth, Number(toolWidth))
}

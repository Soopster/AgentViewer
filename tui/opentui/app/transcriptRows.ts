import { foldedCommandSummary, formatActivityCounts, shellActivityKind, type CompactActivityKind } from '../../../lib/compactActivity'
import { groupImportedTools } from '../../../lib/transcriptVisibility'
import { hasCardImages, hasCardPatch } from '../transcriptBodies'
import { projectLiveSuffix } from './liveProjection'
import { isStreamGhostCard, isThinkingOnlyCard, visibleTranscriptContent, streamGroupKey } from './streamGhost'
export { isStreamGhostCard } from './streamGhost'
import { BUILTIN_VIEW_SPECS, type ViewSpec, type ViewTimeFormat } from '../../viewSpec'
import { type ScrollBoxRenderable, type Renderable, TextAttributes } from '@opentui/core'
import { summarizeShellCommand } from '../../../lib/shellSummary'
import type { TuiTranscriptWidth } from '../../../lib/tuiState'
import { mergeFileEditStats } from '../../../lib/turnEditStats'
import type { ProviderSelection } from '../../../lib/types'
import { deferredToolSummary, transcriptSearchText, type TuiTranscriptCard, type TuiTranscriptCardLine, type TuiTranscriptCodeBlock } from '../../format'
import { canonicalToolName, normalizedToolKey } from '../../format/tools'
import { BASH_OK_LINE } from '../../format/types'
import type { TuiTranscriptView, TuiThemePalette } from '../../theme'
import { extractDiffText, PIERRE_DIFF_CACHE } from './diffCache'
import type { InlineTextSegment } from './inlineText'
import { formatTimeGap } from './liveStream'
import { readerRowCard } from './readerRows'
import { MAX_CODE_BLOCK_RENDER_LINES, MAX_MARKDOWN_SYNTAX_CHARS } from './timing'
import {
  EMPTY_LANDMARKS,
  transcriptToolColor,
  streamToolCardMarker,
  streamStatusColor,
  toolNameFromTranscriptLine,
  transcriptColor,
  streamToolGroupMarker,
  transcriptAccent,
  transcriptTurnLandmark,
} from './transcriptStyle'
import { turnDigest, turnDigestText } from './turnDigest'
import { mergeSubagentCards } from './subagentCards'
import type { CardLandmark, AgentToolGroupCard, CardDisplayData } from './types'
import { type TuiPierreDiffView, buildPierreDiffView } from '../pierreDiffView'
import { joinMeta } from '../textLayout'

// A turn the CLI re-ran after a worker restart. It is a property of the message,
// not a position in the list, so it belongs in the card's header meta rather than
// among the landmarks — and without it the re-run's reply reads as the same turn
// answered twice. Shares `formatResumeReason`'s open-ended handling: the host's
// own reason is shown when it set one, 'interrupted_turn' reads as a bare re-run.
function resumeReasonMeta(reason: string | undefined): string | null {
  if (!reason) return null
  return reason === 'interrupted_turn' ? 're-run' : `re-run: ${reason.replace(/_/g, ' ')}`
}
function landmarksEqual(a: CardLandmark[], b: CardLandmark[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].kind !== b[i].kind || a[i].text !== b[i].text || a[i].promptKey !== b[i].promptKey || a[i].failureKey !== b[i].failureKey) return false
  }
  return true
}
export function computeAllLandmarks(
  cards: TuiTranscriptCard[],
  resumeMarkerIndex: number,
  unreadBoundaryIndex: number,
  pendingNewCount: number,
  previous: CardLandmark[][] | null,
  streamMode: boolean,
  quietTurns = false,
  timeMarkers = true,
  unreadLabel?: string,
  turnSummaries?: ReadonlyMap<string, CardLandmark>,
): CardLandmark[][] {
  const result: CardLandmark[][] = new Array(cards.length)
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]
    const prev = i > 0 ? cards[i - 1] : null
    let landmarks: CardLandmark[] | null = null

    if (streamMode && turnSummaries) {
      const summary = turnSummaries.get(card.key)
      if (summary) landmarks = [summary]
    } else if (
      streamMode &&
      prev &&
      (card.role === 'user' ||
        (card.role === 'assistant' &&
          (card.category === 'conversation' || card.category === 'insight') &&
          (prev.category === 'technical' || prev.category === 'diff')))
    ) {
      landmarks = landmarks ?? []
      let text = ''
      let promptKey: string | undefined
      let failureKey: string | undefined
      if (card.role === 'user') {
        for (let turnIndex = i - 1; turnIndex >= 0; turnIndex -= 1) {
          const turnCard = cards[turnIndex]
          if (turnCard.role !== 'user') continue
          const elapsedMs =
            prev.timestampMs != null && turnCard.timestampMs != null && prev.timestampMs >= turnCard.timestampMs
              ? prev.timestampMs - turnCard.timestampMs
              : null
          const digest = turnDigest(cards, turnIndex, i, elapsedMs)
          text = turnDigestText(digest) ?? ''
          if (text) {
            promptKey = turnCard.key
            failureKey = digest.firstFailureKey ?? undefined
          }
          break
        }
      }
      // SCROLLBACK keeps a rule only where it carries the turn's summary; a
      // full-width line between a tool row and the reply after it is chrome.
      landmarks.push(promptKey ? { kind: 'turn', text, promptKey, failureKey } : { kind: quietTurns && !text ? 'break' : 'turn', text })
    }

    if (i === resumeMarkerIndex) {
      landmarks = landmarks ?? []
      landmarks.push({ kind: 'resume', text: 'LAST READ POSITION' })
    }

    if (i === unreadBoundaryIndex && (unreadLabel || pendingNewCount > 0)) {
      landmarks = landmarks ?? []
      landmarks.push({
        kind: 'unread',
        text: unreadLabel ?? `NEW SINCE LAST READ  ${pendingNewCount} message${pendingNewCount === 1 ? '' : 's'}`,
      })
    }

    if (!timeMarkers) {
      // The view drops day separators and time-gap rules.
    } else if (!prev || prev.dayKey !== card.dayKey) {
      if (card.dayLabel) {
        landmarks = landmarks ?? []
        landmarks.push({ kind: 'day', text: card.dayLabel.toUpperCase() })
      }
    } else if (card.timestampMs != null && prev.timestampMs != null) {
      const gap = formatTimeGap(card.timestampMs - prev.timestampMs)
      if (gap) {
        landmarks = landmarks ?? []
        landmarks.push({ kind: 'gap', text: gap.toUpperCase() })
      }
    }

    const next = landmarks ?? EMPTY_LANDMARKS
    const prevEntry = previous?.[i]
    result[i] = prevEntry && landmarksEqual(prevEntry, next) ? prevEntry : next
  }
  return result
}
function transcriptLandmarks(
  cards: TuiTranscriptCard[],
  index: number,
  resumeMarkerIndex: number,
  unreadBoundaryIndex: number,
  pendingNewCount: number,
): CardLandmark[] {
  const card = cards[index]
  if (!card) return []
  const previous = index > 0 ? cards[index - 1] : null
  const landmarks: CardLandmark[] = []

  if (index === resumeMarkerIndex) {
    landmarks.push({ kind: 'resume', text: 'LAST READ POSITION' })
  }

  if (index === unreadBoundaryIndex && pendingNewCount > 0) {
    landmarks.push({
      kind: 'unread',
      text: `NEW SINCE LAST READ  ${pendingNewCount} message${pendingNewCount === 1 ? '' : 's'}`,
    })
  }

  if (!previous || previous.dayKey !== card.dayKey) {
    if (card.dayLabel) landmarks.push({ kind: 'day', text: card.dayLabel.toUpperCase() })
  } else if (card.timestampMs != null && previous.timestampMs != null) {
    const gap = formatTimeGap(card.timestampMs - previous.timestampMs)
    if (gap) landmarks.push({ kind: 'gap', text: gap.toUpperCase() })
  }

  return landmarks
}
function isPlainOkLine(line: TuiTranscriptCardLine): boolean {
  return line.tone === 'result_ok' && line.text === BASH_OK_LINE
}
/** True when a card's drawn body leaves out its "✓ OK" row, so the header has to carry the success. */
export function hidesOkRow(card: TuiTranscriptCard, bodyLines: readonly TuiTranscriptCardLine[]): boolean {
  return bodyLines[0]?.tone === 'tool' && !bodyLines.some(isPlainOkLine) && card.expandedLines.some(isPlainOkLine)
}
// Stream views show the complete prose even when Lightweight folds every card.
// Keep height estimates, body selection and Markdown on the same policy.
export function showsFullProse(card: TuiTranscriptCard, streamMode: boolean): boolean {
  return streamMode && (card.category === 'conversation' || card.category === 'insight')
}

export function renderedBodyLines(
  card: TuiTranscriptCard,
  isExpanded: boolean,
  previewLimit: number,
  thinkingFull: boolean = false,
  agentsMode: boolean = false,
  fullText: boolean = false,
): TuiTranscriptCardLine[] {
  if (agentsMode && (card.key.startsWith('agents-tools:') || isAgentsToolOnlyCard(card))) {
    return agentsToolCollapsedLines(card)
  }

  const useExpandedLines = isExpanded || thinkingFull || fullText
  const source = useExpandedLines ? card.expandedLines : card.lines
  let base: TuiTranscriptCardLine[]
  if (useExpandedLines) {
    // Parsed diff rows own expanded patches in every transcript view. Keeping
    // the raw diff lines here would render the same patch once as body prose
    // and again in the interactive diff immediately below it.
    base = source.filter((line) => !['diff_add', 'diff_remove', 'diff_meta'].includes(line.tone))
  } else if (card.category === 'diff') {
    // Keep diff_meta (file path header) but strip raw diff lines — Pierre renders those
    base = source.filter((line) => line.tone !== 'diff_add' && line.tone !== 'diff_remove')
  } else {
    base = source.slice(0, previewLimit)
  }
  // Under a command, a bare "✓ OK" row says only what the green marker already does.
  if (base[0]?.tone === 'tool' && base.some(isPlainOkLine)) return base.filter((line) => !isPlainOkLine(line))
  if (base.length > 0) return base
  // A thinking card with thinking hidden has nothing to show here — the
  // thinking-mode hint rendered beneath already explains the empty state, so the
  // "No visible content" placeholder is pure noise (and it stacked up on every
  // hidden-thinking turn). Suppress it for thinking cards; keep it elsewhere so a
  // genuinely empty non-thinking card still says something. Both cardHeight and
  // the renderer call this, so the row count stays in lockstep.
  const isThinkingCard = card.lines.some((line) => line.tone === 'thinking')
  return isThinkingCard ? [] : [{ text: 'No visible content', tone: 'dim' }]
}
function isAgentsToolOnlyCard(card: TuiTranscriptCard): boolean {
  // Provider mappers do not all express operations with a `tool`-tone header:
  // command output, task notifications, agent results, and some MCP events can
  // arrive as result/agent/dim lines. Category classification is the canonical
  // cross-provider signal, so group every operational or diff card and keep
  // prose/insight/system cards as natural group boundaries.
  return card.category === 'technical' || card.category === 'diff'
}
function agentsToolCollapsedLines(card: TuiTranscriptCard): TuiTranscriptCardLine[] {
  const summary = agentsToolSummaryLine(card)
  if (card.lines.length === 0) return [summary]
  const toolIndex = card.lines.findIndex((line) => line.tone === 'tool')
  if (toolIndex === -1) return [summary, ...card.lines]
  if (card.lines[toolIndex]?.text === summary.text) return card.lines
  const lines = card.lines.slice()
  lines[toolIndex] = summary
  return lines
}
export function agentsToolSummaryLine(card: TuiTranscriptCard): TuiTranscriptCardLine {
  const toolLine =
    card.lines.find((line) => line.tone === 'tool') ??
    deferredToolSummary(card)?.header ??
    card.expandedLines.find((line) => line.tone === 'tool') ??
    card.expandedLines[0] ??
    card.lines[0]
  const fallback = toolLine ?? { text: 'tool call', tone: 'tool' as const }
  return enrichAgentsFileChangeSummary(card, fallback)
}
function enrichAgentsFileChangeSummary(card: TuiTranscriptCard, line: TuiTranscriptCardLine): TuiTranscriptCardLine {
  if (line.tone !== 'tool' || !/^tool\s+FileChange:/i.test(line.text.trim())) return line
  const metadata = fileChangeSummaryMetadata(card)
  if (!metadata) return line

  const label = line.text.replace(/^tool\s+FileChange:\s*/i, '').trim()
  const genericLabel = /^\d+\s+file\s+changes?$/i.test(label) || label.toLowerCase() === 'file change'
  const detail = genericLabel ? metadata : mergeFileChangeSummaryLabel(label, metadata)
  return { ...line, text: `tool FileChange: ${detail}` }
}
function mergeFileChangeSummaryLabel(label: string, metadata: string): string {
  if (!label) return metadata
  if (metadata === label || metadata.startsWith(`${label} `) || metadata.startsWith(`${label} ·`)) return metadata
  return `${label} · ${metadata}`
}
function fileChangeSummaryMetadata(card: TuiTranscriptCard): string | null {
  const diffText = cardDiffText(card, true)
  const metaPath = filePathFromDiffText(diffText, diffMetaFilePath(card) ?? '')
  const pathLabel = metaPath ? compactPathTail(metaPath, 2) : ''
  const hunkLabel = firstDiffHunkLabel(diffText)
  const statsLabel = diffStatsLabel(diffText, card.expandedLines)
  const parts = [pathLabel, hunkLabel, statsLabel].filter((part) => part.length > 0)
  return parts.length > 0 ? parts.join(' ') : null
}
export function diffMetaFilePath(card: TuiTranscriptCard): string | null {
  for (const line of card.expandedLines) {
    if (line.tone !== 'diff_meta') continue
    const match = line.text.match(/^(?:FILE CHANGE|CREATE|UPDATE|DELETE|MODIFY|RENAME|MOVE)\s+(.+)$/i)
    if (match?.[1]) return match[1].trim()
  }
  return null
}
function compactPathTail(value: string, segmentCount: number): string {
  const cleaned = value.trim().replace(/\\/g, '/')
  if (!cleaned) return ''
  const parts = cleaned.split('/').filter(Boolean)
  if (parts.length <= segmentCount) return parts.join('/') || cleaned
  return parts.slice(-segmentCount).join('/')
}
function firstDiffHunkLabel(diffText: string | null): string {
  if (!diffText) return ''
  const hunk = diffText.split('\n').find((line) => line.startsWith('@@ '))
  const match = hunk?.match(/\+(\d+)/)
  return match?.[1] ? `@${match[1]}` : ''
}
function diffStatsLabel(diffText: string | null, fallbackLines: TuiTranscriptCardLine[]): string {
  let additions = 0
  let deletions = 0
  if (diffText) {
    for (const line of diffText.split('\n')) {
      if (line.startsWith('+++') || line.startsWith('---')) continue
      if (line.startsWith('+')) additions += 1
      else if (line.startsWith('-')) deletions += 1
    }
  } else {
    additions = fallbackLines.filter((line) => line.tone === 'diff_add').length
    deletions = fallbackLines.filter((line) => line.tone === 'diff_remove').length
  }
  return additions > 0 || deletions > 0 ? `+${additions} -${deletions}` : ''
}
// The first card supplies metadata only. Spreading it would invoke its
// expansion and search getters even though the group replaces those fields.
function groupMetadata(card: TuiTranscriptCard) {
  const metadata: Partial<TuiTranscriptCard> = {}
  for (const key of Object.keys(card) as (keyof TuiTranscriptCard)[]) {
    if (key === 'expandedLines' || key === 'codeBlocks' || key === 'searchText' || key === 'searchHaystackLower') continue
    Reflect.set(metadata, key, card[key])
  }
  return metadata
}

function groupSearch(card: AgentToolGroupCard, lower: boolean) {
  const members = card.agentToolCards!
  const text = members.map(transcriptSearchText).join('\n')
  return lower ? `${members.map((member) => member.label).join('\n')}\n${text}`.toLowerCase() : text
}

// A live tail produces a new array, but completed tool runs usually keep
// every member. Check the middle too, since a result can arrive out of order.
const toolGroups = new WeakMap<TuiTranscriptCard, AgentToolGroupCard>()
function groupToolCards(cards: TuiTranscriptCard[], shouldGroup: (card: TuiTranscriptCard) => boolean): TuiTranscriptCard[] {
  const grouped: TuiTranscriptCard[] = []
  let pending: TuiTranscriptCard[] = []

  const flush = () => {
    if (pending.length === 0) return
    if (pending.length === 1) {
      grouped.push(pending[0])
      pending = []
      return
    }

    const first = pending[0]
    const cached = toolGroups.get(first)
    const members = cached?.agentToolCards
    if (cached && members?.length === pending.length && members.every((card, index) => card === pending[index])) {
      grouped.push(cached)
      pending = []
      return
    }
    const last = pending[pending.length - 1]
    const lines = pending.map(agentsToolSummaryLine)
    const groupCard: AgentToolGroupCard = {
      ...groupMetadata(first),
      role: first.role,
      key: streamGroupKey(first.key, last.key, pending.length),
      agentToolCards: pending,
      label: `${pending.length} tool ${pending.length === 1 ? 'call' : 'calls'}`,
      category: 'technical',
      autoFold: true,
      compactSummary: lines.map((line) => line.text).join(' · '),
      lines,
      expandedLines: lines,
      get searchText() {
        return groupSearch(this, false)
      },
      get searchHaystackLower() {
        return groupSearch(this, true)
      },
      codeBlocks: undefined,
      editDiff: undefined,
      markdownContent: undefined,
      hasMermaidDiagrams: false,
      fileEdits: pending.some((card) => card.fileEdits) ? mergeFileEditStats(pending.map((card) => card.fileEdits)) : undefined,
    }
    toolGroups.set(first, groupCard)
    grouped.push(groupCard)
    pending = []
  }

  for (const card of cards) {
    if (shouldGroup(card)) {
      pending.push(card)
    } else {
      flush()
      grouped.push(card)
    }
  }
  flush()
  return grouped
}
function groupAgentsToolCards(cards: TuiTranscriptCard[]): TuiTranscriptCard[] {
  return groupToolCards(cards, isAgentsToolOnlyCard)
}
export function groupStreamToolCards(cards: TuiTranscriptCard[]): TuiTranscriptCard[] {
  // Keep file edits as standalone stream events so repeated updates retain
  // their own compact excerpt. Routine technical calls still collapse into a
  // single Claude-style activity narration row.
  return groupToolCards(cards, (card) => card.category === 'technical')
}
/** A built-in id or a spec; the id form is for callers that only ever name a built-in. */
export type TranscriptViewLike = TuiTranscriptView | ViewSpec
function specOf(view: TranscriptViewLike): ViewSpec {
  return typeof view === 'string' ? BUILTIN_VIEW_SPECS[view] : view
}
// A reader and its split panes can revisit the same immutable card array.
// Keep just the last projection per source, so switching through many views
// cannot pin a separate grouped transcript for each of them.
const lastProjection = new WeakMap<TuiTranscriptCard[], { spec: ViewSpec; rows: TuiTranscriptCard[] }>()
export function visibleCardsForTranscriptView(cards: TuiTranscriptCard[], view: TranscriptViewLike): TuiTranscriptCard[] {
  const spec = specOf(view)
  const cached = lastProjection.get(cards)
  if (cached?.spec === spec) return cached.rows
  const rows = projectLiveSuffix(cards, spec, (part) => projectTranscriptCards(part, spec))
  lastProjection.set(cards, { spec, rows })
  return rows
}

// Lightweight grouping and the full view can share a source and spec, but
// must never reuse one another's projected prefix.
const lightweightVariants = new WeakMap<ViewSpec, object>()
export function lightweightTranscriptRows(cards: TuiTranscriptCard[], spec = BUILTIN_VIEW_SPECS.scrollback) {
  let variant = lightweightVariants.get(spec)
  if (!variant) lightweightVariants.set(spec, (variant = {}))
  return projectLiveSuffix(cards, variant, (part) => {
    const shown = part.filter((card) => card.category !== 'system' && visibleTranscriptContent(card, spec))
    return groupStreamToolCards(mergeSubagentCards(shown)).filter((card) => !isStreamGhostCard(card))
  })
}

function projectTranscriptCards(cards: TuiTranscriptCard[], spec: ViewSpec): TuiTranscriptCard[] {
  const filtered =
    spec.cardFilter === 'prose'
      ? cards.filter((card) => !card.autoFold)
      : spec.cardFilter === 'no-system'
        ? cards.filter(
            (card) =>
              card.category !== 'system' ||
              (['activity-log', 'compact-counts'].includes(spec.toolRows) && card.lines.some((line) => line.tone === 'result_error')),
          )
        : spec.cardFilter === 'prompts'
          ? cards.filter((card) => card.role === 'user' && card.category === 'conversation')
          : cards
  const shown =
    spec.showThinking && spec.showSubagents && spec.showClaudeSummaries && spec.showBackgroundNotifications
      ? filtered
      : filtered.filter((card) => visibleTranscriptContent(card, spec))
  const imported = spec.groupImportedTools
    ? groupImportedTools(
        shown,
        (card) => (card.key.startsWith('history:') && card.role === 'assistant' && card.expandedLines.length === 1 ? card.expandedLines[0].text : undefined),
        (card, text) => {
          const lines = [{ text, tone: 'muted' as const }]
          return { ...card, lines, expandedLines: lines, compactSummary: text, markdownContent: undefined }
        },
      )
    : shown
  const merged = mergeSubagentCards(imported)
  // The empty assistant shells a tool-only message leaves behind (a header and a "No visible content" row each), and
  // Claude's thoughts without text, a quarter of a long transcript's cards. They go before grouping, so the tool calls
  // either side of one merge into a single group.
  const visible = merged.filter((card) => !isStreamGhostCard(card))
  if (spec.flow === 'stream' && spec.commandDigest) {
    return groupToolCards(visible, (card) => compactActivityKind(card) !== null)
  }
  if (spec.flow === 'stream' && spec.toolRows === 'command-previews') {
    return groupToolCards(visible, (card) => commandExplorations(card).length > 0)
  }
  if (spec.groupActivity || (spec.flow === 'stream' && spec.toolRows === 'compact-counts')) {
    if (!spec.groupActivity) return visible
    return groupToolCards(visible, (card) => compactActivityKind(card, spec.toolRows === 'compact-counts', spec.foldSteps) !== null)
  }
  if (spec.flow === 'stream' && spec.toolRows === 'tree-previews') {
    return groupToolCards(visible, (card) => card.category === 'technical' && !isThinkingOnlyCard(card))
  }
  if (spec.toolGrouping === 'agents') return groupAgentsToolCards(visible)
  if (spec.toolGrouping === 'stream') {
    return spec.toolRows === 'activity-log' ? groupToolCards(visible, canSummarizeActivity) : groupStreamToolCards(visible)
  }
  // Cards also show what a stream row has no room for.
  return merged.filter(
    (card) =>
      !isStreamGhostCard(card) ||
      hasCardImages(card) ||
      card.pending ||
      card.asyncQuestions?.length ||
      (spec.thinking === 'duration' && isThinkingOnlyCard(card)),
  )
}

function hasActivityLogHeader(card: TuiTranscriptCard): boolean {
  if (
    card.category !== 'technical' ||
    card.thinkingTranscript ||
    hasCardImages(card) ||
    card.asyncQuestions?.length ||
    card.subagentDepth ||
    streamToolSummaryName(card) === 'ask user'
  )
    return false
  const summary = deferredToolSummary(card)
  if (summary) return summary.singleHeader
  return card.expandedLines[0]?.tone === 'tool' && !card.expandedLines.some((line, index) => index > 0 && (line.tone === 'tool' || line.tone === 'thinking'))
}
function canSummarizeActivity(card: TuiTranscriptCard): boolean {
  return !card.pending && hasActivityLogHeader(card) && streamToolCardMarker(card) === '●'
}

function compactActivityKind(card: TuiTranscriptCard, includeFailures = false, everyStep = false): CompactActivityKind | null {
  if (card.pending) return null
  const marker = streamToolCardMarker(card)
  if (marker !== '●' && !(includeFailures && marker === '×')) return null
  if ((card.toolNames?.length ?? 0) > 1) return null
  if (everyStep && !card.subagentDepth && (card.category === 'diff' || card.fileEdits?.length || hasCardPatch(card))) return 'edit'
  if (!hasActivityLogHeader(card) || card.fileEdits?.length || hasCardPatch(card)) return null
  const name = card.toolNames?.[0] ?? streamToolSummaryName(card)
  const key = normalizedToolKey(name)
  if (['ls', 'list_dir', 'list_directory', 'listdirectory'].includes(key)) return 'directory'
  switch (canonicalToolName(name)) {
    case 'Bash': {
      const summary = agentsToolSummaryLine(card).text
      const command = summary.slice(summary.indexOf(':') + 1).trim()
      return shellActivityKind(command)
    }
    case 'Read':
      return 'read'
    case 'Grep':
    case 'Glob':
      return 'search'
    case 'Agent':
    case 'TodoWrite':
    case 'ExitPlanMode':
      return null
    default:
      return everyStep ? 'tool' : null
  }
}

export function compactActivitySummary(cards: TuiTranscriptCard[], everyStep = false): string | null {
  const counts = new Map<CompactActivityKind, number>()
  const edited = new Set<string>()
  for (const card of cards) {
    const kind = compactActivityKind(card, true, everyStep)
    if (!kind) return null
    // One file edited three times is one file.
    for (const edit of kind === 'edit' ? (card.fileEdits ?? []) : []) edited.add(edit.path)
    counts.set(kind, kind === 'edit' && edited.size ? edited.size : (counts.get(kind) ?? 0) + 1)
  }
  return formatActivityCounts(counts) || null
}

type CommandExploration = { verb: string; detail: string }

function commandExplorations(card: TuiTranscriptCard): CommandExploration[] {
  if (!canSummarizeActivity(card) || card.fileEdits?.length || hasCardPatch(card)) return []
  if (card.commandActions) {
    if (card.commandActions.some((action) => action.type !== 'read' && action.type !== 'listFiles' && action.type !== 'search')) return []
    return card.commandActions.map((action) => {
      switch (action.type) {
        case 'read':
          return { verb: 'Read', detail: action.name ?? action.path ?? '' }
        case 'listFiles':
          return { verb: 'List', detail: action.path ?? '' }
        case 'search':
          return { verb: 'Search', detail: action.query ?? action.path ?? '' }
        default:
          return { verb: 'Command', detail: action.command }
      }
    })
  }
  const kind = compactActivityKind(card)
  if (kind == null || kind === 'shell') return []
  const summary = agentsToolSummaryLine(card).text
  const detail = summary.slice(summary.indexOf(':') + 1).trim()
  if (streamToolSummaryName(card) === 'bash') {
    const shell = summarizeShellCommand(detail)
    if (shell?.verb === 'Read') return [{ verb: 'Read', detail: shell.detail }]
    if (shell?.verb === 'Searched') return [{ verb: 'Search', detail: shell.detail }]
    return []
  }
  return [{ verb: kind === 'read' ? 'Read' : kind === 'directory' ? 'List' : 'Search', detail }]
}

export function treeActivityPreview(cards: TuiTranscriptCard[]) {
  if (!cards.length) return null
  const pending = cards.some((card) => card.pending)
  const failed = cards.some((card) => streamToolCardMarker(card) === '×')
  const status = pending ? ('running' as const) : failed ? ('failed' as const) : ('complete' as const)
  const kinds = cards.map((card) => compactActivityKind(card) ?? (streamToolSummaryName(card) === 'bash' ? 'shell' : null))
  const allShell = kinds.every((kind) => kind === 'shell')
  const allRead = kinds.every((kind) => kind === 'read')
  const allSearch = kinds.every((kind) => kind === 'search')
  const allDir = kinds.every((kind) => kind === 'directory')
  const allEdit = cards.every((card) => Boolean(card.fileEdits?.length || hasCardPatch(card)))
  const count = cards.length
  const noun = (singular: string, plural: string) => (count === 1 ? singular : plural)
  const rows = cards.map((card) => {
    const raw = card.commandText || agentsToolSummaryLine(card).text.replace(/^tool\s+[^:]+:\s*(?:\$\s*)?/i, '') || card.label
    return {
      text: raw.replace(/\s+/g, ' ').trim(),
      pending: Boolean(card.pending),
      failed: streamToolCardMarker(card) === '×',
    }
  })
  if (count === 1) {
    const detail = rows[0]?.text ?? ''
    const verb = allShell
      ? pending
        ? 'Running'
        : failed
          ? 'Failed'
          : 'Ran'
      : allRead || allSearch || allDir
        ? pending
          ? 'Exploring'
          : 'Explored'
        : allEdit
          ? pending
            ? 'Editing'
            : 'Edited'
          : pending
            ? 'Running'
            : failed
              ? 'Failed'
              : 'Ran'
    const target = allRead
      ? `1 file${detail ? ` (${detail})` : ''}`
      : allEdit
        ? `1 file${detail ? ` (${detail})` : ''}`
        : allSearch
          ? `1 search${detail ? ` (${detail})` : ''}`
          : allDir
            ? `1 directory${detail ? ` (${detail})` : ''}`
            : detail
              ? `(${detail})`
              : '1 tool'
    return {
      singleLine: true,
      heading: verb,
      detail: target,
      rows: [] as typeof rows,
      status,
    }
  }
  const heading = allShell
    ? `${pending ? 'Running' : failed ? 'Failed' : 'Ran'} ${count} ${noun('command', 'commands')}`
    : allRead
      ? `${pending ? 'Reading' : 'Read'} ${count} ${noun('file', 'files')}`
      : allSearch
        ? `${pending ? 'Searching' : 'Searched'} ${count} ${noun('pattern', 'patterns')}`
        : allDir
          ? `${pending ? 'Listing' : 'Listed'} ${count} ${noun('directory', 'directories')}`
          : allEdit
            ? `${pending ? 'Editing' : 'Edited'} ${count} ${noun('file', 'files')}`
            : `${pending ? 'Running' : failed ? 'Failed' : 'Ran'} ${count} ${noun('tool', 'tools')}`
  return {
    singleLine: false,
    heading,
    detail: '',
    rows,
    status,
  }
}

export function commandDigestText(cards: TuiTranscriptCard[]) {
  const last = cards.at(-1)
  if (!last || !cards.every((card) => compactActivityKind(card) !== null)) return null
  if (streamToolSummaryName(last) !== 'bash') return compactActivitySummary(cards)
  return foldedCommandSummary(cards.length, last.commandText || agentsToolSummaryLine(last).text.replace(/^tool Bash:\s*/i, ''))
}

export function commandActivityPreview(cards: TuiTranscriptCard[], theme: TuiThemePalette) {
  const first = cards[0]
  if (!first) return null
  const explorations = cards.map(commandExplorations)
  if (explorations.every((entries) => entries.length > 0)) {
    const entries = explorations.flat()
    return {
      heading: [{ text: 'Explored', fg: theme.text, attributes: TextAttributes.BOLD }],
      output: entries.slice(0, 2).map(({ verb, detail }): TuiTranscriptCardLine => ({ tone: 'muted', text: detail ? `${verb} ${detail}` : verb })),
      hidden: Math.max(0, entries.length - 2),
      status: 'explored' as const,
    }
  }
  if (cards.length !== 1 || !hasActivityLogHeader(first) || streamToolSummaryName(first) !== 'bash') return null
  const command = first.commandText || agentsToolSummaryLine(first).text.replace(/^tool Bash:\s*(?:\$\s*)?/i, '')
  const marker = streamToolCardMarker(first)
  const failure = first.expandedLines.find((line) => line.tone === 'result_error')
  const code = failure?.text.match(/^✗ exit (-?\d+)/)?.[1]
  const output = first.expandedLines.filter(
    (line) => line.tone !== 'tool' && line.tone !== 'result_error' && !isPlainOkLine(line) && line.text.trim() !== '… running',
  )
  const preview = failure && !code ? [failure, ...output] : output
  const label = first.pending ? 'Running' : code ? `Exited (status ${code})` : marker === '×' ? 'Failed' : 'Ran'
  return {
    heading: [{ text: `${label} `, fg: theme.text, attributes: TextAttributes.BOLD }, ...bashCommandSegments(command, theme)],
    output: first.pending ? preview.slice(-3) : preview.length > 0 ? preview.slice(0, 3) : [{ text: '(no output)', tone: 'muted' as const }],
    hidden: Math.max(0, preview.length - 3),
    status: first.pending ? ('running' as const) : marker === '×' ? ('failed' as const) : ('complete' as const),
  }
}

export function isFinalReply(card?: TuiTranscriptCard) {
  return card?.role === 'assistant' && !card.pending && !card.contentKind && (card.category === 'conversation' || card.category === 'insight')
}

export function historicalTurnSummaries(
  cards: readonly TuiTranscriptCard[],
  clockOnly: boolean | 'varied' = false,
  timeFormat: ViewTimeFormat = 'auto',
  start = 0,
  end = cards.length,
  beforeReply = false,
  includeLatest = false,
): ReadonlyMap<string, CardLandmark> {
  const summaries = new Map<string, CardLandmark>()
  let promptIndex = -1
  const limit = Math.min(cards.length, end + (beforeReply ? 1 : 0))
  for (let index = start; index < limit; index++) {
    const card = cards[index]!
    if (card.role !== 'user') continue
    // The first mounted prompt may summarize a turn outside the window.
    if (promptIndex < 0) {
      promptIndex = start - 1
      while (promptIndex >= 0 && cards[promptIndex]!.role !== 'user') promptIndex--
    }
    if (promptIndex >= 0) {
      const summary = transcriptTurnLandmark(cards, promptIndex, index, clockOnly === 'varied' ? 'varied' : clockOnly ? 'clock' : true, timeFormat)
      if (summary) summaries.set(beforeReply && isFinalReply(cards[index - 1]) ? cards[index - 1].key : card.key, summary)
    }
    promptIndex = index
  }
  if (beforeReply && includeLatest && end === cards.length && isFinalReply(cards.at(-1))) {
    const prompt = cards.findLastIndex((card) => card.role === 'user')
    const summary =
      prompt < 0 ? null : transcriptTurnLandmark(cards, prompt, cards.length, clockOnly === 'varied' ? 'varied' : clockOnly ? 'clock' : true, timeFormat)
    if (summary) summaries.set(cards.at(-1)!.key, summary)
  }
  return summaries
}

export function isActivityLogCompaction(card: TuiTranscriptCard): boolean {
  return card.provider === 'codex' && card.lines.length === 1 && card.lines[0]?.text === 'Context compaction completed.'
}
function isStreamOperationalCard(card: TuiTranscriptCard): boolean {
  return card.key.startsWith('agents-tools:') || card.category === 'technical'
}
// Agents view uses one consistent card language for prose, standalone tools,
// and grouped tools. Stream keeps that treatment only for operational rows.
// Keeping this decision shared between body preparation and element creation
// prevents a single tool from receiving grouped lines but a native wrapper (or
// vice versa).

export function usesAgentCardPresentation(card: TuiTranscriptCard, view: TranscriptViewLike): boolean {
  const { agentCards, flow, toolRows } = specOf(view)
  if (flow === 'stream' && (toolRows === 'activity-log' || toolRows === 'command-previews' || toolRows === 'tree-previews') && isThinkingOnlyCard(card))
    return false
  return (
    agentCards === 'all' ||
    ((agentCards === 'operational' || (flow === 'stream' && ['compact-counts', 'command-previews', 'tree-previews'].includes(toolRows))) &&
      isStreamOperationalCard(card))
  )
}

export function shouldCenterTranscriptCard(card: TuiTranscriptCard, transcriptWidth: TuiTranscriptWidth, agentsMode: boolean): boolean {
  return transcriptWidth === 'centered' && (card.category !== 'diff' || agentsMode)
}
export function agentToolCardsFor(card: TuiTranscriptCard): TuiTranscriptCard[] {
  const grouped = (card as AgentToolGroupCard).agentToolCards
  if (grouped && grouped.length > 0) return grouped
  return isAgentsToolOnlyCard(card) ? [card] : []
}
// Activity stays expanded until the user folds it; explicit fold-all remains available.
export function cardFoldsByDefault(
  card: TuiTranscriptCard,
  _transcriptView: TuiTranscriptView,
  _chatLike: boolean,
  foldAll = false,
  compactToolFailures = false,
): boolean {
  if (foldAll) return true
  // Activity Log summarizes the failure inline, so opening the output is optional.
  if (compactToolFailures && hasActivityLogHeader(card)) return true
  // Tool, diff and thinking cards start folded to their heading; a pending
  // question or a failure stays open because the reader has to act on or see it.
  if (card.category !== 'technical' && card.category !== 'diff' && !card.thinkingTranscript) return false
  return !card.asyncQuestions?.length && !card.lines.some((line) => line.tone === 'result_error')
}
// Most tab visits have no explicit folds. Share only the default set for
// the latest policy on an immutable projection. Overrides stay pane-local.
const defaultExpansions = new WeakMap<
  TuiTranscriptCard[],
  {
    view: TuiTranscriptView
    chatLike: boolean
    compactToolFailures: boolean
    keys: Set<string>
  }
>()
export function resolveExpandedCardKeys(
  cards: TuiTranscriptCard[],
  transcriptView: TuiTranscriptView,
  chatLike: boolean,
  expanded: ReadonlySet<string>,
  collapsed: ReadonlySet<string>,
  foldAll = false,
  compactToolFailures = false,
): Set<string> {
  if (foldAll && !expanded.size) return new Set()
  const defaults = !foldAll && !expanded.size && !collapsed.size
  const cached = defaults ? defaultExpansions.get(cards) : undefined
  if (cached && cached.view === transcriptView && cached.chatLike === chatLike && cached.compactToolFailures === compactToolFailures) return cached.keys
  const next = new Set<string>()
  for (const card of cards) {
    if (cardFoldsByDefault(card, transcriptView, chatLike, foldAll, compactToolFailures) ? expanded.has(card.key) : !collapsed.has(card.key)) next.add(card.key)
  }
  if (defaults) defaultExpansions.set(cards, { view: transcriptView, chatLike, compactToolFailures, keys: next })
  return next
}
// SCROLLBACK parks its invisible cursor on what the viewport shows, so a jump
// starts from the screen: the cursor itself while still visible, else the
// first message the viewport reaches.
export function scrollbackParkedCursorKey(sb: ScrollBoxRenderable, scrollTop: number, cursorKey: string | null): string | null {
  const viewportBottom = scrollTop + sb.viewport.height
  const cursorId = cursorKey ? `card:${cursorKey}` : null
  let topKey: string | null = null
  for (const row of sb.content.getChildren()) {
    const child = readerRowCard(row as Renderable)
    if (!child || child.height === 0) continue
    const top = child.y - sb.content.y
    if (top >= viewportBottom) break
    if (top + child.height <= scrollTop) continue
    // A cursor still on screen stays put: moving it to the top on every poll
    // would walk it backwards off the card a jump just landed on.
    if (child.id === cursorId) return cursorKey
    topKey ??= child.id.slice('card:'.length)
  }
  return topKey
}
export function agentToolCardIsExpanded(card: TuiTranscriptCard, expandedKeys: ReadonlySet<string>, collapsedKeys: ReadonlySet<string>): boolean {
  return !collapsedKeys.has(card.key)
}
// A Coordinator call's header is `coordinator verb[ → who][ · qualifier…]  said`
// (`coordinatorHeader` in tui/format.ts). Colour follows what the reader scans
// for: who it went to, which task, whether it obliges a reply — and the quoted
// words last and quietest, since the transcript around it already has them.
const COORDINATOR_BAD = /\b(fail(?:ed)?|reject(?:ed)?|denied|not accepted|interrupt|leave|cut short|stale|dead|stalled|timeout)\b/i
const COORDINATOR_OWED = /\b(owed|reply required|urgent|unread|to review|blocked|overlaps?|unresolved|needs reply|claimable)\b/i
const COORDINATOR_GOOD = /\b(accepted|sent|done|granted|claimed|created|completed|approve|complete|finalize|all tasks finished|queued)\b/i
function coordinatorPartColor(part: string, theme: TuiThemePalette, fallback: string): string {
  return COORDINATOR_BAD.test(part) ? theme.red : COORDINATOR_OWED.test(part) ? theme.amber : COORDINATOR_GOOD.test(part) ? theme.green : fallback
}
function coordinatorWordSegments(text: string, theme: TuiThemePalette, fg: string, bold = false): InlineTextSegment[] {
  // Names after an arrow and task ids are what a row is about.
  return text
    .split(/(→ \S+|\btask-[\w-]+)/)
    .filter(Boolean)
    .map((piece) =>
      /^→ |^task-/.test(piece)
        ? { text: piece, fg: theme.cyan, attributes: TextAttributes.BOLD }
        : { text: piece, fg, attributes: bold ? TextAttributes.BOLD : undefined },
    )
}
function coordinatorHeaderSegments(cleaned: string, theme: TuiThemePalette, emphasizeName: boolean): InlineTextSegment[] {
  const rest = cleaned.slice('coordinator '.length)
  const cut = rest.indexOf('  ')
  const [verb = '', ...qualifiers] = (cut >= 0 ? rest.slice(0, cut) : rest).split(' · ')
  const said = cut >= 0 ? rest.slice(cut).trim() : ''
  return [
    { text: '⇄ ', fg: theme.violet },
    ...coordinatorWordSegments(verb, theme, coordinatorPartColor(verb, theme, theme.text), emphasizeName),
    ...qualifiers.flatMap((part) => [{ text: ' · ', fg: theme.dim }, ...coordinatorWordSegments(part, theme, coordinatorPartColor(part, theme, theme.muted))]),
    ...(said ? [{ text: `  ${said}`, fg: theme.muted }] : []),
  ]
}
/** The result row under a Coordinator call: `✓ part · part  said`, each part in the colour of what it means. */
export function coordinatorResultSegments(text: string, theme: TuiThemePalette): InlineTextSegment[] {
  const failed = text.startsWith('✗')
  const body = text.replace(/^[✓✗]\s*/, '')
  const cut = body.indexOf('  ')
  const parts = (cut >= 0 ? body.slice(0, cut) : body).split(' · ')
  const said = cut >= 0 ? body.slice(cut).trim() : ''
  return [
    { text: failed ? '✗ ' : '✓ ', fg: failed ? theme.red : theme.green },
    ...parts.flatMap((part, index) => [
      ...(index > 0 ? [{ text: ' · ', fg: theme.dim }] : []),
      ...coordinatorWordSegments(part, theme, failed && index === 0 ? theme.red : coordinatorPartColor(part, theme, theme.muted)),
    ]),
    ...(said ? [{ text: `  ${said}`, fg: failed ? theme.text : theme.muted }] : []),
  ]
}
export function transcriptToolLineSegments(
  text: string,
  theme: TuiThemePalette,
  marker = 'tool ',
  markerColor = theme.dim,
  emphasizeName = false,
): InlineTextSegment[] {
  const cleaned = text.replace(/^tool\s+/i, '').trim()
  if (cleaned.startsWith('coordinator ')) return [{ text: marker, fg: markerColor }, ...coordinatorHeaderSegments(cleaned, theme, emphasizeName)]
  const colon = cleaned.indexOf(':')
  const name = colon >= 0 ? cleaned.slice(0, colon).trim() : cleaned.split(/\s+/, 1)[0] || cleaned
  const detail = colon >= 0 ? cleaned.slice(colon + 1).trim() : cleaned.slice(name.length).trim()
  if (name.toLowerCase() === 'bash' && detail) {
    // A lookup reads as what it did in every view; anything that writes keeps its command.
    const human = summarizeShellCommand(detail)
    if (human) {
      return [
        { text: marker, fg: markerColor },
        { text: human.verb, fg: transcriptToolColor(name, theme), attributes: emphasizeName ? TextAttributes.BOLD : undefined },
        { text: ` ${human.detail}`, fg: theme.dim },
      ]
    }
    return [
      { text: marker, fg: markerColor },
      { text: name, fg: transcriptToolColor(name, theme), attributes: emphasizeName ? TextAttributes.BOLD : undefined },
      { text: ' ', fg: theme.dim },
      ...bashCommandSegments(detail, theme),
    ]
  }
  return [
    { text: marker, fg: markerColor },
    { text: name || 'tool', fg: transcriptToolColor(name, theme), attributes: emphasizeName ? TextAttributes.BOLD : undefined },
    ...(detail ? [{ text: ` ${detail}`, fg: theme.dim }] : []),
  ]
}
function streamDiffOperation(card: TuiTranscriptCard) {
  if (card.category !== 'diff') return null
  const diffText = cardDiffText(card, false)
  // The rows under this label start with the view's first file, which is not always the patch's.
  const files = cardDiffView(card, false)?.files ?? []
  const path = files[0]?.name || filePathFromDiffText(diffText, diffMetaFilePath(card) ?? card.label)
  if (!path) return null
  const every = (type: string, marker: string) => (files.length > 0 ? files.every((file) => file.type === type) : diffText?.includes(marker) === true)
  let operation = 'Update'
  if (every('new', '--- /dev/null') || streamToolSummaryName(card) === 'write') operation = 'Create'
  else if (every('deleted', '+++ /dev/null')) operation = 'Delete'
  const more = files.length - 1
  return { operation, path, suffix: more > 0 ? ` +${more} ${more === 1 ? 'file' : 'files'}` : '' }
}
export function streamToolSummarySegments(
  card: TuiTranscriptCard,
  theme: TuiThemePalette,
  detailed = false,
  stats?: { additions: number; deletions: number },
): InlineTextSegment[] {
  const summary = agentsToolSummaryLine(card)
  const marker = streamToolCardMarker(card)
  const markerColor = streamStatusColor(marker, theme)
  const diff = streamDiffOperation(card)
  if (diff) {
    const { operation, path, suffix } = diff
    if (detailed && stats && marker === '●') {
      return [
        { text: '  └  ', fg: theme.dim },
        { text: operation + 'd ', fg: theme.text },
        { text: path + suffix, fg: theme.text, attributes: TextAttributes.BOLD },
        ...(stats.additions ? [{ text: ' +' + stats.additions, fg: theme.green }] : []),
        ...(stats.deletions ? [{ text: ' -' + stats.deletions, fg: theme.red }] : []),
      ]
    }
    return [
      { text: `${marker} `, fg: markerColor },
      { text: detailed ? operation : `${operation}(${path})${suffix}`, fg: theme.text, attributes: TextAttributes.BOLD },
      ...(detailed ? [{ text: `(${path})${suffix}`, fg: theme.text }] : []),
    ]
  }
  if (summary.tone === 'tool') {
    const cleaned = summary.text.replace(/^tool\s+/i, '').trim()
    const colon = cleaned.indexOf(':')
    const name = colon >= 0 ? cleaned.slice(0, colon).trim() : toolNameFromTranscriptLine(summary.text)
    const detail = colon >= 0 ? cleaned.slice(colon + 1).trim() : ''
    if (name.toLowerCase() === 'bash') {
      const human = detail ? summarizeShellCommand(detail) : null
      if (human) {
        return [
          { text: `${marker} `, fg: markerColor },
          { text: human.verb, fg: transcriptToolColor('bash', theme), attributes: TextAttributes.BOLD },
          { text: ` ${human.detail}`, fg: theme.dim },
        ]
      }
      return [
        { text: `${marker} `, fg: markerColor },
        { text: 'Ran', fg: transcriptToolColor('bash', theme), attributes: TextAttributes.BOLD },
        ...(detail ? [{ text: ' ', fg: theme.dim }, ...bashCommandSegments(detail, theme)] : []),
      ]
    }
    return transcriptToolLineSegments(summary.text, theme, `${marker} `, markerColor, true)
  }
  return [
    { text: `${marker} `, fg: markerColor },
    { text: summary.text, fg: transcriptColor(summary, theme) },
  ]
}
export function stickyPromptText(card: TuiTranscriptCard): string {
  const text = card.lines
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join(' ')
  return (text || card.compactSummary).replace(/\s+/g, ' ').trim()
}
export function streamToolSummaryName(card: TuiTranscriptCard): string {
  const summary = agentsToolSummaryLine(card)
  return summary.tone === 'tool' ? toolNameFromTranscriptLine(summary.text).toLowerCase() : ''
}
export function isStreamActivityToolCard(card: TuiTranscriptCard): boolean {
  const name = streamToolSummaryName(card)
  return name === 'bash' || name === 'grep' || name === 'glob' || name === 'read'
}

const ACTIVITY_VERBS = {
  bash: ['Ran', 'command'],
  explore: ['Explored', 'file'],
  search: ['Searched', 'pattern'],
  task: ['Checked', 'task'],
} as const
type ActivityKind = keyof typeof ACTIVITY_VERBS

function activityKind(card: TuiTranscriptCard): ActivityKind | null {
  const name = streamToolSummaryName(card)
  if (name === 'bash') return 'bash'
  if (name === 'read') return 'explore'
  if (name === 'grep' || name === 'glob') return 'search'
  if (/^task[ _-]?(?:get|list)$/i.test(name)) return 'task'
  return null
}

/** A short, chronological preview. The reader's existing fold action opens the original cards. */
export function activityLogRows(cards: TuiTranscriptCard[], theme: TuiThemePalette, hints = false): InlineTextSegment[][] | null {
  if (cards.length === 0) return null
  if (cards.length === 1 && !canSummarizeActivity(cards[0])) {
    const card = cards[0]
    if (!hasActivityLogHeader(card)) return null
    const marker = streamToolCardMarker(card)
    const segments = activityLogToolHeader(card, agentsToolSummaryLine(card), theme)
    const failure = card.lines.find((line) => line.tone === 'result_error') ?? card.expandedLines.find((line) => line.tone === 'result_error')
    const status = failure
      ? failure.text
          .trim()
          .replace(/^[✗×]\s*/, '')
          .replace(/\s+/g, ' ')
      : card.pending
        ? 'Running'
        : streamToolDetailLine(card)?.text.trim()
    if (status) segments.splice(2, 0, { text: ` · ${status}`, fg: streamStatusColor(marker, theme) })
    return [segments]
  }
  const batches: { kind: ActivityKind | null; cards: TuiTranscriptCard[] }[] = []
  for (const card of cards) {
    const kind = activityKind(card)
    const previous = batches.at(-1)
    if (kind && previous?.kind === kind) previous.cards.push(card)
    else batches.push({ kind, cards: [card] })
  }

  const summarize = ({ kind, cards: entries }: (typeof batches)[number]): InlineTextSegment[] => {
    const first = entries[0]
    if (!kind) return activityLogToolHeader(first, agentsToolSummaryLine(first), theme)
    const [verb, noun] = ACTIVITY_VERBS[kind]
    const limit = kind === 'explore' ? 3 : 2
    const details = entries
      .slice(0, limit)
      .map((entry) => {
        const summary = agentsToolSummaryLine(entry).text
        const separator = summary.indexOf(':')
        const detail =
          separator < 0
            ? ''
            : summary
                .slice(separator + 1)
                .trim()
                .replace(/^\$\s+/, '')
        return kind === 'explore' ? detail.split(/[\\/]/).at(-1) : detail
      })
      .filter(Boolean)
    if (entries.length > limit) details.push('+' + (entries.length - limit))
    return [
      { text: '● ', fg: theme.green },
      { text: verb, fg: theme.amber, attributes: TextAttributes.BOLD },
      ...(kind === 'bash' && entries.length === 1 && details.length
        ? []
        : [{ text: ` ${entries.length} ${noun}${entries.length === 1 ? '' : 's'}`, fg: theme.muted }]),
      ...(details.length ? [{ text: ` (${details.join(', ')})`, fg: theme.muted }] : []),
      ...(hints && entries.at(-1) === cards.at(-1) ? [{ text: ' (ctrl+o to expand)', fg: theme.dim }] : []),
    ]
  }

  if (batches.length <= 5) return batches.map(summarize)
  const omitted = batches.slice(2, -2)
  const counts = new Map<string, number>()
  let actionCount = 0
  for (const { kind, cards: entries } of omitted) {
    const category = kind === 'explore' ? 'read' : kind === 'search' ? 'search' : kind ? ACTIVITY_VERBS[kind][1] : 'other call'
    counts.set(category, (counts.get(category) ?? 0) + entries.length)
    actionCount += entries.length
  }
  const breakdown = [...counts].map(([label, count]) => `${count} ${label}${count === 1 ? '' : label === 'search' ? 'es' : 's'}`).join(', ')
  return [
    ...batches.slice(0, 2).map(summarize),
    [{ text: `  … ${actionCount} more ${actionCount === 1 ? 'action' : 'actions'} (${breakdown}) · Ctrl+O`, fg: theme.muted }],
    ...batches.slice(-2).map(summarize),
  ]
}

export function activityLogDiffSummary(card: TuiTranscriptCard, theme: TuiThemePalette): InlineTextSegment[] {
  const diff = cardDiffView(card, false)
  const paths = diff?.files?.map((file) => file.name || file.prevName).filter(Boolean) ?? []
  const files = paths.length ? paths : (card.fileEdits?.map((edit) => edit.path) ?? [])
  const count = Math.max(files.length, 1)
  const fileName = compactPathTail(files[0] ?? filePathFromDiffText(cardDiffText(card, false), diffMetaFilePath(card) ?? card.label), 1)
  const marker = streamToolCardMarker(card)
  return [
    { text: `${marker} `, fg: streamStatusColor(marker, theme) },
    { text: marker === '×' ? 'Edit failed' : card.pending ? 'Editing' : 'Edited', fg: theme.amber, attributes: TextAttributes.BOLD },
    { text: ` ${count} ${count === 1 ? 'file' : 'files'} (${fileName}${count > 1 ? ' · …' : ''})`, fg: theme.muted },
  ]
}

export function activityLogToolHeader(card: TuiTranscriptCard, line: TuiTranscriptCardLine, theme: TuiThemePalette): InlineTextSegment[] {
  const summary = line.text.replace(/^tool\s+/i, '')
  const separator = summary.indexOf(':')
  const name = separator < 0 ? summary : summary.slice(0, separator)
  const detail = separator < 0 ? '' : summary.slice(separator + 1).trim()
  const marker = streamToolCardMarker(card)
  return [
    { text: `${marker} `, fg: streamStatusColor(marker, theme) },
    { text: name, fg: theme.amber, attributes: TextAttributes.BOLD },
    ...(detail ? [{ text: `  ${detail}`, fg: theme.muted }] : []),
  ]
}

export function streamActivitySummarySegments(cards: TuiTranscriptCard[], theme: TuiThemePalette): InlineTextSegment[] | null {
  let shellCount = 0
  let searchCount = 0
  let readCount = 0
  const activityCards: TuiTranscriptCard[] = []
  for (const card of cards) {
    const name = streamToolSummaryName(card)
    if (name === 'bash') shellCount += 1
    else if (name === 'grep' || name === 'glob') searchCount += 1
    else if (name === 'read') readCount += 1
    else continue
    activityCards.push(card)
  }
  if (activityCards.length === 0) return null
  const marker = streamToolGroupMarker(activityCards)
  const segments: InlineTextSegment[] = [
    { text: `${marker} `, fg: streamStatusColor(marker, theme) },
    { text: 'Activity', fg: theme.text, attributes: TextAttributes.BOLD },
  ]
  const appendCount = (detail: string) => {
    if (segments.length > 1) segments.push({ text: '  ·  ', fg: theme.dim })
    segments.push({ text: detail, fg: theme.dim })
  }
  if (readCount > 0) appendCount(`${readCount} ${readCount === 1 ? 'file' : 'files'}`)
  if (searchCount > 0) appendCount(`${searchCount} ${searchCount === 1 ? 'search' : 'searches'}`)
  if (shellCount > 0) appendCount(`${shellCount} shell ${shellCount === 1 ? 'command' : 'commands'}`)
  return segments
}
export function streamToolDetailLine(card: TuiTranscriptCard): TuiTranscriptCardLine | null {
  const summaryText = agentsToolSummaryLine(card).text.trim()
  const seen = new Set<string>()
  const lines = [...card.lines, ...card.expandedLines]
  const orderedLines =
    streamToolSummaryName(card) === 'bash' ? [...lines.filter((line) => line.tone === 'muted'), ...lines.filter((line) => line.tone !== 'muted')] : lines
  for (const line of orderedLines) {
    const text = line.text.trim()
    if (!text || text === summaryText || text === 'No visible content' || seen.has(text)) continue
    seen.add(text)
    if (line.tone === 'tool' || line.tone === 'diff_add' || line.tone === 'diff_remove') continue
    if (/^[└├│─\s]+$/.test(text) || /^[✓✔]️?\s*(?:OK|done|sent)?$/i.test(text)) continue
    return line
  }
  return null
}
function bashCommandSegments(detail: string, theme: TuiThemePalette): InlineTextSegment[] {
  let command = detail.replace(/^\$\s*/, '').trim()
  const launcher = command.match(/^(?:\/[^\s]+\/)?(?:zsh|bash|sh)\s+-lc\s+(['"])([\s\S]*)\1$/)
  if (launcher?.[2]) command = launcher[2]

  const parts = command.split(/(\s+|&&|\|\||[|;])/).filter(Boolean)
  let expectsCommand = true
  return parts.map((part): InlineTextSegment => {
    if (/^\s+$/.test(part)) return { text: part, fg: theme.dim }
    if (part === '&&' || part === '||' || part === '|' || part === ';') {
      expectsCommand = true
      return { text: part, fg: theme.pink }
    }
    if (expectsCommand) {
      expectsCommand = false
      return { text: part, fg: theme.green }
    }
    if (/^-{1,2}[A-Za-z0-9]/.test(part)) return { text: part, fg: theme.amber }
    if (/^(?:\.?\.?\/|~\/|\/)/.test(part)) return { text: part, fg: theme.cyan }
    if (/^(['"`]).*\1$/.test(part)) return { text: part, fg: theme.text }
    return { text: part, fg: theme.muted }
  })
}
export function nestedAgentToolDisplay(
  card: TuiTranscriptCard,
  provider: ProviderSelection | undefined,
  isExpanded: boolean,
  bodyLineLimit: number,
  syntaxEnabled: boolean,
  thinkingMode: boolean,
): CardDisplayData {
  const providerKey = card.provider ?? provider
  const isThinkingCard = card.lines.some((line) => line.tone === 'thinking')
  const isInsight = card.category === 'insight'
  const isTechnical = card.category === 'technical'
  const isDiff = card.category === 'diff'
  const isSystem = card.category === 'system'
  return {
    landmarks: EMPTY_LANDMARKS,
    bodyLines: renderedBodyLines(card, isExpanded, bodyLineLimit, thinkingMode && isThinkingCard, false),
    diffView: cardDiffView(card, isExpanded),
    codeBlockLineCounts: isExpanded && card.codeBlocks ? card.codeBlocks.map((cb) => countCodeBlockLines(cb.content)) : [],
    headerMeta: joinMeta([card.timestamp ?? null, resumeReasonMeta(card.resumeReason)]),
    accent: transcriptAccent(card.role, providerKey),
    isThinkingCard,
    categoryEmoji: isInsight ? '✦ ' : isTechnical ? '⚒ ' : isDiff ? '✎ ' : isSystem ? '⚙ ' : '',
    isInsight,
    markdownFallbackLines: isExpanded && card.markdownContent && !card.hasMermaidDiagrams && !syntaxEnabled ? card.markdownContent.split('\n') : null,
  }
}
export function cardDiffText(card: TuiTranscriptCard, isExpanded: boolean): string | null {
  if (card.category !== 'diff' && !isExpanded) return null
  return card.editDiff ?? extractDiffText(card.expandedLines)
}
export function filePathFromDiffText(diffText: string | null, fallback: string): string {
  if (!diffText) return fallback
  const lines = diffText.split('\n')
  for (const line of lines) {
    if (line.startsWith('+++ b/')) return line.slice(6).trim()
    if (line.startsWith('--- a/')) return line.slice(6).trim()
  }
  const fileHeader = lines.find((line) => line.startsWith('diff --git '))
  if (fileHeader) {
    const match = fileHeader.match(/\sb\/(.+)$/)
    if (match?.[1]) return match[1].trim()
  }
  return fallback
}
export function cardDiffView(card: TuiTranscriptCard, isExpanded: boolean): TuiPierreDiffView | null {
  const cached = PIERRE_DIFF_CACHE.get(card)
  if (cached && cached.isExpanded === isExpanded) return cached.value

  const diffText = cardDiffText(card, isExpanded)
  const value = diffText ? buildPierreDiffView(diffText, card.key) : null
  PIERRE_DIFF_CACHE.set(card, { isExpanded, value })
  return value
}
function cardDiffRows(card: TuiTranscriptCard, isExpanded: boolean, previewLimit: number): number {
  const diffView = cardDiffView(card, isExpanded)
  if (!diffView) return 0
  const visibleRows = isExpanded ? diffView.rows.length : Math.min(previewLimit, diffView.rows.length)
  const hiddenSummaryRows = visibleRows < diffView.rows.length ? 1 : 0
  return visibleRows + hiddenSummaryRows + 1
}
function codeBlockRows(card: TuiTranscriptCard, isExpanded: boolean): number {
  if (!isExpanded || !card.codeBlocks?.length) return 0
  return card.codeBlocks.reduce((sum, cb) => {
    const lineCount = countCodeBlockLines(cb.content)
    const renderHeight = codeBlockHeight(cb, lineCount)
    const footerRows = codeBlockHiddenLineCount(lineCount, renderHeight) > 0 ? 1 : 0
    return sum + 1 + renderHeight + footerRows + 1
  }, 0)
}
export function countCodeBlockLines(content: string): number {
  if (!content) return 0
  let count = 1
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++
  }
  return count
}
export function codeBlockHeight(block: TuiTranscriptCodeBlock, lineCount: number): number {
  if (block.maxVisibleLines != null) return Math.min(lineCount, block.maxVisibleLines)
  if (block.lineNumbers) return Math.min(lineCount, MAX_CODE_BLOCK_RENDER_LINES)
  return Math.min(lineCount + 1, 20)
}
export function codeBlockHiddenLineCount(lineCount: number, renderHeight: number): number {
  return Math.max(lineCount - Math.min(lineCount, renderHeight), 0)
}
export function sliceCodeBlockLines(content: string, maxLines: number): string {
  if (maxLines <= 0 || !content) return ''
  let lines = 1
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) !== 10) continue
    if (lines >= maxLines) return content.slice(0, i)
    lines++
  }
  return content
}
export function canRenderMarkdownWithSyntax(content: string): boolean {
  // Structured blocks are partitioned off-thread, including documents beyond
  // the old whole-native-buffer guard. Keep the guard for unstructured prose.
  return content.length <= MAX_MARKDOWN_SYNTAX_CHARS || /(?:^|\n)[ \t]*(?:`{3,}|~{3,}|[-*+]\s|\d+[.)]\s|\|)|\|[^\n]*\|/.test(content)
}
export function codeBlockLabel(block: TuiTranscriptCodeBlock): string {
  if (block.filePath) return `${block.lang} · ${block.filePath}`
  return block.lang
}
// Collapsed system cards (session notices, thinking_tokens, init) carry no
// actionable body — only a label and timestamp. Rendering each in a full
// bordered box wastes ~4 rows of dead space apiece and visually shouts over
// the conversation. When folded we render them as a single quiet line; the
// full box returns on expand. Height math below must mirror that branch.
export function isCompactSystemCard(card: TuiTranscriptCard, isExpanded: boolean): boolean {
  return card.category === 'system' && !isExpanded
}
// Tail-follow normally owns the scroll position, so the outer cursor does not
// request a reveal there. Nested tool navigation is different: its parent card
// key stays fixed while the highlighted child moves, and that child still needs
// to be brought into view even when the group is the latest transcript card.

export function transcriptCursorScrollTargetKey(transcriptCursorKey: string | null, agentToolCursorKey: string | null, followTail: boolean): string | null {
  if (agentToolCursorKey) return agentToolCursorKey
  return followTail ? null : transcriptCursorKey
}
function cardHeight(
  cards: TuiTranscriptCard[],
  index: number,
  expandedKeys: Set<string>,
  previewLimit: number,
  cardGap: number,
  resumeMarkerIndex: number,
  unreadBoundaryIndex: number,
  pendingNewCount: number,
  thinkingFullKeys: Set<string>,
): number {
  const card = cards[index]
  const isExpanded = expandedKeys.has(card.key)
  if (isCompactSystemCard(card, isExpanded)) {
    const landmarkRows = transcriptLandmarks(cards, index, resumeMarkerIndex, unreadBoundaryIndex, pendingNewCount).length
    return landmarkRows + 1 + cardGap
  }
  const thinkingFull = thinkingFullKeys.has(card.key)
  const useMarkdown = isExpanded && !!card.markdownContent && !card.hasMermaidDiagrams
  const landmarkRows = transcriptLandmarks(cards, index, resumeMarkerIndex, unreadBoundaryIndex, pendingNewCount).length
  const bodyRows = useMarkdown ? 0 : renderedBodyLines(card, isExpanded, previewLimit, thinkingFull).length
  const diffRows = cardDiffRows(card, isExpanded, previewLimit)
  const codeRows = useMarkdown ? 0 : codeBlockRows(card, isExpanded)
  const mdRows = useMarkdown ? card.markdownContent!.split('\n').length : 0
  const diffFooterRows = card.category === 'diff' && cardDiffView(card, isExpanded) ? 1 : 0
  const borderRows = 2
  const bodyPaddingBottom = 1
  return landmarkRows + borderRows + bodyPaddingBottom + bodyRows + diffRows + diffFooterRows + codeRows + mdRows + cardGap
}

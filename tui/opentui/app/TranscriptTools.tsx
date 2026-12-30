/** @jsxImportSource @opentui/react */
import { SpanText } from '../SpanText'
import React from 'react'
import { TextAttributes, type SyntaxStyle } from '@opentui/core'
import type { TuiTranscriptCard, TuiTranscriptCardLine } from '../../format'
import type { TuiThemePalette } from '../../theme'
import type { ViewActivityMarker, ViewCardStyle } from '../../viewSpec'
import { fitText } from '../textLayout'
import { ansiRunSegments } from './ansiSegments'
import { ElapsedCells, useVisibleElapsed } from './chrome'
import { highlightToolOutput } from './codeHighlight'
import { type InlineTextSegment, renderInlineTextSegments, transcriptRowBuffer } from './inlineText'
import { streamDiffPreviewData, StreamDiffPreview } from './StreamDiffPreview'
import {
  activityLogRows,
  agentsToolSummaryLine,
  commandActivityPreview,
  commandDigestText,
  compactActivitySummary,
  coordinatorResultSegments,
  isStreamActivityToolCard,
  streamActivitySummarySegments,
  streamToolDetailLine,
  streamToolSummaryName,
  streamToolSummarySegments,
  treeActivityPreview,
} from './transcriptRows'
import {
  streamToolCardMarker,
  coordinatorStatusMarker,
  relabelToolSegments,
  restyleStatusSegments,
  styleGlyph,
  terminalSelectionColors,
  transcriptColor,
  treeConnectors,
} from './transcriptStyle'
import { AnimatedCells, CellHost } from './cellAnimation'
import { useWorkingPeriod, workingMarkerFrames } from './workingBlink'

/** Draws a Coordinator result row's leading ✓/✗ as the view's own success or failure glyph. */
function restyleCoordinatorResult(segments: InlineTextSegment[], failed: boolean, style: ViewCardStyle): InlineTextSegment[] {
  const first = segments[0]
  return first ? [{ ...first, text: `${coordinatorStatusMarker(failed, style)} ` }, ...segments.slice(1)] : segments
}

function RunningToolRow({
  card,
  theme,
  width,
  active,
  marker,
}: {
  card: TuiTranscriptCard
  theme: TuiThemePalette
  width: number
  active: boolean
  marker: ViewActivityMarker
}) {
  const startedAt = active ? (card.timestampMs ?? null) : null
  const elapsed = useVisibleElapsed(startedAt)
  const period = useWorkingPeriod(marker)
  const frames = active && marker !== 'static' ? workingMarkerFrames(marker, theme) : null
  const detail = agentsToolSummaryLine(card)
    .text.replace(/^tool\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  const words = active ? 'Running' : 'Awaiting result'
  return (
    <CellHost>
      <SpanText fg={theme.muted} wrapMode="none" selectable {...terminalSelectionColors(theme)}>
        {renderInlineTextSegments(
          [
            { text: `${frames?.[0]!.text ?? '○'} ${words}`, fg: theme.amber },
            ...(elapsed ? [{ text: ` · ${elapsed}`, fg: theme.dim }] : []),
            { text: ` · ${detail}`, fg: theme.muted },
          ],
          width,
          theme.muted,
        )}
      </SpanText>
      {frames ? (
        <AnimatedCells frames={frames.map(({ text, fg }) => ({ text: `${text} ${words}`, fg }))} periodMs={period} active width={width} selectable />
      ) : null}
      <ElapsedCells startedAt={startedAt} elapsed={elapsed} fg={theme.dim} left={words.length + 5} width={width} selectable />
    </CellHost>
  )
}

/** Code a tool printed, in its language's colours once parsed (the regex tokenizer until then); null for any line that is not plainly code or a search hit. */
export function highlightedToolOutput(
  card: TuiTranscriptCard,
  line: TuiTranscriptCardLine,
  theme: TuiThemePalette,
  syntaxStyle: SyntaxStyle | null,
): InlineTextSegment[] | null {
  if (line.tone !== 'result_ok' && line.tone !== 'default' && line.tone !== 'muted') return null
  if (line.runs) return ansiRunSegments(line.runs, theme)
  return highlightToolOutput(card, line, theme, syntaxStyle)
}

/** Lines of a tool's own output shown when one row is opened on its own. */
const TOOL_ROW_OPEN_LINES = 40

type ToolStyle = { theme: TuiThemePalette; width: number; viewStyle: ViewCardStyle }

// Only the marker moves, and it is drawn over the row, so a running command never reformats the group.
function AnimatedRow({ rows, id, width, theme, viewStyle }: ToolStyle & { rows: InlineTextSegment[][]; id?: string }) {
  const mode = viewStyle.activityMarker
  const period = useWorkingPeriod(mode)
  const frames = mode === 'static' ? null : workingMarkerFrames(mode, theme)
  const header = [{ text: `${frames?.[0]!.text ?? '○'} `, fg: theme.amber }, ...rows[0]!.slice(1)]
  return (
    <CellHost id={id}>
      <text
        content={transcriptRowBuffer([header, ...rows.slice(1)], width, theme.dim)}
        fg={theme.dim}
        wrapMode="none"
        selectable
        {...terminalSelectionColors(theme)}
      />
      {frames ? <AnimatedCells frames={frames} periodMs={period} active width={width} selectable /> : null}
    </CellHost>
  )
}

type Props = ToolStyle & {
  card: TuiTranscriptCard
  toolCards: TuiTranscriptCard[]
  syntaxStyle: SyntaxStyle | null
  operationFailed: boolean
  operationRunning: boolean
  pendingToolActive: boolean
  hasCursor: boolean
  expanded: ReadonlySet<string>
}

export function TranscriptTools({
  card,
  toolCards,
  theme,
  width,
  viewStyle,
  syntaxStyle,
  operationFailed,
  operationRunning,
  pendingToolActive,
  hasCursor,
  expanded,
}: Props) {
  const tree = treeConnectors(viewStyle)
  const selectionColors = terminalSelectionColors(theme)
  const digest =
    viewStyle.commandDigest && !operationFailed && !operationRunning && !toolCards.some((tool) => expanded.has(tool.key)) ? commandDigestText(toolCards) : null
  if (digest)
    return (
      <text fg={viewStyle.mutedTools ? theme.dim : theme.text} wrapMode="none" selectable {...selectionColors}>
        {fitText('    ▸ ' + digest, width)}
      </text>
    )
  const activityLog = viewStyle.toolRows === 'activity-log'
  const compactCounts = viewStyle.toolRows === 'compact-counts'
  const commandPreviews = viewStyle.toolRows === 'command-previews'
  const treePreviews = viewStyle.toolRows === 'tree-previews'
  const treePreview = treePreviews ? treeActivityPreview(toolCards) : null
  const toolHint = treePreview && viewStyle.toolHints ? [{ text: ' (click to expand)', fg: theme.dim }] : []
  const commandPreview = commandPreviews ? commandActivityPreview(toolCards, theme) : null
  const compactSummary = compactCounts ? compactActivitySummary(toolCards, viewStyle.foldSteps) : null
  const runningTool = compactCounts && toolCards.length === 1 && toolCards[0].pending ? toolCards[0] : null
  const activityRows = activityLog || (compactCounts && operationFailed) ? activityLogRows(toolCards, theme, activityLog && viewStyle.toolHints) : null
  if (treePreview)
    return (
      <text
        key="tree"
        fg={theme.text}
        wrapMode="none"
        selectable
        {...selectionColors}
        content={transcriptRowBuffer(
          [
            [
              { text: '● ', fg: treePreview.status === 'failed' ? theme.red : treePreview.status === 'running' ? theme.amber : theme.green },
              { text: treePreview.heading + (treePreview.singleLine ? ' ' : ''), fg: theme.text, attributes: TextAttributes.BOLD },
              ...(treePreview.singleLine ? [{ text: treePreview.detail, fg: theme.muted }, ...toolHint] : []),
            ],
            ...(treePreview.singleLine
              ? []
              : treePreview.rows.map((row) => [{ text: tree.last, fg: theme.dim }, { text: row.text, fg: row.failed ? theme.red : theme.muted }, ...toolHint])),
          ],
          width,
          theme.dim,
          theme.text,
        )}
      />
    )
  if (commandPreview && viewStyle.mutedTools && !toolCards.some((tool) => expanded.has(tool.key)) && !operationFailed)
    return (
      <text fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
        {fitText(
          '    ▸ ' +
            commandPreview.heading.map((part) => part.text).join('') +
            (commandPreview.status === 'explored' ? ' ' + commandPreview.output.map((line) => line.text).join(', ') : ''),
          width,
        )}
      </text>
    )
  if (commandPreview)
    return (
      <box flexDirection="column">
        <text
          fg={theme.text}
          wrapMode="none"
          selectable
          {...selectionColors}
          content={transcriptRowBuffer(
            [
              [
                {
                  text: '• ',
                  fg:
                    commandPreview.status === 'failed'
                      ? theme.red
                      : commandPreview.status === 'running'
                        ? theme.amber
                        : commandPreview.status === 'complete'
                          ? theme.green
                          : theme.text,
                },
                ...commandPreview.heading,
              ],
              ...commandPreview.output.map((line, index) => [
                { text: index === 0 ? tree.last : '    ', fg: theme.dim },
                ...(highlightedToolOutput(card, line, theme, syntaxStyle) ?? [{ text: line.text, fg: line.tone === 'result_error' ? theme.red : theme.muted }]),
              ]),
            ],
            width,
            theme.muted,
            theme.text,
          )}
        />
        {commandPreview.hidden > 0 ? (
          <text fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
            {fitText(
              commandPreview.status === 'explored'
                ? '    + Show details'
                : `    + ${commandPreview.hidden} ${commandPreview.hidden === 1 ? 'line' : 'lines'}${viewStyle.toolHints ? ' (click to expand)' : ''}`,
              width,
            )}
          </text>
        ) : null}
      </box>
    )
  if (compactSummary) {
    const failed = toolCards.filter((tool) => streamToolCardMarker(tool) === '×').length
    const suffix = failed ? ` · ${failed} failed` : ''
    return (
      <SpanText fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
        {fitText('  ' + compactSummary, Math.max(0, width - suffix.length))
          .trimEnd()
          .split(/(\d+)/)
          .map((part, i) =>
            i % 2 ? (
              <span key={i} fg={theme.text} attributes={TextAttributes.BOLD}>
                {part}
              </span>
            ) : (
              part
            ),
          )}
        {failed > 0 ? <span fg={theme.red}>{suffix}</span> : null}
      </SpanText>
    )
  }
  if (runningTool) return <RunningToolRow card={runningTool} theme={theme} width={width} active={pendingToolActive} marker={viewStyle.activityMarker} />
  if (activityRows)
    return (
      <text key="activity" content={transcriptRowBuffer(activityRows, width, theme.muted)} fg={theme.muted} wrapMode="none" selectable {...selectionColors} />
    )

  const streamActivitySegments = streamActivitySummarySegments(toolCards, theme)
  let streamActivityToolCount = 0
  let lastStreamActivityIndex = -1
  for (let index = 0; streamActivitySegments && index < toolCards.length; index += 1) {
    if (isStreamActivityToolCard(toolCards[index])) {
      streamActivityToolCount += 1
      lastStreamActivityIndex = index
    }
  }
  const hasSingleStreamActivity = streamActivityToolCount === 1

  const summary = streamActivitySegments && restyleStatusSegments(streamActivitySegments, viewStyle)
  const header =
    hasCursor && summary?.length ? [{ text: `${styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')} `, fg: theme.text }, ...summary.slice(1)] : summary

  function renderRows(key: string, id: string | undefined, rows: InlineTextSegment[][], pending?: boolean) {
    if (pending && viewStyle.activityMarker !== 'static' && rows[0]?.[0]?.text === '○ ') {
      return <AnimatedRow key={key} id={id} rows={rows} theme={theme} viewStyle={viewStyle} width={width} />
    }
    return <text key={key} id={id} content={transcriptRowBuffer(rows, width, theme.dim)} fg={theme.dim} wrapMode="none" selectable {...selectionColors} />
  }
  return (
    <box flexDirection="column">
      {header && !hasSingleStreamActivity ? renderRows('header', undefined, [header], operationRunning) : null}
      {toolCards.map((toolCard, toolIndex) => {
        const diffPreview = toolCard.category === 'diff' && viewStyle.diffPreview ? streamDiffPreviewData(toolCard, viewStyle.detailedEdits) : null
        let segments = relabelToolSegments(
          restyleStatusSegments(streamToolSummarySegments(toolCard, theme, viewStyle.detailedEdits, diffPreview ?? undefined), viewStyle),
          viewStyle,
        )
        if (
          viewStyle.mutedTools &&
          !(viewStyle.detailedEdits && toolCard.category === 'diff') &&
          !operationFailed &&
          !operationRunning &&
          streamToolCardMarker(toolCard) === '●'
        ) {
          segments = segments.map((segment, i) => ({ ...segment, text: i ? segment.text : compactCounts ? '  ' : '✓ ', fg: theme.muted, attributes: 0 }))
        }
        if (activityLog && toolCard.pending) {
          segments.splice(1, 0, { text: 'Running · ', fg: theme.amber })
        }
        if (viewStyle.toolRows === 'dim')
          segments = segments.map((segment, index) => ({
            ...segment,
            text: index === 0 ? '  ' : segment.text,
            fg: theme.dim,
          }))
        if (viewStyle.toolRows === 'shell-bold')
          segments = segments.map((segment, index) =>
            index === 1
              ? { ...segment, text: streamToolSummaryName(toolCard) === 'bash' ? 'Shell' : segment.text, fg: theme.text, attributes: TextAttributes.BOLD }
              : index > 1
                ? { ...segment, fg: theme.dim }
                : segment,
          )
        if (viewStyle.toolRows === 'dollar-shell' && streamToolSummaryName(toolCard) === 'bash')
          segments = segments.map((segment, index) =>
            index === 0
              ? { ...segment, text: '$ ', fg: theme.amber }
              : index === 1
                ? { ...segment, text: 'Shell', fg: theme.text, attributes: TextAttributes.BOLD }
                : { ...segment, fg: theme.dim },
          )
        const isActivityTool = Boolean(streamActivitySegments && isStreamActivityToolCard(toolCard))
        const isSingleActivityTool = hasSingleStreamActivity && isActivityTool
        const open = expanded.has(toolCard.key)
        const detailLine = open || diffPreview || (compactCounts && !operationFailed) ? null : streamToolDetailLine(toolCard)
        const isLastActivityTool = isActivityTool && toolIndex === lastStreamActivityIndex
        if (isSingleActivityTool && segments[0]) {
          if (hasCursor && segments[0]) segments[0] = { text: `${styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')} `, fg: theme.text }
        } else if (isActivityTool && segments[0]) {
          segments[0] = { text: isLastActivityTool ? tree.last : tree.mid, fg: theme.dim }
        } else if (hasCursor && streamActivitySegments === null && toolIndex === 0 && segments[0]) {
          segments[0] = { text: `${styleGlyph(viewStyle, viewStyle.cursorMarker, '❯')} `, fg: theme.text }
        }
        if (viewStyle.toolHints && hasCursor && toolIndex === toolCards.length - 1) {
          segments.push({ text: '  ·  e details', fg: theme.dim })
        }
        const rows = [segments]
        if (open && !diffPreview) {
          for (const line of toolCard.expandedLines) {
            if (line.tone === 'tool') continue
            rows.push([
              { text: isActivityTool ? (isLastActivityTool ? '      ' : '  │   ') : '    ', fg: theme.dim },
              ...(highlightedToolOutput(toolCard, line, theme, syntaxStyle) ?? [{ text: line.text, fg: transcriptColor(line, theme) }]),
            ])
            if (rows.length > TOOL_ROW_OPEN_LINES) break
          }
        } else if (detailLine) {
          const detail = detailLine.text.trim()
          rows.push([
            { text: isActivityTool ? (isLastActivityTool ? tree.nestedLast : tree.nestedMid) : tree.last, fg: theme.dim },
            ...(/^tool\s+coordinator |^coordinator /i.test(agentsToolSummaryLine(toolCard).text.trim()) && /^[✓✗]/.test(detail)
              ? restyleCoordinatorResult(coordinatorResultSegments(detail, theme), detail.startsWith('✗'), viewStyle)
              : (highlightedToolOutput(toolCard, detailLine, theme, syntaxStyle) ?? [{ text: detail, fg: transcriptColor(detailLine, theme) }])),
          ])
        }
        const key = `${card.key}:stream-tool-summary:${toolCard.key}`
        const id = `${open ? 'tool-row-open' : 'tool-row'}:${toolCard.key}`
        if (!diffPreview) return renderRows(key, id, rows, toolCard.pending)
        return (
          <box key={key} id={id} flexDirection="column">
            {renderRows(key, undefined, rows, toolCard.pending)}
            <StreamDiffPreview
              card={toolCard}
              theme={theme}
              syntaxStyle={syntaxStyle}
              width={width}
              selectionColors={selectionColors}
              detailed={viewStyle.detailedEdits}
              diffMarkers={viewStyle.diffMarkers}
            />
          </box>
        )
      })}
    </box>
  )
}

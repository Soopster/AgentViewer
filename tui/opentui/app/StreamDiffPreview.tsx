/** @jsxImportSource @opentui/react */
import { SpanText } from '../SpanText'
import { displayHighlightClient } from '../displayHighlightClient'
import { SyntaxStyle } from '@opentui/core'
import React from 'react'
import { detectCodeFiletypeFromPath } from '../../../lib/codeLanguages'
import type { TuiTranscriptCard } from '../../format'
import type { TuiThemePalette } from '../../theme'
import { cardDiffView, cardDiffText, filePathFromDiffText, diffMetaFilePath } from './transcriptRows'
import { streamToolCardMarker, diffRowColor, formatDiffLineNumber, diffIndicatorFor } from './transcriptStyle'
import type { ViewDiffMarkers } from '../../viewSpec'
import type { TuiPierreDiffRow } from '../pierreDiffView'
import type { SelectionColors } from '../selectionTree'
import { fitText } from '../textLayout'

import { streamDiffWindow } from '../../../lib/streamDiffPreview'

type StreamDiffPreviewData = {
  rows: TuiPierreDiffRow[]
  hiddenRows: number
  gutterWidth: number
  filetype: string | undefined
  additions: number
  deletions: number
}
const shortPreviews = new WeakMap<TuiTranscriptCard, StreamDiffPreviewData | null>()
const detailedPreviews = new WeakMap<TuiTranscriptCard, StreamDiffPreviewData | null>()
export function streamDiffPreviewData(card: TuiTranscriptCard, detailed = false): StreamDiffPreviewData | null {
  const cache = detailed ? detailedPreviews : shortPreviews
  if (cache.has(card)) return cache.get(card) ?? null
  const diffView = cardDiffView(card, false)
  if (!diffView) {
    cache.set(card, null)
    return null
  }
  const contentRows = diffView.rows.filter((row) => row.oldLine != null || row.newLine != null)
  if (contentRows.length === 0) {
    cache.set(card, null)
    return null
  }
  const firstChangeIndex = contentRows.findIndex((row) => row.tone === 'addition' || row.tone === 'deletion')
  const { start, end } = streamDiffWindow(firstChangeIndex, detailed)
  const rows = contentRows.slice(start, end)
  const largestLineNumber = rows.reduce((largest, row) => Math.max(largest, row.newLine ?? row.oldLine ?? 0), 0)
  const diffText = cardDiffText(card, false)
  const filePath = diffView.files?.[0]?.name || filePathFromDiffText(diffText, diffMetaFilePath(card) ?? card.label)
  const value = {
    rows,
    hiddenRows: contentRows.length - rows.length,
    gutterWidth: Math.max(String(largestLineNumber).length, 2),
    filetype: detectCodeFiletypeFromPath(filePath),
    additions: contentRows.filter((row) => row.tone === 'addition').length,
    deletions: contentRows.filter((row) => row.tone === 'deletion').length,
  }
  cache.set(card, value)
  return value
}
export function StreamDiffPreview({
  card, theme, syntaxStyle, width, selectionColors, diffMarkers, detailed,
}: {
  card: TuiTranscriptCard
  theme: TuiThemePalette
  syntaxStyle: SyntaxStyle | null
  width: number
  selectionColors: SelectionColors
  detailed?: boolean
  diffMarkers?: ViewDiffMarkers
}) {
  const preview = streamDiffPreviewData(card, detailed)
  if (!preview) return null
  const gutterWidth = preview.gutterWidth + 4
  const codeWidth = Math.max(width - gutterWidth - 2, 1)
  const codeContent = preview.rows.map((row) => row.text).join('\n')
  const changeParts = [
    preview.additions > 0
      ? `Added ${preview.additions} ${preview.additions === 1 ? 'line' : 'lines'}`
      : '',
    preview.deletions > 0
      ? `${preview.additions > 0 ? 'removed' : 'Removed'} ${preview.deletions} ${preview.deletions === 1 ? 'line' : 'lines'}`
      : '',
  ].filter(Boolean)
  return (
    <box flexDirection="column" paddingLeft={2} marginTop={0}>
      {changeParts.length > 0 && !(detailed && streamToolCardMarker(card) === '●') ? (
        <SpanText fg={theme.text} wrapMode="none" selectable {...selectionColors}>
          <span fg={theme.dim}>{'└  '}</span>
          {changeParts.join(', ')}
        </SpanText>
      ) : null}
      <box flexDirection="row" height={preview.rows.length}>
        {/* Each column is one text, a span per row — see groupLinesByBackground. */}
        <box width={gutterWidth} flexDirection="column">
          <SpanText fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
            {preview.rows.map((row, index) => (
              <React.Fragment key={`${row.key}:gutter`}>
                {index > 0 ? '\n' : null}
                <span fg={diffRowColor(row, theme)}>
                  {`${formatDiffLineNumber(row.newLine ?? row.oldLine, preview.gutterWidth)} ${diffIndicatorFor(row, diffMarkers)} `}
                </span>
              </React.Fragment>
            ))}
          </SpanText>
        </box>
        {syntaxStyle ? (
          <code
            treeSitterClient={displayHighlightClient}
            content={codeContent}
            filetype={preview.filetype}
            syntaxStyle={syntaxStyle}
            drawUnstyledText={true}
            selectable
            {...selectionColors}
            style={{ height: preview.rows.length }}
            width={codeWidth} />
        ) : (
          <box width={codeWidth} flexDirection="column">
            <SpanText fg={theme.text} wrapMode="none" selectable {...selectionColors}>
              {preview.rows.map((row, index) => (
                <React.Fragment key={`${row.key}:plain`}>
                  {index > 0 ? '\n' : null}
                  <span fg={detailed ? theme.text : diffRowColor(row, theme)}>{fitText(row.text, codeWidth)}</span>
                </React.Fragment>
              ))}
            </SpanText>
          </box>
        )}
      </box>
      {preview.hiddenRows > 0 ? (
        <text fg={theme.dim} wrapMode="none" selectable {...selectionColors}>
          {fitText(detailed ? `   … +${preview.hiddenRows} lines` : `   … ${preview.hiddenRows} more lines`, width)}
        </text>
      ) : null}
    </box>
  )
}

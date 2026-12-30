/** @jsxImportSource @opentui/react */
import { useState } from 'react'
import { TextAttributes, type SyntaxStyle } from '@opentui/core'
import type { TuiThemePalette } from '../../theme'
import type { TuiPierreDiffView, TuiPierreSplitRow } from '../pierreDiffView'
import { SpanText } from '../SpanText'
import { fitText } from '../textLayout'
import type { TuiTranscriptCard } from '../../format'
import { highlightDiffCode, type DiffCodePlace } from './codeHighlight'
import { renderInlineTextSegments } from './inlineText'
import { terminalSelectionColors } from './transcriptStyle'

/** Colours a diff's lines of code, each clipped to its column. */
export function diffCode(card: TuiTranscriptCard, view: TuiPierreDiffView, theme: TuiThemePalette, syntaxStyle: SyntaxStyle | null) {
  return (text: string, width: number, place: DiffCodePlace) => {
    const segments = highlightDiffCode(card, view, text, place, theme, syntaxStyle)
    return segments ? renderInlineTextSegments(segments, width, theme.dim) : fitText(text, width)
  }
}

// Preserve the original paths on the patch, selection anchors and note keys.
export function diffOverview(view: TuiPierreDiffView, cwd?: string) {
  const root = cwd?.replace(/[/\\]+$/, '')
  const relative = (path: string) => (root && (path.startsWith(root + '/') || path.startsWith(root + '\\')) ? path.slice(root.length + 1) : path)
  const files = new Map<string, { added: number; removed: number }>()
  let added = 0,
    removed = 0
  for (const row of view.rows) {
    if (row.tone !== 'addition' && row.tone !== 'deletion') continue
    const key = row.filePath ?? ''
    let stats = files.get(key)
    if (!stats) files.set(key, (stats = { added: 0, removed: 0 }))
    if (row.tone === 'addition') {
      added++
      stats.added++
    } else {
      removed++
      stats.removed++
    }
  }
  return { added, removed, relative, files, single: view.files?.length === 1 }
}

export function DiffTotals({ added, removed, theme }: { added: number; removed: number; theme: TuiThemePalette }) {
  return (
    <>
      {added ? <span fg={theme.green}>{'  +' + added}</span> : null}
      {removed ? <span fg={theme.red}>{'  -' + removed}</span> : null}
    </>
  )
}

export function DiffSection({
  row,
  overview,
  width,
  theme,
  selected,
  onFile,
  folded,
  split = false,
}: {
  row: TuiPierreSplitRow
  overview: ReturnType<typeof diffOverview>
  width: number
  theme: TuiThemePalette
  split?: boolean
  onFile?: (path: string, fromTree: boolean) => void
  folded?: boolean
  selected: boolean
}) {
  const [hover, setHover] = useState(false)
  const text = row.text ?? ''
  const file = row.tone === 'file'
  const tree = row.tone === 'tree'
  const hunk = row.tone === 'hunk'
  const ranges = split && hunk && text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/)
  if (ranges && width >= 40) {
    const left = Math.floor((width - 2) / 2)
    const range = (start: string, count = '1') => (count === '0' ? '—' : Number(count) > 1 ? start + '–' + (Number(start) + Number(count) - 1) : start)
    const before = (selected ? '▶ ' : '  ') + 'Before  ' + range(ranges[1], ranges[2])
    const after = '  After  ' + range(ranges[3], ranges[4]) + ranges[5]
    return (
      <box width={width} height={1} backgroundColor={selected ? theme.surface3 : theme.surface2}>
        <SpanText fg={theme.cyan} wrapMode="none" selectable {...terminalSelectionColors(theme)}>
          {fitText(before, left)}
          <span fg={theme.dim}>│</span>
          {fitText(after, width - left - 1)}
        </SpanText>
      </box>
    )
  }
  if (file && overview.single && text.startsWith('change ') && width >= 28) {
    return (
      <box width={width} height={1} backgroundColor={theme.surface2}>
        <SpanText fg={theme.muted} wrapMode="none">
          {split ? '  SIDE BY SIDE' : '  OLD   NEW   CHANGES'}
        </SpanText>
      </box>
    )
  }
  const path = row.filePath
  const interactive = (tree || file) && path && onFile
  const stats = (tree || file) && path ? overview.files.get(path) : undefined
  const label =
    file && path ? text.replace(path, overview.relative(path)).replace(/^change /, '') : tree && path ? overview.relative(path) : text.replace(/^\.\.\. /, '… ')
  const prefix = interactive && file ? (folded ? '▸ ' : '▾ ') : selected ? '▶ ' : tree ? text.slice(0, 3) : file ? '▎ ' : '  '
  const budget =
    width - prefix.length - (stats ? (stats.added ? String(stats.added).length + 3 : 0) + (stats.removed ? String(stats.removed).length + 3 : 0) : 0)
  const clipped = (file || tree) && label.length > budget && budget > 3 ? '…' + label.slice(1 - budget) : fitText(label, budget).trimEnd()
  return (
    <box
      width={width}
      height={1}
      onMouseOver={interactive ? () => setHover(true) : undefined}
      onMouseOut={interactive ? () => setHover(false) : undefined}
      onMouseDown={
        interactive
          ? (event) => {
              if (event.button === 0) event.stopPropagation()
            }
          : undefined
      }
      onMouseUp={
        interactive
          ? (event) => {
              if (event.button !== 0) return
              event.stopPropagation()
              onFile(path, tree)
            }
          : undefined
      }
      backgroundColor={hover || selected ? theme.surface3 : file ? theme.surface2 : hunk ? theme.diffMetaBg : undefined}
    >
      <SpanText fg={theme.muted} wrapMode="none" selectable {...terminalSelectionColors(theme)}>
        <span fg={file || selected ? theme.cyan : theme.dim}>{prefix}</span>
        <span
          fg={hover || (file && selected) ? theme.cyan : file || tree ? theme.text : hunk ? theme.cyan : theme.muted}
          attributes={file ? TextAttributes.BOLD : 0}
        >
          {clipped}
        </span>
        {stats ? <DiffTotals {...stats} theme={theme} /> : null}
      </SpanText>
    </box>
  )
}

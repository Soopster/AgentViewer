/** @jsxImportSource @opentui/react */
import { SpanText } from './SpanText'
import React, { useMemo } from 'react'
import type { TuiRenderSpan } from './pierreDiffView'
import { highlightDiffMatches } from './gitDiffReviewActions'
import { layoutDiffText } from './gitDiffText'

/** Paint exactly the wrapped or horizontally sliced cells used by diff geometry. */
export function DiffCodeText({
  text,
  spans,
  columns,
  tabWidth,
  wrap,
  offset,
  fg,
  searchQuery = '',
  searchFg = fg,
  searchBg,
  gutter,
}: {
  /** Line numbers and marker, drawn before the first line and left blank under it. Part of this element because each element is a buffer of its own outside JavaScript, and a screenful of diff is hundreds. */
  gutter?: Array<{ text: string; fg: string }>
  text: string
  spans?: TuiRenderSpan[]
  columns: number
  tabWidth: number
  wrap: boolean
  offset: number
  fg: string
  searchQuery?: string
  searchFg?: string
  searchBg?: string
}) {
  const highlighted = useMemo(
    () => (searchQuery && searchBg ? highlightDiffMatches(text, spans, searchQuery, searchFg, searchBg) : spans),
    [text, spans, searchQuery, searchFg, searchBg],
  )
  const lines = useMemo(() => layoutDiffText(text, columns, tabWidth, wrap, offset, highlighted), [text, highlighted, columns, tabWidth, wrap, offset])
  const gutterColumns = gutter?.reduce((total, part) => total + part.text.length, 0) ?? 0
  return (
    <SpanText width={gutterColumns + columns} height={lines.length} fg={fg} wrapMode="none">
      {lines.map((line, index) => (
        <React.Fragment key={index}>
          {index > 0
            ? `\n${' '.repeat(gutterColumns)}`
            : gutter?.map((part, i) => (
                <span key={`gutter${i}`} fg={part.fg}>
                  {part.text}
                </span>
              ))}
          {line.length
            ? line.map((span, i) => (
                <span key={i} fg={span.fg ?? fg} bg={span.bg}>
                  {span.text}
                </span>
              ))
            : ' '}
        </React.Fragment>
      ))}
    </SpanText>
  )
}

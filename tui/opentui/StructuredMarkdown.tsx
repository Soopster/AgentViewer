/** @jsxImportSource @opentui/react */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createTextAttributes,
  StyledText,
  TextAttributes,
  treeSitterToTextChunks,
  type CliRenderer,
  type MouseEvent,
  type SyntaxStyle,
  type TextChunk,
} from '@opentui/core'
import { useRenderer } from '@opentui/react'
import type { SelectableMarkdownProps } from './SelectableMarkdown'
import type { MarkdownBlock } from './markdownBlocks'
import { markdownTableWidths, type MarkdownCodeChunk, type MarkdownInlineSpan } from './markdownStructure'
import { prepareMarkdownCode } from './markdownCodeClient'
import { VirtualTranscriptRows } from './VirtualTranscriptRows'
import { useWindowSnapshot, useWindowVisible } from './windowActivity'
import './MarkdownTableSelection'
import { markdownInnerTables, markdownPanels, markdownTableBorder, markdownTableRules } from './markdownGlyphs'
import { drawsRecords, PANEL_PADDING, recordLabelWidth } from './markdownPanels'
import type { MarkdownTableCell, MarkdownTableSelection } from './MarkdownTableSelection'

function inlineStyle(style: SyntaxStyle, scope: string) {
  return style.getStyle(scope) ?? style.getStyle(scope.split('.')[0]!) ?? style.getStyle('default')
}

function subscribeCapabilities(renderer: CliRenderer, listener: () => void): () => void {
  renderer.on('capabilities', listener)
  return () => {
    renderer.off('capabilities', listener)
  }
}
function inlineChunks(spans: readonly MarkdownInlineSpan[], style: SyntaxStyle, links: boolean, header = false): TextChunk[] {
  const heading = header ? inlineStyle(style, 'markup.heading') : undefined
  return spans
    .filter((span) => !links || !span.fallback)
    .map((span) => {
      const selected = inlineStyle(style, span.scope)
      return {
        __isChunk: true,
        text: span.text,
        fg: heading?.fg ?? selected?.fg,
        bg: heading?.bg ?? selected?.bg,
        attributes: createTextAttributes(heading ?? selected ?? {}),
        link: span.url ? { url: span.url } : undefined,
      }
    })
}

function CodeSlice({ chunk, ...props }: SelectableMarkdownProps & { chunk: MarkdownCodeChunk }) {
  const styled = useMemo(
    () => (chunk.styled ? new StyledText(treeSitterToTextChunks(chunk.text, chunk.highlights ?? [], props.syntaxStyle, { enabled: false })) : chunk.text),
    [chunk, props.syntaxStyle],
  )
  return <text content={styled} fg={props.fg} width={props.width} wrapMode="word" selectable {...props.selectionColors} />
}

type CodeProps = SelectableMarkdownProps & { block: MarkdownBlock & { code: NonNullable<MarkdownBlock['code']> } }

export function MarkdownCode(props: CodeProps) {
  const { codeBlocks, theme } = markdownPanels()
  if (codeBlocks !== 'card' || !theme) return <MarkdownCodeRows {...props} />
  return (
    <box width={props.width} flexDirection="column" backgroundColor={theme.surface2} paddingX={1}>
      <text fg={theme.muted} height={1} wrapMode="none" selectable={false} content={props.block.code.language || 'text'} />
      <MarkdownCodeRows {...props} width={Math.max(1, props.width - PANEL_PADDING)} />
    </box>
  )
}

function MarkdownCodeRows({ block, ...props }: CodeProps) {
  const visible = useWindowVisible()
  const [loaded, setLoaded] = useState<{ source: object; chunks: MarkdownCodeChunk[] | null } | null>(null)
  useEffect(() => {
    if (!visible || loaded?.source === block.code) return
    const abort = new AbortController()
    void prepareMarkdownCode(block.code.content, block.code.language, abort.signal)
      .then((chunks) => {
        if (!abort.signal.aborted) setLoaded({ source: block.code, chunks })
      })
      .catch(() => {
        if (!abort.signal.aborted) setLoaded({ source: block.code, chunks: null })
      })
    return () => abort.abort()
  }, [visible, block.code, loaded])
  if (loaded?.source !== block.code)
    return (
      <box id="transcript-block-loading" height={block.estimatedRows}>
        <text fg={props.fg}>Loading…</text>
      </box>
    )
  if (!loaded.chunks) return <text content={block.code.content} fg={props.fg} width={props.width} wrapMode="word" selectable {...props.selectionColors} />
  return (
    <VirtualTranscriptRows
      rows={loaded.chunks}
      threshold={0}
      rowKey={(chunk) => chunk.key}
      documentKey={`${props.documentKey}:${block.key}:code`}
      geometryKey={`code:${props.width}`}
      estimateHeight={(chunk) => Math.max(chunk.lines, Math.ceil(chunk.text.length / Math.max(1, props.width)))}
      renderRow={(chunk) => <CodeSlice {...props} chunk={chunk} />}
    />
  )
}

export function MarkdownList({
  block,
  renderBody,
  ...props
}: SelectableMarkdownProps & {
  block: MarkdownBlock & { list: NonNullable<MarkdownBlock['list']> }
  renderBody: (content: string, width: number, key: string) => React.ReactNode
}) {
  // Each list item owns a native Markdown subtree. A smaller buffer keeps
  // mounted nodes bounded while scrolling through single-line items.
  return (
    <VirtualTranscriptRows
      rows={block.list.items}
      threshold={0}
      overscanRows={24}
      rowKey={(item) => item.key}
      documentKey={`${props.documentKey}:${block.key}:list`}
      geometryKey={`list:${props.width}`}
      estimateHeight={(item) => Math.max(1, Math.ceil(item.body.length / props.width)) + item.marginBottom}
      renderRow={(item) => {
        const padding = block.list.markerWidth - item.marker.length
        return (
          <box width={props.width} paddingLeft={padding} marginBottom={item.marginBottom} flexDirection="column">
            {renderBody(item.body, Math.max(1, props.width - padding), item.key)}
          </box>
        )
      }}
    />
  )
}

type TableProps = SelectableMarkdownProps & { block: MarkdownBlock & { table: NonNullable<MarkdownBlock['table']> } }

export function MarkdownTable(props: TableProps) {
  const { tableLayout } = markdownPanels()
  return props.block.table.rows.length > 1 && drawsRecords(tableLayout, props.block.table.widths, props.width) ? (
    <MarkdownRecords {...props} />
  ) : (
    <MarkdownGrid {...props} />
  )
}

function MarkdownRecords({ block, ...props }: TableProps) {
  const { theme } = markdownPanels()
  const [header, ...rows] = block.table.rows
  const labels = header!.cells.map((cell) => cell.spans.map((span) => span.text).join(''))
  const labelWidth = recordLabelWidth(labels, props.width - PANEL_PADDING)
  const valueWidth = Math.max(1, props.width - PANEL_PADDING - labelWidth)
  return (
    <VirtualTranscriptRows
      rows={rows}
      threshold={0}
      rowKey={(row) => row.key}
      documentKey={`${props.documentKey}:${block.key}:records`}
      geometryKey={`records:${props.width}`}
      estimateHeight={(row) => row.cells.reduce((sum, cell) => sum + Math.ceil(cell.width / valueWidth), row.last ? 0 : 1)}
      renderRow={(row) => (
        <box flexDirection="column" width={props.width} backgroundColor={theme?.surface2} paddingX={1} marginBottom={row.last ? 0 : 1}>
          {row.cells.map((cell, index) =>
            cell.spans.some((span) => span.text.trim()) ? (
              <box key={index} flexDirection="row">
                <text
                  content={labels[index]}
                  fg={theme?.muted}
                  width={labelWidth}
                  paddingRight={1}
                  flexShrink={0}
                  wrapMode="word"
                  selectable
                  {...props.selectionColors}
                />
                <text
                  content={new StyledText(inlineChunks(cell.spans, props.syntaxStyle, false))}
                  fg={props.fg}
                  width={valueWidth}
                  attributes={index ? 0 : TextAttributes.BOLD}
                  wrapMode="word"
                  selectable
                  {...props.selectionColors}
                />
              </box>
            ) : null,
          )}
        </box>
      )}
    />
  )
}

function MarkdownGrid({ block, ...props }: TableProps) {
  const renderer = useRenderer()
  const subscribe = useCallback((listener: () => void) => subscribeCapabilities(renderer, listener), [renderer])
  const snapshot = useCallback(() => renderer.capabilities?.hyperlinks === true, [renderer])
  const links = useWindowSnapshot(subscribe, snapshot)
  const inner = markdownInnerTables()
  const columns = useMemo(() => {
    const widths = markdownTableWidths(links ? block.table.linkedWidths : block.table.widths, props.width)
    if (!inner) return widths
    const extra = Math.max(0, props.width - widths.length - 1 - widths.reduce((sum, width) => sum + width, 0))
    return widths.map((width, index) => width + Math.floor(extra / widths.length) + Number(index < extra % widths.length))
  }, [block.table, links, props.width, inner])
  const width = columns.reduce((sum, value) => sum + value, columns.length + 1)
  const cells = useRef(new Map<string, MarkdownTableCell>())
  const selection = useRef<MarkdownTableSelection | null>(null)
  const beginSelection = (event: MouseEvent) => {
    const owner = selection.current
    if (event.button !== 0 || event.modifiers.ctrl || !owner?.shouldStartSelection(event.x, event.y)) return
    event.stopPropagation()
    event.preventDefault()
    renderer.startSelection(owner, event.x, event.y)
  }
  const rules = markdownTableRules()
  const border = (corners: readonly [string, string, string]) => corners[0] + columns.map((value) => rules.h.repeat(value)).join(corners[1]) + corners[2]
  const divider = (text: string) => <text content={text} fg={props.borderColor} height={1} wrapMode="none" selectable={false} />
  return (
    <markdownTableSelection ref={selection} cells={cells.current} columns={columns} width={width} flexDirection="column" onMouseDown={beginSelection}>
      <VirtualTranscriptRows
        rows={block.table.rows}
        threshold={0}
        rowKey={(row) => row.key}
        documentKey={`${props.documentKey}:${block.key}:table`}
        geometryKey={`table:${props.width}:${links}:${inner}`}
        estimateHeight={(row) =>
          Math.max(1, ...row.cells.map((cell, index) => Math.ceil((links ? cell.linkedWidth : cell.width) / columns[index]!))) +
          (inner ? Number(row.header) : 1 + Number(row.last))
        }
        renderRow={(row, rowIndex) => (
          <box flexDirection="column" width={width}>
            {!inner && divider(row.header ? border(rules.top) : border(rules.mid))}
            <box
              flexDirection="row"
              width={width}
              paddingLeft={inner ? 1 : 0}
              border={inner ? [] : ['left']}
              borderStyle={markdownTableBorder()}
              borderColor={props.borderColor}
            >
              {row.cells.map((cell, index) => (
                <box
                  key={index}
                  flexDirection="column"
                  width={columns[index]! + 1}
                  border={inner && index === columns.length - 1 ? [] : ['right']}
                  borderStyle={markdownTableBorder()}
                  borderColor={props.borderColor}
                >
                  <text
                    ref={(node) => {
                      const key = `${row.key}:${index}`
                      if (node) cells.current.set(key, { row: rowIndex, column: index, node })
                      else cells.current.delete(key)
                    }}
                    content={new StyledText(inlineChunks(cell.spans, props.syntaxStyle, links, row.header))}
                    fg={props.fg}
                    width={columns[index]}
                    wrapMode="word"
                    selectable={false}
                    onMouseDown={beginSelection}
                    {...props.selectionColors}
                  />
                </box>
              ))}
            </box>
            {inner && row.header ? divider(border(['─', '┼', '─'])) : null}
            {!inner && row.last ? divider(border(rules.bottom)) : null}
          </box>
        )}
      />
    </markdownTableSelection>
  )
}

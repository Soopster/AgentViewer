// The panels a view can ask Markdown for: fenced code under its language, and table rows as labelled values.
import { BoxRenderable, TextAttributes, TextRenderable, type MarkdownOptions, type Renderable, type RenderContext } from '@opentui/core'
import { tableFits } from '../../lib/tableLayout'
import { paragraphContent } from './app/inlineText'
import { diffTextWidth } from './gitDiffText'
import type { markdownPanels } from './markdownGlyphs'

type Panels = ReturnType<typeof markdownPanels>

/** Room a panel's own padding takes from what is inside it. */
export const PANEL_PADDING = 2

/** The label column: as wide as the longest name, but never past a third of the row. */
export const recordLabelWidth = (labels: readonly string[], width: number) =>
  Math.min(Math.max(1, ...labels.map((label) => diffTextWidth(label, 4))), Math.max(6, Math.floor(width / 3))) + 2

export const drawsRecords = (layout: Panels['tableLayout'], widths: readonly number[], width: number) =>
  layout === 'records' || (layout === 'auto' && !tableFits(widths, width))

export function markdownPanelRenderer(
  ctx: RenderContext,
  { codeBlocks, tableLayout, theme }: Panels,
  fg: string,
  width: number,
): MarkdownOptions['renderBlock'] {
  if (!theme || (codeBlocks === 'plain' && tableLayout === 'grid')) return undefined
  // While a reply streams, its code block grows inside the panel that is already on screen.
  const panels = new WeakMap<Renderable, { panel: BoxRenderable; title: TextRenderable }>()
  // The same for a stacked table: only a row whose source changed is built again.
  const tables = new Map<number, { list: BoxRenderable; header: string; rows: { raw: string; record: BoxRenderable }[] }>()
  const box = (options: ConstructorParameters<typeof BoxRenderable>[1]) => new BoxRenderable(ctx, { flexShrink: 0, flexDirection: 'column', ...options })

  return (block, context) => {
    if (block.kind === 'code' && codeBlocks === 'card') {
      const code = context.defaultRender()
      if (!code) return null
      const language = block.lang || 'text'
      const shown = panels.get(code)
      if (shown && !shown.panel.isDestroyed) {
        shown.title.content = language
        return shown.panel
      }
      const panel = box({ width: '100%', backgroundColor: theme.surface2, paddingX: 1 })
      const title = new TextRenderable(ctx, { content: language, fg: theme.muted, height: 1, wrapMode: 'none', selectable: false })
      panel.add(title)
      panel.add(code)
      panels.set(code, { panel, title })
      return panel
    }
    if (block.kind !== 'table' || tableLayout === 'grid') return undefined
    const [header, ...rows] = block.children.map((row) => row.children)
    if (!header?.length || !rows.length) return undefined
    const widths = header.map((_, column) => Math.max(1, ...block.children.map((row) => diffTextWidth(row.children[column]?.text ?? '', 4))))
    if (!drawsRecords(tableLayout, widths, width)) return undefined
    const labels = header.map((cell) => cell.text)
    const labelWidth = recordLabelWidth(labels, width - PANEL_PADDING)
    const headerSource = block.children[0]!.raw
    const kept = tables.get(block.index)
    const table =
      kept && !kept.list.isDestroyed && kept.header === headerSource ? kept : { list: box({ width: '100%', rowGap: 1 }), header: headerSource, rows: [] }
    tables.set(block.index, table)
    for (const extra of table.rows.splice(rows.length)) extra.record.destroyRecursively()
    rows.forEach((cells, index) => {
      const raw = block.children[index + 1]!.raw
      const old = table.rows[index]
      if (old?.raw === raw) return
      old?.record.destroyRecursively()
      const record = box({ width: '100%', backgroundColor: theme.surface2, paddingX: 1 })
      labels.forEach((label, column) => {
        const cell = cells[column]
        if (!cell?.text) return
        const line = box({ width: '100%', flexDirection: 'row' })
        line.add(new TextRenderable(ctx, { content: label, fg: theme.muted, width: labelWidth, paddingRight: 1, flexShrink: 0, wrapMode: 'word' }))
        line.add(
          new TextRenderable(ctx, {
            content: paragraphContent(cell.raw.trim(), theme, fg),
            fg,
            flexGrow: 1,
            flexShrink: 1,
            wrapMode: 'word',
            attributes: column ? 0 : TextAttributes.BOLD,
          }),
        )
        record.add(line)
      })
      table.list.add(record, index)
      table.rows[index] = { raw, record }
    })
    return table.list
  }
}

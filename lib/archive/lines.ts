// A report drawn as terminal lines: framed panels, stat cards and block charts,
// which the TUI view scrolls and selects. Pure; the renderer maps tones to colours.
import { seriesColor } from './colors'
import { formatUnit, heatShade } from './format'
import type { ArchiveBlock, ArchiveDocument, ArchiveRef, ArchiveTone } from './types'

/** A named tone, or a literal `#rrggbb` series colour. */
export type LineTone = ArchiveTone | 'heading' | 'accent' | 'text' | 'muted' | 'border' | `#${string}`
export type ReportSpan = { text: string; tone: LineTone }
export type ReportLine = {
  spans: ReportSpan[]
  ref?: ArchiveRef
  /** Enter or a click opens this control. */
  control?: string
  /** Enter or a click opens or closes this row. */
  toggle?: string
  /** The clickable columns of an action in a side-by-side row. */
  actionColumns?: { from: number; to: number }
}

/** At this width two half panels sit side by side. */
export const SIDE_BY_SIDE_WIDTH = 108

const size = (text: string) => Array.from(text).length
const clip = (text: string, width: number) => {
  const chars = Array.from(text)
  return chars.length <= width ? text : width <= 1 ? '' : `${chars.slice(0, width - 1).join('')}…`
}
const pad = (text: string, width: number, right = false) => {
  const value = clip(text, Math.max(width, 0))
  const gap = ' '.repeat(Math.max(width - size(value), 0))
  return right ? gap + value : value + gap
}
const span = (text: string, tone: LineTone = 'text'): ReportSpan => ({ text, tone })
const line = (...spans: ReportSpan[]): ReportLine => ({ spans })

/** A line cut or padded to exactly `width` characters. */
function fit(spans: ReportSpan[], width: number): ReportSpan[] {
  const out: ReportSpan[] = []
  let used = 0
  for (const part of spans) {
    if (used >= width) break
    const text = Array.from(part.text)
      .slice(0, width - used)
      .join('')
    out.push({ ...part, text })
    used += size(text)
  }
  if (used < width) out.push(span(' '.repeat(width - used)))
  return out
}

function frame(title: string | null, body: ReportLine[], width: number): ReportLine[] {
  const inner = width - 4
  const head = title
    ? [span('╭─ ', 'border'), span(clip(title, width - 8), 'heading'), span(` ${'─'.repeat(Math.max(width - 5 - size(clip(title, width - 8)), 0))}╮`, 'border')]
    : [span(`╭${'─'.repeat(width - 2)}╮`, 'border')]
  return [
    { spans: head },
    ...body.map((row) => ({
      ref: row.ref,
      control: row.control,
      toggle: row.toggle,
      spans: [span('│ ', 'border'), ...fit(row.spans, inner), span(' │', 'border')],
    })),
    line(span(`╰${'─'.repeat(width - 2)}╯`, 'border')),
  ]
}

function cards(block: Extract<ArchiveBlock, { kind: 'tiles' }>, width: number): ReportLine[] {
  const perRow = Math.max(1, Math.min(block.tiles.length, Math.floor(width / 19)))
  const cell = Math.floor(width / perRow)
  const lines: ReportLine[] = []
  for (let start = 0; start < block.tiles.length; start += perRow) {
    const row = block.tiles.slice(start, start + perRow)
    const edge = (left: string, right: string) => line(...row.map((tile) => span(`${left}${'─'.repeat(cell - 3)}${right} `, tile.strong ? 'accent' : 'border')))
    const body = (text: (tile: (typeof row)[number]) => string, tone: (tile: (typeof row)[number]) => LineTone) =>
      line(
        ...row.flatMap((tile) => [
          span('│ ', tile.strong ? 'accent' : 'border'),
          span(pad(text(tile), cell - 5), tone(tile)),
          span(' │ ', tile.strong ? 'accent' : 'border'),
        ]),
      )
    lines.push(
      edge('╭', '╮'),
      body(
        (tile) => tile.value,
        (tile) => tile.tone ?? 'text',
      ),
      body(
        (tile) => tile.label,
        () => 'muted',
      ),
      body(
        (tile) => tile.detail ?? '',
        () => 'dim',
      ),
      edge('╰', '╯'),
    )
  }
  return lines
}

const PARTIALS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█']

function chart(block: Extract<ArchiveBlock, { kind: 'chart' }>, width: number, height = 8): ReportLine[] {
  const summed = block.max === undefined && block.title !== 'Concurrency'
  const axisWidth = 8
  const room = width - axisWidth - 1
  // More points than columns: group neighbours, adding money and tokens but keeping the peak of a level.
  const per = Math.max(1, Math.ceil(block.labels.length / room))
  const count = Math.ceil(block.labels.length / per)
  const group = (values: number[]) =>
    Array.from({ length: count }, (_, index) => {
      const slice = values.slice(index * per, (index + 1) * per)
      return summed ? slice.reduce((a, b) => a + b, 0) : Math.max(0, ...slice)
    })
  const series = block.series.map((entry) => ({ ...entry, values: group(entry.values) }))
  const totals = Array.from({ length: count }, (_, column) => series.reduce((sum, entry) => sum + entry.values[column], 0))
  const max = block.max ?? Math.max(0, ...totals)
  if (!max || !series.length) return [line(span(block.empty ?? 'Nothing to show.', 'dim'))]
  const columnWidth = Math.max(1, Math.min(6, Math.floor(room / count)))
  const body = columnWidth > 1 ? columnWidth - 1 : 1
  const lines: ReportLine[] = []
  if (series.length > 1) {
    lines.push(line(...series.flatMap((entry) => [span('■ ', seriesColor(entry.color)), span(`${clip(entry.name, 24)}  `, 'muted')])))
  }
  for (let row = height - 1; row >= 0; row -= 1) {
    const mark = row === height - 1 ? formatUnit(block.unit, max) : row === Math.floor((height - 1) / 2) ? formatUnit(block.unit, max / 2) : ''
    const spans: ReportSpan[] = [span(`${pad(mark, axisWidth - 1, true)} `, 'dim')]
    for (let column = 0; column < count; column += 1) {
      const total = (totals[column] / max) * height
      const filled = Math.max(0, Math.min(1, total - row))
      let glyph = ' '
      let tone: LineTone = 'text'
      if (filled > 0 || (row === 0 && totals[column] > 0)) {
        glyph = PARTIALS[Math.max(0, Math.ceil(filled * 8) - 1)]
        // The segment at the middle of this cell decides its colour.
        const at = ((row + Math.max(filled, 0.01) / 2) / height) * max
        let below = 0
        const owner = series.find((entry) => (below += entry.values[column]) >= at) ?? series.at(-1)!
        tone = block.tones ? (block.tones[column * per] ?? 'accent') : seriesColor(owner.color)
      }
      spans.push(span(glyph.repeat(body) + (columnWidth > body ? ' ' : ''), tone))
    }
    lines.push({ spans })
  }
  const first = block.labels[0] ?? ''
  const last = block.labels.at(-1) ?? ''
  const plot = count * columnWidth
  lines.push(line(span(' '.repeat(axisWidth) + (plot > size(first) + size(last) ? first + ' '.repeat(plot - size(first) - size(last)) + last : first), 'dim')))
  if (block.caption) lines.push(line(span(block.caption, 'dim')))
  return lines
}

/** One bar cut into proportional parts; every part with a value shows. */
function proportions(parts: { value: number; tone: LineTone }[], width: number): ReportSpan[] {
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  let used = 0
  return parts.map((part, index) => {
    const cells =
      index === parts.length - 1 ? Math.max(width - used, 0) : Math.min(Math.max(1, Math.round((part.value / total) * width)), Math.max(width - used, 0))
    used += cells
    return span('█'.repeat(cells), part.tone)
  })
}

function panelBody(block: Exclude<ArchiveBlock, { kind: 'tiles' } | { kind: 'note' }>, width: number, opened: ReadonlySet<string>): ReportLine[] {
  if (block.kind === 'prose')
    return block.text.split('\n').flatMap((part) => (part.trim() ? noteLines(part, part.startsWith('#') ? 'heading' : 'text', width) : [line(span(''))]))
  if (block.kind === 'groups') {
    if (!block.rows.length) return [line(span(block.empty ?? 'Nothing to show.', 'dim'))]
    return block.rows.flatMap((row) => {
      const open = opened.has(row.id)
      const right = row.right ?? ''
      const label = Math.max(width - size(right) - 4, 10)
      const head: ReportLine = {
        toggle: row.id,
        ref: row.ref,
        spans: [span(open ? '▾ ' : '▸ ', 'accent'), span(pad(row.label, label)), span(`  ${right}`, row.tone ?? 'muted')],
      }
      if (!open) return [head]
      return [
        head,
        ...(row.detail ? [line(span(`    ${clip(row.detail, width - 4)}`, 'dim'))] : []),
        ...row.children.map((child) => {
          const tail = [child.detail, child.right].filter(Boolean).join('  ')
          const room = Math.max(width - 4 - Math.min(size(tail), Math.floor(width / 2)) - 2, 10)
          return { ref: child.ref, spans: [span('    '), span(pad(child.label, room), child.tone ?? 'text'), span(`  ${tail}`, 'muted')] }
        }),
        ...(row.more ? [line(span(`    …${row.more} more`, 'dim'))] : []),
      ]
    })
  }
  const empty = (text?: string) => [line(span(text ?? 'Nothing to show.', 'dim'))]
  if (block.kind === 'chart') return chart(block, width)
  if (block.kind === 'heatmap') {
    const max = Math.max(0, ...block.values.flat())
    const cell = width >= 52 ? 2 : 1
    return [
      line(span('    ' + Array.from({ length: 8 }, (_, index) => pad(String(index * 3), cell * 3)).join(''), 'dim')),
      ...block.values.map((row, day) =>
        line(span(pad(block.rowLabels[day], 4), 'muted'), span(row.map((value) => heatShade(value, max).repeat(cell)).join(''), '#2fa36b')),
      ),
    ]
  }
  if (block.kind === 'calendar') {
    const weeks = block.weeks.slice(-Math.max(1, Math.floor((width - 4) / 2)))
    const skipped = block.weeks.length - weeks.length
    const max = Math.max(0, ...weeks.flat())
    let header = ''
    for (const month of block.months) {
      const at = (month.column - skipped) * 2
      if (at >= size(header) && at >= 0) header = pad(header, at) + month.label
    }
    return [
      line(span(`    ${header}`, 'dim')),
      ...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, day) =>
        line(
          span(pad(day % 2 === 0 ? name : '', 4), 'muted'),
          ...weeks.map((week) => (week[day] < 0 ? span('  ') : week[day] === 0 ? span('· ', 'dim') : span(`${heatShade(week[day], max)} `, '#2fa36b'))),
        ),
      ),
    ]
  }
  if (block.kind === 'treemap') {
    if (!block.items.length) return empty(block.empty)
    const bar = {
      spans: proportions(
        block.items.slice(0, 12).map((item) => ({ value: item.value, tone: seriesColor(item.color) })),
        width,
      ),
    }
    const money = Math.max(...block.items.map((item) => size(item.text)))
    return [
      bar,
      bar,
      line(span('')),
      ...block.items
        .slice(0, 10)
        .map((item, index) =>
          line(
            span(pad(String(index + 1), 3), 'dim'),
            span('● ', seriesColor(item.color)),
            span(pad(item.label, width - money - 14)),
            span(pad(item.text, money, true)),
            span(pad(`${(item.share * 100).toFixed(1)}%`, 8, true), 'muted'),
          ),
        ),
    ]
  }
  if (block.kind === 'split') {
    if (!block.parts.length) return empty(block.empty)
    return [
      {
        spans: proportions(
          block.parts.map((part) => ({ value: part.value, tone: part.tone ?? 'accent' })),
          width,
        ),
      },
      line(...block.parts.flatMap((part) => [span('■ ', part.tone ?? 'accent'), span(`${part.label} ${part.value}  `, 'muted')])),
    ]
  }
  if (block.kind === 'ranked') {
    if (!block.rows.length) return empty(block.empty)
    return block.rows.flatMap((row, index) => {
      const right = `${row.middle ? `${row.middle}  ` : ''}${row.value}`
      const label = Math.max(width - 4 - size(row.pill) - 3 - size(right) - 1, 8)
      return [
        {
          ref: row.ref,
          spans: [
            span(pad(String(index + 1), 4), 'dim'),
            span(`[${row.pill}] `, 'accent'),
            span(pad(row.label, label)),
            span(` ${row.middle ? `${row.middle}  ` : ''}`, 'muted'),
            span(row.value),
          ],
        },
        { ref: row.ref, spans: [span(`    ${clip(row.sub, width - 4)}`, 'dim')] },
      ]
    })
  }
  if (block.kind === 'bars') {
    if (!block.rows.length) return empty(block.empty)
    const max = Math.max(0, ...block.rows.map((row) => row.value))
    const labelWidth = Math.min(Math.max(...block.rows.map((row) => size(row.label)), 2), Math.floor(width * 0.35))
    const textWidth = Math.max(...block.rows.map((row) => size(row.text)), 1)
    const detailed = block.rows.some((row) => row.detail)
    const barWidth = Math.max(Math.floor((width - labelWidth - textWidth - 2) * (detailed ? 0.45 : 1)), 6)
    const lines: ReportLine[] = block.rows.map((row) => {
      const filled = max > 0 ? Math.max(Math.round((row.value / max) * barWidth), row.value > 0 ? 1 : 0) : 0
      return {
        ref: row.ref,
        spans: [
          span(`${pad(row.label, labelWidth)} `, row.tone ?? 'muted'),
          span('█'.repeat(filled), row.color !== undefined ? seriesColor(row.color) : (row.tone ?? 'accent')),
          span('·'.repeat(barWidth - filled), 'dim'),
          span(` ${pad(row.text, textWidth, true)}`),
          span(row.detail ? `  ${row.detail}` : '', 'muted'),
        ],
      }
    })
    if (block.footer) lines.push(line(span('')), line(span(block.footer.text, block.footer.tone ?? 'dim')))
    return lines
  }
  if (!block.rows.length) return empty(block.empty)
  // Fixed columns take their natural width (capped); the growing one takes the rest.
  const widths = block.columns.map((column, index) =>
    column.grow ? 0 : Math.min(Math.max(size(column.label), ...block.rows.map((row) => size(row.cells[index] ?? ''))), 24),
  )
  const grow = block.columns.findIndex((column) => column.grow)
  let shown = block.columns.length
  const used = () => widths.slice(0, shown).reduce((sum, value) => sum + value + 2, 0)
  // On a narrow screen, trailing columns go before the growing one gets unreadable.
  while (shown > grow + 1 && width - used() < 24) shown -= 1
  if (grow >= 0) widths[grow] = Math.max(width - used(), 10)
  const cells = (values: string[]) =>
    values
      .slice(0, shown)
      .map((value, index) => pad(value ?? '', widths[index], block.columns[index].align === 'right'))
      .join('  ')
  return [
    line(span(cells(block.columns.map((column) => column.label)), 'dim')),
    ...block.rows.map((row) => ({ ref: row.ref, spans: [span(cells(row.cells), row.tone ?? 'text')] })),
  ]
}

function noteLines(text: string, tone: LineTone, width: number): ReportLine[] {
  const lines: ReportLine[] = []
  let rest = text
  while (rest) {
    const space = rest.lastIndexOf(' ', width)
    const cut = rest.length <= width ? rest.length : space > 0 ? space : width
    lines.push(line(span(rest.slice(0, cut), tone)))
    rest = rest.slice(cut).trimStart()
  }
  return lines
}

export function reportLines(document: ArchiveDocument, width: number, opened: ReadonlySet<string> = new Set()): ReportLine[] {
  const lines: ReportLine[] = []
  const controlLine = (id: string): ReportLine[] => {
    const control = document.controls.find((entry) => entry.id === id)
    if (!control) return []
    const current = control.options.findIndex((option) => option.id === control.value)
    // A short list shows every choice; a long one only the chosen.
    const choices =
      control.options.length <= 5
        ? control.options.flatMap((option, at) => [
            span(at === current ? `[${option.label}]` : ` ${option.label} `, at === current ? 'accent' : 'muted'),
            span(' '),
          ])
        : [span(`[${control.options[current]?.label ?? ''} ▾]`, 'accent'), span(` ${current + 1}/${control.options.length}`, 'dim')]
    return [{ control: id, spans: [span(`⇄ ${control.label}  `, 'dim'), ...choices] }]
  }
  const draw = (block: ArchiveBlock, at: number): ReportLine[] =>
    block.kind === 'tiles'
      ? [...(block.controls ?? []).flatMap((id) => controlLine(id)), ...cards(block, at)]
      : block.kind === 'note'
        ? noteLines(block.text, block.tone ?? 'dim', at)
        : frame(block.title, [...(block.controls ?? []).flatMap((id) => controlLine(id)), ...panelBody(block, at - 4, opened)], at)
  for (let index = 0; index < document.blocks.length; index += 1) {
    const block = document.blocks[index]
    const next = document.blocks[index + 1]
    if (width >= SIDE_BY_SIDE_WIDTH && block.half && next?.half) {
      const half = Math.floor((width - 1) / 2)
      const left = draw(block, half)
      const right = draw(next, width - half - 1)
      for (let row = 0; row < Math.max(left.length, right.length); row += 1) {
        const side = [left[row], right[row]].find((entry) => entry?.ref || entry?.control || entry?.toggle)
        lines.push({
          ref: side?.ref,
          control: side?.control,
          toggle: side?.toggle,
          actionColumns: side ? (side === left[row] ? { from: 0, to: half } : { from: half + 1, to: width }) : undefined,
          spans: [...fit(left[row]?.spans ?? [], half), span(' '), ...(right[row]?.spans ?? [])],
        })
      }
      index += 1
      continue
    }
    lines.push(...draw(block, width))
  }
  return lines
}

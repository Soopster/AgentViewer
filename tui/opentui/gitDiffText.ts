import type { TuiRenderSpan } from './pierreDiffView'

const runtime = globalThis as typeof globalThis & { Bun: { stringWidth: (text: string) => number } }
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const ascii = /^[\x20-\x7e\t]*$/

function* unicodeGraphemes(text: string) {
  // A clipped line only needs the graphemes through its right edge.
  for (const item of segmenter.segment(text)) yield item.segment
}

function graphemes(text: string): Iterable<string> {
  return ascii.test(text) ? text : unicodeGraphemes(text)
}

/** Lay out terminal cells identically for row measurement and painted syntax spans. */
export function layoutDiffText(text: string, columns: number, tabWidth: number, wrap: boolean, offset = 0, spans?: TuiRenderSpan[]): TuiRenderSpan[][] {
  columns = Math.max(1, columns)
  tabWidth = Math.max(1, tabWidth)
  // Unstyled printable ASCII has one cell per code unit. Slice whole rows
  // instead of growing the same span one character at a time.
  if (!spans && Number.isSafeInteger(columns) && Number.isSafeInteger(offset) && offset >= 0 && /^[\x20-\x7e]*$/.test(text)) {
    const rows: TuiRenderSpan[][] = []
    for (let start = wrap ? 0 : offset; start < text.length; start += columns) {
      rows.push([{ text: text.slice(start, start + columns), fg: undefined, bg: undefined }])
      if (!wrap) break
    }
    return rows.length ? rows : [[]]
  }
  const lines: TuiRenderSpan[][] = [[]]
  let sourceColumn = 0
  let paintedColumn = 0
  let sourceIndex = 0
  let spanIndex = 0
  let spanEnd = spans?.[0]?.text.length ?? 0
  const push = (value: string, style?: TuiRenderSpan) => {
    if (!value) return
    const line = lines[lines.length - 1]!
    const last = line.at(-1)
    if (last && last.fg === style?.fg && last.bg === style?.bg) last.text += value
    else line.push({ text: value, fg: style?.fg, bg: style?.bg })
  }
  for (const glyph of graphemes(text)) {
    while (spans && sourceIndex >= spanEnd && spanIndex < spans.length - 1) spanEnd += spans[++spanIndex]!.text.length
    const style = spans?.[spanIndex]
    sourceIndex += glyph.length
    const width = glyph === '\t' ? tabWidth - (sourceColumn % tabWidth) : glyph.length === 1 && glyph.charCodeAt(0) < 127 ? 1 : runtime.Bun.stringWidth(glyph)
    const value = glyph === '\t' ? ' '.repeat(width) : glyph
    if (wrap) {
      // Tabs are spaces and may span a wrap boundary; a grapheme never splits across rows.
      if (glyph === '\t') {
        for (let cell = 0; cell < width; cell++) {
          if (paintedColumn >= columns) {
            lines.push([])
            paintedColumn = 0
          }
          push(' ', style)
          paintedColumn++
        }
      } else {
        if (paintedColumn + width > columns && paintedColumn > 0) {
          lines.push([])
          paintedColumn = 0
        }
        push(width > columns ? '�' : value, style)
        paintedColumn += Math.min(width, columns)
      }
    } else {
      const left = Math.max(sourceColumn, offset)
      const right = Math.min(sourceColumn + width, offset + columns)
      if (right > left) push(left === sourceColumn && right === sourceColumn + width ? value : ' '.repeat(right - left), style)
      if (sourceColumn >= offset + columns) break
    }
    sourceColumn += width
  }
  return lines
}

export function diffTextHeight(text: string, columns: number, tabWidth: number, wrap: boolean): number {
  if (!wrap) return 1
  // ASCII glyphs and expanded tabs wrap cell by cell. Avoid allocating
  // styled spans for every offscreen line just to count rows.
  if (ascii.test(text)) return Math.max(1, Math.ceil(asciiWidth(text, Math.max(1, tabWidth)) / Math.max(1, columns)))
  return layoutDiffText(text, columns, tabWidth, true).length
}

function asciiWidth(text: string, tabWidth: number): number {
  let width = text.length
  for (let i = text.indexOf('\t'); i >= 0; i = text.indexOf('\t', i + 1)) {
    const column = i + (width - text.length)
    width += tabWidth - (column % tabWidth) - 1
  }
  return width
}

export function diffTextWidth(text: string, tabWidth: number): number {
  if (ascii.test(text)) return asciiWidth(text, tabWidth)
  let width = 0
  for (const glyph of graphemes(text))
    width += glyph === '\t' ? tabWidth - (width % tabWidth) : glyph.length === 1 && glyph.charCodeAt(0) < 127 ? 1 : runtime.Bun.stringWidth(glyph)
  return width
}

export type DiffLayoutMode = 'auto' | 'stack' | 'split'
export function resolveDiffLayout(mode: DiffLayoutMode, width: number): 'stack' | 'split' {
  return mode === 'auto' ? (width >= 100 ? 'split' : 'stack') : mode
}

/** Whitespace-separated path terms narrow the review without changing its source. */
export function matchesDiffFile(path: string, query: string): boolean {
  const lower = path.toLocaleLowerCase()
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((term) => lower.includes(term))
}

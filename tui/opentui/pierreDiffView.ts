import { DiffHighlightCache, estimateHighlightBytes } from './diffHighlightCache'
import { diffViewOf } from './diffViewOf'
import { diffContextGap, type DiffContextGap } from './gitDiffContext'
import { createHash } from 'node:crypto'
import type { FileDiffMetadata } from '@pierre/diffs'
import { cleanLastNewline, parsePatchFiles, sortTreePaths } from './pierreLight'

// ─── Types ────────────────────────────────────────────────────────────────────

export type TuiPierreDiffRowTone = 'file' | 'tree' | 'hunk' | 'context' | 'addition' | 'deletion' | 'meta'

export type TuiRenderSpan = {
  text: string
  fg?: string
  bg?: string
}

export type TuiPierreDiffRow = {
  filePath?: string
  contextGap?: DiffContextGap
  expandedGapId?: string
  key: string
  tone: TuiPierreDiffRowTone
  text: string
  spans?: TuiRenderSpan[] // syntax-highlighted spans; populated after highlight load
  oldLine?: number
  newLine?: number
  indicator?: string
}

// ─── Split-view types ─────────────────────────────────────────────────────────

export type TuiSplitSideKind = 'deletion' | 'addition' | 'context' | 'empty'

export type TuiSplitRowSide = {
  kind: TuiSplitSideKind
  lineNum?: number
  text: string
  spans?: TuiRenderSpan[]
}

/** One row in split view. Full-width header rows (file/hunk/meta/tree) use `.text`;
 *  paired change/context rows use `.left` and `.right`. */
export type TuiPierreSplitRow = {
  filePath?: string
  contextGap?: DiffContextGap
  expandedGapId?: string
  key: string
  tone: TuiPierreDiffRowTone | 'split-change' | 'split-context'
  text?: string
  left?: TuiSplitRowSide
  right?: TuiSplitRowSide
}

export type TuiPierreDiffView = {
  files?: FileDiffMetadata[]
  patches?: Map<string, string>
  rows: TuiPierreDiffRow[]
  splitRows: TuiPierreSplitRow[]
}

export type TuiFileHighlights = {
  deletionLines: Array<HastNode | undefined>
  additionLines: Array<HastNode | undefined>
}

// ─── HAST types ───────────────────────────────────────────────────────────────

type HastTextNode = { type: 'text'; value: string }
type HastElementNode = {
  type: 'element'
  tagName: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}
type HastNode = HastTextNode | HastElementNode

// ─── Style parsing (cache-keyed to avoid reparsing repeated Pierre style strings) ──

const EMPTY_STYLES = new Map<string, string>()
const parsedStyleCache = new Map<string, Map<string, string>>()

function parseStyleValue(style: unknown): Map<string, string> {
  if (typeof style !== 'string') return EMPTY_STYLES
  const cached = parsedStyleCache.get(style)
  if (cached) return cached
  const result = new Map<string, string>()
  for (const segment of style.split(';')) {
    const colon = segment.indexOf(':')
    if (colon <= 0) continue
    const key = segment.slice(0, colon).trim()
    const value = segment.slice(colon + 1).trim()
    if (key && value) result.set(key, value)
  }
  parsedStyleCache.set(style, result)
  return result
}

// ─── HAST → span flattening ───────────────────────────────────────────────────

function mergeSpan(target: TuiRenderSpan[], span: TuiRenderSpan) {
  if (!span.text) return
  const last = target[target.length - 1]
  if (last && last.fg === span.fg && last.bg === span.bg) {
    last.text += span.text
    return
  }
  target.push(span)
}

// Cache flattened spans per HAST node so revisiting the same file is cheap.
const flattenedLineCache = new WeakMap<HastNode, Map<string, TuiRenderSpan[]>>()

export function flattenHastLine(node: HastNode | undefined, appearance: 'dark' | 'light', emphasisBg?: string): TuiRenderSpan[] {
  if (!node) return []

  const cacheKey = `${appearance}:${emphasisBg ?? ''}`
  const cachedByNode = flattenedLineCache.get(node)
  const cached = cachedByNode?.get(cacheKey)
  if (cached) return cached

  const colorVar = appearance === 'dark' ? '--diffs-token-dark' : '--diffs-token-light'
  const spans: TuiRenderSpan[] = []

  function visit(current: HastNode, inherited: { fg?: string; bg?: string }) {
    if (current.type === 'text') {
      const text = cleanLastNewline(current.value)
      if (text) mergeSpan(spans, { text, fg: inherited.fg, bg: inherited.bg })
      return
    }
    const properties = current.properties ?? {}
    const styles = parseStyleValue(properties.style)
    const fg = styles.get(colorVar) ?? styles.get('color') ?? inherited.fg
    const bg = Object.hasOwn(properties, 'data-diff-span') && emphasisBg ? emphasisBg : inherited.bg
    for (const child of (current.children ?? []) as HastNode[]) {
      visit(child, { fg, bg })
    }
  }

  visit(node, {})

  const map = cachedByNode ?? new Map<string, TuiRenderSpan[]>()
  map.set(cacheKey, spans)
  if (!cachedByNode) flattenedLineCache.set(node, map)
  return spans
}

// ─── Highlight loading & per-content cache ────────────────────────────────────

const highlightCache = new DiffHighlightCache<Map<string, TuiFileHighlights>>()
const highlightInFlight = new Map<string, Promise<Map<string, TuiFileHighlights>>>()

const RENDER_OPTIONS = {
  dark: {
    theme: 'pierre-dark' as const,
    useTokenTransformer: false as const,
    tokenizeMaxLineLength: 1_000,
    lineDiffType: 'word-alt' as const,
    maxLineDiffLength: 10_000,
  },
  light: {
    theme: 'pierre-light' as const,
    useTokenTransformer: false as const,
    tokenizeMaxLineLength: 1_000,
    lineDiffType: 'word-alt' as const,
    maxLineDiffLength: 10_000,
  },
}

export async function highlightDiffFile(file: FileDiffMetadata, appearance: 'dark' | 'light'): Promise<TuiFileHighlights> {
  const options = RENDER_OPTIONS[appearance]
  // The highlighter is the whole package (Shiki and its grammars); building a
  // card never needs it, so it loads the first time a highlight is asked for.
  const { canUseWASM, getFiletypeFromFileName, getHighlighterOptions, getSharedHighlighter, renderDiffWithHighlighter, LineDiffRangeCache, markRow } =
    await import('@pierre/diffs')
  const lang = file.lang ?? getFiletypeFromFileName(diffDisplayPath(file)) ?? 'text'
  const highlighter = await getSharedHighlighter({
    ...getHighlighterOptions(lang, { theme: options.theme }),
    preferredHighlighter: canUseWASM() ? 'highlights' : 'shiki-js',
  })
  const highlighted = renderDiffWithHighlighter(file, highlighter, options)
  const deletionLines = [...highlighted.code.deletionLines] as Array<HastNode | undefined>
  const additionLines = [...highlighted.code.additionLines] as Array<HastNode | undefined>
  // Since @pierre/diffs 1.7 the rendered rows are unmarked: its layout wraps the
  // changed words (data-diff-span) afterwards, from each change block's line
  // pairs. Without doing the same here every changed line lost its word highlight.
  const ranges = new LineDiffRangeCache(options.lineDiffType, options.maxLineDiffLength)
  const mark = (row: HastNode | undefined, marks: ReadonlyArray<readonly [number, number]>): HastNode | undefined => {
    if (!row || marks.length === 0) return row
    try {
      return markRow(row as never, marks as never) as unknown as HastNode
    } catch {
      return row
    }
  }
  for (const hunk of file.hunks) {
    for (const block of hunk.hunkContent) {
      if (block.type !== 'change') continue
      for (let offset = 0; offset < Math.min(block.deletions, block.additions); offset += 1) {
        const deletion = block.deletionLineIndex + offset
        const addition = block.additionLineIndex + offset
        const oldText = file.deletionLines[deletion]
        const newText = file.additionLines[addition]
        if (oldText == null || newText == null) continue
        const pair = ranges.get(deletion, oldText, newText)
        deletionLines[deletion] = mark(deletionLines[deletion], pair.deletion)
        additionLines[addition] = mark(additionLines[addition], pair.addition)
      }
    }
  }
  return { deletionLines, additionLines }
}

export type DiffFileSpanHighlights = { old: Map<number, TuiRenderSpan[]>; new: Map<number, TuiRenderSpan[]> }

/** Worker output retains only terminal spans indexed by source line, not HAST or duplicate source rows. */
export async function highlightDiffFileSpans(file: FileDiffMetadata, appearance: 'dark' | 'light'): Promise<DiffFileSpanHighlights> {
  const highlighted = await highlightDiffFile(file, appearance)
  const result: DiffFileSpanHighlights = { old: new Map(), new: new Map() }
  for (const row of buildFileSplitRows(file, highlighted, appearance, 'highlight', 0, false)) {
    if (row.left?.lineNum !== undefined && row.left.spans) result.old.set(row.left.lineNum, row.left.spans)
    if (row.right?.lineNum !== undefined && row.right.spans) result.new.set(row.right.lineNum, row.right.spans)
  }
  return result
}

export async function loadDiffHighlights(diffText: string, cacheKey: string, appearance: 'dark' | 'light'): Promise<Map<string, TuiFileHighlights>> {
  const fullKey = `${appearance}:${cacheKey}:${createHash('sha256').update(diffText).digest('hex')}`
  const hit = highlightCache.get(fullKey)
  if (hit) return hit

  const inflight = highlightInFlight.get(fullKey)
  if (inflight) return inflight

  const promise = (async (): Promise<Map<string, TuiFileHighlights>> => {
    try {
      const parsed = parsePatchFiles(diffText, { cacheKeyPrefix: cacheKey })
      const files = parsed.flatMap((p) => p.files)
      const result = new Map<string, TuiFileHighlights>()

      for (const file of files) {
        try {
          result.set(diffDisplayPath(file), await highlightDiffFile(file, appearance))
        } catch {
          // Per-file highlight failure is non-fatal — leave it unhighlighted.
        }
      }

      highlightCache.set(fullKey, result, estimateHighlightBytes(result))
      return result
    } catch {
      return new Map()
    } finally {
      highlightInFlight.delete(fullKey)
    }
  })()

  highlightInFlight.set(fullKey, promise)
  return promise
}

// ─── Split-view row builder (per file) ────────────────────────────────────────

function buildFileSplitRows(
  file: FileDiffMetadata,
  fileHighlights: TuiFileHighlights | undefined,
  appearance: 'dark' | 'light',
  cacheKey: string,
  fileIndex: number,
  expandableContext: boolean,
): TuiPierreSplitRow[] {
  const rows: TuiPierreSplitRow[] = []

  for (const [hunkIndex, hunk] of file.hunks.entries()) {
    if (hunk.collapsedBefore > 0) {
      rows.push({
        key: `${cacheKey}:s:${fileIndex}:${hunkIndex}:collapsed`,
        tone: 'meta',
        text: `... ${hunk.collapsedBefore} unchanged line${hunk.collapsedBefore === 1 ? '' : 's'}`,
        contextGap: expandableContext ? diffContextGap(file, diffDisplayPath(file), hunkIndex, 'before') : undefined,
      })
    }
    rows.push({
      key: `${cacheKey}:s:${fileIndex}:${hunkIndex}:header`,
      tone: 'hunk',
      text: cleanDiffLineText(
        hunk.hunkSpecs ??
          `@@ -${hunk.deletionStart},${hunk.deletionCount} +${hunk.additionStart},${hunk.additionCount} @@${hunk.hunkContext ? ` ${hunk.hunkContext}` : ''}`,
      ),
    })

    let delIdx = hunk.deletionLineIndex
    let addIdx = hunk.additionLineIndex
    let delNum = hunk.deletionStart
    let addNum = hunk.additionStart

    for (const [ci, content] of hunk.hunkContent.entries()) {
      if (content.type === 'context') {
        for (let li = 0; li < content.lines; li++) {
          const rawText = file.additionLines[addIdx + li] ?? file.deletionLines[delIdx + li] ?? ''
          const hastNode = fileHighlights?.additionLines[addIdx + li]
          const spans = hastNode ? flattenHastLine(hastNode, appearance) : undefined
          const side: Omit<TuiSplitRowSide, 'lineNum'> = {
            kind: 'context',
            text: cleanDiffLineText(rawText),
            spans: spans?.length ? spans : undefined,
          }
          rows.push({
            key: `${cacheKey}:s:${fileIndex}:${hunkIndex}:ctx:${ci}:${li}`,
            tone: 'split-context',
            left: { ...side, lineNum: delNum + li },
            right: { ...side, lineNum: addNum + li },
          })
        }
        delIdx += content.lines
        addIdx += content.lines
        delNum += content.lines
        addNum += content.lines
      } else {
        const pairCount = Math.max(content.deletions, content.additions)
        for (let i = 0; i < pairCount; i++) {
          let left: TuiSplitRowSide
          let right: TuiSplitRowSide

          if (i < content.deletions) {
            const rawText = file.deletionLines[delIdx + i] ?? ''
            const hastNode = fileHighlights?.deletionLines[delIdx + i]
            const spans = hastNode ? flattenHastLine(hastNode, appearance, appearance === 'dark' ? '#71343b' : '#ffc1c0') : undefined
            left = {
              kind: 'deletion',
              lineNum: delNum + i,
              text: cleanDiffLineText(rawText),
              spans: spans?.length ? spans : undefined,
            }
          } else {
            left = { kind: 'empty', text: '' }
          }

          if (i < content.additions) {
            const rawText = file.additionLines[addIdx + i] ?? ''
            const hastNode = fileHighlights?.additionLines[addIdx + i]
            const spans = hastNode ? flattenHastLine(hastNode, appearance, appearance === 'dark' ? '#275d3b' : '#a9edbd') : undefined
            right = {
              kind: 'addition',
              lineNum: addNum + i,
              text: cleanDiffLineText(rawText),
              spans: spans?.length ? spans : undefined,
            }
          } else {
            right = { kind: 'empty', text: '' }
          }

          rows.push({
            key: `${cacheKey}:s:${fileIndex}:${hunkIndex}:chg:${ci}:${i}`,
            tone: 'split-change',
            left,
            right,
          })
        }
        delIdx += content.deletions
        addIdx += content.additions
        delNum += content.deletions
        addNum += content.additions
      }
    }
  }

  return rows
}

// ─── Stacked row builder (per file) ──────────────────────────────────────────

function buildFileStackRows(
  file: FileDiffMetadata,
  fileHighlights: TuiFileHighlights | undefined,
  appearance: 'dark' | 'light',
  keys: string,
  fileIndex: number,
  expandableContext: boolean,
): TuiPierreDiffRow[] {
  const rows: TuiPierreDiffRow[] = []
  for (const [hunkIndex, hunk] of file.hunks.entries()) {
    if (hunk.collapsedBefore > 0) {
      rows.push({
        key: `${keys}:file:${fileIndex}:hunk:${hunkIndex}:collapsed`,
        tone: 'meta',
        text: `... ${hunk.collapsedBefore} unchanged line${hunk.collapsedBefore === 1 ? '' : 's'}`,
        contextGap: expandableContext ? diffContextGap(file, diffDisplayPath(file), hunkIndex, 'before') : undefined,
      })
    }
    rows.push({
      key: `${keys}:file:${fileIndex}:hunk:${hunkIndex}:header`,
      tone: 'hunk',
      text: cleanDiffLineText(
        hunk.hunkSpecs ??
          `@@ -${hunk.deletionStart},${hunk.deletionCount} +${hunk.additionStart},${hunk.additionCount} @@${hunk.hunkContext ? ` ${hunk.hunkContext}` : ''}`,
      ),
    })

    let oldLine = hunk.deletionStart
    let newLine = hunk.additionStart

    for (const [contentIndex, content] of hunk.hunkContent.entries()) {
      if (content.type === 'context') {
        for (let lineIndex = 0; lineIndex < content.lines; lineIndex++) {
          const rawText = file.additionLines[content.additionLineIndex + lineIndex] ?? file.deletionLines[content.deletionLineIndex + lineIndex] ?? ''
          const hastNode = fileHighlights?.additionLines[content.additionLineIndex + lineIndex]
          const spans = hastNode ? flattenHastLine(hastNode, appearance) : undefined
          rows.push({
            key: `${keys}:file:${fileIndex}:hunk:${hunkIndex}:ctx:${contentIndex}:${lineIndex}`,
            tone: 'context',
            text: cleanDiffLineText(rawText),
            spans: spans?.length ? spans : undefined,
            oldLine: oldLine++,
            newLine: newLine++,
            indicator: ' ',
          })
        }
      } else {
        for (let lineIndex = 0; lineIndex < content.deletions; lineIndex++) {
          const rawText = file.deletionLines[content.deletionLineIndex + lineIndex] ?? ''
          const hastNode = fileHighlights?.deletionLines[content.deletionLineIndex + lineIndex]
          const spans = hastNode ? flattenHastLine(hastNode, appearance, appearance === 'dark' ? '#71343b' : '#ffc1c0') : undefined
          rows.push({
            key: `${keys}:file:${fileIndex}:hunk:${hunkIndex}:del:${contentIndex}:${lineIndex}`,
            tone: 'deletion',
            text: cleanDiffLineText(rawText),
            spans: spans?.length ? spans : undefined,
            oldLine: oldLine++,
            indicator: '-',
          })
        }
        for (let lineIndex = 0; lineIndex < content.additions; lineIndex++) {
          const rawText = file.additionLines[content.additionLineIndex + lineIndex] ?? ''
          const hastNode = fileHighlights?.additionLines[content.additionLineIndex + lineIndex]
          const spans = hastNode ? flattenHastLine(hastNode, appearance, appearance === 'dark' ? '#275d3b' : '#a9edbd') : undefined
          rows.push({
            key: `${keys}:file:${fileIndex}:hunk:${hunkIndex}:add:${contentIndex}:${lineIndex}`,
            tone: 'addition',
            text: cleanDiffLineText(rawText),
            spans: spans?.length ? spans : undefined,
            newLine: newLine++,
            indicator: '+',
          })
        }
      }
    }
  }
  return rows
}

// ─── Main builder ─────────────────────────────────────────────────────────────

/** Row keys are React keys, one per row: a short stand-in for the document's own key, which can hold a whole path. */
const rowKeyPrefix = (cacheKey: string) => createHash('sha256').update(cacheKey).digest('base64url').slice(0, 8)

export function buildPierreDiffView(
  diffText: string,
  cacheKey: string,
  highlights?: Map<string, TuiFileHighlights> | null,
  appearance: 'dark' | 'light' = 'dark',
  includeTree = true,
  expandableContext = false,
): TuiPierreDiffView | null {
  const keys = rowKeyPrefix(cacheKey)
  try {
    const parsed = parsePatchFiles(diffText, { cacheKeyPrefix: cacheKey })
    const files = parsed.flatMap((patch) => patch.files)
    if (files.length === 0) return buildFallbackDiffView(diffText, keys)

    const patches = new Map<string, string>()
    const sections = diffText.split(/(?=^diff --git )/m).filter((section) => section.startsWith('diff --git '))
    if (sections.length === files.length) files.forEach((file, index) => patches.set(diffDisplayPath(file), sections[index]!))
    const orderedFiles = orderDiffFiles(files)
    const layout = <Row extends TuiPierreDiffRow | TuiPierreSplitRow>(
      fileRows: (file: FileDiffMetadata, highlights: TuiFileHighlights | undefined, fileIndex: number) => Row[],
    ) => layoutFiles(orderedFiles, keys, includeTree, expandableContext, (file, fileIndex) => fileRows(file, highlights?.get(diffDisplayPath(file)), fileIndex))
    // A patch that parses but cannot be laid out still shows as plain text.
    const orPlain =
      <T>(build: () => T, plain: (view: TuiPierreDiffView | null) => T) =>
      () => {
        try {
          return build()
        } catch {
          return plain(buildFallbackDiffView(diffText, keys))
        }
      }
    return diffViewOf(
      { files: orderedFiles, patches },
      orPlain(
        () => layout((file, fileHighlights, fileIndex) => buildFileStackRows(file, fileHighlights, appearance, keys, fileIndex, expandableContext)),
        (view) => view?.rows ?? [],
      ),
      orPlain(
        () => layout((file, fileHighlights, fileIndex) => buildFileSplitRows(file, fileHighlights, appearance, keys, fileIndex, expandableContext)),
        (view) => view?.splitRows ?? [],
      ),
    )
  } catch {
    return buildFallbackDiffView(diffText, keys)
  }
}

/** The parts both layouts share: the file list, each file's header, the gap after its last hunk, and a blank row between files. */
function layoutFiles<Row extends TuiPierreDiffRow | TuiPierreSplitRow>(
  files: FileDiffMetadata[],
  keys: string,
  includeTree: boolean,
  expandableContext: boolean,
  fileRows: (file: FileDiffMetadata, fileIndex: number) => Row[],
): Row[] {
  const rows: Row[] = []
  const add = (row: TuiPierreDiffRow) => {
    rows.push(row as Row)
  }
  if (includeTree && files.length > 1) {
    add({ key: `${keys}:tree:summary`, tone: 'meta', text: `${files.length} files changed` })
    for (const [index, path] of diffTreePaths(files).entries()) {
      add({ key: `${keys}:tree:${index}`, tone: 'tree', filePath: path, text: treePathLabel(path, index, files.length) })
    }
  }
  // A blank row separates one file's hunks from the next file's header. A
  // file with no hunks (binary, empty, mode-only) is a header alone, and a
  // run of those is a list — a blank row after each doubled its length.
  let previousFileHadBody = true
  for (const [fileIndex, file] of files.entries()) {
    const filePath = diffDisplayPath(file)
    const start = rows.length
    if (fileIndex > 0 ? previousFileHadBody : rows.length > 0) add({ key: `${keys}:spacer:${fileIndex}`, tone: 'meta', text: '' })
    const header = rows.length
    add({ key: `${keys}:file:${fileIndex}`, tone: 'file', text: diffFileLabel(file) })
    for (const row of fileRows(file, fileIndex)) rows.push(row)
    const trailingGap = expandableContext ? diffContextGap(file, filePath, file.hunks.length - 1, 'after') : undefined
    if (trailingGap) add({ key: `${trailingGap.id}:marker`, tone: 'meta', text: '', contextGap: trailingGap })
    for (let index = start; index < rows.length; index++) rows[index]!.filePath = filePath
    previousFileHadBody = rows.length > header + 1
  }
  return rows
}

// ─── Fallback (raw text diff coloring) ───────────────────────────────────────

function buildFallbackDiffView(diffText: string, cacheKey: string): TuiPierreDiffView | null {
  const lines = diffText.split('\n').map((line) => line.trimEnd())
  const rows: TuiPierreDiffRow[] = []
  const splitRows: TuiPierreSplitRow[] = []
  let oldLine: number | undefined
  let newLine: number | undefined
  let index = 0

  while (index < lines.length) {
    const text = lines[index] ?? ''
    if (!text) {
      index += 1
      continue
    }

    if (text.startsWith('@@')) {
      const match = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      oldLine = match ? Number.parseInt(match[1], 10) : undefined
      newLine = match ? Number.parseInt(match[2], 10) : undefined
      rows.push({ key: `${cacheKey}:fallback:${index}`, tone: 'hunk', text })
      splitRows.push({ key: `${cacheKey}:fallback:split:${index}`, tone: 'hunk', text })
      index += 1
      continue
    }

    if (text.startsWith('-') && !text.startsWith('---')) {
      const deletions: Array<{ index: number; text: string }> = []
      while (index < lines.length) {
        const deletion = lines[index] ?? ''
        if (!deletion.startsWith('-') || deletion.startsWith('---')) break
        deletions.push({ index, text: deletion.slice(1) })
        rows.push({
          key: `${cacheKey}:fallback:${index}`,
          tone: 'deletion',
          text: deletion.slice(1),
          oldLine,
          indicator: '-',
        })
        if (oldLine != null) oldLine += 1
        index += 1
      }

      const additions: Array<{ index: number; text: string }> = []
      while (index < lines.length) {
        const addition = lines[index] ?? ''
        if (!addition.startsWith('+') || addition.startsWith('+++')) break
        additions.push({ index, text: addition.slice(1) })
        rows.push({
          key: `${cacheKey}:fallback:${index}`,
          tone: 'addition',
          text: addition.slice(1),
          newLine,
          indicator: '+',
        })
        if (newLine != null) newLine += 1
        index += 1
      }

      const deletionStart = oldLine == null ? undefined : oldLine - deletions.length
      const additionStart = newLine == null ? undefined : newLine - additions.length
      const pairCount = Math.max(deletions.length, additions.length)
      for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
        const deletion = deletions[pairIndex]
        const addition = additions[pairIndex]
        splitRows.push({
          key: `${cacheKey}:fallback:split:${deletion?.index ?? addition?.index ?? index}:${pairIndex}`,
          tone: 'split-change',
          left: deletion
            ? { kind: 'deletion', lineNum: deletionStart == null ? undefined : deletionStart + pairIndex, text: deletion.text }
            : { kind: 'empty', text: '' },
          right: addition
            ? { kind: 'addition', lineNum: additionStart == null ? undefined : additionStart + pairIndex, text: addition.text }
            : { kind: 'empty', text: '' },
        })
      }
      continue
    }

    if (text.startsWith('+') && !text.startsWith('+++')) {
      rows.push({
        key: `${cacheKey}:fallback:${index}`,
        tone: 'addition',
        text: text.slice(1),
        newLine,
        indicator: '+',
      })
      splitRows.push({
        key: `${cacheKey}:fallback:split:${index}`,
        tone: 'split-change',
        left: { kind: 'empty', text: '' },
        right: { kind: 'addition', lineNum: newLine, text: text.slice(1) },
      })
      if (newLine != null) newLine += 1
      index += 1
      continue
    }

    if (text.startsWith(' ')) {
      const content = text.slice(1)
      rows.push({
        key: `${cacheKey}:fallback:${index}`,
        tone: 'context',
        text: content,
        oldLine,
        newLine,
      })
      splitRows.push({
        key: `${cacheKey}:fallback:split:${index}`,
        tone: 'split-context',
        left: { kind: 'context', lineNum: oldLine, text: content },
        right: { kind: 'context', lineNum: newLine, text: content },
      })
      if (oldLine != null) oldLine += 1
      if (newLine != null) newLine += 1
      index += 1
      continue
    }

    rows.push({ key: `${cacheKey}:fallback:${index}`, tone: 'meta', text })
    splitRows.push({ key: `${cacheKey}:fallback:split:${index}`, tone: 'meta', text })
    index += 1
  }

  return rows.length > 0 ? { rows, splitRows } : null
}

// ─── File ordering ────────────────────────────────────────────────────────────

function orderDiffFiles(files: FileDiffMetadata[]): FileDiffMetadata[] {
  const order = new Map(sortTreePaths(files.map((file) => diffDisplayPath(file))).map((path, index) => [path, index]))
  return [...files].sort((left, right) => {
    const leftOrder = order.get(diffDisplayPath(left)) ?? Number.MAX_SAFE_INTEGER
    const rightOrder = order.get(diffDisplayPath(right)) ?? Number.MAX_SAFE_INTEGER
    return leftOrder - rightOrder || diffDisplayPath(left).localeCompare(diffDisplayPath(right))
  })
}

function diffTreePaths(files: FileDiffMetadata[]): string[] {
  return sortTreePaths(files.map((file) => diffDisplayPath(file)))
}

export function diffDisplayPath(file: FileDiffMetadata): string {
  // Pierre metadata already removes Git's a/ and b/ prefixes; these can also be real directories.
  return file.name || file.prevName || 'unknown'
}

function diffFileLabel(file: FileDiffMetadata): string {
  const name = diffDisplayPath(file)
  const prevName = file.prevName || null
  const change = file.type.replaceAll('-', ' ')
  if (prevName && prevName !== name) return `${change} ${prevName} -> ${name}`
  return `${change} ${name}`
}

function treePathLabel(path: string, index: number, total: number): string {
  return `${index === total - 1 ? '└─' : '├─'} ${path}`
}

function cleanDiffLineText(text: string): string {
  return text.replace(/\r?\n$/, '')
}

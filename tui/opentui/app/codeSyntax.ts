import { getTreeSitterClient, rgbToHex, treeSitterToTextChunks, type SimpleHighlight, type SyntaxStyle } from '@opentui/core'
import { normalizeCodeFiletype } from '../../../lib/codeLanguages'
import { highlightCodePartsAsync, type PackedCaptures } from '../markdownBlocksWorkerClient'
import type { InlineTextSegment } from './inlineText'

// Colour for the code a card shows: a file that was read, the lines a search matched, the sides of a diff.
// One request to the display worker colours everything in a card. A row asks for its line, draws the regex
// tokenizer's answer meanwhile, and is drawn again from here once the parse lands.

/** Lines coloured as one document. A string or comment left open in one part does not reach the next. */
export type CodePart = { lines: readonly string[]; language: string }

/** Past this a card is a dump rather than something being read. */
const MAX_CHARS = 2_000_000

const listeners = new Set<() => void>()
const landed = new WeakMap<object, number>()

export function subscribeCodeSyntax(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
/** Goes up when code that belongs to `owner` has been coloured, so other cards need not be drawn again. */
export const codeSyntaxVersion = (owner: object) => landed.get(owner) ?? 0

export class CodeSyntax {
  private parts: readonly CodePart[] | null
  private readonly starts: Uint32Array
  private captures: PackedCaptures | null = null
  /** Lines of languages only tree-sitter knows. Its captures nest, so they are kept by line. */
  private nested: Map<number, SimpleHighlight[]> | null = null
  private state: 'new' | 'pending' | 'ready' = 'new'
  /** The lines drawn so far, for the colours they were drawn in. */
  private drawn = new Map<number, InlineTextSegment[] | null>()
  private drawnFor: { style: SyntaxStyle; fallbackFg: string } | null = null

  constructor(
    private readonly owner: object,
    parts: readonly CodePart[],
  ) {
    const lines = parts.reduce((sum, part) => sum + part.lines.length, 0)
    const starts = new Uint32Array(lines + 1)
    let line = 0
    for (const part of parts)
      for (const text of part.lines) {
        starts[line + 1] = starts[line]! + text.length + 1
        line += 1
      }
    this.starts = starts
    this.parts = parts
    if (starts[lines]! > MAX_CHARS) {
      this.parts = null
      this.state = 'ready'
    }
  }

  /**
   * Line `index` of all the parts together, coloured, or null while the parse is outstanding (the first call
   * starts it) and when there is no grammar. `text` is that line, which is not kept here.
   */
  line(index: number, text: string, style: SyntaxStyle, fallbackFg: string): InlineTextSegment[] | null {
    if (this.state !== 'ready') {
      this.start()
      return null
    }
    if (this.drawnFor?.style !== style || this.drawnFor.fallbackFg !== fallbackFg) {
      this.drawnFor = { style, fallbackFg }
      this.drawn.clear()
    }
    let segments = this.drawn.get(index)
    if (segments === undefined) this.drawn.set(index, (segments = this.draw(index, text, style, fallbackFg)))
    return segments
  }

  private draw(index: number, text: string, style: SyntaxStyle, fallbackFg: string): InlineTextSegment[] | null {
    const highlights = this.nested?.get(index) ?? this.capturesOf(index)
    if (!highlights) return null
    const segments: InlineTextSegment[] = []
    for (const chunk of treeSitterToTextChunks(text, highlights, style, { enabled: false })) {
      if (!chunk.text) continue
      const fg = chunk.fg ? rgbToHex(chunk.fg) : fallbackFg
      const last = segments[segments.length - 1]
      if (last && last.fg === fg && last.attributes === chunk.attributes) last.text += chunk.text
      else segments.push({ text: chunk.text, fg, attributes: chunk.attributes })
    }
    // Reassembly must equal the input, or a row would show text that is not there.
    return segments.map((segment) => segment.text).join('') === text ? segments : null
  }

  private capturesOf(index: number): SimpleHighlight[] | null {
    if (!this.captures || index + 1 >= this.starts.length) return null
    const { offsets, scopes } = this.captures
    const from = this.starts[index]!,
      to = this.starts[index + 1]! - 1
    let low = 0,
      high = offsets.length / 3
    while (low < high) {
      const mid = (low + high) >>> 1
      if (offsets[mid * 3 + 1]! <= from) low = mid + 1
      else high = mid
    }
    const out: SimpleHighlight[] = []
    for (let at = low * 3; at < offsets.length && offsets[at]! < to; at += 3) {
      out.push([Math.max(offsets[at]!, from) - from, Math.min(offsets[at + 1]!, to) - from, scopes[offsets[at + 2]!]!])
    }
    return out
  }

  private start() {
    if (this.state !== 'new') return
    this.state = 'pending'
    void this.parse(this.parts!)
      .catch(() => {
        /* The regex tokenizer's colours stay. */
      })
      .finally(() => {
        this.parts = null
        this.state = 'ready'
        landed.set(this.owner, codeSyntaxVersion(this.owner) + 1)
        for (const listener of listeners) listener()
      })
  }

  private async parse(parts: readonly CodePart[]) {
    const { captures, unsupported } = await highlightCodePartsAsync(parts.map((part) => ({ text: part.lines.join('\n'), language: part.language })))
    const nested = new Map<number, SimpleHighlight[]>()
    let first = 0
    for (const [at, part] of parts.entries()) {
      if (unsupported.includes(at)) await this.parseNested(part, first, nested)
      first += part.lines.length
    }
    this.captures = captures
    this.nested = nested
  }

  private async parseNested(part: CodePart, first: number, into: Map<number, SimpleHighlight[]>) {
    const filetype = normalizeCodeFiletype(part.language)
    const { highlights } = filetype ? await getTreeSitterClient().highlightOnce(part.lines.join('\n'), filetype) : {}
    const base = this.starts[first]!
    let line = first
    if (highlights) for (let at = first; at < first + part.lines.length; at += 1) into.set(at, [])
    for (const [start, end, scope, meta] of highlights ?? []) {
      // Captures arrive by where they start, but a block that spans lines reaches past later ones.
      while (line > first && this.starts[line]! - base > start) line -= 1
      while (line + 1 < first + part.lines.length && this.starts[line + 1]! - base <= start) line += 1
      for (let at = line; at < first + part.lines.length && this.starts[at]! - base < end; at += 1) {
        const from = this.starts[at]! - base,
          to = this.starts[at + 1]! - base - 1
        if (Math.min(end, to) > Math.max(start, from)) into.get(at)!.push([Math.max(start, from) - from, Math.min(end, to) - from, scope, meta])
      }
    }
  }
}

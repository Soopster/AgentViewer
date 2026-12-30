// The marks inside a piece of Markdown, as text and the runs that style it. No Nitro imports: the smoke runs it under Bun.

/** What a run is. The native view in Modules/AppPlatform/ios/HybridRichTextView.swift reads the same numbers. */
export const RUN = { bold: 1, italic: 2, code: 3, strike: 4, link: 5, item: 6, quote: 7, gap: 8 } as const

export type Marked = {
  text: string
  /** Fours: start, end, a `RUN`, and its value: the link's place in `links`, or how deep an item or quote is. */
  runs: number[]
  links: string[]
}

/** Only addresses a browser opens. Text here is written by agents, which may have copied it from anywhere. */
const SAFE = /^https?:\/\/[^\s]+$/i
const ESCAPED = /[!-/:-@[-`{-~]/

type Out = { text: string; runs: number[]; links: string[] }

function addLink(out: Out, from: number, url: string): void {
  let at = out.links.indexOf(url)
  if (at < 0) at = out.links.push(url) - 1
  out.runs.push(from, out.text.length, RUN.link, at)
}

/** Whether a mark opened here is closed on the same line with something inside. */
function closing(line: string, mark: string, from: number): number {
  for (let at = line.indexOf(mark, from); at > 0; at = line.indexOf(mark, at + 1)) {
    if (at === from || /\s/.test(line[at - 1]!)) continue
    // `*` inside a `**` pair, and `_` inside a word, close nothing. A single mark after a letter opens nothing either: `2*3*4`.
    if (mark.length === 1 && (line[at + 1] === mark || line[at - 1] === mark)) {
      if (line[at + 1] === mark) at++
      continue
    }
    if (mark[0] === '_' && /\w/.test(line[at + mark.length] ?? '')) continue
    return at
  }
  return -1
}

function inline(line: string, out: Out): void {
  /** Marks nothing further on closes. Looked for once, or a long line of them takes the square of its length. */
  const open = new Set<string>()
  for (let at = 0; at < line.length;) {
    const char = line[at]!
    if (char === '\\' && ESCAPED.test(line[at + 1] ?? '')) {
      out.text += line[at + 1]
      at += 2
      continue
    }
    if (char === '`') {
      const ticks = /^`+/.exec(line.slice(at))![0]
      let end = open.has(ticks) ? -1 : line.indexOf(ticks, at + ticks.length)
      while (end > 0 && line[end + ticks.length] === '`') {
        while (line[end] === '`') end++
        end = line.indexOf(ticks, end)
      }
      if (end > 0) {
        const code = line.slice(at + ticks.length, end)
        const from = out.text.length
        out.text += /^ .*\S.* $/.test(code) ? code.slice(1, -1) : code
        out.runs.push(from, out.text.length, RUN.code, 0)
        at = end + ticks.length
      } else {
        open.add(ticks)
        out.text += ticks
        at += ticks.length
      }
      continue
    }
    if (char === '*' || char === '_' || char === '~') {
      const mark = line[at + 1] === char ? char + char : char
      const opens = mark !== '~' && /\S/.test(line[at + mark.length] ?? '') && !(mark.length === 1 && /\w/.test(line[at - 1] ?? ''))
      const end = opens && !open.has(mark) ? closing(line, mark, at + mark.length) : -1
      if (opens && end < 0) open.add(mark)
      if (end > 0) {
        const from = out.text.length
        inline(line.slice(at + mark.length, end), out)
        out.runs.push(from, out.text.length, char === '~' ? RUN.strike : mark.length === 2 ? RUN.bold : RUN.italic, 0)
        at = end + mark.length
      } else {
        out.text += mark
        at += mark.length
      }
      continue
    }
    if (char === '[') {
      const link = /^\[((?:[^\[\]\\]|\\.)+)\]\(<?([^()\s<>]*(?:\([^()\s]*\)[^()\s<>]*)*)>?(?:\s+"[^"]*")?\)/.exec(line.slice(at))
      if (link) {
        const from = out.text.length
        inline(link[1]!, out)
        // A path in the repository is not an address a phone can open.
        if (SAFE.test(link[2]!)) addLink(out, from, link[2]!)
        at += link[0].length
        continue
      }
    }
    if ((char === 'h' || char === '<') && !/\w/.test(line[at - 1] ?? '')) {
      const url = /^<?(https?:\/\/[^\s<>]+)>?/i.exec(line.slice(at))
      if (url) {
        // The full stop after an address ends the sentence, and a bracket around it is not part of it.
        let address = char === '<' ? url[1]! : url[1]!.replace(/[.,;:!?'"*_`]+$/, '')
        let spare = address.split(')').length - address.split('(').length
        while (spare-- > 0 && address.endsWith(')')) address = address.slice(0, -1)
        const from = out.text.length
        out.text += address
        addLink(out, from, address)
        at += char === '<' ? url[0].length : address.length
        continue
      }
    }
    out.text += char
    at++
  }
}

/** Paragraphs, lists and quotes with their marks. Code blocks and tables have rows of their own: see `rows.ts`. */
export function marked(source: string): Marked {
  const out: Out = { text: '', runs: [], links: [] }
  let gap = false
  for (const line of source.split('\n')) {
    if (!line.trim()) {
      gap = out.text !== ''
      continue
    }
    if (out.text) out.text += '\n'
    const from = out.text.length
    const quote = /^\s{0,3}((?:>\s?)+)/.exec(line)
    const held = quote ? line.slice(quote[0].length) : line
    const item = /^(\s*)(?:[-*+]|(\d{1,4})[.)])\s+(?:\[([ xX])\]\s+)?/.exec(held)
    const spaces = item ? item[1]!.replace(/\t/g, '    ').length : 0
    if (/^\s*(?:([-*_])\s*)(?:\1\s*){2,}$/.test(held)) out.text += '⸻'
    else if (item) {
      out.text += `${item[3] ? (item[3] === ' ' ? '☐' : '☑') : item[2] ? `${item[2]}.` : spaces >= 2 ? '◦' : '•'}\t`
      inline(held.slice(item[0].length), out)
    } else inline(held.trim().replace(/^#{1,6}\s+/, ''), out)
    if (item) out.runs.push(from, out.text.length, RUN.item, Math.min(4, Math.floor(spaces / 2)))
    if (quote) out.runs.push(from, out.text.length, RUN.quote, quote[1]!.replace(/\s/g, '').length)
    if (gap) out.runs.push(from, out.text.length, RUN.gap, 0)
    gap = false
  }
  return out
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'))
const isRule = (line: string | undefined) =>
  line !== undefined && line.includes('-') && line.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line)

export type Table = { head: string[]; body: string[][] }
/** A table starting at this line, and how many lines it takes. */
export function tableAt(lines: readonly string[], at: number): { table: Table; lines: number } | null {
  if (!lines[at]!.includes('|') || !isRule(lines[at + 1])) return null
  const head = cells(lines[at]!)
  if (head.length !== cells(lines[at + 1]!).length) return null
  const body: string[][] = []
  let end = at + 2
  for (; end < lines.length && lines[end]!.includes('|') && lines[end]!.trim(); end++) {
    const row = cells(lines[end]!)
    body.push(head.map((_, column) => row[column] ?? ''))
  }
  return { table: { head, body }, lines: end - at }
}

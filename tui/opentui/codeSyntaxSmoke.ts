// The code in a card is coloured as the documents it is: a file whole, each search hit alone, each side of a
// hunk by itself. Compares with the language's own tokens and with what other cards are told.
import assert from 'node:assert/strict'
import { ResourceContext, rgbToHex } from '@opentui/core'
import { DARK_THEME as theme } from '../theme'
import type { TuiTranscriptCard, TuiTranscriptCardLine } from '../format'
import { highlightDiffCode, highlightToolOutput } from './app/codeHighlight'
import { codeSyntaxVersion, subscribeCodeSyntax } from './app/codeSyntax'
import { buildSyntaxStyle } from './app/transcriptStyle'
import { registerExtraTreeSitterParsers } from './treeSitterParsers'
import type { TuiPierreDiffRow, TuiPierreDiffView } from './pierreDiffView'

registerExtraTreeSitterParsers()
const style = buildSyntaxStyle(theme, { resourceContext: new ResourceContext({ objectCapacity: 1024, renderCellsMax: 65536 }) })
const colour = (scope: string) => rgbToHex(style.getStyle(scope)!.fg!)
const card = (tool: string, output: string[]): TuiTranscriptCard => {
  const lines: TuiTranscriptCardLine[] = [{ text: tool, tone: 'tool' }, ...output.map((text) => ({ text, tone: 'result_ok' as const }))]
  return {
    key: tool,
    role: 'assistant',
    label: 'x',
    category: 'technical',
    autoFold: true,
    compactSummary: '',
    lines,
    expandedLines: lines,
    searchText: '',
    searchHaystackLower: '',
  }
}
async function settled(owner: TuiTranscriptCard, draw: () => unknown) {
  draw()
  for (let i = 0; i < 200 && !codeSyntaxVersion(owner); i++) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(codeSyntaxVersion(owner), 1, `${owner.key}: one parse, one redraw`)
}
const coloursOf = (held: TuiTranscriptCard, row: number) => highlightToolOutput(held, held.expandedLines[row + 1]!, theme, style)!
const at = (segments: ReturnType<typeof coloursOf>, word: string) => segments.find((segment) => segment.text.includes(word))?.fg

// Two equal lines, one of them inside a template string. A line drawn from a copy still finds its text.
const read = card('tool Read: a.ts', ['1→const x = 1', '1→const y = `', '1→const x = 1', '1→`'])
let told = 0
const stop = subscribeCodeSyntax(() => {
  told += 1
})
await settled(read, () => coloursOf(read, 0))
stop()
assert.equal(told, 1)
assert.equal(at(coloursOf(read, 0), 'const'), colour('keyword'))
assert.equal(at(coloursOf(read, 2), 'const'), colour('string'), 'equal lines are told apart')
assert.equal(coloursOf(read, 0)[0]!.text, '1→')
assert.equal(at(highlightToolOutput(read, { text: '1→const x = 1', tone: 'muted' }, theme, style)!, 'const'), colour('keyword'))
for (let row = 0; row < 4; row++)
  assert.equal(
    coloursOf(read, row)
      .map((segment) => segment.text)
      .join(''),
    read.expandedLines[row + 1]!.text,
  )

// A comment left open in one hit does not colour the next, and every hit has its own language.
const search = card('tool Grep: x', ['a.ts:1:/* open', 'b.ts:2:const b = 1', 'c.yaml:3:key: "value"', 'no hit here'])
assert.equal(codeSyntaxVersion(search), 0, "a card is not told of another card's parse")
await settled(search, () => coloursOf(search, 0))
assert.equal(at(coloursOf(search, 0), 'open'), colour('comment'))
assert.equal(at(coloursOf(search, 1), 'const'), colour('keyword'))
assert.equal(at(coloursOf(search, 2), 'value'), colour('string'))
assert.equal(coloursOf(search, 2)[0]!.text, 'c.yaml')
assert.equal(coloursOf(search, 3), null)

// Highlights has no Starlark: tree-sitter answers, block strings included.
const build = card('tool Read: BUILD.bzl', ['"""one', 'two"""', 'def f():', '    return "x"'])
await settled(build, () => coloursOf(build, 0))
assert.equal(at(coloursOf(build, 1), 'two'), colour('string'), 'a block spanning lines colours each of them')
assert.equal(at(coloursOf(build, 3), 'return'), colour('keyword.return') ?? colour('keyword'))

// A diff: the removed line closes the string on the old side only, and the next hunk starts clean.
const rows = (
  [
    ['hunk', '@@'],
    ['context', 'const a = `', 1, 1],
    ['deletion', '`', 2],
    ['context', 'const b = 1', 3, 2],
    ['hunk', '@@'],
    ['addition', 'const c = 2', undefined, 9],
  ] as const
).map(([tone, text, oldLine, newLine], index): TuiPierreDiffRow => ({ key: String(index), tone, text, oldLine, newLine, filePath: 'a.ts' }))
const view: TuiPierreDiffView = { rows, splitRows: [] }
const diff = { ...card('diff', []), category: 'diff' as const }
const side = (which: 'old' | 'new', line: number, text: string) => highlightDiffCode(diff, view, text, { path: 'a.ts', side: which, line }, theme, style)!
await settled(diff, () => side('old', 1, 'const a = `'))
assert.equal(at(side('old', 3, 'const b = 1'), 'const'), colour('keyword'), 'before: the string was closed')
assert.equal(at(side('new', 2, 'const b = 1'), 'const'), colour('string'), 'after: it runs on')
assert.equal(at(side('new', 9, 'const c = 2'), 'const'), colour('keyword'), 'hunks do not leak into each other')
assert.equal(highlightDiffCode(diff, view, 'x', { path: 'photo.png', side: 'new', line: 1 }, theme, style), null)

// Drawing a row costs that row, however long the file: 40 rows of 20,000 lines, ten times over.
const long = card(
  'tool Read: long.ts',
  Array.from({ length: 20_000 }, (_, row) => `${row + 1}→export const value${row} = "text ${row}" // note`),
)
await settled(long, () => coloursOf(long, 0))
const start = performance.now()
for (let pass = 0; pass < 10; pass++) for (let row = 0; row < 40; row++) coloursOf(long, row * 400)
assert(performance.now() - start < 250, `400 rows of a long file took ${(performance.now() - start).toFixed(0)} ms`)
console.log('Code syntax smoke passed: files, search hits and diffs are coloured as their own documents, once per card')
process.exit(0)

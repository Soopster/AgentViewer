import type { TuiThemePalette } from '../../theme'
import type { TuiTranscriptCard } from '../../format'
import type { InlineTextSegment } from './inlineText'
import { agentsToolSummaryLine } from './transcriptRows'
import { summarizeShellCommand } from '../../../lib/shellSummary'
import type { TuiTranscriptCardLine } from '../../format/types'
import type { TuiPierreDiffView } from '../pierreDiffView'
import { codeLanguageFromPath } from '../../../lib/codeLanguages'
import type { SyntaxStyle } from '@opentui/core'
import { CodeSyntax, type CodePart } from './codeSyntax'

// Syntax colour for code in a card: a file a tool read, lines a search matched, a diff. codeSyntax.ts parses it
// away from the render thread. The tokenizer here draws a line at once until that lands, for the languages it
// knows: line by line and stateless, so a multi-line comment or string only colours its own lines.

type Lang = 'ts' | 'py' | 'sh' | 'json' | 'css' | 'md' | 'go' | 'rs' | 'c'

const EXTENSIONS: Record<string, Lang> = {
  ts: 'ts',
  tsx: 'ts',
  js: 'ts',
  jsx: 'ts',
  mjs: 'ts',
  cjs: 'ts',
  mts: 'ts',
  py: 'py',
  sh: 'sh',
  bash: 'sh',
  zsh: 'sh',
  json: 'json',
  jsonc: 'json',
  css: 'css',
  scss: 'css',
  md: 'md',
  go: 'go',
  rs: 'rs',
  c: 'c',
  h: 'c',
  cc: 'c',
  cpp: 'c',
  java: 'c',
  swift: 'c',
  kt: 'c',
}

export function languageForPath(path: string): Lang | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(path.replace(/[:#]\d+.*$/, ''))?.[1]?.toLowerCase()
  return ext ? (EXTENSIONS[ext] ?? null) : null
}

const KEYWORDS: Record<Lang, ReadonlySet<string>> = {
  ts: new Set(
    'import export from default const let var function return if else for while do switch case break continue new class extends implements interface type enum async await try catch finally throw typeof instanceof in of as void null undefined true false this super static public private protected readonly yield delete'.split(
      ' ',
    ),
  ),
  py: new Set(
    'import from def class return if elif else for while in not and or is None True False try except finally raise with as lambda yield pass break continue async await global nonlocal'.split(
      ' ',
    ),
  ),
  sh: new Set('if then else elif fi for while do done case esac function in export local return echo cd'.split(' ')),
  json: new Set(['true', 'false', 'null']),
  css: new Set<string>(),
  md: new Set<string>(),
  go: new Set(
    'package import func return if else for range switch case break continue type struct interface map chan go defer var const nil true false select'.split(
      ' ',
    ),
  ),
  rs: new Set(
    'use mod pub fn let mut const struct enum impl trait for while loop if else match return self Self true false as in move async await where'.split(' '),
  ),
  c: new Set(
    'if else for while do switch case break continue return static const struct class enum public private protected new this null true false void int char long float double bool include define typedef'.split(
      ' ',
    ),
  ),
}

// One alternation, longest-first by position: comment, string, number, JSX/HTML tag, word, anything else.
const TOKEN =
  /(\/\/.*$|#.*$|\/\*.*?\*\/)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d[\d_.]*\b)|(<\/?[A-Za-z][\w.]*)|([A-Za-z_$][\w$]*)|(\s+)|([\s\S])/g

export function highlightCodeLine(text: string, lang: Lang, theme: TuiThemePalette): InlineTextSegment[] {
  if (lang === 'md') return [{ text, fg: /^\s*#/.test(text) ? theme.violet : theme.text }]
  const segments: InlineTextSegment[] = []
  const keywords = KEYWORDS[lang]
  const hashComments = lang === 'py' || lang === 'sh'
  const push = (value: string, fg: string) => {
    const last = segments[segments.length - 1]
    if (last && last.fg === fg) last.text += value
    else segments.push({ text: value, fg })
  }
  for (const match of text.matchAll(TOKEN)) {
    const [token, comment, string, number, tag, word, space] = match
    if (comment !== undefined) {
      // `#` starts a comment only in languages that have them; in the rest it is code (`#include`, `#id`).
      if (comment.startsWith('#') && !hashComments) push(token, lang === 'c' ? theme.pink : theme.text)
      else push(token, theme.dim)
    } else if (string !== undefined)
      push(
        token,
        lang === 'json' &&
          text
            .slice((match.index ?? 0) + token.length)
            .trimStart()
            .startsWith(':')
          ? theme.cyan
          : theme.green,
      )
    else if (number !== undefined) push(token, theme.amber)
    else if (tag !== undefined) push(token, theme.pink)
    else if (word !== undefined) {
      const next = text[(match.index ?? 0) + token.length]
      if (keywords.has(word)) push(token, theme.pink)
      else if (/^[A-Z][A-Za-z0-9]*$/.test(word) && lang !== 'sh') push(token, theme.cyan)
      else if (next === '(') push(token, theme.green)
      else push(token, theme.text)
    } else if (space !== undefined) push(token, theme.text)
    else push(token, /[{}()[\]]/.test(token) ? theme.muted : /[=+\-*/%<>!&|?:]/.test(token) ? theme.pink : theme.text)
  }
  return segments
}

const plain = (text: string, theme: TuiThemePalette): InlineTextSegment[] => [{ text, fg: theme.text }]
const provisional = (text: string, lang: Lang | null, theme: TuiThemePalette) => (lang ? highlightCodeLine(text, lang, theme) : plain(text, theme))

/** What a tool's output lines are: a file's text, or `path:line:text` search hits. */
export type ToolOutputContext = { kind: 'code'; lang: Lang | null; language: string } | { kind: 'search' }

const contextCache = new WeakMap<TuiTranscriptCard, ToolOutputContext | null>()
export function toolOutputContext(card: TuiTranscriptCard): ToolOutputContext | null {
  if (contextCache.has(card)) return contextCache.get(card)!
  const context = readToolOutputContext(card)
  contextCache.set(card, context)
  return context
}
function readToolOutputContext(card: TuiTranscriptCard): ToolOutputContext | null {
  const summary = agentsToolSummaryLine(card)
    .text.replace(/^tool\s+/i, '')
    .trim()
  const colon = summary.indexOf(':')
  const name = (colon >= 0 ? summary.slice(0, colon) : (summary.split(/\s+/, 1)[0] ?? '')).trim().toLowerCase()
  const detail = colon >= 0 ? summary.slice(colon + 1).trim() : ''
  if (name === 'grep') return { kind: 'search' }
  if (name === 'read' || name === 'view') {
    return codeContext(detail.split(/\s+/)[0])
  }
  if (name === 'bash') {
    const human = summarizeShellCommand(detail)
    if (human?.verb === 'Searched') return { kind: 'search' }
    return human?.verb === 'Read' ? codeContext(human.path) : null
  }
  return null
}
function codeContext(path = ''): ToolOutputContext | null {
  const language = codeLanguageFromPath(path.replace(/[:#]\d+.*$/, ''))
  return language ? { kind: 'code', lang: languageForPath(path), language } : null
}

const SEARCH_HIT = /^(\s*)([^\s:][^:]*?\.[A-Za-z0-9]+)([:-])(\d+)([:-])(.*)$/
const LINE_NUMBER_PREFIX = /^(\s*\d+[→\t:|]\s?)(.*)$/
const hitPlace = (hit: RegExpExecArray, theme: TuiThemePalette): InlineTextSegment[] => [
  { text: hit[1]! + hit[2]!, fg: theme.cyan },
  { text: `${hit[3]}${hit[4]}${hit[5]}`, fg: theme.dim },
]

/** Segments for one output line, or null to leave it as plain text. */
export function highlightToolOutputLine(text: string, context: ToolOutputContext, theme: TuiThemePalette): InlineTextSegment[] | null {
  if (!text.trim()) return null
  if (context.kind === 'search') {
    const hit = SEARCH_HIT.exec(text)
    if (!hit || !codeLanguageFromPath(hit[2])) return null
    return [...hitPlace(hit, theme), ...provisional(hit[6]!, languageForPath(hit[2]!), theme)]
  }
  const numbered = LINE_NUMBER_PREFIX.exec(text)
  if (numbered) return [{ text: numbered[1]!, fg: theme.dim }, ...provisional(numbered[2]!, context.lang, theme)]
  return provisional(text, context.lang, theme)
}

/** A card's lines once split into code and what stands before it, so that drawing one row does not read the rest. */
type PreparedOutput = {
  syntax: CodeSyntax
  code: string[]
  rowOf: Map<TuiTranscriptCardLine, number>
  /** For a line drawn from a copy. The first of several equal lines answers for them. */
  rowOfText: Map<string, number>
}
const preparedOutputs = new WeakMap<TuiTranscriptCard, PreparedOutput>()

function prepareOutput(card: TuiTranscriptCard, context: ToolOutputContext): PreparedOutput {
  const held = preparedOutputs.get(card)
  if (held) return held
  const code: string[] = []
  const parts: CodePart[] = []
  const rowOf = new Map<TuiTranscriptCardLine, number>()
  const rowOfText = new Map<string, number>()
  for (const line of card.expandedLines) {
    if (line.tone === 'tool' || line.tone === 'result_error') continue
    let text = line.text
    if (context.kind === 'search') {
      // Neighbouring hits are not neighbouring code, so each is a document of its own.
      const hit = SEARCH_HIT.exec(text)
      const language = hit && codeLanguageFromPath(hit[2])
      if (!hit || !language) continue
      text = hit[6]!
      parts.push({ lines: [text], language })
    } else text = LINE_NUMBER_PREFIX.exec(text)?.[2] ?? text
    rowOf.set(line, code.length)
    if (!rowOfText.has(line.text)) rowOfText.set(line.text, code.length)
    code.push(text)
  }
  if (context.kind === 'code') parts.push({ lines: code, language: context.language })
  const prepared = { syntax: new CodeSyntax(card, parts), code, rowOf, rowOfText }
  preparedOutputs.set(card, prepared)
  return prepared
}

/** A tool's output line in the code's own colours, or null for one that is not code. */
export function highlightToolOutput(
  card: TuiTranscriptCard,
  line: TuiTranscriptCardLine,
  theme: TuiThemePalette,
  syntaxStyle: SyntaxStyle | null,
): InlineTextSegment[] | null {
  const context = toolOutputContext(card)
  if (!context || !line.text.trim()) return null
  if (syntaxStyle) {
    const { syntax, code, rowOf, rowOfText } = prepareOutput(card, context)
    const row = rowOf.get(line) ?? rowOfText.get(line.text)
    const segments = row === undefined ? null : syntax.line(row, code[row]!, syntaxStyle, theme.text)
    if (segments) {
      if (context.kind === 'search') return [...hitPlace(SEARCH_HIT.exec(line.text)!, theme), ...segments]
      const before = line.text.slice(0, line.text.length - code[row!]!.length)
      return before ? [{ text: before, fg: theme.dim }, ...segments] : segments
    }
  }
  return highlightToolOutputLine(line.text, context, theme)
}

type PreparedDiff = { view: TuiPierreDiffView; syntax: CodeSyntax; rowOf: Map<string, number> }
const preparedDiffs = new WeakMap<TuiTranscriptCard, PreparedDiff>()
const diffRowKey = (path: string, side: 'old' | 'new', line: number) => `${side}${line}\0${path}`

/** Each hunk is two documents, the text before and after it, so a line is coloured by what surrounds it. */
function prepareDiff(card: TuiTranscriptCard, view: TuiPierreDiffView, firstPath: string): PreparedDiff {
  const held = preparedDiffs.get(card)
  if (held?.view === view) return held
  const parts: CodePart[] = []
  const rowOf = new Map<string, number>()
  let row = 0
  let hunk: { path: string; old: Array<[number, string]>; new: Array<[number, string]> } | null = null
  const finish = () => {
    if (!hunk) return
    const language = codeLanguageFromPath(hunk.path)
    if (language)
      for (const side of ['old', 'new'] as const) {
        if (!hunk[side].length) continue
        for (const [line] of hunk[side]) rowOf.set(diffRowKey(hunk.path, side, line), row++)
        parts.push({ lines: hunk[side].map(([, text]) => text), language })
      }
    hunk = null
  }
  for (const { tone, text, oldLine, newLine, filePath } of view.rows) {
    if (tone !== 'context' && tone !== 'addition' && tone !== 'deletion') {
      finish()
      continue
    }
    const path = filePath || firstPath
    if (hunk && hunk.path !== path) finish()
    hunk ??= { path, old: [], new: [] }
    if (tone !== 'addition' && oldLine != null) hunk.old.push([oldLine, text])
    if (tone !== 'deletion' && newLine != null) hunk.new.push([newLine, text])
  }
  finish()
  const prepared = { view, syntax: new CodeSyntax(card, parts), rowOf }
  preparedDiffs.set(card, prepared)
  return prepared
}

/** Where a diff's line of code stands: its file, and its number on the side it is shown from. */
export type DiffCodePlace = { path: string | undefined; side: 'old' | 'new'; line: number | undefined }

/** A diff's line of code in its language's colours, or null when that is not known. */
export function highlightDiffCode(
  card: TuiTranscriptCard,
  view: TuiPierreDiffView,
  text: string,
  place: DiffCodePlace,
  theme: TuiThemePalette,
  syntaxStyle: SyntaxStyle | null,
): InlineTextSegment[] | null {
  const { path, side, line } = place
  if (!path || !text || !codeLanguageFromPath(path)) return null
  if (syntaxStyle && line != null) {
    const { syntax, rowOf } = prepareDiff(card, view, path)
    const row = rowOf.get(diffRowKey(path, side, line))
    const segments = row === undefined ? null : syntax.line(row, text, syntaxStyle, theme.text)
    if (segments) return segments
  }
  const lang = languageForPath(path)
  return lang && highlightCodeLine(text, lang, theme)
}

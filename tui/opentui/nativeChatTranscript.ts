import { visibleCardsForTranscriptView, agentToolCardsFor } from './app/transcriptRows'
import { transcriptMeasure } from './engineeringLayout'
import { tuiGlyph } from './icons'
import type { ViewSpec } from '../viewSpec'
import { latestReasoningSummary, reasoningLabel } from '../../lib/reasoningDisplay'
import { stripVTControlCharacters } from 'node:util'
import {
  treeSitterToTextChunks,
  bold,
  italic,
  fg,
  StyledText,
  BoxRenderable,
  MarkdownRenderable,
  TextRenderable,
  type CliRenderer,
  type ScrollbackSurface,
} from '@opentui/core'
import { normalizeCodeFiletype, CODE_LANGUAGES } from '../../lib/codeLanguages'
import { highlightCodeLine, languageForPath } from './app/codeHighlight'
import { highlightDisplayCodeAsync } from './markdownBlocksWorkerClient'
import { homedir } from 'node:os'
import type { ThreadedMessage } from '../../lib/threading'
import { formatTranscriptCards } from '../format'
import { THEMES } from './app/themes'
import { tabStripColor } from './app/derived/tabs'
import { DARK_THEME, LIGHT_THEME, getThemePalette } from '../theme'
import { buildSyntaxStyle, transcriptColor, promptBandBackground, streamCardGap, treeConnectors } from './app/transcriptStyle'
import { markdownPanelRenderer } from './markdownPanels'
import { fitText, textWidth } from './textLayout'

export const clean = (text: string) => stripVTControlCharacters(text).replace(/[\p{Cc}]/gu, (c) => (c === '\n' || c === '\t' ? c : ''))

function commit(surface: ScrollbackSurface) {
  surface.render()
  if (surface.height) surface.commitRows(0, surface.height, { trailingNewline: true })
}

function previewLanguage(tag: string) {
  const type = normalizeCodeFiletype(tag)
  const ext = type ? CODE_LANGUAGES[type]?.split(' ')[0] : undefined
  return languageForPath('code.' + tag) ?? (ext ? languageForPath('code.' + ext) : null)
}
const activeViews = new WeakMap<CliRenderer, ViewSpec>()
export function setChatView(renderer: CliRenderer, view?: ViewSpec) {
  if (view) activeViews.set(renderer, view)
  else activeViews.delete(renderer)
}
export function chatTheme(renderer: CliRenderer) {
  const mode = activeViews.get(renderer)?.viewTheme
  if (mode && THEMES.includes(mode)) return getThemePalette(mode)
  return renderer.themeMode === 'light' ? LIGHT_THEME : DARK_THEME
}
function chatSurface(renderer: CliRenderer) {
  const surface = renderer.createScrollbackSurface({ startOnNewLine: true })
  const view = activeViews.get(renderer)
  if (view && surface.root instanceof BoxRenderable) surface.root.backgroundColor = tabStripColor(chatTheme(renderer), view.transcriptFill)
  return surface
}
// Format only the visible tail. The full Markdown renderer runs once at settlement.
export function liveText(renderer: CliRenderer, line: string, rows: number, kind: 'thought' | 'reply' | 'tool') {
  const theme = chatTheme(renderer)
  const tail = clean(line.slice(-Math.max(512, renderer.width * rows * 2))).trimEnd()
  if (kind !== 'reply') return new StyledText([fg(kind === 'thought' ? theme.violet : theme.amber)(tail)])
  const parts = []
  let fence = ''
  let lang: ReturnType<typeof previewLanguage> = null
  for (const raw of tail.split('\n')) {
    const marker = raw.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (fence) {
      if (marker && marker[1]!.startsWith(fence) && !marker[2]!.trim()) {
        fence = ''
        continue
      }
      if (lang) for (const part of highlightCodeLine(raw, lang, theme)) parts.push(fg(part.fg)(part.text))
      else parts.push(fg(theme.text)(raw))
      parts.push(fg(theme.text)('\n'))
      continue
    }
    if (marker) {
      fence = marker[1]!
      lang = previewLanguage(marker[2]!.trim().split(/\s+/)[0]!.toLowerCase())
      continue
    }
    if (/^\s*\|?\s*:?-{3}[-: |]*$/.test(raw)) continue
    const heading = /^#{1,6}\s+/.test(raw)
    for (const token of raw.replace(/^#{1,6}\s+/, '').split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
      if (!token) continue
      if (token.startsWith('`') && token.endsWith('`') && token.length > 1) parts.push(fg(theme.cyan)(token.slice(1, -1)))
      else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) parts.push(bold(fg(theme.text)(token.slice(2, -2))))
      else parts.push(heading ? bold(fg(theme.text)(token)) : fg(theme.text)(token))
    }
    parts.push(fg(theme.cyan)('\n'))
  }
  if (parts.at(-1)?.text === '\n') parts.pop()
  return new StyledText(parts)
}

export function print(renderer: CliRenderer, text: string | StyledText, color = chatTheme(renderer).text) {
  if (renderer.isDestroyed) return
  const surface = chatSurface(renderer)
  try {
    surface.root.add(
      new TextRenderable(surface.renderContext, { width: '100%', content: typeof text === 'string' ? clean(text) : text, wrapMode: 'word', fg: color }),
    )
    commit(surface)
  } finally {
    surface.destroy()
  }
}

export function welcome(renderer: CliRenderer, provider: string, cwd: string) {
  const theme = chatTheme(renderer)
  const home = homedir()
  const path = clean(cwd).replace(/[\n\t]/g, ' ')
  const folder = path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
  const wide = renderer.width >= 44
  const title = bold(fg(theme.cyan)('Brumby Chat'))
  const location = fg(theme.text)(fitText(folder, renderer.width - (wide ? 10 : 0)).trimEnd())
  if (!wide) return print(renderer, new StyledText([title, fg(theme.muted)('  ·  ' + clean(provider) + '\n'), location]))
  print(
    renderer,
    new StyledText([
      fg(theme.amber)('  █▀▀▀▄   '),
      title,
      fg(theme.violet)('\n  █▄▄▄▀   '),
      fg(theme.muted)(clean(provider)),
      fg(theme.cyan)('\n  █   █   '),
      location,
      fg(theme.green)('\n  ▀▀▀▀    '),
      fg(theme.dim)('/help   /model   /recent'),
    ]),
  )
}

function measure(width: number, view?: ViewSpec) {
  if (!view || view.textWidth === 'full') return width
  return Math.min(width, transcriptMeasure(width, view.transcriptWidth ?? 'full'), Number(view.proseColumns) || width)
}
function gap(view?: ViewSpec) {
  return view ? streamCardGap(view, view.density === 'dense' ? 0 : 1) : 1
}
export function printPrompt(renderer: CliRenderer, prompt: string, view?: ViewSpec) {
  if (renderer.isDestroyed) return
  const theme = chatTheme(renderer)
  const surface = chatSurface(renderer)
  const { root, renderContext: ctx, width } = surface
  try {
    const cards = view?.flow === 'cards'
    const bubble = view?.messageLayout === 'bubbles'
    const plain = !view || view.promptBand === 'plain' || view.promptBand === 'ruled'
    const column = new BoxRenderable(ctx, {
      width: measure(width, view),
      alignSelf: view?.transcriptWidth === 'centered' ? 'center' : 'flex-start',
      flexDirection: 'column',
    })
    root.add(column)
    if (!view || view.promptBand === 'ruled')
      column.add(new TextRenderable(ctx, { content: '─'.repeat(Math.min(60, measure(width, view))), fg: theme.border2 }))
    const marker = view ? tuiGlyph(view.transcriptIconSet ?? view.iconSet, view.promptMarker) : '›'
    const text = clean(prompt)
    const band = new BoxRenderable(ctx, {
      width: bubble ? Math.min(measure(width, view), textWidth(text) + 5) : '100%',
      alignSelf: bubble ? 'flex-end' : 'flex-start',
      backgroundColor: plain ? undefined : promptBandBackground(theme, view.promptBand),
      border: cards ? true : view?.promptRule ? ['left'] : [],
      borderStyle: cards ? view.cardBorder : view?.promptRuleStyle,
      borderColor: theme.cyan,
      title: cards ? ' You ' : undefined,
      paddingY: view?.paddedPrompts ? 1 : 0,
      paddingX: bubble || cards ? 1 : 0,
      marginBottom: gap(view),
    })
    column.add(band)
    const line = fg(plain ? theme.cyan : theme.text)((cards || bubble || view?.messageLayout === 'continuous' ? '' : marker + ' ') + text)
    band.add(new TextRenderable(ctx, { width: '100%', wrapMode: 'word', content: new StyledText([view?.userBold === false ? line : bold(line)]) }))
    commit(surface)
  } finally {
    surface.destroy()
  }
}

// Scrollback is immutable. Finish colouring the code before committing the surface.
async function answer(renderer: CliRenderer, text: string, view?: ViewSpec) {
  if (renderer.isDestroyed) return
  const surface = chatSurface(renderer)
  const { root, renderContext: ctx, width } = surface
  const pending: Promise<void>[] = []
  try {
    const theme = chatTheme(renderer)
    const style = buildSyntaxStyle(theme, ctx.nativeScene)
    style.registerStyle('markup.link.label', { fg: theme.cyan, underline: true })
    style.registerStyle('markup.heading', { fg: theme.text, bold: true })
    root.prependOnceListener('destroyed', () => style.destroy())
    const cards = view?.flow === 'cards'
    const marker = cards ? undefined : view?.replyMarker
    const insetWidth = measure(width, view)
    const gutter = cards || view?.messageLayout === 'bubbles' ? 1 : view?.messageLayout === 'continuous' ? 0 : 2
    const table = markdownPanelRenderer(
      ctx,
      { theme, codeBlocks: 'plain', tableLayout: view?.tableLayout ?? 'auto' },
      theme.text,
      Math.max(1, insetWidth - gutter),
    )
    const inset = new BoxRenderable(ctx, {
      width: insetWidth,
      paddingLeft: gutter,
      paddingTop: view ? 0 : 1,
      paddingBottom: gap(view),
      alignSelf: view?.transcriptWidth === 'centered' ? 'center' : 'flex-start',
      // Supplying a border colour implicitly enables all edges unless the edge list is explicit.
      border: cards ? true : [],
      borderStyle: view?.cardBorder,
      borderColor: theme.border,
      title: cards ? ' Assistant ' : undefined,
      flexDirection: 'column',
      backgroundColor: view?.messageLayout === 'bubbles' ? theme.surface : undefined,
    })
    root.add(inset)
    if (gutter === 2 && marker && marker !== 'blank')
      inset.add(
        new TextRenderable(ctx, {
          position: 'absolute',
          left: 0,
          top: 0,
          width: 1,
          height: 1,
          content: tuiGlyph(view?.transcriptIconSet ?? view?.iconSet, marker === 'tone' ? '•' : marker),
          fg:
            view && view.markerAccent !== 'default'
              ? theme[view.markerAccent]
              : view?.markerColor === 'cyan'
                ? theme.cyan
                : view?.terminalText
                  ? theme.dim
                  : theme.text,
        }),
      )
    inset.add(
      new MarkdownRenderable(ctx, {
        width: '100%',
        content: clean(text),
        syntaxStyle: style,
        fg: theme.text,
        conceal: true,
        tableOptions: { widthMode: 'content', borderColor: theme.border2, borderStyle: view?.tableBorder ?? 'rounded' },
        renderBlock(block, context) {
          if (block.kind !== 'code') return table?.(block, context)
          const panel = new BoxRenderable(ctx, {
            width: '100%',
            flexDirection: 'column',
            paddingX: 1,
            border: view?.codeBlocks === 'card' ? true : [],
            borderStyle: view?.cardBorder,
            borderColor: theme.border,
            backgroundColor: view?.terminalCode ? undefined : theme.surface,
          })
          if (block.lang) panel.add(new TextRenderable(ctx, { content: block.lang, fg: theme.amber, height: 1 }))
          const source = block.text.replace(/\n$/, '')
          const body = new TextRenderable(ctx, { content: source, fg: theme.text, wrapMode: 'char', width: '100%' })
          panel.add(body)
          const lang = block.lang?.trim().split(/\s+/)[0]
          if (lang && !/^(?:text|txt|plaintext)$/i.test(lang) && source && source.length <= 100_000) {
            pending.push(
              highlightDisplayCodeAsync(source, lang, AbortSignal.timeout(1500))
                .then((captures) => {
                  if (!captures?.length || renderer.isDestroyed || body.isDestroyed) return
                  const chunks = treeSitterToTextChunks(source, captures, style, { enabled: false })
                  if (chunks.map((chunk) => chunk.text).join('') === source) body.content = new StyledText(chunks)
                })
                .catch(() => {
                  /* Keep literal source if the worker cannot colour this block. */
                }),
            )
          }
          return panel
        },
      }),
    )
    if (pending.length) await Promise.all(pending)
    if (!renderer.isDestroyed) commit(surface)
  } finally {
    surface.destroy()
  }
}

// A saved prompt can still have the appended context even if its plugin has
// since been disabled. Only drop complete trailing blocks on user messages.
export function promptText(text: string) {
  let prompt = text.trim()
  for (;;) {
    const tag = prompt.match(/\n<\/(brumby_project_memory|brumby_corrections)>$/)?.[1]
    if (!tag) return prompt
    const start = prompt.lastIndexOf('<' + tag + '>\n')
    if (start < 0 || (start > 0 && !prompt.slice(0, start).endsWith('\n\n'))) return prompt
    prompt = prompt.slice(0, start).trimEnd()
  }
}
export async function transcript(renderer: CliRenderer, rows: ThreadedMessage[], sent?: { id: string; text: string }, view?: ViewSpec) {
  const theme = chatTheme(renderer)
  let echo = false
  let reply: string | undefined
  const commands: string[] = []
  const details: string[] = []
  const actions: StyledText[] = []
  function flush() {
    if (view?.toolRows === 'compact-counts' && actions.length > 1 && view.groupActivity) {
      print(renderer, '● ' + actions.length + ' actions · Ctrl+O', theme.muted)
      actions.length = 0
      return
    }
    for (const line of (!view || view.toolRows === 'activity-log') && actions.length > 5 ? actions.slice(0, 2) : actions) print(renderer, line)
    if ((!view || view.toolRows === 'activity-log') && actions.length > 5) {
      print(renderer, '… ' + (actions.length - 4) + ' more actions · Ctrl+O', theme.muted)
      for (const line of actions.slice(-2)) print(renderer, line)
    }
    actions.length = 0
  }
  const cards = formatTranscriptCards(rows, view?.density ?? 'balanced')
  const sources = new Map(cards.map((card, index) => [card.key, rows[index]!]))
  const projected = view ? visibleCardsForTranscriptView(cards, view) : cards
  for (const group of projected) {
    const members = view ? agentToolCardsFor(group) : []
    if (members.length > 1) flush()
    for (const card of members.length ? members : [group]) {
      const row = sources.get(card.key)
      if (view?.showToolCalls === false && card.category === 'technical' && !card.thinkingTranscript) continue
      const lines = card.category === 'conversation' ? card.expandedLines : card.lines
      const text = card.markdownContent || lines.map((line) => line.text).join('\n') || card.compactSummary
      if (!text.trim()) continue
      if (card.thinkingTranscript && row) {
        flush()
        for (const block of row.blocks) {
          if (block.type !== 'thinking') continue
          const label = reasoningLabel(block)
          const summary = clean(block.thinking)
          const last = latestReasoningSummary(summary)
          if (view?.showThinking === false) continue
          if (view?.thinking !== 'details-only') {
            const value = fg(view?.thinking === 'amber-italic' ? theme.amber : theme.muted)(
              fitText('○ ' + label + (last && view?.thinking !== 'compact' ? ' · ' + last : ''), renderer.width).trimEnd(),
            )
            print(renderer, new StyledText([view?.thinking.endsWith('-italic') ? italic(value) : value]))
          }
          if (summary) details.push(label + '\n  ' + summary.slice(0, 4000))
        }
        continue
      }
      const tool = row && row.blocks.length === 1 && row.blocks[0]?.type === 'tool_thread' ? row.blocks[0] : undefined
      const shell = tool?.toolUse.name === 'Bash' && lines[0]?.text.startsWith('tool Bash: $ ')
      const read = tool?.toolUse.name === 'Read'
      if (tool && (shell || read)) {
        const input = tool.toolUse.input
        const value = shell ? (input.command ?? input.cmd ?? input.script) : (input.file_path ?? input.path)
        const full = clean(typeof value === 'string' ? value : (lines[0]?.text ?? tool.toolUse.name).replace(/^tool Bash: \$ /, ''))
        if (shell) commands.push(full)
        const result = tool.result
        const failed = result?.is_error || lines[1]?.tone === 'result_error' || (result?.shellExitCode ?? 0) !== 0
        const verb = failed ? 'Failed' : !result ? 'Pending' : shell ? 'Ran' : 'Explored'
        const colour = failed ? theme.red : result ? theme.green : theme.dim
        const status = shell && lines[1] ? clean(lines[1].text).split('\n')[0]! : ''
        const space = Math.min(renderer.width, 140) - verb.length - 5
        const suffix = status && textWidth(status) + 16 <= space ? '  ' + status : result ? (failed ? '  ✗' : '  ✓') : ''
        const label = fitText(full.replace(/\s+/g, ' '), space - textWidth(suffix)).trimEnd()
        const line = new StyledText([
          fg(colour)(result ? (failed ? (view?.statusFailedMarker ?? '●') : (view?.statusOkMarker ?? '●')) + ' ' : '○ '),
          bold(fg(failed ? theme.red : theme.amber)(verb)),
          fg(theme.muted)(' (' + label + ')'),
          fg(colour)(suffix),
        ])
        const excerpt = shell && typeof result?.content === 'string' ? clean(result.content.slice(0, 1500)).trimEnd().split('\n', 4).join('\n  ') : ''
        details.push((shell ? '$ ' : 'Read ') + (full.length > 4000 ? full.slice(0, 4000) + '…' : full) + (excerpt ? '\n  ' + excerpt : ''))
        if (view?.foldDefault === 'expand-all' || view?.foldDefault === 'tools-open') {
          flush()
          print(renderer, line)
          if (excerpt) print(renderer, (view ? treeConnectors(view).last : '  └ ') + excerpt, theme.muted)
        } else if (!failed && view?.toolRows === 'tree-previews') {
          actions.push(new StyledText([fg(theme.muted)(treeConnectors(view).last + verb + ' ' + label)]))
        } else if (!failed && view?.toolRows === 'dim') {
          actions.push(new StyledText([fg(theme.dim)(verb + ' ' + label)]))
        } else if (!failed && shell && (view?.toolRows === 'dollar-shell' || view?.toolRows === 'command-previews' || view?.toolRows === 'shell-bold')) {
          const prefix = view.toolRows === 'command-previews' ? '  ▸ Ran ' : '$ '
          const value = fg(view.toolRows === 'command-previews' ? theme.muted : theme.cyan)(
            fitText(prefix + full.replace(/\s+/g, ' '), renderer.width).trimEnd(),
          )
          actions.push(new StyledText([view.toolRows === 'shell-bold' ? bold(value) : value]))
        } else if (failed || !result) {
          flush()
          print(renderer, line)
        } else actions.push(line)
        continue
      }
      flush()
      if (card.role === 'user' && card.markdownContent) {
        const prompt = promptText(text)
        if (!prompt) continue
        if (sent && !echo && (row?.requestId === sent.id || (!row?.requestId && prompt === sent.text))) {
          echo = true
          continue
        }
        commands.length = 0
        details.length = 0
        printPrompt(renderer, prompt, view)
      } else if (card.role === 'assistant' && card.markdownContent) {
        reply = text
        try {
          await answer(renderer, text, view)
        } catch {
          print(renderer, text)
        }
      } else if (lines.length && !card.markdownContent) {
        print(renderer, new StyledText(lines.map((line, index) => fg(transcriptColor(line, theme))((index ? '\n' : '') + clean(line.text)))))
      } else print(renderer, text)
    }
    if (members.length > 1) flush()
  }
  flush()
  return { reply, commands, details }
}

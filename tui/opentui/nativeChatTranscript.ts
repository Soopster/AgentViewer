import { stripVTControlCharacters } from 'node:util'
import { bold, fg, StyledText, BoxRenderable, MarkdownRenderable, TextRenderable, type CliRenderer, type ScrollbackSurface } from '@opentui/core'
import { getAssistantDisplayName } from '../../lib/provider'
import type { ThreadedMessage } from '../../lib/threading'
import { formatTranscriptCard } from '../format'
import { DARK_THEME, LIGHT_THEME } from '../theme'
import { buildSyntaxStyle, transcriptColor } from './app/transcriptStyle'
import { markdownPanelRenderer } from './markdownPanels'
import { fitText, textWidth } from './textLayout'

export const clean = (text: string) => stripVTControlCharacters(text).replace(/[\p{Cc}]/gu, (c) => (c === '\n' || c === '\t' ? c : ''))

function commit(renderer: CliRenderer, draw: (surface: ScrollbackSurface) => void) {
  if (renderer.isDestroyed) return
  const surface = renderer.createScrollbackSurface({ startOnNewLine: true })
  try {
    draw(surface)
    surface.render()
    if (surface.height) surface.commitRows(0, surface.height, { trailingNewline: true })
  } finally {
    surface.destroy()
  }
}
export const chatTheme = (renderer: CliRenderer) => (renderer.themeMode === 'light' ? LIGHT_THEME : DARK_THEME)
// Format only the visible tail. The full Markdown renderer runs once at settlement.
export function liveText(renderer: CliRenderer, line: string, rows: number, kind: 'thought' | 'reply' | 'tool') {
  const theme = chatTheme(renderer)
  const tail = clean(line.slice(-Math.max(512, renderer.width * rows * 2))).trimEnd()
  if (kind !== 'reply') return new StyledText([fg(kind === 'thought' ? theme.violet : theme.amber)(tail)])
  const parts = []
  let fence = false
  for (const raw of tail.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(raw)) {
      fence = !fence
      continue
    }
    if (!fence && /^\s*\|?\s*:?-{3}[-: |]*$/.test(raw)) continue
    if (fence) {
      parts.push(fg(theme.cyan)(raw), fg(theme.cyan)('\n'))
      continue
    }
    const heading = /^#{1,6}\s+/.test(raw)
    for (const token of raw.replace(/^#{1,6}\s+/, '').split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
      if (!token) continue
      if (token.startsWith('`') && token.endsWith('`') && token.length > 1) parts.push(fg(theme.amber)(token.slice(1, -1)))
      else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) parts.push(bold(fg(theme.pink)(token.slice(2, -2))))
      else parts.push(heading ? bold(fg(theme.green)(token)) : fg(theme.cyan)(token))
    }
    parts.push(fg(theme.cyan)('\n'))
  }
  if (parts.at(-1)?.text === '\n') parts.pop()
  return new StyledText(parts)
}

export function print(renderer: CliRenderer, text: string | StyledText, color = chatTheme(renderer).text) {
  commit(renderer, ({ root, renderContext }) =>
    root.add(new TextRenderable(renderContext, { width: '100%', content: typeof text === 'string' ? clean(text) : text, wrapMode: 'word', fg: color })),
  )
}

export function printPrompt(renderer: CliRenderer, prompt: string) {
  const theme = chatTheme(renderer)
  print(renderer, new StyledText([bold(fg(theme.green)('You › ')), fg(theme.text)(clean(prompt))]))
}

// Native tables adapt to records below their minimum width. Code stays literal,
// including indentation. A synchronous commit cannot wait for a grammar worker.
function answer(renderer: CliRenderer, label: string, text: string) {
  commit(renderer, ({ root, renderContext: ctx, width }) => {
    const theme = chatTheme(renderer)
    const style = buildSyntaxStyle(theme, ctx.nativeScene)
    root.prependOnceListener('destroyed', () => style.destroy())
    const table = markdownPanelRenderer(ctx, { theme, codeBlocks: 'plain', tableLayout: 'auto' }, theme.text, width)
    root.add(new TextRenderable(ctx, { content: new StyledText([bold(fg(theme.cyan)(clean(label)))]), height: 1 }))
    root.add(
      new MarkdownRenderable(ctx, {
        width: '100%',
        content: clean(text),
        syntaxStyle: style,
        fg: theme.text,
        conceal: true,
        tableOptions: { widthMode: 'content', borderColor: theme.border2, borderStyle: 'rounded' },
        renderBlock(block, context) {
          if (block.kind !== 'code') return table?.(block, context)
          const panel = new BoxRenderable(ctx, { width: '100%', flexDirection: 'column', paddingX: 1, backgroundColor: theme.surface2 })
          if (block.lang) panel.add(new TextRenderable(ctx, { content: block.lang, fg: theme.amber, height: 1 }))
          panel.add(new TextRenderable(ctx, { content: block.text.replace(/\n$/, ''), fg: theme.cyan, wrapMode: 'char', width: '100%' }))
          return panel
        },
      }),
    )
  })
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
export function transcript(renderer: CliRenderer, rows: ThreadedMessage[], sent?: { id: string; text: string }) {
  const theme = chatTheme(renderer)
  let echo = false
  let reply: string | undefined
  const commands: string[] = []
  for (const row of rows) {
    const card = formatTranscriptCard(row)
    const lines = card.category === 'conversation' ? card.expandedLines : card.lines
    const text = card.markdownContent || lines.map((line) => line.text).join('\n') || card.compactSummary
    if (!text.trim()) continue
    if (row.role === 'user' && card.markdownContent) {
      const prompt = promptText(text)
      if (!prompt) continue
      if (sent && !echo && (row.requestId === sent.id || (!row.requestId && prompt === sent.text))) {
        echo = true
        continue
      }
      commands.length = 0
      printPrompt(renderer, prompt)
    } else if (row.role === 'assistant' && card.markdownContent) {
      reply = text
      try {
        answer(renderer, getAssistantDisplayName(row.provider), text)
      } catch {
        print(renderer, text)
      }
    } else if (
      row.blocks.length === 1 &&
      row.blocks[0]?.type === 'tool_thread' &&
      row.blocks[0].toolUse.name === 'Bash' &&
      lines[0]?.text.startsWith('tool Bash: $ ')
    ) {
      const input = row.blocks[0].toolUse.input
      const full = input.command ?? input.cmd ?? input.script
      const command = clean(lines[0].text.slice('tool Bash: '.length))
      commands.push(typeof full === 'string' ? full : command)
      const status = lines[1]?.text ?? ''
      const limit = Math.min(renderer.width, 110)
      const available = limit - textWidth(status) - 3
      const chunks = [fg(theme.cyan)(fitText(command, available >= 16 ? available : limit).trimEnd())]
      if (status && lines[1]) {
        chunks.push(fg(theme.dim)(available >= 16 ? ' · ' : '\n'), bold(fg(transcriptColor(lines[1], theme))(clean(status))))
      }
      print(renderer, new StyledText(chunks))
    } else if (lines.length && !card.markdownContent) {
      print(renderer, new StyledText(lines.map((line, index) => fg(transcriptColor(line, theme))((index ? '\n' : '') + clean(line.text)))))
    } else print(renderer, text, card.thinkingTranscript ? theme.muted : theme.text)
  }
  return { reply, commands }
}

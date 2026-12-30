/** @jsxImportSource @opentui/react */
import { parseColor, StyledText, TextAttributes, type RGBA, type TextChunk } from '@opentui/core'
import type { TextProps } from '@opentui/react'
import { Fragment, isValidElement, useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * `<text>` for styled runs, written the same way: `<SpanText fg={…}><span fg={…}>…</span></SpanText>`.
 *
 * Each `<span>` inside a `<text>` is a React fiber, a second one for its string, and a text node that
 * OpenTUI walks again for every change; a transcript mounted more of them than of everything else
 * together, all to build one list of coloured runs. This reads the runs straight off the elements
 * and hands the text buffer that list, so none of them is ever mounted.
 *
 * What it cannot read (a component among the children, a ref or a handler on a span) is drawn by `<text>` as before.
 */
export function SpanText({ children, ...props }: Omit<TextProps, 'content'>) {
  const held = useRef<StyledText | null>(null)
  const chunks = spanChunks(children, props)
  // The same runs again are not a change: a new object would be laid out and drawn again.
  const content = chunks && (held.current && sameChunks(held.current.chunks, chunks) ? held.current : new StyledText(chunks))
  useLayoutEffect(() => {
    held.current = content
  })
  // Keyed apart: a text that has been given content no longer listens to its children.
  return content ? (
    <text key="runs" {...props} content={content} />
  ) : (
    <text key="nodes" {...props}>
      {children}
    </text>
  )
}

type Style = { fg?: RGBA; bg?: RGBA; attributes: number; link?: { url: string } }
type SpanProps = { children?: ReactNode; fg?: string | RGBA; bg?: string | RGBA; attributes?: number; href?: string; [other: string]: unknown }

const MODIFIERS: Record<string, number> = {
  span: 0,
  a: 0,
  b: TextAttributes.BOLD,
  strong: TextAttributes.BOLD,
  i: TextAttributes.ITALIC,
  em: TextAttributes.ITALIC,
  u: TextAttributes.UNDERLINE,
}
const READABLE = new Set(['children', 'fg', 'bg', 'attributes', 'href'])

const colors = new Map<string, RGBA>()
function color(value: string | RGBA): RGBA {
  if (typeof value !== 'string') return value
  let parsed = colors.get(value)
  if (!parsed) {
    if (colors.size >= 256) colors.clear()
    colors.set(value, (parsed = parseColor(value)))
  }
  return parsed
}

/** The runs in these children, each with the style it inherits, or null when something in them has to be mounted. */
export function spanChunks(children: ReactNode, style: { fg?: unknown; bg?: unknown; attributes?: number }): TextChunk[] | null {
  const chunks: TextChunk[] = []
  const add = (text: string, { fg, bg, attributes, link }: Style) => {
    if (!text) return
    const last = chunks[chunks.length - 1]
    if (last && last.fg === fg && last.bg === bg && last.attributes === attributes && last.link === link) last.text += text
    else chunks.push({ __isChunk: true, text, fg, bg, attributes, link })
  }
  const read = (node: ReactNode, inherited: Style): boolean => {
    if (node === null || node === undefined || typeof node === 'boolean') return true
    if (typeof node === 'string' || typeof node === 'number') {
      add(String(node), inherited)
      return true
    }
    if (Array.isArray(node)) return node.every((child) => read(child, inherited))
    if (!isValidElement<SpanProps>(node)) return false
    const { type, props } = node
    if (type === Fragment) return read(props.children, inherited)
    if (type === 'br') {
      add('\n', inherited)
      return true
    }
    const modifier = typeof type === 'string' ? MODIFIERS[type] : undefined
    if (modifier === undefined) return false
    for (const name in props) if (!READABLE.has(name)) return false
    return read(props.children, {
      fg: props.fg ? color(props.fg) : inherited.fg,
      bg: props.bg ? color(props.bg) : inherited.bg,
      attributes: inherited.attributes | (props.attributes ?? 0) | modifier,
      link: type === 'a' && props.href ? { url: props.href } : inherited.link,
    })
  }
  const own = (value: unknown) => (value ? color(value as string | RGBA) : undefined)
  return read(children, { fg: own(style.fg), bg: own(style.bg), attributes: style.attributes ?? 0 }) ? chunks : null
}

const sameColor = (a: RGBA | undefined, b: RGBA | undefined) => a === b || Boolean(a && b && a.equals(b))

export function sameChunks(a: readonly TextChunk[], b: readonly TextChunk[]): boolean {
  return (
    a.length === b.length &&
    a.every((chunk, index) => {
      const other = b[index]!
      return (
        chunk.text === other.text &&
        chunk.attributes === other.attributes &&
        chunk.link?.url === other.link?.url &&
        sameColor(chunk.fg, other.fg) &&
        sameColor(chunk.bg, other.bg)
      )
    })
  )
}

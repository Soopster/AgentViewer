/** @jsxImportSource @opentui/react */
import { createContext, useState } from 'react'
import { TextAttributes, type MouseEvent } from '@opentui/core'
import type { TuiThemePalette } from '../../theme'
import { SpanText } from '../SpanText'
import { inlineSegmentIndexAt, renderInlineTextSegments, type InlineTextSegment } from './inlineText'

export type DiffToggle = 'v' | 's' | 'n' | 'm'
export type DiffAction = DiffToggle | '{' | '}' | 'J' | 'K' | 'a' | 'A' | 'x' | 'syntax'
export const DiffFooterContext = createContext<{
  toggle: (key: DiffToggle, cardKey: string) => void
  remove: (key: string) => void
  notice: (text: string) => void
} | null>(null)

export function DiffFooter({
  width,
  theme,
  plain,
  layout,
  numbers,
  headers,
  syntax,
  onAction,
}: {
  width: number
  theme: TuiThemePalette
  plain: boolean
  layout: string
  numbers: boolean
  headers: boolean
  syntax: boolean
  onAction: (action: DiffAction) => void
}) {
  const [hover, setHover] = useState<DiffAction>()
  const segments: (InlineTextSegment & { command?: DiffAction })[] = []
  const add = (text: string, command?: DiffAction, fg = theme.cyan) => {
    const hot = command && hover === command
    segments.push({ text, command, fg: hot ? theme.text : fg, bg: hot ? theme.surface3 : undefined, attributes: hot ? TextAttributes.UNDERLINE : undefined })
  }
  const item = (key: DiffAction, label: string) => {
    if (segments.length) add('  ')
    add(key, key)
    add(' ' + label, key, theme.muted)
  }
  item('v', plain ? 'parsed' : 'plain')
  if (!plain) {
    item('s', layout)
    item('n', numbers ? '#' : 'no#')
    item('m', headers ? '@@' : 'no@@')
    add('  ')
    add('{', '{')
    add('}', '}')
    add(' hunk', '}', theme.muted)
    add('  ')
    add('⇧j', 'J')
    add('/k', 'K')
    add(' range', 'J', theme.muted)
    item('a', 'note')
    item('A', 'composer')
    item('x', 'del')
    add('   ')
    add(syntax ? '● ' : '○ ', 'syntax', syntax ? theme.green : theme.dim)
    add('syntax', 'syntax', theme.muted)
  }
  const target = (event: MouseEvent) => {
    const index = inlineSegmentIndexAt(segments, width, event.x - (event.currentTarget?.x ?? event.x))
    return index == null ? undefined : segments[index]?.command
  }
  return (
    <box
      marginTop={1}
      width={width}
      height={1}
      onMouseOver={(event) => setHover(target(event))}
      onMouseMove={(event) => setHover(target(event))}
      onMouseOut={() => setHover(undefined)}
      onMouseUp={(event) => {
        if (event.button !== 0) return
        const action = target(event)
        if (!action) return
        event.stopPropagation()
        setHover(undefined)
        onAction(action)
      }}
    >
      <SpanText fg={theme.cyan} wrapMode="none">
        {renderInlineTextSegments(segments, width, theme.dim)}
      </SpanText>
    </box>
  )
}

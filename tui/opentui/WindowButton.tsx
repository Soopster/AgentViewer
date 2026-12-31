/** @jsxImportSource @opentui/react */
import { actionPointer } from './pointer'
// A title-bar button: dim at rest, lit under the pointer, acting on press. The
// hover is what tells a terminal user a glyph in a border is clickable at all.
import { memo, useState } from 'react'

import type { TuiThemePalette } from '../theme'
import type { ViewIconSet } from '../viewSpec'
import { useTuiIconSet } from './iconContext'
import { tuiControlLabel } from './icons'

// Memoized: title bars re-render with the root and with every pane, and these
// sit in every one of them.
export const WindowButton = memo(function WindowButton({
  id,
  label,
  theme,
  onPress,
  tone = 'normal',
  background,
  foreground,
  iconSet,
}: {
  id?: string
  label: string
  theme: TuiThemePalette
  onPress: (point: { x: number; y: number }) => void
  /** `danger` lights red, for closing. */
  tone?: 'normal' | 'danger'
  /** The border's own background, which the button sits on. */
  background?: string
  /** Optional resting color for actions that should remain discoverable. */
  foreground?: string
  iconSet?: ViewIconSet
}) {
  const [hovered, setHovered] = useState(false)
  const inheritedIcons = useTuiIconSet()
  return (
    <box
      id={id}
      onMouse={actionPointer}
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseDown={(event: { button: number; x: number; y: number; stopPropagation?: () => void }) => {
        if (event.button !== 0) return
        event.stopPropagation?.()
        onPress({ x: event.x, y: event.y })
      }}
    >
      <text
        fg={hovered ? (tone === 'danger' ? theme.red : theme.cyan) : (foreground ?? theme.dim)}
        bg={hovered ? theme.surface3 : (background ?? theme.surface)}
        wrapMode="none"
        selectable={false}
      >
        {tuiControlLabel(iconSet ?? inheritedIcons, label)}
      </text>
    </box>
  )
})

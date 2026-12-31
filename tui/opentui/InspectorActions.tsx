/** @jsxImportSource @opentui/react */
import React from 'react'
import { actionPointer } from './pointer'
import type { InspectorProps } from './inspection'

export function InspectorActions({ actions, keys, theme }: Pick<InspectorProps, 'keys' | 'theme'> & { actions: string[] }) {
  return (
    <box flexDirection="row" height={1} backgroundColor={theme.surface} overflow="hidden">
      {actions.map((label) => (
        <text
          key={label}
          fg={theme.cyan}
          wrapMode="none"
          onMouse={actionPointer}
          onMouseDown={(e) => {
            if (e.button === 0) keys.current(label.startsWith('Space') ? ' ' : label[0]!)
          }}
        >
          {' ' + label + ' '}
        </text>
      ))}
    </box>
  )
}

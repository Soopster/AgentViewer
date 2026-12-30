/** @jsxImportSource @opentui/react */
import React, { createContext, useContext } from 'react'
import { mixHexColor } from './transcriptStyle'
import type { BoxProps } from '@opentui/react'
import type { TuiThemePalette } from '../../theme'

// Keep the frame footprint for resize handles, titles and footer controls.
export const FocusStripeContext = createContext(true)
export const BordersContext = createContext<'drawn' | 'flush' | 'inset'>('drawn')

export function useBordersVisible(): boolean {
  return useContext(BordersContext) === 'drawn'
}

type SectionFrameProps = BoxProps & {
  theme: TuiThemePalette
  /** The fill behind the section's content. Defaults to `theme.surface`. */
  surface?: string
  focused?: boolean
  /** Explicit horizontal input rules are independent of pane borders. */
  keepRules?: boolean
  children?: React.ReactNode
}

function hasVisibleBorder(border: BoxProps['border']): boolean {
  if (border === true) return true
  return Array.isArray(border) && border.length > 0
}

export function SectionFrame({ theme, surface, focused, keepRules, children, ...props }: SectionFrameProps) {
  const edges = useContext(BordersContext)
  const stripeEnabled = useContext(FocusStripeContext)
  if (edges === 'drawn') return <box {...props}>{children}</box>
  const leftBorder = props.border === true || (Array.isArray(props.border) && props.border.includes('left'))
  const stripe =
    focused && stripeEnabled ? (
      <box
        position="absolute"
        left={leftBorder ? -1 : 0}
        top={0}
        bottom={0}
        width={1}
        border={['left']}
        borderStyle="single"
        borderColor={mixHexColor(theme.cyan, theme.surface, 0.52) ?? theme.dim}
      />
    ) : null
  if (keepRules || !hasVisibleBorder(props.border)) {
    return (
      <box {...props}>
        {children}
        {stripe}
      </box>
    )
  }
  const fill = surface ?? props.backgroundColor ?? theme.surface
  // Paint the reserved border cells with the panel itself, including the
  // spaces between controls anchored over the top and bottom edges.
  const ring = edges === 'flush' ? fill : focused ? theme.surface2 : theme.bg
  return (
    <box {...props} borderColor={ring} backgroundColor={ring}>
      <box flexGrow={1} flexDirection={props.flexDirection ?? 'column'} overflow={props.overflow} backgroundColor={fill}>
        {children}
      </box>
      {stripe}
    </box>
  )
}

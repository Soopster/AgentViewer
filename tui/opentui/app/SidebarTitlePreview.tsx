/** @jsxImportSource @opentui/react */
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useKeyboard, type BoxProps } from '@opentui/react'
import type { ScrollBoxRenderable } from '@opentui/core'
import type { TuiThemePalette } from '../../theme'
import { diffTextHeight, layoutDiffText } from '../gitDiffText'

type TitleDetail = { key: string; title: string; width: number }
const PreviewContext = createContext({
  hover: (_detail: TitleDetail | null) => {},
  select: (_detail: TitleDetail | null, _key: string) => {},
})
/** How long the pointer rests on a row before its title opens, so sweeping across rows opens none. Under `EXIT_MS`, or moving between two long titles would close and reopen the preview. */
const REST_MS = 120
const EXIT_MS = 150
const sameTitle = (left: TitleDetail | null, right: TitleDetail | null) =>
  left?.key === right?.key && left?.title === right?.title && left?.width === right?.width

/** The shared rail owns full-title inspection; cached rows only report hover and selection. */
export function SidebarTitlePreview({
  theme,
  width,
  height,
  enabled,
  children,
}: {
  theme: TuiThemePalette
  width: number
  height: number
  enabled: boolean
  children: React.ReactNode
}) {
  const [hovered, setHovered] = useState<TitleDetail | null>(null)
  const [selected, setSelected] = useState<TitleDetail | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rest = useRef<{ detail: TitleDetail; timer: ReturnType<typeof setTimeout> } | null>(null)
  const scroll = useRef<ScrollBoxRenderable | null>(null)
  const clearExit = useCallback(() => {
    if (exitTimer.current) clearTimeout(exitTimer.current)
  }, [])
  const clearRest = useCallback(() => {
    if (rest.current) clearTimeout(rest.current.timer)
    rest.current = null
  }, [])
  useEffect(
    () => () => {
      clearExit()
      clearRest()
    },
    [clearExit, clearRest],
  )
  const hover = useCallback(
    (detail: TitleDetail | null) => {
      if (!detail) {
        clearRest()
        clearExit()
        exitTimer.current = setTimeout(() => setHovered(null), EXIT_MS)
        return
      }
      // Moving between the cells of one row is still resting on it.
      if (rest.current && sameTitle(rest.current.detail, detail)) return
      clearRest()
      rest.current = {
        detail,
        timer: setTimeout(() => {
          rest.current = null
          clearExit()
          setHovered((previous) => (sameTitle(previous, detail) ? previous : detail))
          setDismissed(null)
        }, REST_MS),
      }
    },
    [clearExit, clearRest],
  )
  const select = useCallback((detail: TitleDetail | null, key: string) => {
    setSelected((previous) => (detail ? (sameTitle(previous, detail) ? previous : detail) : previous?.key === key ? null : previous))
  }, [])
  const context = React.useMemo(() => ({ hover, select }), [hover, select])
  const detail = hovered ?? selected
  const title = enabled && detail && detail.key !== dismissed ? detail.title : ''
  const titleWidth = detail?.width ?? 1
  const lines = React.useMemo(() => {
    if (!title || diffTextHeight(title, titleWidth, 4, true) <= 1) return []
    return layoutDiffText(title, width - 4, 4, true).map((line) => line.map((span) => span.text).join(''))
  }, [title, titleWidth, width])
  const visible = !!detail && lines.length > 0
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [detail?.key, visible])
  useEffect(() => {
    if (!enabled) {
      clearExit()
      clearRest()
      setHovered(null)
    }
  }, [enabled, clearExit, clearRest])
  useKeyboard((key) => {
    if (!visible) return
    if (key.name === 'escape') {
      setDismissed(detail.key)
      setHovered(null)
    } else if (key.name === 'pageup' || key.name === 'pagedown') scroll.current?.scrollBy(key.name === 'pageup' ? -3 : 3)
    else return
    key.preventDefault()
    key.stopPropagation()
  })
  return (
    <PreviewContext.Provider value={context}>
      {children}
      {visible ? (
        <box
          id="sidebar-title-detail"
          position="absolute"
          bottom={0}
          left={0}
          width={width - 2}
          height={Math.max(3, Math.min(lines.length + 2, 8, height - 7))}
          border
          borderColor={theme.cyan}
          backgroundColor={theme.surface}
          zIndex={20}
          onMouseOver={clearExit}
          onMouseOut={() => hover(null)}
        >
          <scrollbox ref={scroll} flexGrow={1} minHeight={0}>
            <text fg={theme.text} wrapMode="none">
              {lines.join('\n')}
            </text>
          </scrollbox>
        </box>
      ) : null}
    </PreviewContext.Provider>
  )
}

export function SidebarSessionRow({ preview, selected, ...props }: BoxProps & { preview: TitleDetail; selected: boolean }) {
  const context = useContext(PreviewContext)
  useLayoutEffect(() => {
    if (!selected) return
    context.select(preview, preview.key)
    return () => context.select(null, preview.key)
  }, [context.select, selected, preview.key, preview.title, preview.width])
  return <box {...props} onMouseOver={() => context.hover(preview)} onMouseOut={() => context.hover(null)} />
}

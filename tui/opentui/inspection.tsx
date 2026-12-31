/** @jsxImportSource @opentui/react */
import React, { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { KeyEvent, PasteEvent } from '@opentui/core'
import { useRenderer, useTerminalDimensions } from '@opentui/react'
import type { TuiThemePalette } from '../theme'
import { drawn, useCell } from './cell'
import { lazyComponent } from './lazyComponent'
import { MODAL_CONTENT_Z_INDEX } from './layers'
import { actionPointer } from './pointer'

type Content = { streaming?: boolean; category?: string; markdownContent?: string; images?: string[] }
type Request = { card: Content; theme: TuiThemePalette; image?: number }
const Open = createContext<((request: Request) => void) | null>(null)
export const useInspect = () => useContext(Open)
const MarkdownInspector = lazyComponent(() => import('./MarkdownInspector').then((m) => m.MarkdownInspector))
const ImageInspector = lazyComponent(() => import('./ImageInspector').then((m) => m.ImageInspector))

export function inspectable(card: Content) {
  if (card.images?.length) return true
  if (card.streaming || (card.category && card.category !== 'conversation' && card.category !== 'insight')) return false
  const source = card.markdownContent
  return (
    !!source && /^(?: {0,3}(?:`{3,}|~{3,})[ \t]*(?:json|diff|patch|csv|mermaid|mmd|bash|sh|shell|zsh|powershell|fish)\b|[ \t]*[-*+] +\[[ xX]\] )/im.test(source)
  )
}

export function InspectAction({ card, theme }: Request) {
  const open = useInspect()
  if (!open) return null
  return (
    <box
      height={1}
      paddingLeft={2}
      onMouse={actionPointer}
      onMouseDown={(event) => {
        if (event.button === 0) {
          event.stopPropagation()
          open({ card, theme })
        }
      }}
    >
      <text fg={theme.cyan}>{card.images?.length ? '▸ Inspect images · Shift+I' : '▸ Inspect blocks · Shift+I'}</text>
    </box>
  )
}

export function InspectionHost({ children }: { children: React.ReactNode }) {
  const request = useCell<Request | null>(null)
  return (
    <Open.Provider value={request.set}>
      {children}
      {drawn([request], () => {
        const current = request.get()
        return current ? <Overlay {...current} close={() => request.set(null)} /> : null
      })}
    </Open.Provider>
  )
}

export type InspectorProps = { theme: TuiThemePalette; width: number; height: number; keys: React.RefObject<(name: string) => void> }
function Overlay({ card, theme, image, close }: Request & { close: () => void }) {
  const { width, height } = useTerminalDimensions()
  const [images, setImages] = useState(Boolean(card.images?.length))
  const mixed = !!card.images?.length && inspectable({ markdownContent: card.markdownContent })
  const keys = useRef<(name: string) => void>(() => {})
  const renderer = useRenderer()
  // Own input even while the lazily loaded viewer is mounting.
  useLayoutEffect(() => {
    const stop = (event: KeyEvent | PasteEvent) => {
      event.preventDefault()
      event.stopPropagation()
    }
    const press = (event: KeyEvent) => {
      stop(event)
      if (event.name === 'escape') close()
      else if (event.name === 'tab' && mixed) setImages((v) => !v)
      else if (!event.ctrl && !event.meta) keys.current(event.sequence.length === 1 && event.sequence >= ' ' ? event.sequence : event.name)
    }
    renderer.keyInput.prependListener('keypress', press)
    renderer.keyInput.prependListener('paste', stop)
    return () => {
      renderer.keyInput.off('keypress', press)
      renderer.keyInput.off('paste', stop)
    }
  }, [renderer, close, mixed])
  const props = { width, height: Math.max(1, height - 1), theme, keys }
  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width={width}
      height={height}
      zIndex={MODAL_CONTENT_Z_INDEX + 1}
      backgroundColor={theme.bg}
      flexDirection="column"
      overflow="hidden"
    >
      <box height={1} backgroundColor={theme.surface2} flexDirection="row" justifyContent="space-between">
        <text
          fg={theme.cyan}
          wrapMode="none"
          onMouse={mixed ? actionPointer : undefined}
          onMouseDown={(e) => {
            if (mixed && e.button === 0) setImages((v) => !v)
          }}
        >
          {mixed ? (images ? ' Tab · Blocks' : ' Tab · Images') : ' Transcript'}
        </text>
        <text
          fg={theme.text}
          onMouse={actionPointer}
          onMouseDown={(e) => {
            if (e.button === 0) close()
          }}
        >
          {' '}
          Esc × Close{' '}
        </text>
      </box>
      {images && card.images?.length ? (
        <ImageInspector {...props} sources={card.images} initial={image ?? 0} />
      ) : (
        <MarkdownInspector {...props} source={card.markdownContent ?? ''} />
      )}
    </box>
  )
}

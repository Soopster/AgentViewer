/** @jsxImportSource @opentui/react */
import { KeyHints, keyFromLabel, rowMouse } from './mouseKeys'
import { useTuiPopupTitle } from './iconContext'
import { isProviderEnabled } from '../../lib/plugins/providerPlugins'
import { NEW_SESSION_PROVIDER_IDS } from '../../lib/extensions/providers/catalog'
import React, { useCallback, useEffect, useState } from 'react'
import type { AgentProvider } from '../../lib/types'
import { formatProviderLabel } from '../format'
import type { TuiThemePalette } from '../theme'

export type NewSessionKeyEvent = {
  name: string
  ctrl: boolean
  shift: boolean
  sequence: string
}

// Providers a fresh single-agent session can be started for (no 'all' aggregate).
export const NEW_SESSION_PROVIDERS: readonly AgentProvider[] = NEW_SESSION_PROVIDER_IDS

/** The same, minus providers turned off in the plugin manager. */
export function enabledNewSessionProviders(): readonly AgentProvider[] {
  const on = NEW_SESSION_PROVIDERS.filter(isProviderEnabled)
  return on.length > 0 ? on : NEW_SESSION_PROVIDERS
}

type Row = 'folder' | 'provider' | 'scratch'
const ROWS: Row[] = ['folder', 'provider', 'scratch']
export const NEW_SESSION_LOADING_FRAMES = ['◐', '◓', '◑', '◒'] as const

type Props = {
  theme: TuiThemePalette
  width: number
  height: number
  provider: AgentProvider
  cwd: string
  scratch?: boolean
  onToggleScratch?: () => void
  busy?: boolean
  onCycleProvider: (direction: 1 | -1) => void
  onBrowseFolder: () => void
  onCreate: () => void
  onClose: () => void
  onKeyHandlerReady: (handler: (key: NewSessionKeyEvent) => void) => void
}

function fitText(value: string, width: number): string {
  if (width <= 0) return ''
  if (value.length <= width) return value
  if (width === 1) return '…'
  // Keep the tail of a path visible — the leaf directory matters most.
  return `…${value.slice(value.length - (width - 1))}`
}

export function NewSessionModal({
  theme,
  width,
  height,
  provider,
  cwd,
  scratch = false,
  onToggleScratch,
  busy = false,
  onCycleProvider,
  onBrowseFolder,
  onCreate,
  onClose,
  onKeyHandlerReady,
}: Props) {
  const title = useTuiPopupTitle('New agent session', 'new-session')
  const [row, setRow] = useState<Row>('folder')
  const [loadingFrame, setLoadingFrame] = useState(0)

  useEffect(() => {
    if (!busy) return undefined
    const timer = setInterval(() => {
      setLoadingFrame((current) => (current + 1) % NEW_SESSION_LOADING_FRAMES.length)
    }, 90)
    return () => clearInterval(timer)
  }, [busy])

  const handleKey = useCallback((key: NewSessionKeyEvent) => {
    if (busy) return
    if (key.name === 'escape' || key.sequence === 'q') { onClose(); return }
    if (key.name === 'return') { onCreate(); return }
    if (key.sequence === ' ' || key.name === 'space') { onToggleScratch?.(); return }
    if (key.sequence === 'b') { onBrowseFolder(); return }
    if (key.name === 'up' || key.sequence === 'k') {
      setRow((current) => ROWS[Math.max(0, ROWS.indexOf(current) - 1)]!)
      return
    }
    if (key.name === 'down' || key.sequence === 'j') {
      setRow((current) => ROWS[Math.min(ROWS.length - 1, ROWS.indexOf(current) + 1)]!)
      return
    }
    if (key.name === 'left' || key.sequence === 'h') {
      if (row === 'provider') onCycleProvider(-1)
      else if (row === 'scratch') onToggleScratch?.()
      return
    }
    if (key.name === 'right' || key.sequence === 'l') {
      if (row === 'provider') onCycleProvider(1)
      else if (row === 'scratch') onToggleScratch?.()
      else onBrowseFolder()
      return
    }
  }, [busy, onBrowseFolder, onClose, onCreate, onCycleProvider, onToggleScratch, row])

  useEffect(() => { onKeyHandlerReady(handleKey) }, [handleKey, onKeyHandlerReady])

  const popW = Math.min(Math.max(48, width - 8), 72)
  const popH = 10
  const labelW = 10
  const valueW = Math.max(8, popW - labelW - 6)

  const renderRow = (which: Row, label: string, value: string, hint: string) => {
    const active = row === which
    return (
      <box height={1} flexDirection="row" paddingX={1} backgroundColor={active ? theme.surface3 : undefined}
        {...rowMouse({ index: ROWS.indexOf(which), selected: active, select: () => setRow(which), activate: () => handleKey(keyFromLabel(which === 'folder' ? 'b' : which === 'provider' ? '→' : 'space')! as never) })}>
        <text wrapMode="none">
          <span fg={active ? theme.cyan : theme.dim}>{`${active ? '›' : ' '} `}</span>
          <span fg={active ? theme.text : theme.muted}>{label.padEnd(labelW)}</span>
          {/* Leave room for the hint, or it paints over the path's tail — the
              part that says which folder this is. */}
          <span fg={active ? theme.cyan : theme.text}>{fitText(value, Math.max(8, valueW - (active ? hint.length + 1 : 0)))}</span>
        </text>
        <box flexGrow={1} />
        {active ? <KeyHints hint={hint} theme={theme} onKey={handleKey as never} /> : null}
      </box>
    )
  }

  return (
    <box
      position="absolute"
      top={Math.max(0, Math.floor((height - popH) / 2))}
      left={Math.max(0, Math.floor((width - popW) / 2))}
      width={popW}
      height={popH}
      zIndex={52}
      border
      borderStyle="rounded"
      borderColor={theme.cyan}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={title}
      titleColor={theme.cyan}
    >
      <box height={1} />
      {renderRow('folder', 'Folder', scratch ? '(none — scratch chat)' : cwd, scratch ? '' : '→/b browse')}
      {renderRow('provider', 'Provider', formatProviderLabel(provider), '←→ change')}
      {renderRow('scratch', 'Scratch', scratch ? 'on — no repository' : 'off', 'space toggle')}
      <box flexGrow={1} />
      <box height={1} paddingX={1} backgroundColor={theme.surface2}>
        <text wrapMode="none">
          {busy
            ? <span fg={theme.amber}>{`${NEW_SESSION_LOADING_FRAMES[loadingFrame]} Creating and loading session…`}</span>
            : null}
        </text>
        {busy ? null : <KeyHints hint="↑/↓ move · enter create · esc cancel" theme={theme} fg={theme.muted} onKey={handleKey as never} />}
      </box>
    </box>
  )
}

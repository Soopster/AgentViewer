/** @jsxImportSource @opentui/react */
import { useEffect } from 'react'
import { popoverRootProps, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { readRemote, useRecovery } from '../domain/recovery'

async function load(id?: string) {
  const base = process.env.BRUMBY_ATTACH?.trim().replace(/\/+$/, '')
  return base ? readRemote(base, id) : (await import('../../../lib/turnRecovery')).recoverTurns(id)
}

export function RecoveryView({ theme, services, width, height, close, registerKeys }: TuiPluginViewProps) {
  const state = useRecovery(load, services['session-fleet']?.selected)
  const { index, rows, row, select } = state
  const insert = services.composer?.insertPrompt ?? services.composer?.insertText
  const open = () => {
    services['session-navigation']!.open(row)
    close()
  }
  const draft = () => {
    if (state.same && insert) {
      insert(row.message)
      close()
    }
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape') close()
      else if (key.name === 'r') state.refresh()
      else if (row) {
        if (key.name === 'left' && index) select(index - 1)
        if (key.name === 'right' && index + 1 < rows.length) select(index + 1)
        if (key.name === 'return') open()
        if (key.name === 'i') draft()
        if (key.name === 'd') state.dismiss()
        if (key.name === 'c') void services.clipboard?.write(row.message).catch(() => {})
      }
    })
    return () => registerKeys(null)
  })
  const w = Math.min(94, width - 2),
    h = Math.min(26, height - 2)
  return (
    <box
      {...popoverRootProps(false, { top: Math.floor((height - h) / 2), left: Math.floor((width - w) / 2), width: w, height: h }, 50)}
      border
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      paddingX={1}
      flexDirection="column"
      title=" Recover interrupted turns "
    >
      {state.error ? (
        <text fg={theme.dim}>{state.error}</text>
      ) : (
        row && (
          <>
            <text fg={theme.cyan} onMouseUp={open}>
              {index + 1}/{rows.length} {state.title}
            </text>
            <text fg={theme.muted}>{state.warning}</text>
            <scrollbox flexGrow={1}>
              <text fg={theme.text}>{row.message}</text>
            </scrollbox>
            <text fg={theme.cyan} onMouseUp={open}>
              ← → browse · Enter open session · c copy
            </text>
            {state.same && insert && (
              <text fg={theme.cyan} onMouseUp={draft}>
                i insert into draft
              </text>
            )}
            <text fg={theme.dim} onMouseUp={state.dismiss}>
              d {state.label}
            </text>
          </>
        )
      )}
      <text fg={theme.dim} onMouseUp={close}>
        r refresh · Esc close
      </text>
    </box>
  )
}

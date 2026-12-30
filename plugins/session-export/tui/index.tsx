/** @jsxImportSource @opentui/react */
// TUI entry for Session export: pick a destination; publishing takes two presses.
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  KeyHints,
  MODAL_CONTENT_Z_INDEX,
  popoverFrameCells,
  popoverRootProps,
  type TuiPluginView,
  type TuiPluginViewProps,
  fitText,
} from '../../../tui/opentui/shell/sdk'
import { EXPORT_CHOICES, exportSummary } from '../choices'

function SessionExport({ services, target, theme, accent, width, height, placement, registerKeys, close }: TuiPluginViewProps) {
  const service = services['session-export']
  const session = services.session
  const [cursor, setCursor] = useState(0)
  const [includeTools, setIncludeTools] = useState(true)
  const [armed, setArmed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null)
  const info = session?.session ?? null

  const run = async (index: number) => {
    const choice = EXPORT_CHOICES[index]
    if (!choice || !service || !info || !info.provider || busy) return
    if (choice.confirm && armed !== choice.id) {
      setArmed(choice.id)
      setStatus({ text: choice.confirm })
      return
    }
    setArmed(null)
    setBusy(true)
    setStatus({ text: 'Exporting…' })
    try {
      const result = await service.export({
        provider: info.provider,
        sessionId: info.sessionId,
        providerInstanceId: info.providerInstanceId,
        title: info.customTitle || info.summary || info.firstPrompt,
        includeTools,
        target: choice.target,
        format: choice.format,
      })
      if (result.content !== null) {
        if (!services.clipboard) throw new Error('This host has no clipboard.')
        await services.clipboard.write(result.content)
      }
      const summary = exportSummary(result.location, result.redacted)
      setStatus({ text: summary })
      services.notices?.show('info', summary)
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), bad: true })
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') {
        close()
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        setArmed(null)
        setCursor((value) => Math.min(value + 1, EXPORT_CHOICES.length - 1))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        setArmed(null)
        setCursor((value) => Math.max(value - 1, 0))
        return true
      }
      if (key.sequence === 't') {
        setIncludeTools((value) => !value)
        return true
      }
      if (key.name === 'return') {
        void run(cursor)
        return true
      }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const popW = docked ? width : Math.min(width - 4, 76)
  const popH = docked ? height : Math.min(height - 2, EXPORT_CHOICES.length + 9)
  const innerW = Math.max(popW - popoverFrameCells(docked) - 2, 20)

  return (
    <box
      id="session-export"
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Export session '}
      titleColor={accent}
    >
      <box paddingX={1} flexDirection="column">
        <text fg={theme.text} wrapMode="none">
          {fitText(info?.customTitle || info?.summary || info?.firstPrompt || target.sessionKey || 'No session', innerW)}
        </text>
        <text fg={theme.muted} wrapMode="none">{`Tool calls and output: ${includeTools ? 'included' : 'left out'} (Markdown only)`}</text>
        <box height={1} />
        {EXPORT_CHOICES.map((choice, index) => (
          <box
            key={choice.id}
            id={`export-choice:${choice.id}`}
            height={1}
            backgroundColor={index === cursor ? theme.surface3 : theme.surface}
            onMouseDown={() => {
              setCursor(index)
              void run(index)
            }}
          >
            <SpanText wrapMode="none" selectable={false}>
              <span fg={theme.cyan}>{index === cursor ? '▎ ' : '  '}</span>
              <span fg={armed === choice.id ? theme.amber : theme.text}>{choice.label}</span>
            </SpanText>
          </box>
        ))}
        <box height={1} />
        <text fg={status?.bad ? theme.red : theme.muted} wrapMode="word" width={innerW}>
          {status?.text ?? 'Credentials found in the transcript are redacted.'}
        </text>
      </box>
      <box flexGrow={1} />
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        <KeyHints hint="j/k choose · ⏎ export · t tool output · esc close" theme={theme} fg={theme.dim} width={innerW} />
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'session-export',
  views: { 'session-export': SessionExport },
}

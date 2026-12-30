'use client'

// Web entry for Session export: pick a destination; publishing takes two clicks.
import { useEffect, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { EXPORT_CHOICES, exportSummary, type ExportChoice } from '../choices'

function SessionExport({ services, close }: WebPluginViewProps) {
  const service = services['session-export']
  const info = services.session?.session ?? null
  const [includeTools, setIncludeTools] = useState(true)
  const [armed, setArmed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const run = async (choice: ExportChoice) => {
    if (!service || !info?.provider || busy) return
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
      if (result.content !== null) await navigator.clipboard.writeText(result.content)
      setStatus({ text: exportSummary(result.location, result.redacted) })
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), bad: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Export session"
      onClick={close}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(460px, calc(100vw - 32px))',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: 16,
          background: 'var(--surface)',
          color: 'var(--text)',
          border: '1px solid var(--border-2)',
          borderRadius: 12,
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        <strong>Export session</strong>
        <label style={{ fontSize: 13, color: 'var(--text-2)', display: 'flex', gap: 6 }}>
          <input type="checkbox" checked={includeTools} onChange={(event) => setIncludeTools(event.target.checked)} />
          Include tool calls and output (Markdown)
        </label>
        {EXPORT_CHOICES.map((choice) => (
          <button
            key={choice.id}
            type="button"
            disabled={busy}
            onClick={() => void run(choice)}
            style={{
              textAlign: 'left',
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: armed === choice.id ? 'var(--surface-3)' : 'transparent',
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            {choice.label}
          </button>
        ))}
        <div role="status" style={{ fontSize: 12, color: status?.bad ? 'var(--red, #f85149)' : 'var(--text-2)', wordBreak: 'break-all' }}>
          {status?.text ?? 'Credentials found in the transcript are redacted.'}
        </div>
      </div>
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'session-export',
  views: { 'session-export': SessionExport },
}

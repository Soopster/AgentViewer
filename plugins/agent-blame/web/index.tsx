'use client'

// Web entry for Agent blame in your editor: its own chunk, loaded on first open.
import { useEffect, useState } from 'react'
import { AGENT_BLAME_COMMAND, AGENT_BLAME_SETUPS } from '@/lib/agentBlame/setups'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'

function AgentBlameView({ placement, close }: WebPluginViewProps) {
  const docked = placement !== 'overlay'
  const [selected, setSelected] = useState(AGENT_BLAME_SETUPS[0]!.id)
  const [copied, setCopied] = useState(false)
  const setup = AGENT_BLAME_SETUPS.find((entry) => entry.id === selected) ?? AGENT_BLAME_SETUPS[0]!
  useEffect(() => {
    if (docked) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docked, close])
  const copy = () => {
    if (!setup.snippet) return
    void navigator.clipboard?.writeText(setup.snippet).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    })
  }
  const body = (
    <div
      data-plugin-view="agent-blame"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}
    >
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600 }}>Agent blame in your editor</div>
          <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 2 }}>
            Hover a line to see which agent session wrote it, the prompt behind it and what the file cost. Runs <code>{AGENT_BLAME_COMMAND}</code> and needs
            Brumby running (<code>brumby --daemon</code>).
          </div>
        </div>
        {!docked ? (
          <button type="button" aria-label="Close" onClick={close} style={{ fontSize: 12 }}>
            ✕
          </button>
        ) : null}
      </div>
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <div
          role="tablist"
          aria-label="Editor"
          style={{ width: 230, borderRight: '1px solid var(--border)', padding: 8, display: 'flex', flexDirection: 'column', gap: 2 }}
        >
          {AGENT_BLAME_SETUPS.map((entry) => (
            <button
              key={entry.id}
              role="tab"
              type="button"
              aria-selected={entry.id === setup.id}
              onClick={() => setSelected(entry.id)}
              style={{
                textAlign: 'left',
                fontSize: 13,
                padding: '6px 10px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                background: entry.id === setup.id ? 'var(--surface-3)' : 'transparent',
                color: entry.id === setup.id ? 'var(--text)' : 'var(--text-2)',
              }}
            >
              {entry.editor}
            </button>
          ))}
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: 16, fontSize: 13 }}>
          <div style={{ color: 'var(--text-2)', marginBottom: 8 }}>Where: {setup.file}</div>
          {setup.snippet ? (
            <div style={{ position: 'relative' }}>
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  overflow: 'auto',
                  fontSize: 12,
                  fontFamily: 'var(--font-mono, monospace)',
                }}
              >
                {setup.snippet}
              </pre>
              <button type="button" onClick={copy} style={{ position: 'absolute', top: 8, right: 8, fontSize: 11 }}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : null}
          <ul style={{ marginTop: 12, paddingLeft: 18, color: 'var(--text-2)' }}>
            {setup.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
  if (docked) return body
  return (
    <div
      role="dialog"
      aria-label="Agent blame in your editor"
      onClick={close}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(900px, calc(100vw - 32px))',
          height: 'min(560px, calc(100vh - 48px))',
          border: '1px solid var(--border-2)',
          borderRadius: 12,
          overflow: 'hidden',
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        {body}
      </div>
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'agent-blame',
  views: { 'agent-blame': AgentBlameView },
}

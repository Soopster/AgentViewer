'use client'

// A list panel on the web: rows, a search box and the panel's actions.
import { useEffect, useRef, useState } from 'react'
import type { PanelAction, PanelDocument, PanelId } from '@/lib/panels/types'
import type { WebPluginViewProps } from './pluginTypes'

const REFRESH_MS = 3000
const BUTTON = {
  padding: '4px 10px',
  borderRadius: 7,
  border: '1px solid var(--border)',
  background: 'transparent',
  color: 'var(--text)',
  cursor: 'pointer',
  fontSize: 12,
} as const
const FIELD = {
  padding: '6px 10px',
  borderRadius: 7,
  border: '1px solid var(--border)',
  background: 'var(--surface-2)',
  color: 'var(--text)',
  fontSize: 13,
  flex: 1,
  minWidth: 0,
} as const

export function PanelView({ panel, services, close }: WebPluginViewProps & { panel: PanelId }) {
  const service = services.panels
  const session = services.session?.session
  const target = {
    panel,
    cwd: services.repository?.cwd ?? session?.cwd ?? null,
    session: session?.provider
      ? {
          provider: session.provider,
          sessionId: session.sessionId,
          providerInstanceId: session.providerInstanceId,
          title: session.customTitle || session.summary || session.firstPrompt,
        }
      : null,
  }
  const [document, setDocument] = useState<PanelDocument | null>(null)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [asking, setAsking] = useState<{ action: PanelAction; id?: string; value: string } | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null)
  const [tick, setTick] = useState(0)
  const latest = useRef(target)
  latest.current = target

  const fail = (error: unknown) => setStatus({ text: error instanceof Error ? error.message : String(error), bad: true })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  useEffect(() => {
    if (!service) return undefined
    let live = true
    service.read({ ...latest.current, query }).then(
      (next) => {
        if (live) setDocument(next)
      },
      (error) => {
        if (live) fail(error)
      },
    )
    return () => {
      live = false
    }
  }, [service, panel, query, tick, target.cwd, target.session?.sessionId])

  const busy = document?.note.startsWith('Indexing ')
  useEffect(() => {
    if (!busy) return undefined
    const timer = setTimeout(() => setTick((value) => value + 1), REFRESH_MS)
    return () => clearTimeout(timer)
  }, [busy, document])

  const run = (action: string, id?: string, value?: string) => {
    setStatus({ text: 'Working…' })
    service?.act({ ...latest.current, action, id, value }).then((text) => {
      setStatus({ text })
      setTick((n) => n + 1)
    }, fail)
  }
  const start = (action: PanelAction, id?: string) => {
    const key = `${action.id}:${id ?? ''}`
    if (action.confirm && armed !== key) {
      setArmed(key)
      setStatus({ text: `${action.confirm} Click again to confirm.` })
      return
    }
    setArmed(null)
    if (action.input) {
      setStatus(null)
      setAsking({ action, id, value: '' })
      return
    }
    run(action.id, id)
  }
  const buttons = (row: boolean, id?: string) =>
    (document?.actions ?? [])
      .filter((action) => Boolean(action.row) === row)
      .map((action) => (
        <button
          key={action.id}
          type="button"
          onClick={() => start(action, id)}
          style={{ ...BUTTON, background: armed === `${action.id}:${id ?? ''}` ? 'var(--surface-3)' : 'transparent' }}
        >
          {action.label}
        </button>
      ))

  return (
    <div
      role="dialog"
      aria-label={document?.title ?? 'Panel'}
      onClick={close}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(900px, calc(100vw - 32px))',
          height: 'min(720px, calc(100vh - 48px))',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: 16,
          background: 'var(--surface)',
          color: 'var(--text)',
          border: '1px solid var(--border-2)',
          borderRadius: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ flex: 1 }}>{document?.title ?? 'Loading…'}</strong>
          {buttons(false)}
          <button type="button" onClick={close} style={BUTTON} aria-label="Close">
            ✕
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{document?.note}</div>
        <form
          style={{ display: 'flex', gap: 8 }}
          onSubmit={(event) => {
            event.preventDefault()
            setQuery(draft)
          }}
        >
          <input style={FIELD} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Search" />
          <button type="submit" style={BUTTON}>
            Search
          </button>
        </form>
        {asking ? (
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={(event) => {
              event.preventDefault()
              setAsking(null)
              if (asking.value.trim()) run(asking.action.id, asking.id, asking.value)
            }}
          >
            <input
              autoFocus
              style={FIELD}
              value={asking.value}
              onChange={(event) => setAsking({ ...asking, value: event.target.value })}
              placeholder={asking.action.input}
            />
            <button type="submit" style={BUTTON}>
              {asking.action.label}
            </button>
            <button type="button" style={BUTTON} onClick={() => setAsking(null)}>
              Cancel
            </button>
          </form>
        ) : null}
        {status ? (
          <div role="status" style={{ fontSize: 12, color: status.bad ? 'var(--red, #f85149)' : 'var(--text-2)', wordBreak: 'break-word' }}>
            {status.text}
          </div>
        ) : null}
        <div style={{ overflow: 'auto', flex: 1 }}>
          {(document?.rows ?? []).map((row) => (
            <div key={row.id} style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                <button
                  type="button"
                  onClick={() => setOpen(open === row.id ? null : row.id)}
                  style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                >
                  <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.detail}</div>
                </button>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{row.right}</span>
                {row.ref ? (
                  <button
                    type="button"
                    style={BUTTON}
                    onClick={() => {
                      const { messageUuid, ...ref } = row.ref!
                      services['session-navigation']?.open(ref, messageUuid)
                      close()
                    }}
                  >
                    Open
                  </button>
                ) : null}
                {buttons(true, row.id)}
              </div>
              {open === row.id && row.body ? (
                <pre
                  style={{
                    margin: '8px 0 0',
                    padding: 10,
                    background: 'var(--surface-2)',
                    borderRadius: 8,
                    fontSize: 12,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {row.body}
                </pre>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

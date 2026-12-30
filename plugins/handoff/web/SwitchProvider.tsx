'use client'
import type { WebPluginViewProps } from '../../../components/shell/pluginTypes'
import { useSwitch } from '../useSwitch'

export function SwitchProvider({ services, close }: WebPluginViewProps) {
  const state = useSwitch(services.session?.session, services.handoff!, services['session-navigation']!, close)
  const { preview, busy, choice } = state
  const control = { border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text)', padding: '7px 12px' }
  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: '#0007', display: 'grid', placeItems: 'center' }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Switch provider"
        onSubmit={(event) => {
          event.preventDefault()
          void state.proceed()
        }}
        style={{
          display: 'grid',
          gap: 12,
          width: 'min(94vw,560px)',
          maxHeight: '88vh',
          overflow: 'auto',
          padding: 20,
          background: 'var(--surface)',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          fontSize: 14,
        }}
      >
        <strong style={{ fontSize: 17 }}>Switch provider</strong>
        {preview ? (
          <>
            <div style={{ overflowWrap: 'anywhere' }}>
              {preview.title}
              <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{preview.cwd}</div>
              <div style={{ color: 'var(--cyan)' }}>{preview.chain.join(' → ')}</div>
            </div>
            {!preview.latest && (
              <select
                style={control}
                autoFocus
                aria-label="Destination account"
                disabled={busy}
                value={state.index}
                onChange={(event) => state.select(Number(event.target.value))}
              >
                {preview.providers.map((p, i) => (
                  <option key={p.id} value={i}>
                    {p.label} · {p.id}
                  </option>
                ))}
              </select>
            )}
            <div style={{ color: 'var(--text-2)' }}>{state.description}</div>
            {preview.context && (
              <details>
                <summary style={{ cursor: 'pointer' }}>Review context</summary>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '30vh', overflow: 'auto', fontSize: 12 }}>{preview.context}</pre>
              </details>
            )}
            {!choice && !preview.latest && <div>No other accounts enabled.</div>}
          </>
        ) : (
          !state.error && <div>Reading conversation…</div>
        )}
        {state.error && <div role="alert">{state.error}</div>}
        <div style={{ display: 'flex', justifyContent: 'end', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" style={control} onClick={close}>
            Cancel
          </button>
          <button type="submit" style={{ ...control, color: 'var(--cyan)' }} disabled={busy || (!choice && !preview?.latest)}>
            {state.action}
          </button>
        </div>
      </form>
    </div>
  )
}

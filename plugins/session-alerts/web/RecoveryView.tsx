'use client'
import type { WebPluginViewProps } from '../../../components/shell/pluginTypes'
import { readRemote, useRecovery } from '../domain/recovery'

export function RecoveryView({ services, close }: WebPluginViewProps) {
  const state = useRecovery((id) => readRemote('', id), services['session-fleet']?.selected)
  const { row, index, rows, select } = state
  const insert = services.composer?.insertText
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: '#0006', display: 'grid', placeItems: 'center' }}>
      <section
        role="dialog"
        aria-label="Recover interrupted turns"
        aria-modal="true"
        style={{
          width: 'min(94vw,640px)',
          padding: 18,
          background: 'var(--surface)',
          color: 'var(--text)',
          border: '1px solid var(--border)',
          borderRadius: 10,
        }}
      >
        <h2>Recover interrupted turns</h2>
        {state.error ||
          (row && (
            <>
              <p style={{ overflowWrap: 'anywhere' }}>{state.title}</p>
              <p style={{ color: 'var(--text-2)' }}>{state.warning}</p>
              <pre style={{ maxHeight: '45vh', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: 'var(--bg)', padding: 12 }}>
                {row.message}
              </pre>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBlock: 14 }}>
                <button disabled={!index} onClick={() => select(index - 1)}>
                  Previous
                </button>
                {index + 1} / {rows.length}
                <button disabled={index + 1 === rows.length} onClick={() => select(index + 1)}>
                  Next
                </button>
                <button
                  onClick={() => {
                    services['session-navigation']!.open(row)
                    close()
                  }}
                >
                  Open session
                </button>
                {state.same && insert && (
                  <button
                    onClick={() => {
                      insert(row.message)
                      close()
                    }}
                  >
                    Insert into draft
                  </button>
                )}
                <button onClick={() => void navigator.clipboard.writeText(row.message)}>Copy</button>
                <button onClick={state.dismiss}>{state.label}</button>
              </div>
            </>
          ))}
        <button style={{ marginRight: 16 }} onClick={() => state.refresh()}>
          Refresh
        </button>
        <button autoFocus onClick={close}>
          Close
        </button>
      </section>
    </div>
  )
}

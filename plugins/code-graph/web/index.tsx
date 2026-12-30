'use client'

// Web entry for the Code Graph plugin: its own chunk, loaded on first open.
import { useEffect, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import type { CodeGraphHotSpot } from '@/lib/plugins/codeGraph'
import { useCodeGraphView, type GraphReportTool } from '../useCodeGraphView'

type Tab = 'status' | 'hot' | 'search'
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'status', label: 'Overview' },
  { id: 'hot', label: 'Hot spots' },
  { id: 'search', label: 'Search' },
]
const REPORTS: GraphReportTool[] = ['node', 'callers', 'callees', 'impact']
const CELL: React.CSSProperties = { padding: '4px 8px', textAlign: 'left', whiteSpace: 'nowrap' }

function Bars({ title, rows }: { title: string; rows: Array<{ label: string; value: number; note: string }> }) {
  const max = Math.max(...rows.map((row) => row.value), 1)
  return (
    <div>
      <strong>{title}</strong>
      {rows.map((row) => (
        <div key={row.label} style={{ display: 'grid', gridTemplateColumns: '9rem 1fr', gap: 8, alignItems: 'center', margin: '3px 0' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
          <span
            title={row.note}
            style={{ display: 'block', height: 10, width: `${Math.max(2, (row.value / max) * 100)}%`, background: 'var(--cyan)', borderRadius: 2 }}
          />
          <span />
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>{row.note}</span>
        </div>
      ))}
    </div>
  )
}

function HotSpots({ rows, onOpen }: { rows: CodeGraphHotSpot[]; onOpen: (symbol: string) => void }) {
  if (!rows.length) return <p style={{ color: 'var(--muted)' }}>No links indexed yet.</p>
  return (
    <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
      <thead>
        <tr>
          <th style={CELL}>Symbol</th>
          <th style={CELL}>Where</th>
          <th style={CELL}>Used by</th>
          <th style={CELL}>Agent-written</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => onOpen(row.qname)}>
            <td style={CELL}>
              {row.qname} <span style={{ color: 'var(--muted)' }}>[{row.kind}]</span>
            </td>
            <td style={CELL}>
              {row.path}:{row.line}
            </td>
            <td style={CELL} title="symbols that call it, and the files they are in">
              {row.dependents} <span style={{ color: 'var(--muted)' }}>in {row.files} files</span>
            </td>
            <td style={CELL} title={row.sessionTitle ?? undefined}>
              {row.agentShare === null ? '?' : row.agentShare ? `${Math.round(row.agentShare * 100)}%` : '–'}{' '}
              <span style={{ color: 'var(--muted)' }}>{row.model ?? ''}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CodeGraph({ services, placement, close }: WebPluginViewProps) {
  const cwd = services.repository!.cwd
  const state = useCodeGraphView(services['code-graph']!, cwd)
  const [tab, setTab] = useState<Tab>('status')
  const [query, setQuery] = useState('')
  const docked = placement !== 'overlay'
  useEffect(() => {
    if (docked) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docked, close])

  const status = state.status
  const body = (
    <div
      data-plugin-view="code-graph"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={entry.id === tab}
            onClick={() => setTab(entry.id)}
            style={{
              fontSize: 12,
              padding: '3px 10px',
              borderRadius: 999,
              cursor: 'pointer',
              border: '1px solid var(--border)',
              background: entry.id === tab ? 'var(--surface-3)' : 'transparent',
              color: 'inherit',
            }}
          >
            {entry.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" disabled={Boolean(state.busy)} onClick={() => void state.sync(false)} style={{ fontSize: 12 }}>
          Sync
        </button>
        <button type="button" disabled={Boolean(state.busy)} onClick={() => void state.sync(true)} style={{ fontSize: 12 }}>
          Rebuild
        </button>
      </div>
      <div style={{ padding: '8px 14px', fontSize: 12, color: 'var(--muted)' }}>
        {status
          ? `${status.files} files · ${status.symbols} symbols · ${status.edges} links (${status.heuristicEdges} by name only)${status.unindexedTotal ? ` · ${status.unindexedTotal} not indexed` : ''}`
          : (state.busy ?? '')}
        {state.error ? (
          <span role="alert" style={{ color: 'var(--red)', marginLeft: 8 }}>
            {state.error}
          </span>
        ) : null}
        {state.busy && status ? <span style={{ marginLeft: 8 }}>{state.busy}</span> : null}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '0 14px 14px' }}>
        {state.report ? (
          <div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
              <button type="button" onClick={state.closeReport} style={{ fontSize: 12 }}>
                ← Back
              </button>
              <strong style={{ fontSize: 13 }}>{state.report.symbol}</strong>
              {REPORTS.map((tool) => (
                <button
                  key={tool}
                  type="button"
                  aria-pressed={tool === state.report!.tool}
                  onClick={() => void state.open(state.report!.symbol, tool)}
                  style={{ fontSize: 12 }}
                >
                  {({ node: 'Source', callers: 'Callers', callees: 'Callees', impact: 'What a change reaches' } as Record<string, string>)[tool]}
                </button>
              ))}
            </div>
            <pre style={{ fontSize: 12, whiteSpace: 'pre-wrap', margin: 0 }}>
              {state.report.text.split('\n').map((line, index) => {
                const heading =
                  /^(Product code|Tests|Callers of|Callees of|members|Reaches|Changing|\d+ hops|used by)/.test(line) || /^[A-Za-z_$][\w$.]* \[\w+\]$/.test(line)
                return (
                  <div
                    key={index}
                    style={{ color: /^\s*~/.test(line) ? 'var(--amber)' : heading ? 'var(--cyan)' : undefined, fontWeight: heading ? 600 : undefined }}
                  >
                    {line || ' '}
                  </div>
                )
              })}
            </pre>
          </div>
        ) : tab === 'status' ? (
          <div style={{ fontSize: 13 }}>
            {status ? (
              <p>
                <strong>Trust</strong> {status.edges ? Math.round(((status.edges - status.heuristicEdges) / status.edges) * 100) : 100}% of links resolved by
                scope · {status.edges ? Math.round((status.heuristicEdges / status.edges) * 100) : 0}% by name only (~)
                {state.overview ? ` · ${Math.round(state.overview.parsedShare * 100)}% of files parsed` : ''}
                {status.indexedAt ? ` · indexed ${new Date(status.indexedAt).toLocaleTimeString()}` : ' · not indexed yet, press Sync'}
              </p>
            ) : null}
            {state.overview ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                <Bars
                  title="Languages"
                  rows={state.overview.languages.map((entry) => ({
                    label: entry.language,
                    value: entry.symbols,
                    note: `${entry.symbols} symbols · ${entry.files} files`,
                  }))}
                />
                {state.overview.subsystems.length ? (
                  <Bars
                    title="Subsystems"
                    rows={state.overview.subsystems.slice(0, 8).map((entry) => ({
                      label: entry.label,
                      value: entry.files,
                      note: `${entry.files} files · ${Math.round(entry.cohesion * 100)}% of links stay inside · core: ${entry.core.slice(0, 3).join(', ')}`,
                    }))}
                  />
                ) : (
                  <Bars
                    title="Biggest areas"
                    rows={state.overview.areas
                      .slice(0, 8)
                      .map((entry) => ({ label: entry.path, value: entry.symbols, note: `${entry.symbols} symbols · ${entry.files} files` }))}
                  />
                )}
              </div>
            ) : null}
            {status?.unindexedTotal ? (
              <p style={{ color: 'var(--amber)' }}>
                ⚠ {status.unindexedTotal} files not cleanly indexed — callers inside them are unknown, not absent:{' '}
                {status.unindexed
                  .slice(0, 5)
                  .map((file) => file.path)
                  .join(', ')}
              </p>
            ) : null}
            <p>
              <strong>Most depended-on symbols</strong>{' '}
              <span style={{ color: 'var(--muted)' }}>click one for its source; the agent column is the share an agent wrote</span>
            </p>
            <HotSpots rows={state.hotSpots ?? []} onOpen={(symbol) => void state.open(symbol, 'node')} />
          </div>
        ) : tab === 'hot' ? (
          <>
            <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center', margin: '0 0 8px' }}>
              <input type="checkbox" checked={state.includeTests} onChange={(event) => state.setIncludeTests(event.target.checked)} /> Include test code{' '}
              <span style={{ color: 'var(--muted)' }}>(left out by default: helpers every smoke test calls are not the product's hot spots)</span>
            </label>
            <HotSpots rows={state.hotSpots ?? []} onOpen={(symbol) => void state.open(symbol, 'node')} />
          </>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 8, margin: '0 0 8px' }}>
              <input
                aria-label="Search symbols"
                placeholder="Symbol name or a few words"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void state.search(query)
                }}
                style={{ flex: 1, fontSize: 13 }}
              />
              <select aria-label="Kind" value={state.kind} onChange={(event) => state.setKind(event.target.value)} style={{ fontSize: 12 }}>
                {['', 'function', 'class', 'method', 'interface', 'type_alias'].map((kind) => (
                  <option key={kind} value={kind}>
                    {kind || 'any kind'}
                  </option>
                ))}
              </select>
            </div>
            {state.results.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--muted)' }}>
                {state.lastQuery ? `Nothing matches "${state.lastQuery}".` : 'Type a name or a few words and press Enter. Product code is listed before tests.'}
              </p>
            ) : (
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={CELL}>Symbol</th>
                    <th style={CELL}>Kind</th>
                    <th style={CELL}>Where</th>
                  </tr>
                </thead>
                <tbody>
                  {state.results.map((row) => (
                    <tr key={row.id} style={{ cursor: 'pointer' }} title={row.signature} onClick={() => void state.open(row.qname, 'node')}>
                      <td style={CELL}>{row.qname}</td>
                      <td style={{ ...CELL, color: 'var(--muted)' }}>{row.kind}</td>
                      <td style={CELL}>
                        {row.path}:{row.line}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </div>
  )
  return docked ? (
    body
  ) : (
    <div role="dialog" aria-modal="true" aria-label="Code Graph" className="fixed inset-0 z-50 grid place-items-center bg-black/40">
      <div className="h-[min(800px,92vh)] w-[min(1100px,96vw)] overflow-hidden rounded-lg border bg-background">{body}</div>
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'code-graph', views: { 'code-graph': CodeGraph } }

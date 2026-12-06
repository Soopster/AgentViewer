'use client'

// Web entry for the Code Graph plugin: its own chunk, loaded on first open.
import { useEffect, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import type { CodeGraphHotSpot } from '@/lib/plugins/codeGraph'
import { useCodeGraphView, type GraphReportTool } from '../useCodeGraphView'

type Tab = 'status' | 'hot' | 'search'
const TABS: Array<{ id: Tab; label: string }> = [{ id: 'status', label: 'Status' }, { id: 'hot', label: 'Hot spots' }, { id: 'search', label: 'Search' }]
const REPORTS: GraphReportTool[] = ['node', 'callers', 'callees', 'impact']
const CELL: React.CSSProperties = { padding: '4px 8px', textAlign: 'left', whiteSpace: 'nowrap' }

function CodeGraph({ services, placement, close }: WebPluginViewProps) {
  const cwd = services.repository!.cwd
  const state = useCodeGraphView(services['code-graph']!, cwd)
  const [tab, setTab] = useState<Tab>('status')
  const [query, setQuery] = useState('')
  const docked = placement !== 'overlay'
  useEffect(() => {
    if (docked) return undefined
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docked, close])

  const status = state.status
  const rows = tab === 'hot' ? state.hotSpots ?? [] : state.results
  const body = (
    <div data-plugin-view="code-graph" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        {TABS.map(entry => <button key={entry.id} type="button" aria-pressed={entry.id === tab} onClick={() => setTab(entry.id)}
          style={{ fontSize: 12, padding: '3px 10px', borderRadius: 999, cursor: 'pointer', border: '1px solid var(--border)', background: entry.id === tab ? 'var(--surface-3)' : 'transparent', color: 'inherit' }}>{entry.label}</button>)}
        <span style={{ flex: 1 }} />
        <button type="button" disabled={Boolean(state.busy)} onClick={() => void state.sync(false)} style={{ fontSize: 12 }}>Sync</button>
        <button type="button" disabled={Boolean(state.busy)} onClick={() => void state.sync(true)} style={{ fontSize: 12 }}>Rebuild</button>
      </div>
      <div style={{ padding: '8px 14px', fontSize: 12, color: 'var(--muted)' }}>
        {status ? `${status.files} files · ${status.symbols} symbols · ${status.edges} links (${status.heuristicEdges} by name only)${status.unindexedTotal ? ` · ${status.unindexedTotal} not indexed` : ''}` : state.busy ?? ''}
        {state.error ? <span role="alert" style={{ color: 'var(--red)', marginLeft: 8 }}>{state.error}</span> : null}
        {state.busy && status ? <span style={{ marginLeft: 8 }}>{state.busy}</span> : null}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '0 14px 14px' }}>
        {state.report ? <div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
            <button type="button" onClick={state.closeReport} style={{ fontSize: 12 }}>← Back</button>
            <strong style={{ fontSize: 13 }}>{state.report.symbol}</strong>
            {REPORTS.map(tool => <button key={tool} type="button" aria-pressed={tool === state.report!.tool} onClick={() => void state.open(state.report!.symbol, tool)} style={{ fontSize: 12 }}>{tool}</button>)}
          </div>
          <pre style={{ fontSize: 12, whiteSpace: 'pre-wrap', margin: 0 }}>{state.report.text}</pre>
        </div>
          : tab === 'status' ? <div style={{ fontSize: 13 }}>
            <p>Languages: {status ? Object.entries(status.languages).map(([name, count]) => `${name} ${count}`).join(', ') || 'none' : '…'}</p>
            <p style={{ color: 'var(--muted)' }}>{status?.indexedAt ? `Indexed ${new Date(status.indexedAt).toLocaleString()}` : 'Not indexed yet. Press Sync.'}</p>
            {status?.unindexed.length ? <><p>Callers inside these files are unknown, not absent:</p><ul>{status.unindexed.map(file => <li key={file.path}>{file.path} — {file.status}{file.reason ? ` (${file.reason})` : ''}</li>)}</ul></> : null}
          </div>
          : <>
            {tab === 'search' ? <input aria-label="Search symbols" placeholder="Symbol name" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void state.search(query) }} style={{ width: '100%', margin: '8px 0', padding: 6 }} /> : null}
            {rows.length === 0 ? <p style={{ fontSize: 13, color: 'var(--muted)' }}>{tab === 'search' ? 'Type a name and press Enter.' : 'No links indexed yet.'}</p>
              : <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                <thead><tr><th style={CELL}>Symbol</th><th style={CELL}>Where</th>{tab === 'hot' ? <><th style={CELL}>Users</th><th style={CELL}>Agent-written</th><th style={CELL}>Model</th></> : null}</tr></thead>
                <tbody>{rows.map(row => {
                  const spot = 'dependents' in row ? (row as CodeGraphHotSpot) : null
                  return <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => void state.open(row.qname, 'node')}>
                    <td style={CELL}>{row.qname} <span style={{ color: 'var(--muted)' }}>[{row.kind}]</span></td>
                    <td style={CELL}>{row.path}:{row.line}</td>
                    {spot ? <><td style={CELL}>{spot.dependents}</td><td style={CELL}>{spot.agentShare === null ? '?' : `${Math.round(spot.agentShare * 100)}%`}</td><td style={CELL}>{spot.model ?? ''}</td></> : null}
                  </tr>
                })}</tbody>
              </table>}
          </>}
      </div>
    </div>
  )
  return docked ? body : <div role="dialog" aria-modal="true" aria-label="Code Graph" className="fixed inset-0 z-50 grid place-items-center bg-black/40"><div className="h-[min(800px,92vh)] w-[min(1100px,96vw)] overflow-hidden rounded-lg border bg-background">{body}</div></div>
}

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'code-graph', views: { 'code-graph': CodeGraph } }

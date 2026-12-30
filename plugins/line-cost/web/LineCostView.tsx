'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { costLabel, coverageNote, keptShare, sortFileCosts, SORT_LABELS, type LineCostSort } from '@/lib/lineCost/format'
import { groupFiles } from '@/lib/lineCost/groups'
import type { LineCostReport } from '@/lib/lineCost/model'
import type { PluginLineCostService } from '@/lib/plugins/lineCost'

type Mode = 'files' | 'dirs' | 'models'
type Row = { key: string; label: string; spent: number; surviving: number; discarded: number; rewrites: number | null; unpriced: number; model: string | null }
const MODES: { id: Mode; label: string }[] = [
  { id: 'files', label: 'Files' },
  { id: 'dirs', label: 'Directories' },
  { id: 'models', label: 'Models' },
]
const SORTS: LineCostSort[] = ['spent', 'discarded', 'rewrites']
const CELL: React.CSSProperties = { padding: '4px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

/** The same report the TUI draws: spend per file, directory or model, with what could not be priced said out loud. */
export function LineCostView({ service, cwd, docked, onClose }: { service: PluginLineCostService; cwd: string | null; docked: boolean; onClose: () => void }) {
  const [report, setReport] = useState<LineCostReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('files')
  const [sort, setSort] = useState<LineCostSort>('spent')
  const [reload, setReload] = useState(0)
  const serviceRef = useRef(service)
  serviceRef.current = service

  useEffect(() => {
    const controller = new AbortController()
    setError(null)
    serviceRef.current
      .report(cwd, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setReport(next)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not read the cost of code')
      })
    return () => controller.abort()
  }, [cwd, reload])

  useEffect(() => {
    if (docked) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docked, onClose])

  const rows = useMemo<Row[]>(() => {
    if (!report) return []
    if (mode === 'models')
      return report.models.map((model) => ({
        key: model.model,
        label: `${model.model} (${model.files} files)`,
        spent: model.spent,
        surviving: model.surviving,
        discarded: Math.max(0, model.spent - model.surviving),
        rewrites: null,
        unpriced: 0,
        model: null,
      }))
    if (mode === 'dirs')
      return sortFileCosts(
        groupFiles(report.files, 2).map((group) => ({ ...group, path: group.key })),
        sort,
      ).map((group) => ({
        key: group.key,
        label: `${group.key} (${group.files})`,
        spent: group.spent,
        surviving: group.surviving,
        discarded: group.discarded,
        rewrites: group.rewrites,
        unpriced: group.unpricedEdits,
        model: group.topModel,
      }))
    return sortFileCosts(report.files, sort).map((file) => ({
      key: file.path,
      label: file.exists ? file.path : `${file.path} (gone)`,
      spent: file.spent,
      surviving: file.surviving,
      discarded: file.discarded,
      rewrites: file.rewrites,
      unpriced: file.unpricedEdits,
      model: file.topModel,
    }))
  }, [report, mode, sort])

  const totals = report?.totals
  const body = (
    <div
      data-plugin-view="line-cost"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        {MODES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setMode(entry.id)}
            aria-pressed={entry.id === mode}
            style={{
              fontSize: 12,
              padding: '3px 10px',
              borderRadius: 999,
              cursor: 'pointer',
              border: '1px solid var(--border)',
              background: entry.id === mode ? 'var(--surface-3)' : 'transparent',
              color: entry.id === mode ? 'var(--text)' : 'var(--text-2)',
              fontWeight: entry.id === mode ? 600 : 400,
            }}
          >
            {entry.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        {mode !== 'models' ? (
          <select aria-label="Order" value={sort} onChange={(event) => setSort(event.target.value as LineCostSort)} style={{ fontSize: 12 }}>
            {SORTS.map((entry) => (
              <option key={entry} value={entry}>
                {SORT_LABELS[entry]}
              </option>
            ))}
          </select>
        ) : null}
        <button type="button" onClick={() => setReload((value) => value + 1)} style={{ fontSize: 12 }}>
          Refresh
        </button>
        {!docked ? (
          <button type="button" aria-label="Close" onClick={onClose} style={{ fontSize: 12 }}>
            ✕
          </button>
        ) : null}
      </div>
      {report && totals ? (
        <div style={{ padding: '10px 16px 6px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: 14 }}>
            <strong style={{ color: 'var(--accent)' }}>{costLabel(totals.spent)}</strong> on edits · <strong>{costLabel(totals.surviving)}</strong> still in the
            code ({keptShare(totals.surviving, totals.spent)}) · {costLabel(totals.discarded)} thrown away · {costLabel(totals.unattributed)} on turns with no
            edit
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4 }}>{coverageNote(report)}</div>
        </div>
      ) : null}
      <div style={{ flex: 1, overflow: 'auto', fontSize: 13 }}>
        {error ? (
          <div role="alert" style={{ color: 'var(--red, #f85149)', padding: 16 }}>
            {error}
          </div>
        ) : !report ? (
          <div style={{ color: 'var(--text-2)', padding: 16 }}>Reading the index…</div>
        ) : rows.length === 0 ? (
          <div style={{ color: 'var(--text-2)', padding: 16 }}>No agent session recorded an edit in this repository.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ position: 'sticky', top: 0, background: 'var(--surface-2)', color: 'var(--text-2)', fontSize: 12 }}>
              <tr>
                <th style={{ ...CELL, textAlign: 'left' }}>{mode === 'models' ? 'Model' : mode === 'dirs' ? 'Directory' : 'File'}</th>
                <th style={CELL}>Spent</th>
                <th style={CELL}>Kept</th>
                <th style={CELL}>Thrown away</th>
                {mode !== 'models' ? (
                  <>
                    <th style={CELL}>Rewrites</th>
                    <th style={{ ...CELL, textAlign: 'left' }}>Mostly</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const priced = row.spent > 0 || row.unpriced === 0
                return (
                  <tr key={row.key} style={{ borderTop: '1px solid var(--border)' }}>
                    <td
                      style={{
                        ...CELL,
                        textAlign: 'left',
                        whiteSpace: 'normal',
                        wordBreak: 'break-all',
                        fontFamily: 'var(--font-mono, monospace)',
                        fontSize: 12,
                      }}
                    >
                      {row.label}
                    </td>
                    {priced ? (
                      <>
                        <td style={CELL}>{costLabel(row.spent)}</td>
                        <td style={CELL}>{keptShare(row.surviving, row.spent)}</td>
                        <td style={CELL}>{costLabel(row.discarded)}</td>
                      </>
                    ) : (
                      <td colSpan={3} style={{ ...CELL, color: 'var(--text-2)' }} title="Its turns carry no token usage: unpriced, not free">
                        usage not recorded
                      </td>
                    )}
                    {mode !== 'models' ? (
                      <>
                        <td style={CELL}>{row.rewrites || ''}</td>
                        <td style={{ ...CELL, textAlign: 'left', color: 'var(--text-2)' }}>{row.model ?? ''}</td>
                      </>
                    ) : null}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
  if (docked) return body
  return (
    <div
      role="dialog"
      aria-label="Cost of code"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(980px, calc(100vw - 32px))',
          height: 'min(760px, calc(100vh - 48px))',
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

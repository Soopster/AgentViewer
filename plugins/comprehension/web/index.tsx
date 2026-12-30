'use client'

// Web entry for Comprehension debt: its own chunk, loaded on first open.
import { useEffect, useMemo, useRef, useState } from 'react'
import { groupComprehension, unseenShare, type ComprehensionReport } from '@/lib/comprehension/model'
import type { PluginComprehensionService } from '@/lib/plugins/comprehension'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'

const CELL: React.CSSProperties = { padding: '4px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

function shareColor(unseen: number, total: number): string {
  if (unseen === 0) return 'var(--green, #3fb950)'
  const share = total ? unseen / total : 0
  return share >= 0.75 ? 'var(--red, #f85149)' : share >= 0.25 ? 'var(--amber, #d29922)' : 'var(--text)'
}

export function ComprehensionView({
  service,
  cwd,
  docked,
  onClose,
}: {
  service: PluginComprehensionService
  cwd: string | null
  docked: boolean
  onClose: () => void
}) {
  const [report, setReport] = useState<ComprehensionReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dirs, setDirs] = useState(false)
  const [armed, setArmed] = useState<string | null>(null)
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
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not read comprehension')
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

  const rows = useMemo(() => {
    if (!report) return []
    if (dirs)
      return groupComprehension(report.files, 2).map((group) => ({
        key: group.key,
        label: `${group.key} (${group.files})`,
        agentLines: group.agentLines,
        unseenLines: group.unseenLines,
        path: null as string | null,
        runs: '',
      }))
    return report.files.map((file) => ({
      key: file.path,
      label: file.path,
      agentLines: file.agentLines,
      unseenLines: file.unseenLines,
      path: file.path,
      runs: file.unseenRuns
        .slice(0, 3)
        .map((run) => (run.start === run.end ? `L${run.start + 1}` : `L${run.start + 1}-${run.end + 1}`))
        .join(', '),
    }))
  }, [report, dirs])

  const markRead = async (rel: string) => {
    if (!report) return
    if (armed !== rel) {
      setArmed(rel)
      return
    }
    setArmed(null)
    await service.markRead(`${report.repoRoot}/${rel}`).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
    setReload((value) => value + 1)
  }

  const totals = report?.totals
  const body = (
    <div
      data-plugin-view="comprehension"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            onClick={() => setDirs(value)}
            aria-pressed={dirs === value}
            style={{
              fontSize: 12,
              padding: '3px 10px',
              borderRadius: 999,
              cursor: 'pointer',
              border: '1px solid var(--border)',
              background: dirs === value ? 'var(--surface-3)' : 'transparent',
              color: dirs === value ? 'var(--text)' : 'var(--text-2)',
              fontWeight: dirs === value ? 600 : 400,
            }}
          >
            {value ? 'Directories' : 'Files'}
          </button>
        ))}
        <span style={{ flex: 1 }} />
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
            <strong style={{ color: shareColor(totals.unseenLines, totals.agentLines) }}>{totals.unseenLines.toLocaleString()}</strong> of{' '}
            {totals.agentLines.toLocaleString()} agent-written lines have never been on a person&apos;s screen (
            {unseenShare(totals.unseenLines, totals.agentLines)}).
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4 }}>
            {totals.filesFullyUnseen} of {totals.files} files not read at all. Lines count as read when they stay on screen in the editor or an open edit card,
            or when a file is marked read.
          </div>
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
          <div style={{ color: 'var(--text-2)', padding: 16 }}>No code in this repository is attributed to an agent session.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ position: 'sticky', top: 0, background: 'var(--surface-2)', color: 'var(--text-2)', fontSize: 12 }}>
              <tr>
                <th style={{ ...CELL, textAlign: 'left' }}>{dirs ? 'Directory' : 'File'}</th>
                <th style={CELL}>Unread</th>
                <th style={CELL}>Of</th>
                <th style={CELL}>Share</th>
                {!dirs ? (
                  <>
                    <th style={{ ...CELL, textAlign: 'left' }}>Unread at</th>
                    <th style={CELL} />
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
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
                  <td style={{ ...CELL, color: shareColor(row.unseenLines, row.agentLines) }}>{row.unseenLines}</td>
                  <td style={{ ...CELL, color: 'var(--text-2)' }}>{row.agentLines}</td>
                  <td style={{ ...CELL, color: shareColor(row.unseenLines, row.agentLines) }}>{unseenShare(row.unseenLines, row.agentLines)}</td>
                  {!dirs ? (
                    <>
                      <td style={{ ...CELL, textAlign: 'left', color: 'var(--text-2)', fontFamily: 'var(--font-mono, monospace)', fontSize: 12 }}>
                        {row.runs}
                      </td>
                      <td style={CELL}>
                        {row.path && row.unseenLines > 0 ? (
                          <button type="button" onClick={() => void markRead(row.path!)} style={{ fontSize: 11 }}>
                            {armed === row.path ? 'Click again to mark read' : 'Mark read'}
                          </button>
                        ) : null}
                      </td>
                    </>
                  ) : null}
                </tr>
              ))}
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
      aria-label="Comprehension debt"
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

function ComprehensionSurface({ services, placement, close }: WebPluginViewProps) {
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  return <ComprehensionView service={services.comprehension!} cwd={cwd} docked={placement !== 'overlay'} onClose={close} />
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'comprehension',
  views: { comprehension: ComprehensionSurface },
}

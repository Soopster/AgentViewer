// State shared by the TUI and Web Code Graph views: status, hot spots, search and one symbol's report.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CodeGraphStatus } from '../../lib/codeGraph/types'
import type { CodeGraphHotSpot, CodeGraphService, CodeGraphSymbolRow } from '../../lib/plugins/codeGraph'

export type GraphReportTool = 'node' | 'callers' | 'callees' | 'impact'
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function useCodeGraphView(service: CodeGraphService, cwd: string) {
  const [status, setStatus] = useState<CodeGraphStatus | null>(null)
  const [hotSpots, setHotSpots] = useState<CodeGraphHotSpot[] | null>(null)
  const [results, setResults] = useState<CodeGraphSymbolRow[]>([])
  const [report, setReport] = useState<{ symbol: string; tool: GraphReportTool; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>('Reading the index…')
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true), generation = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const run = useCallback(async <T,>(label: string, work: () => Promise<T>, done: (value: T) => void) => {
    const mine = ++generation.current
    setBusy(label); setError(null)
    try { const value = await work(); if (alive.current && mine === generation.current) done(value) }
    catch (cause) { if (alive.current && mine === generation.current) setError(message(cause)) }
    finally { if (alive.current && mine === generation.current) setBusy(null) }
  }, [])

  const refresh = useCallback(() => run('Reading the index…', async () => ({ status: await service.status(cwd), hot: await service.hotSpots(cwd).catch(() => []) }), value => { setStatus(value.status); setHotSpots(value.hot) }), [run, service, cwd])
  useEffect(() => { void refresh() }, [refresh])

  return {
    status, hotSpots, results, report, busy, error, refresh,
    sync: (force = false) => run(force ? 'Rebuilding the index…' : 'Syncing…', () => service.sync(cwd, force), () => { void refresh() }),
    search: (query: string) => query.trim() ? run('Searching…', () => service.search(cwd, query.trim()), setResults) : (setResults([]), Promise.resolve()),
    open: (symbol: string, tool: GraphReportTool) => run('Reading…', () => service.report(cwd, tool, symbol), text => setReport({ symbol, tool, text })),
    closeReport: () => setReport(null),
  }
}
export type CodeGraphViewState = ReturnType<typeof useCodeGraphView>

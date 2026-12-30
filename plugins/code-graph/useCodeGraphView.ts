// State shared by the TUI and Web Code Graph views: status, hot spots, search and one symbol's report.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CodeGraphStatus } from '../../lib/codeGraph/types'
import type { CodeGraphHotSpot, CodeGraphOverview, CodeGraphService, CodeGraphSymbolRow } from '../../lib/plugins/codeGraph'

export type GraphReportTool = 'node' | 'callers' | 'callees' | 'impact'
type Channel = 'sync' | 'read'
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function useCodeGraphView(service: CodeGraphService, cwd: string) {
  const [status, setStatus] = useState<CodeGraphStatus | null>(null)
  const [overview, setOverview] = useState<CodeGraphOverview | null>(null)
  const [hotSpots, setHotSpots] = useState<CodeGraphHotSpot[] | null>(null)
  const [includeTests, setIncludeTests] = useState(false)
  const [kind, setKind] = useState('')
  const [lastQuery, setLastQuery] = useState('')
  const [results, setResults] = useState<CodeGraphSymbolRow[]>([])
  const [report, setReport] = useState<{ symbol: string; tool: GraphReportTool; text: string } | null>(null)
  const [labels, setLabels] = useState<Record<Channel, string | null>>({ sync: null, read: 'Reading the index…' })
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true),
    generations = useRef<Record<Channel, number>>({ sync: 0, read: 0 })
  // A sync is shown while it runs, otherwise whatever is being read.
  const busy = labels.sync ?? labels.read
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Reads supersede reads and syncs supersede syncs, never each other: a search typed while a sync runs must not
  // drop the refresh the sync ends with.
  const run = useCallback(async <T>(channel: Channel, label: string, work: () => Promise<T>, done: (value: T) => void) => {
    const mine = ++generations.current[channel]
    const current = () => alive.current && mine === generations.current[channel]
    setLabels((previous) => ({ ...previous, [channel]: label }))
    setError(null)
    try {
      const value = await work()
      if (current()) done(value)
    } catch (cause) {
      if (current()) setError(message(cause))
    } finally {
      if (current()) setLabels((previous) => ({ ...previous, [channel]: null }))
    }
  }, [])

  const refresh = useCallback(
    () =>
      run(
        'read',
        'Reading the index…',
        async () => ({
          status: await service.status(cwd),
          hot: await service.hotSpots(cwd, undefined, { includeTests }).catch(() => []),
          overview: await service.overview(cwd).catch(() => null),
        }),
        (value) => {
          setStatus(value.status)
          setHotSpots(value.hot)
          setOverview(value.overview)
        },
      ),
    [run, service, cwd, includeTests],
  )
  useEffect(() => {
    void refresh()
  }, [refresh])

  return {
    status,
    overview,
    hotSpots,
    results,
    report,
    busy,
    error,
    refresh,
    sync: (force = false) =>
      run(
        'sync',
        force ? 'Rebuilding the index…' : 'Syncing…',
        () => service.sync(cwd, force),
        () => {
          void refresh()
        },
      ),
    includeTests,
    setIncludeTests,
    kind,
    lastQuery,
    search: (query: string, withKind: string = kind) => {
      setLastQuery(query.trim())
      return query.trim()
        ? run('read', 'Searching…', () => service.search(cwd, query.trim(), undefined, withKind || undefined), setResults)
        : (setResults([]), Promise.resolve())
    },
    setKind: (next: string) => {
      setKind(next)
      if (lastQuery) void run('read', 'Searching…', () => service.search(cwd, lastQuery, undefined, next || undefined), setResults)
    },
    open: (symbol: string, tool: GraphReportTool) =>
      run(
        'read',
        'Reading…',
        () => service.report(cwd, tool, symbol),
        (text) => setReport({ symbol, tool, text }),
      ),
    closeReport: () => setReport(null),
  }
}
export type CodeGraphViewState = ReturnType<typeof useCodeGraphView>

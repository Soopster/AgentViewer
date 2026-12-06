import type { CodeGraphService } from '../../../lib/plugins/codeGraph'
import { syncCodeGraphInWorker } from './codeGraphWorkerClient'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'

// Loaded on first use: the graph brings tree-sitter and SQLite, which nothing needs at boot.
const native = async () => (await import('../../../lib/codeGraph/service')).nativeCodeGraph
const get = async <T,>(query: Record<string, string>, signal?: AbortSignal) => (await remoteJson<{ result: T }>(`/api/code-graph?${new URLSearchParams(query)}`, { signal })).result

export const tuiCodeGraph: CodeGraphService = {
  // The view's own syncs run in a worker; the on-thread `if-stale` sync inside `status` is then a no-op.
  status: async (cwd, signal) => {
    if (isRemoteAttached()) return get({ cwd, view: 'status' }, signal)
    const { codeGraphStatus, SYNC_STALE_MS } = await import('../../../lib/codeGraph/index')
    const current = await codeGraphStatus(cwd, { sync: 'never' })
    if (!current.indexed || !current.indexedAt || Date.now() - current.indexedAt > SYNC_STALE_MS) await syncCodeGraphInWorker(cwd, false, signal)
    return codeGraphStatus(cwd, { sync: 'never' })
  },
  sync: async (cwd, force, signal) => isRemoteAttached()
    ? (await remoteJson<{ result: Awaited<ReturnType<CodeGraphService['sync']>> }>('/api/code-graph', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, action: 'sync', force }), signal })).result
    : syncCodeGraphInWorker(cwd, force === true, signal),
  overview: async (cwd, signal) => isRemoteAttached() ? get({ cwd, view: 'overview' }, signal) : (await native()).overview(cwd, signal),
  search: async (cwd, query, signal, kind) => isRemoteAttached() ? get({ cwd, view: 'search', query, ...(kind ? { kind } : {}) }, signal) : (await native()).search(cwd, query, signal, kind),
  report: async (cwd, tool, symbol, signal) => isRemoteAttached() ? get({ cwd, view: 'report', tool, symbol }, signal) : (await native()).report(cwd, tool, symbol, signal),
  hotSpots: async (cwd, signal, options) => isRemoteAttached() ? get({ cwd, view: 'hotspots', ...(options?.includeTests ? { tests: '1' } : {}) }, signal) : (await native()).hotSpots(cwd, signal, options),
}

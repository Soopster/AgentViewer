// Code Graph as a plugin service. Browser-safe types only; the TUI reads in process, the Web through /api/code-graph.
import type { CodeGraphStatus, NodeKind } from '../codeGraph/types'

export type CodeGraphSymbolRow = { id: string; qname: string; kind: NodeKind; path: string; line: number; signature: string }
export type CodeGraphHotSpot = CodeGraphSymbolRow & {
  dependents: number
  /** Share of the symbol's lines an agent wrote (0-1); null when provenance could not attribute the file. */
  agentShare: number | null
  model: string | null
  sessionTitle: string | null
}
export type CodeGraphSyncSummary = { parsed: number; removed: number; durationMs: number }

export type CodeGraphService = {
  readonly status: (cwd: string, signal?: AbortSignal) => Promise<CodeGraphStatus>
  /** Index or refresh the checkout holding `cwd`. Changed files only unless `force`. */
  readonly sync: (cwd: string, force?: boolean, signal?: AbortSignal) => Promise<CodeGraphSyncSummary>
  readonly search: (cwd: string, query: string, signal?: AbortSignal) => Promise<CodeGraphSymbolRow[]>
  /** What an agent would be told: `node`, `callers`, `callees` or `impact` for one symbol, as text. */
  readonly report: (cwd: string, tool: 'node' | 'callers' | 'callees' | 'impact', symbol: string, signal?: AbortSignal) => Promise<string>
  readonly hotSpots: (cwd: string, signal?: AbortSignal) => Promise<CodeGraphHotSpot[]>
}

// Code Graph as a plugin service. Browser-safe types only; the TUI reads in process, the Web through /api/code-graph.
import type { CodeGraphStatus, NodeKind } from '../codeGraph/types'

export type CodeGraphSymbolRow = { id: string; qname: string; kind: NodeKind; path: string; line: number; signature: string }
export type CodeGraphHotSpot = CodeGraphSymbolRow & {
  dependents: number
  /** Different files holding a scope-resolved caller. */
  files: number
  /** Share of the symbol's lines an agent wrote (0-1); null when provenance could not attribute the file. */
  agentShare: number | null
  model: string | null
  sessionTitle: string | null
}
/** What the repository is made of, for the landing view: where the code is and how much of it is understood. */
export type CodeGraphOverview = {
  languages: Array<{ language: string; files: number; symbols: number }>
  /** Top-level areas (two path segments deep, or one for a shallow tree), largest first. */
  areas: Array<{ path: string; files: number; symbols: number }>
  /** The codebase's natural parts, found from who calls whom (6+ files each, largest first). */
  subsystems: Array<{ label: string; files: number; symbols: number; cohesion: number; core: string[] }>
  /** Files whose symbols could be read, as a share of the files in the index. */
  parsedShare: number
}
export type CodeGraphSyncSummary = { parsed: number; removed: number; durationMs: number }

export type CodeGraphService = {
  readonly status: (cwd: string, signal?: AbortSignal) => Promise<CodeGraphStatus>
  /** Index or refresh the checkout holding `cwd`. Changed files only unless `force`. */
  readonly sync: (cwd: string, force?: boolean, signal?: AbortSignal) => Promise<CodeGraphSyncSummary>
  readonly overview: (cwd: string, signal?: AbortSignal) => Promise<CodeGraphOverview>
  readonly search: (cwd: string, query: string, signal?: AbortSignal, kind?: string) => Promise<CodeGraphSymbolRow[]>
  /** What an agent would be told: `node`, `callers`, `callees` or `impact` for one symbol, as text. */
  readonly report: (cwd: string, tool: 'node' | 'callers' | 'callees' | 'impact', symbol: string, signal?: AbortSignal) => Promise<string>
  readonly hotSpots: (cwd: string, signal?: AbortSignal, options?: { includeTests?: boolean }) => Promise<CodeGraphHotSpot[]>
}

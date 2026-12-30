// Browser-safe types for the Code Graph. Nothing here may import Node modules.

export type CodeGraphLanguage = 'typescript' | 'tsx' | 'javascript' | 'csharp' | 'python' | 'go' | 'rust'

export type NodeKind =
  | 'file'
  | 'namespace'
  | 'class'
  | 'struct'
  | 'record'
  | 'interface'
  | 'enum'
  | 'enum_member'
  | 'type_alias'
  | 'function'
  | 'method'
  | 'constructor'
  | 'property'
  | 'field'
  | 'constant'

export type EdgeKind = 'contains' | 'imports' | 'calls' | 'extends' | 'implements'

/** What a reference was written as. Both `call` and `new` resolve to a `calls` edge. */
export type RefKind = 'call' | 'new' | 'extends' | 'implements'

export type GraphNode = {
  id: string
  path: string
  kind: NodeKind
  name: string
  /** Dotted name: `Ns.Type.Member` (C#) or `Class.member` (TS). Declarations of a partial type share it. */
  qname: string
  /** Qualified name of the enclosing type, when there is one. */
  container: string
  /** C# namespace the declaration sits in; empty for TS. */
  ns: string
  line: number
  endLine: number
  signature: string
  /** Parameter count for callables, -1 otherwise. */
  arity: number
  exported: boolean
}

/** A name written in the code that has not been resolved yet. */
export type GraphRef = {
  path: string
  fromId: string
  kind: RefKind
  name: string
  /** The expression the member was reached through: `svc` in `svc.Do()`, `this`, a type name. */
  qualifier: string
  arity: number
  line: number
}

export type FileImport = {
  path: string
  /** TS: the module specifier. C#: the namespace (or type, for `using static`). */
  spec: string
  /** Alias or default-import local name; empty when none. */
  alias: string
  /** Named imports `{ a as b }`: local name → exported name. */
  names: Record<string, string>
  isStatic: boolean
  /** TS only: the repository file `spec` resolved to, when it is one. */
  resolvedPath: string
}

export type ExtractedFile = {
  nodes: GraphNode[]
  refs: GraphRef[]
  imports: FileImport[]
  /** True when the grammar reported syntax errors; the symbols found are still kept. */
  hadSyntaxErrors: boolean
}

export type GraphEdge = {
  fromId: string
  toId: string
  kind: EdgeKind
  /** Resolved by name rather than by scope: shown differently and counted in impact results. */
  heuristic: boolean
  line: number
}

export type FileStatus = 'ok' | 'syntax-errors' | 'failed' | 'skipped'

export type CodeGraphStatus = {
  root: string
  indexed: boolean
  files: number
  symbols: number
  edges: number
  heuristicEdges: number
  languages: Record<string, number>
  /** Files that were not parsed cleanly, with why. Their callers are unknown, never zero. */
  unindexed: Array<{ path: string; status: FileStatus; reason: string }>
  unindexedTotal: number
  indexedAt: number | null
  schemaVersion: number
}

export type SymbolHit = { node: GraphNode; score: number }

export type ImpactResult = {
  symbol: string
  affected: Array<{ node: GraphNode; depth: number; heuristic: boolean }>
  heuristicHops: number
  /** Files this symbol's callers could not be read from. */
  unknownFiles: string[]
  truncated: boolean
}

export const CODE_GRAPH_SCHEMA_VERSION = 1

/** An index older than this is synced before it is read. */
export const SYNC_STALE_MS = 5_000

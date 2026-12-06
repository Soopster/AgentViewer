// The Code Graph plugin service, in process. Shared by the TUI shim and the /api/code-graph route.
import type { CodeGraphHotSpot, CodeGraphService, CodeGraphSymbolRow } from '../plugins/codeGraph'
import { codeGraphStatus, readyCodeGraph, searchSymbols, syncCodeGraph } from './index'
import { authorshipOf } from './provenanceJoin'
import { runCodeGraphTool } from './tools'
import type { GraphNode } from './types'

const HOT_SPOT_LIMIT = 25
const row = (node: GraphNode): CodeGraphSymbolRow => ({ id: node.id, qname: node.qname, kind: node.kind, path: node.path, line: node.line, signature: node.signature })

export const nativeCodeGraph: CodeGraphService = {
  async status(cwd, signal) { signal?.throwIfAborted(); return codeGraphStatus(cwd, { sync: 'if-stale' }) },
  async sync(cwd, force, signal) {
    signal?.throwIfAborted()
    const result = await syncCodeGraph(cwd, { force })
    return { parsed: result.parsed, removed: result.removed, durationMs: result.durationMs }
  },
  async search(cwd, query, signal) {
    signal?.throwIfAborted()
    const { store } = await readyCodeGraph(cwd)
    return searchSymbols(store, query, { limit: 60 }).map(hit => row(hit.node))
  },
  report: (cwd, tool, symbol, signal) => { signal?.throwIfAborted(); return runCodeGraphTool(tool, { symbol }, cwd) },
  async hotSpots(cwd, signal) {
    signal?.throwIfAborted()
    const { root, store } = await readyCodeGraph(cwd)
    const spots = store.hotSpots(HOT_SPOT_LIMIT)
    const authorship = await authorshipOf(root, spots.map(spot => spot.node))
    return spots.map<CodeGraphHotSpot>(({ node, dependents }) => {
      const author = authorship.get(node.id)
      return { ...row(node), dependents, agentShare: author?.agentShare ?? null, model: author?.model ?? null, sessionTitle: author?.sessionTitle ?? null }
    })
  },
}

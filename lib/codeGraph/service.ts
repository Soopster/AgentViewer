// The Code Graph plugin service, in process. Shared by the TUI shim and the /api/code-graph route.
import type { CodeGraphHotSpot, CodeGraphService, CodeGraphSymbolRow } from '../plugins/codeGraph'
import { codeGraphStatus, readyCodeGraph, searchSymbols, syncCodeGraph } from './index'
import { authorshipOf } from './provenanceJoin'
import { languageForPath } from './parse'
import { isTestPath } from './paths'
import { subsystemsOf } from './subsystems'
import { runCodeGraphTool } from './tools'
import type { GraphNode } from './types'

const HOT_SPOT_LIMIT = 25
const row = (node: GraphNode): CodeGraphSymbolRow => ({
  id: node.id,
  qname: node.qname,
  kind: node.kind,
  path: node.path,
  line: node.line,
  signature: node.signature,
})

export const nativeCodeGraph: CodeGraphService = {
  async status(cwd, signal) {
    signal?.throwIfAborted()
    return codeGraphStatus(cwd, { sync: 'if-stale' })
  },
  async sync(cwd, force, signal) {
    signal?.throwIfAborted()
    const result = await syncCodeGraph(cwd, { force })
    return { parsed: result.parsed, removed: result.removed, durationMs: result.durationMs }
  },
  async overview(cwd, signal) {
    signal?.throwIfAborted()
    const { store } = await readyCodeGraph(cwd)
    const symbols = store.symbolsByFile(),
      files = store.files().filter((file) => file.status !== 'skipped')
    const languages = new Map<string, { files: number; symbols: number }>(),
      areas = new Map<string, { files: number; symbols: number }>()
    const add = (map: typeof languages, key: string, count: number) => {
      const seen = map.get(key) ?? { files: 0, symbols: 0 }
      map.set(key, { files: seen.files + 1, symbols: seen.symbols + count })
    }
    for (const file of files) {
      const count = symbols.get(file.path) ?? 0,
        parts = file.path.split('/')
      add(languages, languageForPath(file.path) ?? 'other', count)
      add(areas, parts.length <= 2 ? (parts.length === 1 ? '(root)' : `${parts[0]}/`) : `${parts[0]}/${parts[1]}/`, count)
    }
    const ranked = <T extends { symbols: number }>(map: Map<string, T>) => [...map.entries()].sort((a, b) => b[1].symbols - a[1].symbols)
    return {
      languages: ranked(languages).map(([language, value]) => ({ language, ...value })),
      areas: ranked(areas)
        .slice(0, 12)
        .map(([path, value]) => ({ path, ...value })),
      subsystems: subsystemsOf(store)
        .filter((entry) => entry.files.length >= 6)
        .slice(0, 12)
        .map((entry) => ({
          label: entry.label,
          files: entry.files.length,
          symbols: entry.symbols,
          cohesion: entry.cohesion,
          core: entry.top.map((top) => top.qname),
        })),
      parsedShare: files.length ? files.filter((file) => file.status === 'ok').length / files.length : 1,
    }
  },
  async search(cwd, query, signal, kind) {
    signal?.throwIfAborted()
    const { store } = await readyCodeGraph(cwd)
    // Product code first, then tests, each keeping the ranking it had.
    const hits = searchSymbols(store, query, { limit: 80, kind: kind || undefined })
    return [...hits.filter((hit) => !isTestPath(hit.node.path)), ...hits.filter((hit) => isTestPath(hit.node.path))].slice(0, 60).map((hit) => row(hit.node))
  },
  report: (cwd, tool, symbol, signal) => {
    signal?.throwIfAborted()
    return runCodeGraphTool(tool, { symbol }, cwd)
  },
  async hotSpots(cwd, signal, options) {
    signal?.throwIfAborted()
    const { root, store } = await readyCodeGraph(cwd)
    const spots = store.hotSpots(HOT_SPOT_LIMIT, options)
    const authorship = await authorshipOf(
      root,
      spots.map((spot) => spot.node),
    )
    return spots.map<CodeGraphHotSpot>(({ node, dependents, files }) => {
      const author = authorship.get(node.id)
      return {
        ...row(node),
        dependents,
        files,
        agentShare: author?.agentShare ?? null,
        model: author?.model ?? null,
        sessionTitle: author?.sessionTitle ?? null,
      }
    })
  },
}

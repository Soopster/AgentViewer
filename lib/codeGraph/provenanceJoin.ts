// Which agent wrote a symbol: the graph's line ranges joined to the provenance index's line ownership.
// Provenance reads the working tree, so a symbol edited since its last sync is attributed by its old range.
import path from 'node:path'
import { blameFileProvenance } from '../provenance'
import type { GraphNode } from './types'

export type SymbolAuthorship = {
  /** Share of the symbol's lines an agent wrote, 0-1; null when the file could not be attributed. */
  agentShare: number | null
  session: string | null
  sessionTitle: string | null
  model: string | null
}

const NONE: SymbolAuthorship = { agentShare: null, session: null, sessionTitle: null, model: null }

export async function authorshipOf(root: string, nodes: readonly GraphNode[]): Promise<Map<string, SymbolAuthorship>> {
  const out = new Map<string, SymbolAuthorship>()
  const byFile = new Map<string, GraphNode[]>()
  for (const node of nodes) byFile.set(node.path, [...(byFile.get(node.path) ?? []), node])
  for (const [file, inFile] of byFile) {
    const blame = await blameFileProvenance({ file: path.join(root, file), cwd: root }).catch(() => null)
    for (const node of inFile) {
      if (!blame) {
        out.set(node.id, NONE)
        continue
      }
      const first = node.line - 1,
        last = Math.min(node.endLine, blame.totalLines) - 1
      const lines = Math.max(1, last - first + 1)
      let covered = 0
      const bySession = new Map<string, { lines: number; title: string; model: string | null }>()
      for (const segment of blame.segments) {
        const overlap = Math.min(segment.end, last) - Math.max(segment.start, first) + 1
        if (overlap <= 0) continue
        covered += overlap
        const key = `${segment.edit.provider}:${segment.edit.sessionId}`
        const seen = bySession.get(key)
        bySession.set(key, { lines: (seen?.lines ?? 0) + overlap, title: segment.edit.sessionTitle ?? '', model: segment.edit.model ?? seen?.model ?? null })
      }
      const top = [...bySession.entries()].sort((a, b) => b[1].lines - a[1].lines)[0]
      out.set(node.id, { agentShare: covered / lines, session: top?.[0] ?? null, sessionTitle: top?.[1].title || null, model: top?.[1].model ?? null })
    }
  }
  return out
}

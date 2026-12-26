import { buildMarkdownBlocks } from './markdownBlocks'
import { markdownCodeChunks } from './markdownStructure'
import { highlightScope, tokenizeCode } from '../../lib/codeHighlight'
import type { SimpleHighlight } from '@opentui/core'
const scope = globalThis as unknown as { onmessage: (event: MessageEvent<{ id: number; content: string; kind?: 'code' | 'highlight' | 'highlightChunks'; language?: string; highlights?: SimpleHighlight[] }>) => void; postMessage: (response: unknown, transfer?: ArrayBuffer[]) => void }
scope.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'highlight' || data.kind === 'highlightChunks') {
      const result = await tokenizeCode(data.content, data.language ?? '')
      if (!result) return scope.postMessage({ id: data.id, captures: null })
      // Send triples of start, end and scope index in one transferable buffer.
      // The renderer owns the only array of OpenTUI capture tuples.
      let count = 0
      for (const line of result.tokens) count += line.length
      const offsets = new Uint32Array(count * 3)
      const scopes: string[] = []
      const indexes = new Map<string, number>()
      // Ordinary lexer tokens are disjoint and ordered. Only the fallback
      // parser's overlapping or concealed ranges require general partitioning.
      let sliceable = data.kind === 'highlightChunks'
      let used = 0
      for (const line of result.tokens) for (const token of line) {
        if (!token.color) continue
        let index = indexes.get(token.color)
        if (index === undefined) {
          const name = highlightScope(token.color)
          index = name && name !== 'foreground' ? scopes.push(name) - 1 : -1
          indexes.set(token.color, index)
        }
        if (index < 0) continue
        if (sliceable && (scopes[index]!.startsWith('conceal') || (used && token.offset < offsets[used - 2]!))) sliceable = false
        offsets[used++] = token.offset
        offsets[used++] = token.offset + token.content.length
        offsets[used++] = index
      }
      const chunks = sliceable ? markdownCodeChunks(data.content, 32) : undefined
      scope.postMessage({ id: data.id, chunks, captures: { offsets: offsets.subarray(0, used), scopes } }, [offsets.buffer])
    } else scope.postMessage(data.kind === 'code' ? { id: data.id, chunks: markdownCodeChunks(data.content, 32, data.highlights) } : { id: data.id, blocks: buildMarkdownBlocks(data.content) })
  } catch (error) { scope.postMessage({ id: data.id, error: String(error) }) }
}

import { buildMarkdownBlocks } from './markdownBlocks'
import { markdownCodeChunks } from './markdownStructure'
import { highlightScope, tokenizeCode } from '../../lib/codeHighlight'
import type { HighlightPart } from './markdownBlocksWorkerClient'
import type { SimpleHighlight } from '@opentui/core'
type Request = {
  id: number
  content: string
  kind?: 'code' | 'highlight' | 'highlightChunks' | 'highlightParts'
  language?: string
  parts?: HighlightPart[]
  highlights?: SimpleHighlight[]
}
type Tokens = NonNullable<Awaited<ReturnType<typeof tokenizeCode>>>['tokens']
const scope = globalThis as unknown as { onmessage: (event: MessageEvent<Request>) => void; postMessage: (response: unknown, transfer?: ArrayBuffer[]) => void }

/** Triples of start, end and scope index in one transferable buffer. The renderer owns the only array of
 * OpenTUI capture tuples. */
function pack(texts: ReadonlyArray<{ tokens: Tokens; base: number }>) {
  let count = 0
  for (const { tokens } of texts) for (const line of tokens) count += line.length
  const offsets = new Uint32Array(count * 3)
  const scopes: string[] = []
  const indexes = new Map<string, number>()
  // Ordinary lexer tokens are disjoint and ordered. Only the fallback
  // parser's overlapping or concealed ranges require general partitioning.
  let ordered = true
  let used = 0
  for (const { tokens, base } of texts)
    for (const line of tokens)
      for (const token of line) {
        if (!token.color) continue
        let index = indexes.get(token.color)
        if (index === undefined) {
          const name = highlightScope(token.color)
          index = name && name !== 'foreground' ? scopes.push(name) - 1 : -1
          indexes.set(token.color, index)
        }
        if (index < 0) continue
        const start = base + token.offset
        if (ordered && (scopes[index]!.startsWith('conceal') || (used && start < offsets[used - 2]!))) ordered = false
        offsets[used++] = start
        offsets[used++] = start + token.content.length
        offsets[used++] = index
      }
  return { offsets: offsets.subarray(0, used), scopes, ordered }
}

scope.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'highlight' || data.kind === 'highlightChunks') {
      const result = await tokenizeCode(data.content, data.language ?? '')
      if (!result) return scope.postMessage({ id: data.id, captures: null })
      const { offsets, scopes, ordered } = pack([{ tokens: result.tokens, base: 0 }])
      const chunks = data.kind === 'highlightChunks' && ordered ? markdownCodeChunks(data.content, 32) : undefined
      scope.postMessage({ id: data.id, chunks, captures: { offsets, scopes } }, [offsets.buffer])
    } else if (data.kind === 'highlightParts') {
      const texts: Array<{ tokens: Tokens; base: number }> = []
      const unsupported: number[] = []
      let base = 0
      for (const [at, part] of (data.parts ?? []).entries()) {
        const result = await tokenizeCode(part.text, part.language)
        if (result) texts.push({ tokens: result.tokens, base })
        else unsupported.push(at)
        base += part.text.length + 1
      }
      const { offsets, scopes } = pack(texts)
      scope.postMessage({ id: data.id, unsupported, captures: { offsets, scopes } }, [offsets.buffer])
    } else
      scope.postMessage(
        data.kind === 'code'
          ? { id: data.id, chunks: markdownCodeChunks(data.content, 32, data.highlights) }
          : { id: data.id, blocks: buildMarkdownBlocks(data.content) },
      )
  } catch (error) {
    scope.postMessage({ id: data.id, error: String(error) })
  }
}

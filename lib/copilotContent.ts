import type { Citations, SessionEvent } from '@microsoft/copilot-sdk'
import { inlineImageBlock } from './imageContent'
import type { ApiMessage, ContentBlock } from './types'

/** What a Copilot event says. The saved transcript and the live rows (lib/liveTurnRows.ts) both read it here, so they agree. */

export function toolResultBlocks(event: Extract<SessionEvent, { type: 'tool.execution_complete' }>, assets: Map<string, unknown>): string | ContentBlock[] {
  const candidates = [...(event.data.result?.contents ?? []), ...(event.data.result?.binaryResultsForLlm ?? [])]
  const images = candidates.flatMap(value => { const image = inlineImageBlock(value) ?? inlineImageBlock('assetId' in value ? assets.get(value.assetId) : null); return image ? [image] : [] })
  return images.length ? [{ type: 'text', text: toolResultContent(event) }, ...images] : toolResultContent(event)
}

// Citations are experimental (Anthropic models only, opt-in via enableCitations) and give
// span->source provenance for generated text. Rather than a bespoke inline-marker renderer,
// we insert numeric markers at each span's end offset and append a source list — plain
// markdown that the existing text renderer already handles in both web and TUI.
function applyCitations(content: string, citations: Citations | undefined): string {
  if (!citations || citations.spans.length === 0) return content

  const sourceIndexById = new Map<string, number>()
  for (const span of citations.spans) {
    for (const ref of span.references) {
      if (!sourceIndexById.has(ref.sourceId)) sourceIndexById.set(ref.sourceId, sourceIndexById.size + 1)
    }
  }

  const spansByEndDesc = [...citations.spans].sort((a, b) => b.endIndex - a.endIndex)
  let marked = content
  for (const span of spansByEndDesc) {
    const indices = [...new Set(span.references.map((ref) => sourceIndexById.get(ref.sourceId)))]
      .filter((n): n is number => n != null)
      .sort((a, b) => a - b)
    if (indices.length === 0) continue
    const marker = indices.map((n) => `[${n}]`).join('')
    const offset = Math.max(0, Math.min(span.endIndex, marked.length))
    marked = `${marked.slice(0, offset)}${marker}${marked.slice(offset)}`
  }

  const orderedSources = [...sourceIndexById.entries()].sort((a, b) => a[1] - b[1])
  const sourceLines = orderedSources.map(([sourceId, index]) => {
    const source = citations.sources.find((s) => s.id === sourceId)
    const label = source?.title || source?.path || source?.url || sourceId
    return source?.url ? `${index}. [${label}](${source.url})` : `${index}. ${label}`
  })

  return `${marked}\n\n---\n**Sources:**\n${sourceLines.join('\n')}`
}

export function assistantMessageContent(event: Extract<SessionEvent, { type: 'assistant.message' }>): ApiMessage['content'] {
  const blocks: ContentBlock[] = []

  if (event.data.reasoningText?.trim()) {
    blocks.push({ type: 'thinking', thinking: event.data.reasoningText })
  }

  if (event.data.content.trim()) {
    blocks.push({ type: 'text', text: applyCitations(event.data.content, event.data.citations) })
  }

  for (const toolRequest of event.data.toolRequests ?? []) {
    blocks.push({
      type: 'tool_use',
      id: toolRequest.toolCallId,
      name: toolRequest.name,
      input: toolRequest.arguments ?? {},
    })
  }

  if (blocks.length === 0) return ''
  if (blocks.length === 1) {
    const onlyBlock = blocks[0]
    if (onlyBlock?.type === 'text') {
      return typeof onlyBlock.text === 'string' ? onlyBlock.text : ''
    }
  }
  return blocks
}

export function toolResultContent(event: Extract<SessionEvent, { type: 'tool.execution_complete' }>): string {
  return event.data.result?.detailedContent
    ?? event.data.result?.content
    ?? event.data.error?.message
    ?? (event.data.success ? 'Tool completed.' : 'Tool failed.')
}

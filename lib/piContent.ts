import type { ContentBlock } from './types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyContent = any

/** What a Pi message says. The saved transcript and the live rows (lib/liveTurnRows.ts) both read it here, so they agree. */

export function assistantContentToBlocks(content: AnyContent[]): ContentBlock[] {
  const blocks: ContentBlock[] = []
  for (const item of content) {
    switch (item.type) {
      case 'text':
        blocks.push({ type: 'text', text: String(item.text ?? '') })
        break
      case 'thinking':
        blocks.push({
          type: 'thinking',
          thinking: String(item.thinking ?? ''),
          signature: item.thinkingSignature,
        })
        break
      case 'toolCall':
        blocks.push({
          type: 'tool_use',
          id: item.id,
          name: item.name,
          input: item.arguments ?? {},
        })
        break
      default:
        blocks.push({ type: item.type, ...item })
    }
  }
  return blocks
}

export function toolResultContentToBlocks(content: AnyContent[]): string | ContentBlock[] {
  const hasImages = content.some((item: AnyContent) => item.type === 'image')
  if (!hasImages) {
    return content
      .filter((item: AnyContent) => item.type === 'text')
      .map((item: AnyContent) => String(item.text ?? ''))
      .join('\n')
  }
  const blocks: ContentBlock[] = []
  for (const item of content) {
    if (item.type === 'text') {
      blocks.push({ type: 'text', text: String(item.text ?? '') })
    } else if (item.type === 'image') {
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: String(item.mimeType ?? ''), data: String(item.data ?? '') },
      })
    }
  }
  return blocks
}

/** A message that has not been saved has no entry id; its start time names it, which its live frames carry too. */
export function piLiveMessageUuid(sessionId: string, timestamp: number | undefined, index: number): string {
  return `pi-${sessionId}-live-${timestamp ?? index}`
}

export function piSavedMessageUuid(sessionId: string, entryId: string): string {
  return `pi-${sessionId}-${entryId}`
}

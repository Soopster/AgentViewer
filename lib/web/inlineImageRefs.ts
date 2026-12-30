import type { SessionMessage } from '@/lib/types'

type Block = { source?: { type?: string; url?: string; media_type?: string }; content?: unknown }

async function inlineBlock(block: Block): Promise<Block> {
  if (block?.source?.type === 'url' && block.source.url?.startsWith('/api/')) {
    const response = await fetch(block.source.url)
    if (!response.ok) return block
    const bytes = new Uint8Array(await response.arrayBuffer())
    let binary = ''
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
    return { ...block, source: { type: 'base64', media_type: block.source.media_type, data: btoa(binary) } as Block['source'] }
  }
  return Array.isArray(block?.content) ? { ...block, content: await Promise.all((block.content as Block[]).map(inlineBlock)) } : block
}

/** Puts image bytes back into messages that carry references, for a file that
 * has to stand alone. */
export function inlineImageRefs(messages: SessionMessage[]): Promise<SessionMessage[]> {
  return Promise.all(
    messages.map(async (message) => {
      const body = message.message as { content?: unknown } | undefined
      if (!Array.isArray(body?.content)) return message
      const content = await Promise.all((body.content as Block[]).map(inlineBlock))
      return { ...message, message: { ...body, content } as SessionMessage['message'] }
    }),
  )
}

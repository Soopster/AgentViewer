import { compactStableFingerprint } from '@/lib/compactFingerprint'
import type { SessionMessage } from '@/lib/types'

// Nothing that could carry script (SVG, HTML) is ever served by reference.
const REFERABLE_IMAGE = /^image\/(png|jpeg|gif|webp)$/

type Block = { type?: string; signature?: string; content?: unknown; source?: { type?: string; media_type?: string; data?: string } }

export function referableImage(block: Block): { data: string; mediaType: string } | null {
  const source = block?.type === 'image' ? block.source : undefined
  return source?.type === 'base64' && typeof source.data === 'string' && REFERABLE_IMAGE.test(source.media_type ?? '')
    ? { data: source.data, mediaType: source.media_type! }
    : null
}

export function imageKey(data: string): string {
  return compactStableFingerprint(data)
}

/** The address of a transcript's image at the size a card shows it; any other address as it is. */
export function shownImageUrl(url: string): string {
  return /^\/api\/sessions\/[^/]+\/messages\/[^/]+\/image\?/.test(url) ? `${url}&size=shown` : url
}

/** Every image a message carries, tool results included. */
export function messageImages(content: unknown): Array<{ data: string; mediaType: string }> {
  if (!Array.isArray(content)) return []
  return (content as Block[]).flatMap((block) => {
    const image = referableImage(block)
    return image ? [image] : messageImages(block?.content)
  })
}

// Cached by identity: the transcript cache hands back the same objects while a
// session is unchanged, and the stream pump compares by identity too.
const inline = new WeakMap<SessionMessage, SessionMessage>()
const referenced = new WeakMap<SessionMessage, SessionMessage>()

function slimBlocks(content: Block[], url: ((image: { data: string }) => string) | null): Block[] {
  let changed = false
  const next = content.map((block) => {
    let result = block
    if (block?.type === 'thinking' && block.signature) result = { ...block, signature: undefined }
    else if (url && referableImage(block)) {
      result = { ...block, source: { type: 'url', media_type: block.source!.media_type, url: url({ data: block.source!.data! }) } as Block['source'] }
    } else if (Array.isArray(block?.content)) {
      const nested = slimBlocks(block.content as Block[], url)
      if (nested !== block.content) result = { ...block, content: nested }
    }
    if (result !== block) changed = true
    return result
  })
  return changed ? next : content
}

/** What a browser is sent. Thinking signatures are dropped: opaque model state,
 * incompressible, never read. With `media`, images become URLs fetched when
 * their row is shown, instead of travelling with every transcript. */
export function slimForWire(message: SessionMessage, media?: { sessionId: string; query: string }): SessionMessage {
  const cache = media ? referenced : inline
  const cached = cache.get(message)
  if (cached) return cached
  const body = message.message as { content?: unknown } | undefined
  let result = message
  if (Array.isArray(body?.content)) {
    const url =
      media && message.uuid
        ? ({ data }: { data: string }) =>
            `/api/sessions/${encodeURIComponent(media.sessionId)}/messages/${encodeURIComponent(message.uuid)}/image?v=${imageKey(data)}${media.query}`
        : null
    const content = slimBlocks(body.content as Block[], url)
    if (content !== body.content) result = { ...message, message: { ...body, content } as SessionMessage['message'] }
  }
  cache.set(message, result)
  return result
}

/** The `media` argument for a request that asked for image references. */
export function wireMedia(sessionId: string, params: URLSearchParams) {
  if (params.get('media') !== 'ref') return undefined
  const query = new URLSearchParams()
  for (const key of ['provider', 'providerInstanceId', 'before']) {
    const value = params.get(key)
    if (value) query.set(key, value)
  }
  return { sessionId, query: query.size ? `&${query}` : '' }
}

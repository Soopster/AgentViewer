import { createHash } from 'node:crypto'
import type { SessionMessageWindow } from '../adapters/types'
import type { SessionMessage } from '../types'
import { slimForWire } from './wireMessages'

// The provider cache returns immutable rows. Never hold a transcript on
// behalf of a polling client. Identical re-created rows also hash equally.
const blockSize = 64
type Block = { count: number; digest: string }
const membership = new WeakMap<SessionMessage, { block: Block; position: number }>()

function signature(messages: SessionMessage[], start: number) {
  const count = Math.min(blockSize, messages.length - start)
  const prior = membership.get(messages[start]!)?.block
  if (prior?.count === count) {
    let i = 0
    for (; i < count; i++) {
      const entry = membership.get(messages[start + i]!)
      if (entry?.block !== prior || entry.position !== i) break
    }
    if (i === count) return prior.digest
  }
  const hash = createHash('sha256')
  for (let i = 0; i < count; i++) hash.update(JSON.stringify(slimForWire(messages[start + i]!)))
  const block = { count, digest: hash.digest('base64url') }
  for (let i = 0; i < count; i++) membership.set(messages[start + i]!, { block, position: i })
  return block.digest
}

// Keep the open block in the response so edits to the latest message cost
// at most one block. A boundary-crossing append starts a new checkpoint.
const boundary = (count: number) => Math.max(0, Math.floor((count - 1) / blockSize) * blockSize)

export function tuiHistoryResponse(request: Request, source: SessionMessageWindow, limit: number) {
  const { messages, externalWriter } = source
  const total = messages.length
  const previous = source.offset ? null : request.headers.get('if-none-match')
  const match = previous?.match(/^"tui1\.(\d+)\.([\w-]{43})\.([\w-]{43})"$/)
  const previousCount = Number(match?.[1])
  const reuse = previousCount <= total && request.headers.get('x-tui-resume') === '1'
    ? boundary(previousCount) : 0
  const next = boundary(total)
  const hash = createHash('sha256')
  let offset = source.offset
  for (let i = 0; i < next; i += blockSize) {
    hash.update(signature(messages, i))
    if (reuse === i + blockSize && reuse !== next && hash.copy().digest('base64url') === match?.[2]) offset = reuse
  }
  const prefix = hash.copy().digest('base64url')
  if (reuse === next && prefix === match?.[2]) offset = reuse
  if (next < total) hash.update(signature(messages, next))
  const full = hash.update(externalWriter ? '1' : '0').digest('base64url')
  const etag = `"tui1.${total}.${prefix}.${full}"`
  const headers = { 'Cache-Control': 'private, no-store', ETag: etag, 'X-Tui-History': '1' }
  if (previous === etag) return new Response(null, { status: 304, headers })
  if (source.offset && messages[source.offset]?.uuid !== new URL(request.url).searchParams.get('expectUuid')) {
    return Response.json({ replace: true, messages: [], total, offset: 0 }, { headers })
  }
  return Response.json({ offset, total, externalWriter,
    messages: messages.slice(offset, offset + limit).map(row => slimForWire(row)),
  }, { headers })
}

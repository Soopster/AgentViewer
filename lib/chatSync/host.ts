// The native messaging host behind the Chrome chat sync extension
// (editors/chrome-chat-sync): Chrome starts it, and speaks length-prefixed JSON
// over stdin and stdout. Nothing listens on the network.
import { hasImport, parseExport, saveChat } from '../panels/chatImport'

const SOURCES = ['claude-ai', 'chatgpt'] as const
type Source = (typeof SOURCES)[number]
const MAX_MESSAGE = 64 * 1024 * 1024
/** The two sites stamp a listing and its conversation a moment apart. */
const SAME_MS = 2_000

export type SyncMessage =
  | { type: 'wanted'; source: Source; items: { id: string; updatedAt: number }[] }
  | { type: 'chat'; source: Source; chat: unknown }

export async function handleSyncMessage(message: unknown): Promise<Record<string, unknown>> {
  const request = message as Partial<SyncMessage> | null
  if (!request || !SOURCES.includes(request.source as Source)) throw new Error('Unknown source.')
  const source = request.source as Source
  if (request.type === 'wanted' && Array.isArray(request.items)) {
    const wanted: string[] = []
    for (const item of request.items.slice(0, 200)) {
      if (typeof item?.id !== 'string') continue
      const have = await hasImport(source, item.id)
      if (have === null || Number(item.updatedAt) - have > SAME_MS) wanted.push(item.id)
    }
    return { wanted }
  }
  if (request.type === 'chat') {
    const chats = parseExport([request.chat])
    // An empty conversation is not an error; there is nothing to keep.
    for (const chat of chats) {
      if (chat.source !== source) throw new Error('The conversation is not from that site.')
      await saveChat(chat)
    }
    return { saved: chats.length }
  }
  throw new Error('Unknown message.')
}

export function encodeFrame(value: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(value))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length)
  return Buffer.concat([header, body])
}

/** Answers every frame on `input` in order until it ends. */
export async function serveSync(input: AsyncIterable<Buffer>, write: (frame: Buffer) => void): Promise<void> {
  let pending = Buffer.alloc(0)
  for await (const chunk of input) {
    pending = Buffer.concat([pending, chunk])
    while (pending.length >= 4) {
      const length = pending.readUInt32LE(0)
      if (length > MAX_MESSAGE) throw new Error('Message too large.')
      if (pending.length < 4 + length) break
      const body = pending.subarray(4, 4 + length)
      pending = pending.subarray(4 + length)
      try {
        write(encodeFrame(await handleSyncMessage(JSON.parse(body.toString('utf8')))))
      } catch (error) {
        write(encodeFrame({ error: error instanceof Error ? error.message : 'Could not save' }))
      }
    }
  }
}

// The pictures of the transcripts being read. The browser is sent their addresses and asks for each as its row is shown,
// and finding one again means reading the transcript: 69 passes over 276MB for one walk back through it. Every route that
// answers with a picture finds it here.
import type { SessionMessage } from '@/lib/types'
import { imageKey, messageImages } from './wireMessages'

type Image = { bytes: Buffer<ArrayBuffer>; mediaType: string }
const MAX_BYTES = 24_000_000
const IDLE_MS = 60_000

// The two routes that use it may be bundled apart.
type Store = { images: Map<string, Image>; reads: Map<string, Promise<SessionMessage[]>>; timer?: ReturnType<typeof setTimeout> }
const shared = globalThis as { __brumbyTranscriptImages?: Store }
const store: Store = (shared.__brumbyTranscriptImages ??= { images: new Map(), reads: new Map() })

const nameOf = (sessionId: string, uuid: string, key: string) => `${sessionId}\n${uuid}\n${key}`

function touch() {
  clearTimeout(store.timer)
  store.timer = setTimeout(() => store.images.clear(), IDLE_MS)
  store.timer.unref()
}

/** Keeps the pictures of a stretch that is about to be shown, the last ones used staying longest. */
export function keepTranscriptImages(sessionId: string, messages: readonly SessionMessage[]): void {
  for (const message of messages) {
    if (!message.uuid) continue
    for (const { data, mediaType } of messageImages((message.message as { content?: unknown } | undefined)?.content)) {
      const name = nameOf(sessionId, message.uuid, imageKey(data))
      store.images.delete(name)
      store.images.set(name, { bytes: Buffer.from(data, 'base64'), mediaType })
    }
  }
  let bytes = 0
  for (const image of store.images.values()) bytes += image.bytes.length
  for (const [name, image] of store.images) {
    if (bytes <= MAX_BYTES) break
    store.images.delete(name)
    bytes -= image.bytes.length
  }
  touch()
}

/** `read` gives the part of the transcript the picture is in, once for all that are asked for meanwhile. `before` names an earlier part; none is the newest. */
export async function transcriptImage(
  sessionId: string,
  uuid: string,
  key: string,
  before: string | null,
  read: () => Promise<SessionMessage[]>,
): Promise<Image | undefined> {
  const name = nameOf(sessionId, uuid, key)
  const kept = store.images.get(name)
  if (kept) {
    store.images.delete(name)
    store.images.set(name, kept)
    touch()
    return kept
  }
  const stretch = `${sessionId}\n${before ?? ''}`
  let reading = store.reads.get(stretch)
  if (!reading) {
    reading = read()
      .then((messages) => {
        keepTranscriptImages(sessionId, messages)
        return messages
      })
      .finally(() => store.reads.delete(stretch))
    store.reads.set(stretch, reading)
  }
  const messages = await reading
  const found = store.images.get(name)
  if (found) return found
  // One stretch can hold more than is kept.
  const image = messages
    .filter((message) => message.uuid === uuid)
    .flatMap((message) => messageImages((message.message as { content?: unknown } | undefined)?.content))
    .find(({ data }) => imageKey(data) === key)
  return image && { bytes: Buffer.from(image.data, 'base64'), mediaType: image.mediaType }
}

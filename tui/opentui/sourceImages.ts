// A transcript's pasted images and screenshots, kept out of the renderer's heap.
//
// Each arrives as base64 text, once in the message, once in the threaded message and once more as the
// card's data URL, and ten screenshots are more than everything else a session holds. A delivery
// carries the bytes once, beside the rows; the renderer files them in its page store and puts a
// getter where the text was, so whatever draws, exports or clones an image still finds it.
import type { TuiTranscriptCard } from '../format'
import { isFilePart, type DeliveryFile, type FilePart, type PartBytes } from './deliveryFile'
import type { SourcePagePool } from './transcriptSourceStore'

export type SourceImages = {
  data: PartBytes[]
  /** Images whose text is not plain base64, kept as they were written. */
  verbatim: number[]
  /** Rows holding a marker, by the array they are in. */
  rows: { rawMessages: number[]; threadedMessages: number[]; transcriptCards: number[] }
}
type Rows = {
  rawMessages: unknown[]
  threadedMessages: unknown[]
  transcriptCards: TuiTranscriptCard[]
  images?: SourceImages
  partsFile?: string | DeliveryFile
}

const MIN_CHARS = 4096
const MARK = '\0image:'
const ROWS = ['rawMessages', 'threadedMessages'] as const
const DATA_URL = /^data:[^,]{1,100};base64,/

const isImage = (value: object): value is { source: { data: string } } => {
  const { type, source } = value as { type?: unknown; source?: { data?: unknown } }
  return type === 'image' && !!source && typeof source === 'object' && typeof source.data === 'string'
}

/** `value` with each image's text replaced by `mark`'s answer, copying only the way down to one. */
function replaceImages<T>(value: T, mark: (data: string) => string): T {
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined
    for (let i = 0; i < value.length; i++) {
      const next = replaceImages(value[i], mark)
      if (next !== value[i]) (copy ??= value.slice())[i] = next
    }
    return (copy ?? value) as T
  }
  if (isImage(value)) {
    return value.source.data.length < MIN_CHARS ? value : { ...value, source: { ...value.source, data: mark(value.source.data) } }
  }
  let copy: Record<string, unknown> | undefined
  for (const key in value) {
    const field = value[key]
    if (!field || typeof field !== 'object') continue
    const next = replaceImages(field, mark)
    if (next !== field) (copy ??= { ...(value as Record<string, unknown>) })[key] = next
  }
  return (copy ?? value) as T
}

/** The delivery with its images set aside. The rows it was given are the worker's own, and are not touched. */
export function setImagesAside<T extends Rows>(delivery: T): T {
  const images: SourceImages = { data: [], verbatim: [], rows: { rawMessages: [], threadedMessages: [], transcriptCards: [] } }
  const known = new Map<string, number>()
  const mark = (text: string) => {
    let id = known.get(text)
    if (id === undefined) {
      id = images.data.length
      known.set(text, id)
      const bytes = Buffer.from(text, 'base64')
      const plain = bytes.toString('base64') === text
      if (!plain) images.verbatim.push(id)
      // Its own buffer: a pooled one would take its neighbours along when it is transferred.
      images.data.push(plain ? new Uint8Array(bytes) : new TextEncoder().encode(text))
    }
    return MARK + id
  }
  const result = { ...delivery }
  for (const field of ROWS) {
    const rows = delivery[field]
    let copy: unknown[] | undefined
    for (let i = 0; i < rows.length; i++) {
      const next = replaceImages(rows[i], mark)
      if (next === rows[i]) continue
      ;(copy ??= rows.slice())[i] = next
      images.rows[field].push(i)
    }
    if (copy) result[field] = copy
  }
  const cards = delivery.transcriptCards
  let copy: TuiTranscriptCard[] | undefined
  for (let i = 0; i < cards.length; i++) {
    if (!cards[i]!.images?.some((url) => url.length >= MIN_CHARS)) continue
    const urls = cards[i]!.images!.map((url) => {
      const prefix = url.length < MIN_CHARS ? null : DATA_URL.exec(url)
      return prefix ? prefix[0] + mark(url.slice(prefix[0].length)) : url
    })
    ;(copy ??= cards.slice())[i] = { ...cards[i]!, images: urls }
    images.rows.transcriptCards.push(i)
  }
  if (copy) result.transcriptCards = copy
  if (images.data.length) result.images = images
  return result
}

/** Outside installImages, whose scope would keep the bytes it has just filed. */
function pageText(page: { data: number | PartBytes; pool?: { read(data: number | PartBytes): Uint8Array } }, encoding: 'utf8' | 'base64') {
  return () => {
    const bytes = page.pool ? page.pool.read(page.data) : (page.data as Uint8Array)
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(encoding)
  }
}

type Place = { part: FilePart; file: DeliveryFile }
const places = new WeakMap<string[], Map<number, Place>>()
/** Where a card's picture is on disk, for whatever can use it from there: as text it is in memory several times over. */
export const imagePlace = (sources: string[], index: number): Place | undefined => places.get(sources)?.get(index)

/** Puts a getter in place of each marker, over bytes filed in `pool`, or left where they are without one. */
export function installImages(delivery: Rows, pool?: SourcePagePool): void {
  const { images } = delivery
  if (!images) return
  const read = images.data.map((bytes, id) =>
    pageText(
      isFilePart(bytes) ? { data: bytes, pool: delivery.partsFile as DeliveryFile } : (pool?.install('image', bytes, false) ?? { data: bytes }),
      images.verbatim.includes(id) ? 'utf8' : 'base64',
    ),
  )
  const lazy = (target: object, key: string | number, prefix: string, id: number) =>
    Object.defineProperty(target, key, {
      enumerable: true,
      configurable: true,
      get: () => prefix + read[id]!(),
      set(value) {
        Object.defineProperty(target, key, { enumerable: true, configurable: true, writable: true, value })
      },
    })
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    if (isImage(value)) {
      if (value.source.data.startsWith(MARK)) lazy(value.source, 'data', '', Number(value.source.data.slice(MARK.length)))
      return
    }
    for (const key in value) visit((value as Record<string, unknown>)[key])
  }
  for (const field of ROWS) for (const row of images.rows[field]) visit(delivery[field][row])
  for (const row of images.rows.transcriptCards) {
    const urls = delivery.transcriptCards[row]!.images!
    urls.forEach((url, i) => {
      const at = url.indexOf(MARK)
      if (at < 0) return
      const id = Number(url.slice(at + MARK.length))
      const part = images.data[id]!
      if (isFilePart(part) && !images.verbatim.includes(id))
        places.set(urls, (places.get(urls) ?? new Map<number, Place>()).set(i, { part, file: delivery.partsFile as DeliveryFile }))
      lazy(urls, i, url.slice(0, at), id)
    })
  }
}

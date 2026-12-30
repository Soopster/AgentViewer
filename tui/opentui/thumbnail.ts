// A picture at the size it is shown. Decoded whole, a screenshot is 8MB and a 4K one 33MB, for as long
// as its card is on screen, to fill twelve rows.
import { imageInfo, NativeImage } from '@opentui/core'
import { readFileSync } from 'node:fs'
import { thumbnailElsewhere } from './bulkReadClient'
import { discardPartsFile } from './deliveryFile'
import { imagePlace } from './sourceImages'

type Size = { width: number; height: number }
/** The renderer that will draw it. For a picture that belongs to none it keeps a second copy of the pixels. */
type Owner = { owner?: NonNullable<Parameters<typeof NativeImage.decode>[1]>['owner'] }
export type ThumbnailRequest = Size & ({ bytes: Uint8Array } | { file: string })
export type Thumbnail = { data: Uint8Array; width: number; height: number }

/** A larger file goes to the helper process unread. */
const READ_HERE_BYTES = 128 * 1024
/** Decoded, 2MB. Anything larger is decoded in the helper process. */
const DECODED_HERE_PIXELS = 512 * 1024

/** `width` and `height` are the most it may take, in pixels. It keeps its shape and is never enlarged. */
function shrink({ width, height, ...from }: ThumbnailRequest, options: Owner = {}): NativeImage {
  const image = NativeImage.decode('file' in from ? readFileSync(from.file) : from.bytes, options)
  const scale = Math.min(width / image.width, height / image.height)
  if (scale >= 1) return image
  try {
    return image.resize({ width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) })
  } finally { image.dispose() }
}

/** For the helper: pixels that can be sent. */
export function makeThumbnail(request: ThumbnailRequest): Thumbnail {
  const image = shrink(request)
  try {
    const { data, width, height } = image.raw()
    return { data: new Uint8Array(data), width, height }
  } finally { image.dispose() }
}

let lastPicture: Promise<unknown> = Promise.resolve()

/**
 * The caller disposes it. Rejects for a picture that cannot be read; undefined when `wanted` says no once its turn comes.
 * One at a time: a stretch of screenshots mounts eight cards at once, and reading and decoding them together took the app from 47 to 58MB.
 */
export function loadThumbnail(sources: string[], index: number, size: Size, options: Owner = {}, wanted = () => true): Promise<NativeImage | undefined> {
  const made = lastPicture.then(async () => {
    // Decoding holds the thread, so what is typed or drawn meanwhile goes first.
    await new Promise(resolve => setTimeout(resolve, 0))
    return wanted() ? readThumbnail(sources, index, size, options) : undefined
  })
  lastPicture = made.catch(() => {})
  return made
}

async function readThumbnail(sources: string[], index: number, size: Size, options: Owner): Promise<NativeImage> {
  const shown = (made: Thumbnail) => NativeImage.fromRgba(made.data, made.width, made.height, made.width * 4, options)
  const place = imagePlace(sources, index)
  if (place && place.part.size > READ_HERE_BYTES) {
    const file = place.file.copyOut(place.part)
    try {
      const made = await thumbnailElsewhere({ ...size, file })
      return made ? shown(made) : shrink({ ...size, file }, options)
    } finally { discardPartsFile(file) }
  }
  const source = place ? '' : sources[index]!
  const request = { ...size, bytes: place ? place.file.read(place.part) : Buffer.from(source.slice(source.indexOf(',') + 1), 'base64') }
  const { width, height } = imageInfo(request.bytes)
  if (width * height > DECODED_HERE_PIXELS) {
    const made = await thumbnailElsewhere(request)
    if (made) return shown(made)
  }
  return shrink(request, options)
}

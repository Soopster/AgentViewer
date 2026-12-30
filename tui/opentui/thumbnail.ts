// A picture at the size it is shown. Decoded whole, a screenshot is 8MB and a 4K one 33MB, for as long
// as its card is on screen, to fill twelve rows.
//
// Bun's own `Bun.Image` shrinks it, on another thread: a phone screenshot took the renderer's library 15MB and 9ms of
// the render thread, and takes this 7MB and 3ms of none. The renderer only decodes what is left.
import { NativeImage } from '@opentui/core'
import { thumbnailElsewhere } from './bulkReadClient'
import { discardPartsFile } from './deliveryFile'
import { imagePlace } from './sourceImages'

type Size = { width: number; height: number }
/** The renderer that will draw it. For a picture that belongs to none it keeps a second copy of the pixels. */
type Owner = { owner?: NonNullable<Parameters<typeof NativeImage.decode>[1]>['owner'] }
export type ThumbnailRequest = Size & ({ bytes: Uint8Array } | { file: string })
/** A small PNG. */
export type Thumbnail = Uint8Array

type BunImage = {
  metadata(): Promise<Size>
  resize(width: number, height: number, options: { fit: 'inside'; withoutEnlargement: true }): BunImage
  png(options: { compressionLevel: number }): BunImage
  bytes(): Promise<Uint8Array>
}
const openImage = (from: Uint8Array | string) => new (globalThis as unknown as { Bun: { Image: new (from: Uint8Array | string) => BunImage } }).Bun.Image(from)

/** A larger file goes to the helper process unread. */
const READ_HERE_BYTES = 128 * 1024
/** Decoded, 2MB. Anything larger is decoded in the helper process. */
const DECODED_HERE_PIXELS = 512 * 1024

/** `width` and `height` are the most it may take, in pixels. It keeps its shape and is never enlarged. */
export function makeThumbnail({ width, height, ...from }: ThumbnailRequest): Promise<Thumbnail> {
  return (
    openImage('file' in from ? from.file : from.bytes)
      // It is read once more, a few milliseconds later: not worth packing tightly.
      .resize(width, height, { fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 1 })
      .bytes()
  )
}

let lastPicture: Promise<unknown> = Promise.resolve()

/**
 * The caller disposes it. Rejects for a picture that cannot be read; undefined when `wanted` says no once its turn comes.
 * One at a time: a stretch of screenshots mounts eight cards at once, and reading and decoding them together took the app from 47 to 58MB.
 */
export function loadThumbnail(sources: string[], index: number, size: Size, options: Owner = {}, wanted = () => true): Promise<NativeImage | undefined> {
  const made = lastPicture.then(async () => {
    // Decoding holds the thread, so what is typed or drawn meanwhile goes first.
    await new Promise((resolve) => setTimeout(resolve, 0))
    return wanted() ? readThumbnail(sources, index, size, options) : undefined
  })
  lastPicture = made.catch(() => {})
  return made
}

async function readThumbnail(sources: string[], index: number, size: Size, options: Owner): Promise<NativeImage> {
  const shown = (made: Thumbnail) => NativeImage.decode(made, options)
  const place = imagePlace(sources, index)
  if (place && place.part.size > READ_HERE_BYTES) {
    const file = place.file.copyOut(place.part)
    try {
      return shown((await thumbnailElsewhere({ ...size, file })) ?? (await makeThumbnail({ ...size, file })))
    } finally {
      discardPartsFile(file)
    }
  }
  const source = place ? '' : sources[index]!
  const request = { ...size, bytes: place ? place.file.read(place.part) : Buffer.from(source.slice(source.indexOf(',') + 1), 'base64') }
  // Never the renderer's `imageInfo`: it decodes a JPEG whole to say how big it is, 6ms and 14MB for a phone screenshot.
  const { width, height } = await openImage(request.bytes).metadata()
  if (width <= size.width && height <= size.height) return shown(request.bytes)
  const made = width * height > DECODED_HERE_PIXELS ? await thumbnailElsewhere(request) : undefined
  return shown(made ?? (await makeThumbnail(request)))
}

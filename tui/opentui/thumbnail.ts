// A picture at the size it is shown. Decoded whole, a screenshot is 8MB and a 4K one 33MB, for as long
// as its card is on screen, to fill twelve rows.
import { imageInfo, NativeImage } from '@opentui/core'
import { thumbnailElsewhere } from './bulkReadClient'

export type ThumbnailRequest = { bytes: Uint8Array; width: number; height: number }
export type Thumbnail = { data: Uint8Array; width: number; height: number }

/** Decoded, 2MB. Anything larger is decoded in the helper process. */
const DECODED_HERE_PIXELS = 512 * 1024

/** `width` and `height` are the most it may take, in pixels. It keeps its shape and is never enlarged. */
function shrink({ bytes, width, height }: ThumbnailRequest): NativeImage {
  const image = NativeImage.decode(bytes)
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

/** The caller disposes it. Rejects for a picture that cannot be read. */
export async function loadThumbnail(request: ThumbnailRequest): Promise<NativeImage> {
  const { width, height } = imageInfo(request.bytes)
  if (width * height > DECODED_HERE_PIXELS) {
    const made = await thumbnailElsewhere(request)
    if (made) return NativeImage.fromRgba(made.data, made.width, made.height)
  }
  return shrink(request)
}

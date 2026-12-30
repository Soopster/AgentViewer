// A picture much larger than its card can show, made smaller. The browser otherwise keeps all of its pixels, 33MB for a 4K
// screenshot, to fill at most 480 lines. `Bun.Image` works on another thread. An ordinary screenshot is sent as it is:
// shrinking 24 of them took the page 589ms instead of 152, for as many pixels.

/** Twice what a card shows (`maxHeight: 480`), for a sharp screen. */
const SHOWN = { width: 1800, height: 960 }
/** Only where less than this share of its pixels is left. */
const WORTH_IT = 0.6

type BunImage = {
  metadata(): Promise<{ width: number; height: number }>
  resize(width: number, height: number, options: { fit: 'inside'; withoutEnlargement: true }): BunImage
  jpeg(options: { quality: number }): BunImage
  webp(options: { quality: number }): BunImage
  bytes(): Promise<Uint8Array<ArrayBuffer>>
}
type Picture = { bytes: Uint8Array<ArrayBuffer>; mediaType: string }

/** GIF, WebP and some PNGs move, and would stop. */
const mayMove = ({ bytes, mediaType }: Picture) =>
  !/^image\/(png|jpeg)$/.test(mediaType) ||
  (mediaType === 'image/png' && Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 512)).includes('acTL'))
/** A PNG says in its header what its pixels are: 2 is colour and 0 is grey, both without transparency. JPEG has none, and is made in a third of the time of WebP. */
const opaque = ({ bytes, mediaType }: Picture) => mediaType === 'image/jpeg' || bytes[25] === 2 || bytes[25] === 0

let last: Promise<unknown> = Promise.resolve()

/** The picture itself where a smaller one cannot be made. One at a time: each is decoded whole, and a page asks for several at once. */
export function shownImage(picture: Picture): Promise<Picture> {
  const Image = (globalThis as { Bun?: { Image?: new (from: Uint8Array) => BunImage } }).Bun?.Image
  if (!Image || mayMove(picture)) return Promise.resolve(picture)
  const made = last.then(async () => {
    try {
      // Read from the header alone.
      const { width, height } = await new Image(picture.bytes).metadata()
      if (Math.min(1, SHOWN.width / width, SHOWN.height / height) ** 2 > WORTH_IT) return picture
      const small = new Image(picture.bytes).resize(SHOWN.width, SHOWN.height, { fit: 'inside', withoutEnlargement: true })
      return opaque(picture)
        ? { bytes: await small.jpeg({ quality: 88 }).bytes(), mediaType: 'image/jpeg' }
        : { bytes: await small.webp({ quality: 90 }).bytes(), mediaType: 'image/webp' }
    } catch {
      return picture
    }
  })
  last = made
  return made
}

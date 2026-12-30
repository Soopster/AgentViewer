// The picture on the clipboard, read by Bun itself (macOS and Windows).
//
// The app only asks whether there is one. A copied screenshot is often a TIFF of the whole screen, tens of
// MB decoded, so the helper process reads it and sends back the file.
import { clipboardPictureElsewhere } from './bulkReadClient'

export type ClipboardPicture = { bytes: Uint8Array; mimeType: string }
type BunImage = { metadata(): Promise<{ format: string }>; jpeg(options: { quality: number }): BunImage; png(): BunImage; bytes(): Promise<Uint8Array> }
type Clipboard = { fromClipboard(): BunImage | null; hasClipboardImage(): boolean }
const system = () => (globalThis as unknown as { Bun?: { Image?: Clipboard } }).Bun?.Image

/** For the helper. A photograph stays a JPEG; everything else becomes a PNG, which every provider takes. */
export async function takeClipboardPicture(clipboard: Clipboard | undefined = system()): Promise<ClipboardPicture | null> {
  const image = clipboard?.fromClipboard()
  if (!image) return null
  const jpeg = (await image.metadata()).format === 'jpeg'
  return { bytes: await (jpeg ? image.jpeg({ quality: 92 }) : image.png()).bytes(), mimeType: jpeg ? 'image/jpeg' : 'image/png' }
}

export async function readPastedPicture(): Promise<ClipboardPicture | null> {
  try {
    if (!system()?.hasClipboardImage()) return null
    return (await clipboardPictureElsewhere()) ?? (await takeClipboardPicture())
  } catch {
    return null
  }
}

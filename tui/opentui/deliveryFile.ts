// A delivery's compressed pages and images, passed from the transcript process to the app as a file.
//
// They are most of a long transcript, and nearly all of them are never drawn. Sent as part of the
// message, 8MB of them passed through the app's memory to be filed again, on every open. The app
// is told where each one is instead, and reads a page when a row on it is drawn.
import { closeSync, constants, copyFileSync, fstatSync, mkdtempSync, openSync, readSync, rmSync, statSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export type FilePart = { at: number; size: number }
export type PartBytes = Uint8Array | FilePart
export const isFilePart = (bytes: PartBytes): bytes is FilePart => !ArrayBuffer.isView(bytes)

/** Less than this is not worth a file of its own. */
const WORTH_FILE_BYTES = 64 * 1024
const PREFIX = 'brumby-parts-'

type Parts = { sourcePages?: { bytes: PartBytes }[]; images?: { data: PartBytes[] } }
type Carrier = Parts & { partsFile?: string | DeliveryFile }

const newFile = () => path.join(mkdtempSync(path.join(tmpdir(), PREFIX)), 'parts')
export const discardPartsFile = (file: string) => rmSync(path.dirname(file), { recursive: true, force: true })

/** A private copy of `file`, which shares its blocks where the disk can do that. Null when `open` is no longer that file. */
export function copyPartsFile(file: string, open: number): string | null {
  const copy = newFile()
  try {
    copyFileSync(file, copy, constants.COPYFILE_FICLONE)
    if (statSync(file).ino === fstatSync(open).ino) return copy
  } catch {
    /* Replaced or pruned. */
  }
  discardPartsFile(copy)
  return null
}

export function readPart(file: number, { at, size }: FilePart): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size)
  for (let done = 0; done < size;) {
    const count = readSync(file, bytes, done, size - done, at + done)
    if (!count) throw new Error('A transcript page was cut short')
    done += count
  }
  return bytes
}

/** The same delivery with its large buffers in a file, unless they are in one already or are small. */
function buffersAside<T extends Parts>(delivery: T): T & { partsFile?: string } {
  const buffers = [...(delivery.sourcePages?.map((page) => page.bytes) ?? []), ...(delivery.images?.data ?? [])].filter(
    (bytes): bytes is Uint8Array => !isFilePart(bytes),
  )
  if ('partsFile' in delivery || buffers.reduce((total, bytes) => total + bytes.byteLength, 0) < WORTH_FILE_BYTES) return delivery
  const name = newFile()
  try {
    const file = openSync(name, 'wx', 0o600)
    let end = 0
    const put = (bytes: PartBytes): PartBytes => {
      if (isFilePart(bytes)) return bytes
      for (let done = 0; done < bytes.byteLength;) done += writeSync(file, bytes, done, bytes.byteLength - done, end + done)
      end += bytes.byteLength
      return { at: end - bytes.byteLength, size: bytes.byteLength }
    }
    try {
      return {
        ...delivery,
        partsFile: name,
        ...(delivery.sourcePages && { sourcePages: delivery.sourcePages.map((page) => ({ ...page, bytes: put(page.bytes) })) }),
        ...(delivery.images && { images: { ...delivery.images, data: delivery.images.data.map(put) } }),
      }
    } finally {
      closeSync(file)
    }
  } catch {
    discardPartsFile(name)
    return delivery
  }
}

const jsc = (): { serialize(data: unknown): ArrayBuffer; deserialize(data: Uint8Array): unknown } => require('bun:jsc')
/** Through the pipe a message this size is collected in a buffer that doubles as it grows, and copied out of it. */
const WORTH_READING_BYTES = 128 * 1024

/** What to send in place of `delivery`: its buffers in a file, and all the rest of it too if that is large. */
export function setPartsAside<T extends Parts>(delivery: T): unknown {
  const aside = buffersAside(delivery)
  if (typeof aside.partsFile !== 'string') return aside
  const rows = new Uint8Array(jsc().serialize(aside))
  if (rows.byteLength < WORTH_READING_BYTES) return aside
  const file = openSync(aside.partsFile, 'r+')
  try {
    const at = fstatSync(file).size
    for (let done = 0; done < rows.byteLength;) done += writeSync(file, rows, done, rows.byteLength - done, at + done)
    return { partsFile: aside.partsFile, message: { at, size: rows.byteLength } }
  } catch {
    return aside
  } finally {
    closeSync(file)
  }
}

const COPY_BYTES = 256 * 1024
const letGo = new FinalizationRegistry<() => void>((close) => close())

/** The receiving side. Closed once no page of it is left; the file has had no name since it was opened. */
export class DeliveryFile {
  private readonly file: number
  constructor(name: string) {
    const file = openSync(name, 'r')
    this.file = file
    // Windows keeps the name of an open file.
    const kept = process.platform === 'win32'
    if (!kept) discardPartsFile(name)
    letGo.register(this, () => {
      closeSync(file)
      if (kept) discardPartsFile(name)
    })
  }
  read(part: Uint8Array | number | FilePart): Uint8Array {
    return readPart(this.file, part as FilePart)
  }

  /** The part as a file another process can open, never whole in this one. The caller discards it (discardPartsFile). */
  copyOut({ at, size }: FilePart): string {
    const name = newFile()
    const out = openSync(name, 'wx', 0o600)
    try {
      for (let done = 0; done < size;) {
        const bytes = readPart(this.file, { at: at + done, size: Math.min(size - done, COPY_BYTES) })
        for (let sent = 0; sent < bytes.byteLength;) sent += writeSync(out, bytes, sent)
        done += bytes.byteLength
      }
      return name
    } catch (error) {
      discardPartsFile(name)
      throw error
    } finally {
      closeSync(out)
    }
  }
}

/** Opens a message's file as it arrives, so that one nobody waits for any more is let go of too. */
export function openPartsFile(sent: unknown): unknown {
  const carrier = sent as (Carrier & { message?: FilePart }) | null
  if (typeof carrier?.partsFile !== 'string') return sent
  const partsFile = new DeliveryFile(carrier.partsFile)
  if (!carrier.message) return Object.assign(carrier, { partsFile })
  const bytes = partsFile.read(carrier.message)
  const message = jsc().deserialize(bytes) as Carrier
  // Now, and not at the next collection.
  ;(bytes.buffer as ArrayBuffer & { transfer?(size: number): ArrayBuffer }).transfer?.(0)
  return Object.assign(message, { partsFile })
}

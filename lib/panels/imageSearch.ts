// Text inside images pasted into or produced in sessions, read with a local
// tesseract so no image leaves the machine.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { redactText } from '../archive/secrets'
import { readArchive } from '../archive/store'
import type { SessionMessage } from '../types'
import { panelPath, readJson, writeJson } from './jsonFile'
import { readTrash } from './trashStore'
import type { PanelModule, PanelRow } from './types'

type Found = { uuid: string; text: string }
type Index = Record<string, { modified: number; images: Found[] }>
const file = () => panelPath('image-text.json')

export type SessionImage = { uuid: string; data: string; mediaType: string }

/** Inline base64 images, in message content or inside tool results. */
export function sessionImages(messages: SessionMessage[]): SessionImage[] {
  const found: SessionImage[] = []
  const walk = (uuid: string, blocks: unknown) => {
    if (!Array.isArray(blocks)) return
    for (const block of blocks as Record<string, any>[]) {
      if (block?.type === 'image' && block.source?.type === 'base64' && typeof block.source.data === 'string')
        found.push({ uuid, data: block.source.data, mediaType: String(block.source.media_type) })
      else if (block?.type === 'tool_result') walk(uuid, block.content)
    }
  }
  for (const message of messages) walk(message.uuid, (message.message as { content?: unknown })?.content)
  return found
}

const run = (command: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile(command, args, { maxBuffer: 16 * 1024 * 1024, timeout: 60_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })

export async function ocrImage(image: SessionImage): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'ocr-'))
  try {
    const extension = /^image\/(png|jpeg|gif|webp|tiff|bmp)$/.exec(image.mediaType)?.[1] ?? 'png'
    const target = path.join(directory, `image.${extension}`)
    await writeFile(target, Buffer.from(image.data, 'base64'))
    return (await run('tesseract', [target, 'stdout'])).trim()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

let scanning: Promise<{ sessions: number; images: number }> | null = null

export function scanImages(onProgress?: (done: number, total: number) => void): Promise<{ sessions: number; images: number }> {
  scanning ??= scan(onProgress).finally(() => {
    scanning = null
  })
  return scanning
}

async function scan(onProgress?: (done: number, total: number) => void) {
  await run('tesseract', ['--version']).catch(() => {
    throw new Error('Reading images needs tesseract (brew install tesseract).')
  })
  const { listViewSessionMessages } = await import('../sessionReads')
  const index = await readJson<Index>(file(), {})
  const due = Object.values((await readArchive()).records).filter((record) => index[record.key]?.modified !== record.modified)
  const read = new Map<string, string>()
  let images = 0
  let done = 0
  for (const record of due) {
    try {
      const messages = await listViewSessionMessages(record.sessionId, { offset: 0, limit: 10_000 }, record.provider, record.providerInstanceId)
      const found: Found[] = []
      for (const image of sessionImages(messages).slice(0, 100)) {
        const hash = createHash('sha1').update(image.data).digest('hex')
        const text = read.get(hash) ?? (await ocrImage(image).catch(() => ''))
        read.set(hash, text)
        images += 1
        if (text) found.push({ uuid: image.uuid, text: redactText(text).text.slice(0, 4000) })
      }
      index[record.key] = { modified: record.modified, images: found }
    } catch {
      /* unreadable now; tried again next time */
    }
    onProgress?.(++done, due.length)
    if (done % 20 === 0) await writeJson(file(), index)
  }
  await writeJson(file(), index)
  return { sessions: done, images }
}

export const imageSearch: PanelModule = {
  async read({ query }) {
    const index = await readJson<Index>(file(), {})
    const records = (await readArchive()).records
    const trash = await readTrash()
    const needle = query?.trim().toLowerCase()
    const rows: PanelRow[] = []
    for (const [key, entry] of Object.entries(index)) {
      const record = records[key]
      if (!record || trash[key]) continue
      entry.images.forEach((image, at) => {
        if (needle && !image.text.toLowerCase().includes(needle)) return
        rows.push({
          id: `${key}:${at}`,
          label: record.title,
          detail: image.text.replace(/\s+/g, ' ').slice(0, 200),
          body: image.text,
          ref: { provider: record.provider, sessionId: record.sessionId, providerInstanceId: record.providerInstanceId, messageUuid: image.uuid },
        })
      })
    }
    return {
      title: 'Text in images',
      note: scanning
        ? 'Indexing images…'
        : Object.keys(index).length
          ? `${rows.length} images with text${needle ? ' match' : ''}`
          : 'Press scan to read the images in your sessions.',
      rows: rows.slice(0, 300),
      actions: [{ id: 'scan', key: 's', label: 'Scan images' }],
    }
  },
  async act({ action }) {
    if (action !== 'scan') throw new Error('Unknown action')
    const result = await scanImages()
    return `Read ${result.images} images in ${result.sessions} changed sessions`
  },
}

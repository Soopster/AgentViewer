// Packages of large programs that the desktop app ships compressed (scripts/desktopResources.ts), such as Copilot's
// runtime of 260MB: unpacked once for each version, by the first that needs one.
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { appRoot } from './appRoot'
import zlib from 'node:zlib'

export const PACKED = 'packed.json'

async function unpack(from: string, to: string): Promise<void> {
  await mkdir(/* turbopackIgnore: true */ to, { recursive: true })
  for (const entry of await readdir(/* turbopackIgnore: true */ from, { withFileTypes: true })) {
    const source = path.join(/* turbopackIgnore: true */ from, entry.name)
    const target = path.join(/* turbopackIgnore: true */ to, entry.name)
    if (entry.isDirectory()) await unpack(source, target)
    else if (!entry.name.endsWith('.zst')) await copyFile(source, target)
    else {
      const { mode } = await stat(source)
      await pipeline(createReadStream(source), zlib.createZstdDecompress(), createWriteStream(target.slice(0, -'.zst'.length), { mode }))
    }
  }
}

/** Where the unpacked package is, or null for one that is not packed. */
export async function unpackedPackage(name: string, root = appRoot()): Promise<string | null> {
  const from = path.join(/* turbopackIgnore: true */ root, 'node_modules', name)
  const about = await readFile(path.join(/* turbopackIgnore: true */ from, PACKED), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
    throw error
  })
  if (about === null) return null
  const { key } = JSON.parse(about) as { key: string }
  const parent = path.join(/* turbopackIgnore: true */ root, '.brumby-data', 'unpacked')
  const prefix = `${path.basename(name)}-`
  const folder = path.join(parent, prefix + key)
  if (existsSync(folder)) return folder
  await mkdir(parent, { recursive: true })
  const partial = await mkdtemp(path.join(parent, '.partial-'))
  try {
    await unpack(from, partial)
    // Another process may have been first.
    await rename(partial, folder).catch((error) => {
      if (!existsSync(folder)) throw error
    })
  } finally {
    await rm(partial, { recursive: true, force: true })
  }
  // Those of earlier versions.
  for (const other of await readdir(parent))
    if (other.startsWith(prefix) && other !== prefix + key) await rm(path.join(parent, other), { recursive: true, force: true })
  return folder
}

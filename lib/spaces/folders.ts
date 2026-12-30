import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { homedir } from 'node:os'

const FOLDER_LIMIT = 200
export const expandFolder = (text: string, root: string) => path.resolve(/* turbopackIgnore: true */ root, text.trim().replace(/^~(?=[\\/]|$)/, homedir()))
export const isFolder = async (folder: string) =>
  stat(/* turbopackIgnore: true */ folder).then(
    (info) => info.isDirectory(),
    () => false,
  )

/** The folders a half-typed path could mean: those inside it, or beside it that begin with its last part. */
export async function completeFolder(text: string, root: string): Promise<{ exists: boolean; folders: string[] }> {
  const typed = expandFolder(text, root)
  const inside = /[\\/]$|^~$/.test(text.trim())
  const parent = inside ? typed : path.dirname(typed)
  const prefix = inside ? '' : path.basename(typed).toLowerCase()
  const [exists, entries] = await Promise.all([isFolder(typed), readdir(/* turbopackIgnore: true */ parent, { withFileTypes: true }).catch(() => [])])
  const names = entries
    .filter((entry) => entry.isDirectory() && entry.name.toLowerCase().startsWith(prefix) && (prefix.startsWith('.') || !entry.name.startsWith('.')))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
    .slice(0, FOLDER_LIMIT)
  return { exists, folders: names.map((name) => path.join(/* turbopackIgnore: true */ parent, name)) }
}

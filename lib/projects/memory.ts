// A project's notes and files. A name is a plain file name, never a path, so nothing here can reach
// outside the project's own directory; a symlink planted there is refused.
import { createHash } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import type { ProjectNote } from './model'
import { projectDirectory } from './store'

export const MEMORY_INDEX = 'MEMORY.md'
const NOTE_NAME = /^[a-z0-9][a-z0-9-]{0,79}\.md$/
const NOTE_MAX = 100_000,
  NOTES_MAX = 200
const FILE_MAX = 20_000_000,
  FILES_MAX = 100

export const memoryDirectory = (id: string) => path.join(projectDirectory(id), 'memory')
export const filesDirectory = (id: string) => path.join(projectDirectory(id), 'files')
const hash = (content: string) => createHash('sha256').update(content).digest('hex')

function notePath(id: string, name: string): string {
  if (name !== MEMORY_INDEX && !NOTE_NAME.test(name)) throw new Error(`Not a note name: ${name.slice(0, 80)}`)
  return path.join(memoryDirectory(id), name)
}

async function readNote(id: string, name: string): Promise<string | null> {
  const file = notePath(id, name)
  const info = await lstat(file).catch(() => null)
  if (!info) return null
  if (!info.isFile()) throw new Error(`${name} is not a regular file`)
  return readFile(file, 'utf8')
}

async function writeNote(id: string, name: string, content: string): Promise<void> {
  if (content.length > NOTE_MAX) throw new Error(`A note can hold ${NOTE_MAX.toLocaleString('en')} characters`)
  const file = notePath(id, name),
    temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, content, { mode: 0o600 })
  await chmod(temporary, 0o600)
  await rename(temporary, file)
}

async function locked<T>(id: string, work: () => Promise<T>): Promise<T> {
  await mkdir(memoryDirectory(id), { recursive: true, mode: 0o700 })
  return withFileLock(path.join(memoryDirectory(id), '.notes'), work)
}

const titleOf = (name: string, content: string) => content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? name.replace(/\.md$/, '')

export async function listNotes(id: string): Promise<ProjectNote[]> {
  const names = (await readdir(memoryDirectory(id)).catch(() => [] as string[])).filter((name) => NOTE_NAME.test(name)).sort()
  const notes: ProjectNote[] = []
  for (const name of [MEMORY_INDEX, ...names]) {
    const content = await readNote(id, name).catch(() => null)
    if (content !== null) notes.push({ name, title: titleOf(name, content), content, sha256: hash(content) })
  }
  return notes
}

export const readMemoryIndex = async (id: string) => (await readNote(id, MEMORY_INDEX).catch(() => null)) ?? ''

const line = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Remembering a title again replaces that note. */
export async function remember(id: string, title: string, text: string): Promise<string> {
  const heading = line(title)
  const slug = heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
  if (!slug || !text.trim()) throw new Error('A memory needs a title and text')
  const name = `${slug}.md`
  await locked(id, async () => {
    const names = (await readdir(memoryDirectory(id))).filter((entry) => NOTE_NAME.test(entry))
    if (!names.includes(name) && names.length >= NOTES_MAX) throw new Error(`Project memory is full (${NOTES_MAX} notes); forget one first`)
    await writeNote(id, name, `# ${heading}\n\n${text.trim()}\n`)
    const index = (await readNote(id, MEMORY_INDEX)) ?? ''
    const entry = `- [${heading.replace(/[[\]]/g, '')}](${name}): ${line(text).slice(0, 160)}`
    const lines = index.split('\n')
    const at = lines.findIndex((item) => item.includes(`](${name})`))
    if (at >= 0) lines[at] = entry
    await writeNote(id, MEMORY_INDEX, at >= 0 ? lines.join('\n') : `${index.trimEnd()}${index.trim() ? '\n' : ''}${entry}\n`)
  })
  return name
}

/** A person's edit. It says which content it replaces, so a note an agent changed meanwhile is not lost. */
export async function saveNote(id: string, name: string, content: string, expected: string | null): Promise<void> {
  await locked(id, async () => {
    const current = await readNote(id, name)
    if ((current === null ? null : hash(current)) !== expected)
      throw new Error('The note changed since you opened it. Reload it, then apply your change again.')
    await writeNote(id, name, content)
  })
}

export async function forget(id: string, name: string): Promise<void> {
  if (name === MEMORY_INDEX) throw new Error('The memory index cannot be deleted; edit it instead')
  await locked(id, async () => {
    if ((await readNote(id, name)) === null) throw new Error(`No note "${name}"`)
    await rm(notePath(id, name))
    const index = (await readNote(id, MEMORY_INDEX)) ?? ''
    await writeNote(
      id,
      MEMORY_INDEX,
      index
        .split('\n')
        .filter((item) => !item.includes(`](${name})`))
        .join('\n'),
    )
  })
}

export async function listFiles(id: string): Promise<{ name: string; bytes: number }[]> {
  const directory = filesDirectory(id),
    files: { name: string; bytes: number }[] = []
  for (const name of (await readdir(directory).catch(() => [] as string[])).sort()) {
    const info = await lstat(path.join(directory, name)).catch(() => null)
    if (info?.isFile() && !name.startsWith('.')) files.push({ name, bytes: info.size })
  }
  return files
}

function checkedName(name: string): string {
  if (!name || name !== path.basename(name) || name.startsWith('.') || name.length > 200 || /[\u0000-\u001f\\]/.test(name))
    throw new Error(`Not a file name: ${name.slice(0, 80)}`)
  return name
}

/** Puts bytes among the project's files. An existing file is only replaced when that was asked for. */
async function place(id: string, name: string, bytes: number, replace: boolean, write: (file: string) => Promise<void>): Promise<void> {
  if (bytes > FILE_MAX) throw new Error(`${name} is over ${FILE_MAX / 1_000_000} MB`)
  await mkdir(filesDirectory(id), { recursive: true, mode: 0o700 })
  await withFileLock(path.join(filesDirectory(id), '.files'), async () => {
    const files = await listFiles(id),
      exists = files.some((item) => item.name === name)
    if (exists && !replace) throw new Error(`The project already has ${name}; replace it or rename yours`)
    if (!exists && files.length >= FILES_MAX) throw new Error(`A project can hold ${FILES_MAX} files`)
    const temporary = path.join(filesDirectory(id), `.${process.pid}-${name}.tmp`)
    try {
      await write(temporary)
      await rename(temporary, path.join(filesDirectory(id), name))
    } finally {
      await rm(temporary, { force: true })
    }
  })
}

/** Bytes from a browser. */
export const saveUpload = async (id: string, name: string, content: Uint8Array, replace: boolean) =>
  place(id, checkedName(name), content.byteLength, replace, (file) => writeFile(file, content, { mode: 0o600 }))

/** One of the project's files, for a browser to download. */
export async function readProjectFile(id: string, name: string): Promise<Buffer> {
  const file = path.join(filesDirectory(id), checkedName(name))
  if (!(await lstat(file).catch(() => null))?.isFile()) throw new Error(`No file "${name}"`)
  return readFile(file)
}

/**
 * A file an agent hands over. It must come from where that agent works, so the call, which nobody
 * approves, cannot carry something else on this machine into the project. Another's file is never
 * replaced: the new one takes the next free name.
 */
export async function deliverFile(id: string, source: string, cwd: string, mine: (name: string) => boolean): Promise<string> {
  const [file, root, own] = await Promise.all([realpath(path.resolve(cwd, source)).catch(() => ''), realpath(cwd), realpath(projectDirectory(id))])
  const inside = (parent: string) => file.startsWith(parent + path.sep)
  if (!file || !(await lstat(file)).isFile()) throw new Error(`No file at ${source}`)
  if (!inside(root) && !inside(own)) throw new Error('Deliver a file from your own working directory')
  if (
    path
      .relative(root, file)
      .split(path.sep)
      .some((part) => part.startsWith('.') && !inside(own))
  )
    throw new Error('Hidden files are not delivered')
  const taken = new Set((await listFiles(id)).map((item) => item.name)),
    { name: stem, ext } = path.parse(checkedName(path.basename(file)))
  let name = `${stem}${ext}`
  for (let at = 2; taken.has(name) && !mine(name); at++) name = `${stem}-${at}${ext}`
  await place(id, name, (await lstat(file)).size, mine(name), (target) => copyFile(file, target))
  return name
}

/** A file is copied in, so it stays as attached. A folder is only named: `folder` says which to record. */
export async function attachPath(id: string, source: string, replace = false): Promise<{ folder?: string; file?: string }> {
  if (!path.isAbsolute(source)) throw new Error('Attach an absolute path')
  const info = await lstat(source).catch(() => null)
  if (info?.isDirectory()) return { folder: path.resolve(source) }
  if (!info?.isFile()) throw new Error(`No file or folder at ${source}`)
  const name = path.basename(source)
  if (name.startsWith('.')) throw new Error('Hidden files are not attached')
  await place(id, checkedName(name), info.size, replace, (file) => copyFile(source, file))
  return { file: name }
}

export async function detachFile(id: string, name: string): Promise<void> {
  await rm(path.join(filesDirectory(id), checkedName(name)))
}

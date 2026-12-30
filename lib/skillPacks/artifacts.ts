// Guarded reads and writes of a skill pack's documents. A path may only name a file inside the
// allowed areas of the repository, and a write must say which content it replaces. Node only.
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'

export interface Artifact {
  path: string
  content: string
  sha256: string
}
export interface ArtifactAreas {
  /** Repo-relative directories whose files may be named. */
  directories: readonly string[]
  /** Repo-relative files that may be named. */
  files?: readonly string[]
  /** Names the pack in a refusal. */
  label: string
}

const MAX_BYTES = 1_000_000
export const STALE_ARTIFACT = 'The file changed since you opened it. Reload it, then apply your change again.'
export const artifactHash = (content: string) => createHash('sha256').update(content, 'utf8').digest('hex')
export const insideDirectory = (parent: string, child: string) => {
  const relative = path.relative(parent, child)
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative)
}

async function artifactFile(root: string, relative: string, areas: ArtifactAreas): Promise<string> {
  const file = path.resolve(root, relative)
  const refuse = () => new Error(`Not a ${areas.label} artifact: ${relative.slice(0, 200)}`)
  const allowed = (base: string, candidate: string) =>
    areas.directories.some((area) => insideDirectory(path.join(base, area), candidate)) ||
    (areas.files ?? []).some((name) => path.join(base, name) === candidate)
  if (!allowed(root, file)) throw refuse()
  // The real file, so a symlink inside an area cannot name something outside it.
  const real = await realpath(file).catch(() => null)
  if (!real || !allowed(await realpath(root), real)) throw refuse()
  const info = await stat(real)
  if (!info.isFile() || info.size > MAX_BYTES) throw refuse()
  return real
}

export async function readPackArtifact(root: string, relative: string, areas: ArtifactAreas): Promise<Artifact> {
  const content = await readFile(await artifactFile(root, relative, areas), 'utf8')
  return { path: relative, content, sha256: artifactHash(content) }
}

export async function updatePackArtifact(
  root: string,
  relative: string,
  expected: string,
  areas: ArtifactAreas,
  lock: string,
  change: (content: string) => string,
): Promise<Artifact> {
  const file = await artifactFile(root, relative, areas)
  await mkdir(path.dirname(lock), { recursive: true })
  return withFileLock(lock, async () => {
    const current = await readFile(file, 'utf8')
    if (artifactHash(current) !== expected) throw new Error(STALE_ARTIFACT)
    const next = change(current)
    if (Buffer.byteLength(next) > MAX_BYTES) throw new Error('That file would be too large')
    const mode = (await lstat(file)).mode & 0o777
    const temporary = `${file}.${process.pid}.tmp`
    await writeFile(temporary, next, { mode: 0o600 })
    await chmod(temporary, mode)
    await rename(temporary, file)
    return { path: relative, content: next, sha256: artifactHash(next) }
  })
}

/** Keep the file's own line endings: an editor hands back LF. */
export const keepLineEndings = (content: string) => (current: string) => (current.includes('\r\n') ? content.replace(/\r?\n/g, '\r\n') : content)

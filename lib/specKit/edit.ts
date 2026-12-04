// Guarded reads and writes of Spec Kit artifacts. A path may only name a file under specs/ or
// .specify/{memory,templates}, and a write must say which content it replaces. Node only.
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, stat, writeFile, chmod } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import { answerClarification, setCheckbox } from './parse'
import type { SpecArtifact } from './types'

const ALLOWED = ['specs', path.join('.specify', 'memory'), path.join('.specify', 'templates')]
const MAX_BYTES = 1_000_000
const hash = (content: string) => createHash('sha256').update(content, 'utf8').digest('hex')
const inside = (parent: string, child: string) => { const relative = path.relative(parent, child); return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative) }

async function artifactFile(root: string, relative: string): Promise<string> {
  const file = path.resolve(root, relative)
  const refuse = () => new Error(`Not a Spec Kit artifact: ${relative.slice(0, 200)}`)
  if (!ALLOWED.some(area => inside(path.join(root, area), file))) throw refuse()
  // The real file, so a symlink inside specs/ cannot name something outside it.
  const real = await realpath(file).catch(() => null)
  const realRoot = await realpath(root)
  if (!real || !ALLOWED.some(area => inside(path.join(realRoot, area), real))) throw refuse()
  const info = await stat(real)
  if (!info.isFile() || info.size > MAX_BYTES) throw refuse()
  return real
}

export async function readArtifact(root: string, relative: string): Promise<SpecArtifact> {
  const content = await readFile(await artifactFile(root, relative), 'utf8')
  return { path: relative, content, sha256: hash(content) }
}

export const STALE_ARTIFACT = 'The file changed since you opened it. Reload it, then apply your change again.'

async function update(root: string, relative: string, expected: string, change: (content: string) => string): Promise<SpecArtifact> {
  const file = await artifactFile(root, relative)
  const lockDir = path.join(root, '.specify')
  await mkdir(lockDir, { recursive: true })
  return withFileLock(path.join(lockDir, 'agent-viewer-edit'), async () => {
    const current = await readFile(file, 'utf8')
    if (hash(current) !== expected) throw new Error(STALE_ARTIFACT)
    const next = change(current)
    if (Buffer.byteLength(next) > MAX_BYTES) throw new Error('That file would be too large')
    const mode = (await lstat(file)).mode & 0o777
    const temporary = `${file}.${process.pid}.tmp`
    await writeFile(temporary, next, { mode: 0o600 })
    await chmod(temporary, mode)
    await rename(temporary, file)
    return { path: relative, content: next, sha256: hash(next) }
  })
}

export const saveArtifact = (root: string, relative: string, content: string, sha256: string) =>
  // Keep the file's own line endings: an editor hands back LF.
  update(root, relative, sha256, current => current.includes('\r\n') ? content.replace(/\r?\n/g, '\r\n') : content)
export const toggleCheckbox = (root: string, relative: string, line: number, done: boolean, sha256: string) => update(root, relative, sha256, content => setCheckbox(content, line, done))
export const clarifyArtifact = (root: string, relative: string, index: number, answer: string, sha256: string) => update(root, relative, sha256, content => answerClarification(content, index, answer))

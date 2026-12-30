// A repository's Compound Engineering documents, on upstream's layout. Node only.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { artifactHash, insideDirectory, type ArtifactAreas } from '../skillPacks/artifacts'
import { heading, frontmatter, parsePlan, parseSolution } from './parse'
import type { CeDocument, CePlan, CeSolution } from './types'

export const CONFIG_FILE = path.join('.compound-engineering', 'config.yaml')
const ROOT_FILES = [
  ['STRATEGY.md', 'strategy'],
  ['CONCEPTS.md', 'concepts'],
  ['CODING_STANDARDS.md', 'standards'],
] as const
const MAX_FILES = 300,
  MAX_BYTES = 500_000,
  MAX_DEPTH = 4

/** The checkout `cwd` is in, so a subdirectory reads the same documents as the root. */
export function compoundRoot(cwd: string): string {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(/* turbopackIgnore: true */ dir, '.git'))) return dir
    if (path.dirname(dir) === dir) return path.resolve(cwd)
  }
}

/** `docs_root` from the repository config, validated as upstream requires. Never falls back on a bad value. */
export function docsRoot(root: string): string {
  let config = ''
  try {
    config = readFileSync(path.join(root, CONFIG_FILE), 'utf8')
  } catch {
    return 'docs'
  }
  const raw = config
    .match(/^docs_root:[ \t]*(.*)$/m)?.[1]
    ?.trim()
    .replace(/\s+#.*$/, '')
    .replace(/^(["'])(.*)\1$/, '$2')
  if (!raw || raw.startsWith('#')) return 'docs'
  const refuse = (): never => {
    throw new Error(`docs_root "${raw.slice(0, 100)}" in ${CONFIG_FILE} must be a directory inside the repository`)
  }
  const target = path.resolve(root, raw)
  if (path.isAbsolute(raw) || !insideDirectory(root, target) || path.relative(root, target).split(path.sep)[0] === '.git') refuse()
  // The nearest existing ancestor's real path, so a symlink cannot point the root elsewhere.
  let existing = target
  while (!existsSync(existing)) existing = path.dirname(existing)
  const real = realpathSync(existing),
    base = realpathSync(root)
  if (real !== base && !insideDirectory(base, real)) refuse()
  if (existing === target && real === base) refuse()
  return path.relative(root, target)
}

export const compoundAreas = (docs: string): ArtifactAreas => ({ label: 'Compound Engineering', directories: [docs], files: ROOT_FILES.map(([name]) => name) })

function markdownFiles(root: string, relative: string): string[] {
  const found: string[] = []
  const walk = (dir: string, depth: number) => {
    let entries
    try {
      entries = readdirSync(path.join(root, dir), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const next = path.join(dir, entry.name)
      if (entry.isDirectory() && depth < MAX_DEPTH) walk(next, depth + 1)
      else if (entry.isFile() && /\.(md|html)$/.test(entry.name) && found.length < MAX_FILES * 4) found.push(next)
    }
  }
  try {
    if (!lstatSync(path.join(root, relative)).isDirectory()) return []
  } catch {
    return []
  }
  walk(relative, 0)
  // Upstream names documents by date, so the newest names are the ones to keep.
  return found.sort((a, b) => path.basename(b).localeCompare(path.basename(a))).slice(0, MAX_FILES)
}

function read(root: string, relative: string): string | null {
  try {
    const file = path.join(root, relative)
    return statSync(file).size > MAX_BYTES ? null : readFileSync(file, 'utf8')
  } catch {
    return null
  }
}
const each = <T>(root: string, relative: string, parse: (file: string, source: string) => T): T[] =>
  markdownFiles(root, relative).flatMap((file) => {
    const source = read(root, file)
    return source === null ? [] : [parse(file, source)]
  })

export const readPlans = (root: string, docs: string): CePlan[] => each(root, path.join(docs, 'plans'), parsePlan)
export const readPlan = (root: string, relative: string): CePlan | null => {
  const source = read(root, relative)
  return source === null ? null : parsePlan(relative, source)
}
export const readSolutions = (root: string, docs: string): CeSolution[] => each(root, path.join(docs, 'solutions'), parseSolution)

export function readDocuments(root: string, docs: string): CeDocument[] {
  const document =
    (kind: CeDocument['kind']) =>
    (file: string, source: string): CeDocument => {
      const front = frontmatter(source)
      return {
        path: file,
        kind,
        title: (typeof front.title === 'string' && front.title) || heading(source) || path.basename(file),
        date: typeof front.date === 'string' ? front.date : '',
      }
    }
  return [
    ...ROOT_FILES.flatMap(([name, kind]) => {
      const source = read(root, name)
      return source === null ? [] : [document(kind)(name, source)]
    }),
    ...each(root, path.join(docs, 'brainstorms'), document('brainstorm')),
    ...each(root, path.join(docs, 'ideation'), document('ideation')),
  ]
}

/** Content hashes of a directory's documents, to tell afterwards what a stage wrote. */
export function documentHashes(root: string, relative: string): Record<string, string> {
  return Object.fromEntries(
    markdownFiles(root, relative).flatMap((file) => {
      const source = read(root, file)
      return source === null ? [] : [[file, artifactHash(source)]]
    }),
  )
}
export const changedSince = (before: Record<string, string>, after: Record<string, string>) => Object.keys(after).filter((file) => before[file] !== after[file])

/** The config and artifact folders upstream expects. Never overwrites. */
export async function initProject(root: string): Promise<string[]> {
  const created: string[] = []
  const write = async (relative: string, content: string) => {
    const file = path.join(root, relative)
    await mkdir(path.dirname(file), { recursive: true })
    try {
      await writeFile(file, content, { flag: 'wx' })
      created.push(relative)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  await write(CONFIG_FILE, '# Compound Engineering settings for this repository.\n# docs_root: docs\n')
  await write(path.join('.compound-engineering', '.gitignore'), 'config.local.yaml\n')
  const docs = docsRoot(root)
  for (const folder of ['plans', 'solutions', 'ideation']) await write(path.join(docs, folder, '.gitkeep'), '')
  return created
}

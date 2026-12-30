// Which files belong in the graph. Git decides what is tracked or untracked-but-not-ignored, so
// node_modules, build output and anything in .gitignore are skipped without a second ignore parser.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { languageForPath } from './parse'

export const MAX_FILE_BYTES = 1_000_000
const GENERATED_CSHARP = /\.(g|g\.i|designer|generated)\.cs$/i
const BUILD_DIRECTORY = /(^|\/)(bin|obj|node_modules|dist|\.next|__pycache__|\.venv|venv)\/|(^|\/)vendor\/.*\.go$|(^|\/)target\/.*\.rs$/

export type CodeGraphConfig = { exclude: string[]; include: string[] }

const git = (cwd: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })

/** `.brumby/code-graph.json`: `{ "exclude": ["vendor/**"], "include": ["scripts/**"] }`. A bad file means no config. */
export async function readCodeGraphConfig(root: string): Promise<CodeGraphConfig> {
  try {
    const parsed = JSON.parse(
      await readFile(path.join(root, '.brumby', 'code-graph.json'), 'utf8').then((text) => text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')),
    )
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])
    return { exclude: strings(parsed.exclude), include: strings(parsed.include) }
  } catch {
    return { exclude: [], include: [] }
  }
}

/** A `*`/`**` glob, anchored at the repository root. */
export function globToRegExp(glob: string): RegExp {
  const source = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/?/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '(?:.*/)?')
  return new RegExp(`^${source}(?:/.*)?$`)
}

export type WalkResult = { files: string[]; skippedByConfig: number }

export async function listSourceFiles(root: string, config: CodeGraphConfig): Promise<WalkResult> {
  const tracked = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).catch(() => '')
  const exclude = config.exclude.map(globToRegExp),
    include = config.include.map(globToRegExp)
  const seen = new Set<string>(),
    files: string[] = []
  let skippedByConfig = 0
  for (const entry of tracked.split('\0')) {
    if (!entry || seen.has(entry)) continue
    seen.add(entry)
    const relative = entry.split(path.sep).join('/')
    if (!languageForPath(relative)) continue
    if (GENERATED_CSHARP.test(relative) || BUILD_DIRECTORY.test(relative)) continue
    if (exclude.some((pattern) => pattern.test(relative)) && !include.some((pattern) => pattern.test(relative))) {
      skippedByConfig++
      continue
    }
    files.push(relative)
  }
  return { files: files.sort(), skippedByConfig }
}

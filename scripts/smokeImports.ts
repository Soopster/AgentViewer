// Which smokes can notice a change: those that import a changed file, however far down, or name its path.
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import path from 'node:path'

const CODE = '{app,bin,channels,components,lib,plugins,scripts,tui,workers}/**/*.{ts,tsx,mjs,js}'
/** Imports, workers and programs started by path alike: anything written as a relative or `@/` path, and paths from the root such as 'scripts/x.ts'. */
const PATHS = /['"`]((?:\.{1,2}|@|app|bin|components|lib|plugins|scripts|tui|workers)\/[^'"`\s$]+)['"`]/g
const ENDINGS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx']

/** Against `since`, with what is not committed or not added yet. */
export function changedFiles(root: string, since = 'HEAD'): string[] {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  return [...new Set([...git('diff', '--name-only', '--no-renames', since), ...git('ls-files', '--others', '--exclude-standard')])]
}

/** The smokes that reach one of `changed`, with how many imports away it is: nearest first, because those say the most. */
export function smokesReaching(root: string, smokes: string[], changed: string[]): Array<{ file: string; steps: number }> {
  const files = globSync(CODE, { cwd: root, exclude: (name) => name === 'node_modules' || name.startsWith('.') }).map((file) => file.replaceAll('\\', '/'))
  const known = new Set([...files, ...changed])
  const importers = new Map<string, string[]>()
  for (const file of files) {
    for (const [, written] of readFileSync(path.join(root, file), 'utf8').matchAll(PATHS)) {
      const target = written!.startsWith('@/') ? written!.slice(2) : written!.startsWith('.') ? path.posix.join(path.posix.dirname(file), written!) : written!
      const found = ENDINGS.map((ending) => target + ending).find((name) => known.has(name) || (path.posix.extname(name) && existsSync(path.join(root, name))))
      if (!found) continue
      const list = importers.get(found)
      if (list) list.push(file)
      else importers.set(found, [file])
    }
  }
  const steps = new Map(changed.map((file) => [file, 0]))
  const queue = [...changed]
  for (let file = queue.shift(); file; file = queue.shift())
    for (const importer of importers.get(file) ?? []) {
      if (steps.has(importer)) continue
      steps.set(importer, steps.get(file)! + 1)
      queue.push(importer)
    }
  return smokes
    .filter((file) => steps.has(file))
    .map((file) => ({ file, steps: steps.get(file)! }))
    .sort((a, b) => a.steps - b.steps || a.file.localeCompare(b.file))
}

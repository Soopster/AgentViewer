// One board per repository (worktrees share it), kept outside the checkout. The CLI,
// a TUI and the web daemon all write it, so every change is a locked read-modify-write.

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import { findRepoRoot } from '../worktreeTasks'
import { BUILTIN_FORMULAS, parseFormula, type Formula } from './formulas'
import type { BeadBoard } from './model'
import { applyBeadOperation, type BeadContext, type BeadOperation, type BeadResult } from './operations'

export const beadsHome = () => process.env.BRUMBY_BEADS_DIR || path.join(os.homedir(), '.brumby', 'beads')

const roots = new Map<string, string>()
export async function beadsRoot(cwd: string): Promise<string> {
  if (!path.isAbsolute(cwd)) throw new Error('A repository directory is required')
  let root = roots.get(cwd)
  if (!root) {
    root = (await findRepoRoot(cwd)) ?? path.resolve(cwd)
    roots.set(cwd, root)
    if (roots.size > 200) roots.delete(roots.keys().next().value!)
  }
  return root
}
export const boardFile = (repoRoot: string) => path.join(beadsHome(), `${createHash('sha256').update(repoRoot).digest('hex').slice(0, 32)}.json`)

const emptyBoard = (): BeadBoard => ({ version: 1, prefix: 'bd', issues: [], events: [] })

/** Null when the repository has no board yet. A board that does not parse is refused, never overwritten. */
export async function readBoardFile(repoRoot: string): Promise<BeadBoard | null> {
  let text: string
  try {
    text = await readFile(boardFile(repoRoot), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  const value = JSON.parse(text) as BeadBoard
  if (value?.version !== 1 || !Array.isArray(value.issues) || !Array.isArray(value.events)) throw new Error(`${boardFile(repoRoot)} is not a Beads board`)
  return value
}

export const hasBoard = (repoRoot: string) => existsSync(boardFile(repoRoot))

async function writeJson(file: string, value: unknown) {
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(value)}\n`, { mode: 0o600 })
  await rename(temporary, file)
}

/** Runs `change` against the board under the file lock. A throw writes nothing. */
export async function changeBoard<T>(repoRoot: string, change: (board: BeadBoard) => T): Promise<{ board: BeadBoard; value: T }> {
  const file = boardFile(repoRoot)
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  return withFileLock(file, async () => {
    const board = (await readBoardFile(repoRoot)) ?? emptyBoard()
    const value = change(board)
    await writeJson(file, { ...board, repoRoot })
    return { board, value }
  })
}

export const formulaDirs = (repoRoot: string) => [path.join(repoRoot, '.brumby', 'formulas'), path.join(beadsHome(), 'formulas')]

/** Project formulas first, then the user's, then the built-ins; the first of a name wins. */
export async function readFormulas(repoRoot: string): Promise<{ formulas: Formula[]; problems: string[] }> {
  const formulas: Formula[] = [],
    problems: string[] = []
  for (const dir of formulaDirs(repoRoot)) {
    let names: string[]
    try {
      names = await readdir(/* turbopackIgnore: true */ dir)
    } catch {
      continue
    }
    for (const name of names
      .filter((item) => item.endsWith('.formula.json'))
      .sort()
      .slice(0, 100)) {
      try {
        const formula = parseFormula(JSON.parse(await readFile(path.join(dir, name), 'utf8')))
        if (!formulas.some((item) => item.formula === formula.formula)) formulas.push(formula)
      } catch (error) {
        problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  for (const formula of BUILTIN_FORMULAS) if (!formulas.some((item) => item.formula === formula.formula)) formulas.push(formula)
  return { formulas, problems }
}

export async function saveFormula(repoRoot: string, formula: Formula): Promise<string> {
  const dir = formulaDirs(repoRoot)[0]!
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, `${parseFormula(formula).formula}.formula.json`)
  if (existsSync(file)) throw new Error(`${file} already exists`)
  await writeFile(file, `${JSON.stringify(formula, null, 2)}\n`)
  return file
}

export async function applyToRepo(repoRoot: string, operation: BeadOperation, by: string, now = Date.now()): Promise<{ board: BeadBoard; result: BeadResult }> {
  const context: BeadContext = { by, now, formulas: operation.type === 'pour' ? (await readFormulas(repoRoot)).formulas : undefined }
  const { board, value } = await changeBoard(repoRoot, (target) => applyBeadOperation(target, operation, context))
  return { board, result: value }
}

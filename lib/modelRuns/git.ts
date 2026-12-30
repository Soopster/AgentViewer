import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { findRepoRoot, WORKTREE_TASKS_DIR } from '../worktreeTasks'
import type { Candidate, ModelRun } from '../plugins/modelRuns'

const exec = promisify(execFile)
async function git(cwd: string, args: string[], env = process.env) {
  return (await exec('git', args, { cwd, env, maxBuffer: 12 * 1024 * 1024, encoding: 'utf8' })).stdout
}
export async function checkoutRoot(cwd: string) {
  return realpath(/* turbopackIgnore: true */ (await git(cwd, ['rev-parse', '--show-toplevel'])).trimEnd())
}

export async function checkout(cwd: string) {
  const root = await checkoutRoot(cwd)
  return { root, base: (await git(root, ['rev-parse', 'HEAD'])).trim(), branch: (await git(root, ['branch', '--show-current'])).trim() }
}

// Take a complete diff including files the model never staged. Seed the private
// index with HEAD so tracked files covered by ignore rules remain tracked.
export async function inspect(run: ModelRun, item: Candidate) {
  const cwd = item.path
  if (
    !cwd ||
    !item.branch ||
    !cwd.startsWith(path.join(run.root, WORKTREE_TASKS_DIR) + path.sep) ||
    (await realpath(cwd)) !== cwd ||
    (await findRepoRoot(cwd)) !== run.root ||
    (await checkout(cwd)).branch !== item.branch
  )
    throw new Error('Candidate worktree missing or on another branch.')
  const dir = await mkdtemp(path.join(tmpdir(), 'brumby-comparison-'))
  try {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') }
    await git(cwd, ['read-tree', 'HEAD'], env)
    await git(cwd, ['add', '-A', '--', '.', ':(exclude).brumby-data', ':(exclude).brumby-worktrees'], env)
    const args = [
      '--cached',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--no-color',
      run.base,
      '--',
      '.',
      ':(exclude).brumby-data',
      ':(exclude).brumby-worktrees',
    ]
    const patch = await git(cwd, ['-c', 'core.quotePath=true', 'diff', '--binary', '--src-prefix=a/', '--dst-prefix=b/', ...args], env)
    const files = (await git(cwd, ['diff', '--name-only', '-z', ...args], env)).split('\0').filter(Boolean).length
    if (patch.includes('\uFFFD') || patch.length > 500000 || patch.includes('\nGIT binary patch\n'))
      throw new Error('Large, binary or non-UTF-8 diff. Review and merge in Git.')
    return { revision: createHash('sha256').update(patch).digest('hex'), files, diff: patch }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function stage(run: ModelRun, item: Candidate, revision: string) {
  if (run.staged !== undefined || item.status !== 'complete') throw new Error('This result cannot be staged.')
  const review = await inspect(run, item)
  if (!review.files || review.revision !== revision) throw new Error('Changes moved. Review the diff again.')
  const current = await checkout(run.root)
  if (current.branch !== run.branch || current.base !== run.base || (await git(run.root, ['status', '--porcelain']))) {
    throw new Error('Staging requires a clean original checkout on the starting branch and commit.')
  }
  // Apply exactly the reviewed bytes. Never commit, reset or delete either checkout.
  await new Promise<void>((resolve, reject) => {
    const child = spawn('git', ['apply', '--index', '--whitespace=nowarn', '-'], { cwd: run.root })
    let error = ''
    child.stderr.on('data', (chunk) => {
      error += chunk
    })
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(error || 'Git could not apply the patch'))))
    child.stdin.end(review.diff)
  })
}

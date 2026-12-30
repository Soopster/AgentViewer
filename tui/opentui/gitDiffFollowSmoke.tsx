/** @jsxImportSource @opentui/react */
// The Git review's file list follows the diff: as the cursor walks into the next file, that file is
// selected. Two things broke it: the list followed the top of the viewport, which lags the cursor by
// up to a screen, and `git status` quotes a path holding a space while diff headers do not, so such a
// file never matched at all (common on Windows, where project folders often have spaces).
import React from 'react'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parsePatchFiles } from '@pierre/diffs'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { GitReviewPopover as GitPopover } from '../../plugins/git/tui/GitPopover'
import { fetchGitData } from '../../lib/gitProvider'
import { runGitCommand } from '../../lib/gitNodeProvider'
import { parseStatusEntries, unquoteGitPath } from '../../lib/gitWorkspaceStatus'
// Presses further apart than this do not accelerate (VELOCITY_RESET_MS in scrollVelocity.ts).
const VELOCITY_RESET_MS = 180

const execFileAsync = promisify(execFile)
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

// ── Unquoting, as porcelain v1 prints paths ─────────────────────────────────
check(unquoteGitPath('plain/path.ts') === 'plain/path.ts', 'an unquoted path changed')
check(unquoteGitPath('"My Dir/a file.ts"') === 'My Dir/a file.ts', 'a spaced path kept its quotes')
check(unquoteGitPath('"\\303\\274.ts"') === 'ü.ts', 'octal UTF-8 bytes not decoded')
check(unquoteGitPath('"tab\\there \\"q\\" back\\\\slash"') === 'tab\there "q" back\\slash', 'C escapes not decoded')
const renamed = parseStatusEntries(['R  "old name.ts" -> "new name.ts"'])
check(renamed[0]!.path === 'new name.ts' && renamed[0]!.previousPath === 'old name.ts', `quoted rename misparsed: ${JSON.stringify(renamed)}`)

const root = await realpath(await mkdtemp(join(tmpdir(), 'brumby-git-follow-')))
const reviewDir = await mkdtemp(join(tmpdir(), 'brumby-review-state-'))
process.env.BRUMBY_REVIEW_DIR = reviewDir
type Key = { name: string; ctrl: boolean; shift: boolean; sequence: string }
let handleKey: ((key: Key) => void) | null = null
const press = (name: string, sequence = name): Key => ({ name, ctrl: false, shift: false, sequence })
let setup: Awaited<ReturnType<typeof testRender>> | null = null
async function flush(delay = 300) {
  await act(async () => {
    await setup!.flush()
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
  })
  await setup!.flush()
}

try {
  const git = (...args: string[]) => execFileAsync('git', args, { cwd: root })
  await git('init', '-q', '-b', 'main')
  await git('config', 'user.email', 'brumby@example.invalid')
  await git('config', 'user.name', 'Brumby')
  const lines = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix} ${index}`).join('\n') + '\n'
  await mkdir(join(root, 'My Dir'))
  await writeFile(join(root, 'My Dir', 'a file.ts'), lines('alpha', 40))
  await writeFile(join(root, 'zeta.ts'), lines('zeta', 40))
  await git('add', '.')
  await git('commit', '-qm', 'init')
  await writeFile(join(root, 'My Dir', 'a file.ts'), lines('ALPHA', 40))
  await writeFile(join(root, 'zeta.ts'), lines('ZETA', 40))

  // Status and diff now name the spaced file the same way.
  const data = await fetchGitData(root, runGitCommand)
  const statusPaths = data.status.map((entry) => entry.path).sort()
  const { stdout: patch } = await git('diff')
  const diffNames = parsePatchFiles(patch)
    .flatMap((parsed) => parsed.files.map((file) => file.name))
    .sort()
  check(JSON.stringify(statusPaths) === JSON.stringify(diffNames), `status ${JSON.stringify(statusPaths)} vs diff ${JSON.stringify(diffNames)}`)

  setup = await testRender(
    <GitPopover
      cwd={root}
      theme={DARK_THEME}
      width={130}
      height={30}
      onClose={() => {}}
      onKeyHandlerReady={(handler) => {
        handleKey = handler
      }}
    />,
    { width: 130, height: 30 },
  )
  await flush(800)
  // The file list marks its cursor row with a bar while the diff has focus, and paints it otherwise.
  const selectedFile = () => {
    const frame = setup!.captureCharFrame().split('\n')
    const spans = setup!.captureSpans().lines
    const rowOf = (name: string) => frame.findIndex((line) => line.slice(0, 42).includes(name))
    const alpha = rowOf('a file.ts'),
      zeta = rowOf('zeta.ts')
    check(alpha >= 0 && zeta >= 0, `file list rows missing:\n${frame.join('\n')}`)
    const marked = (row: number) => frame[row]!.slice(0, 42).includes('▎')
    if (marked(alpha) !== marked(zeta)) return marked(alpha) ? 'alpha' : 'zeta'
    const bgOf = (row: number) =>
      (spans[row]?.spans ?? [])
        .find((span) => /file\.ts|zeta\.ts/.test(span.text))
        ?.bg.toInts()
        .join(',')
    const base = bgOf(zeta + 1 < frame.length ? zeta + 1 : alpha - 1)
    return bgOf(alpha) !== base ? 'alpha' : bgOf(zeta) !== base ? 'zeta' : 'none'
  }
  check(selectedFile() === 'alpha', `the first file is not selected on open:\n${setup!.captureCharFrame()}`)
  // Focus the diff and walk the cursor down one row at a time into the second file. The list must
  // switch while the first file's header is still at the top (the cursor is a screen below it).
  await act(async () => {
    handleKey?.(press('tab', '\t'))
  })
  await flush(200)
  let switchedAt = -1
  for (let step = 1; step <= 200; step += 1) {
    await act(async () => {
      handleKey?.(press('j'))
    })
    await flush(0)
    await new Promise((resolve) => setTimeout(resolve, VELOCITY_RESET_MS + 10))
    if (selectedFile() === 'zeta') {
      switchedAt = step
      break
    }
  }
  check(switchedAt > 0, 'walking the diff cursor into the second file never selected it in the file list')
  // One row per press (presses are spaced past the key-repeat acceleration). The first file is its
  // header, its hunk header and 80 changed rows, so the cursor enters the second file on press 84.
  // Following the viewport's top instead switched about a screen later (98 at this height).
  check(switchedAt <= 86, `the file list switched only after ${switchedAt} presses: it lags the diff cursor`)
  console.log(`git diff follow smoke: ok (switched at step ${switchedAt})`)
} finally {
  if (setup)
    await act(async () => {
      setup!.renderer.destroy()
    })
  await rm(root, { recursive: true, force: true })
  await rm(reviewDir, { recursive: true, force: true })
}

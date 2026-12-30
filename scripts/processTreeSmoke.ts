// Pins lib/processTree.mjs: stopping a child also stops what it started, on POSIX and by the Windows
// path, and nothing in the app goes around it. The Windows half runs the real code against a
// stand-in `taskkill` that kills the same tree; the real taskkill is not exercised here.
import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { killProcessTree } from '../lib/processTree.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

// Only these may call kill themselves, each because its child starts nothing of its own
// (or, for the pseudoconsole, because ending it ends its tree).
const ALONE = new Set([
  'lib/processTree.mjs',
  'lib/ptyBridge.ts',
  'lib/terminalSession.ts', // ConPTY
  'lib/acpClientPool.ts', // POSIX: descendants that left the group, by pid
  'bin/brumby-coord-admin.mjs', // POSIX: asks a worker, which stops its own child
  'lib/git/command.ts',
  'lib/git/workspaceService.ts', // git reads
  'tui/opentui/bulkReadClient.ts', // reads files and answers, and is only stopped when idle
  'tui/opentui/transcriptCompilerClient.ts',
  'tui/opentui/app/clipboard.ts',
  'tui/opentui/voiceRecorder.ts',
  'plugins/editor/tui/editorProjectSearch.ts',
])
const used = new Set<string>()
const walk = (dir: string) => {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      if (!['node_modules', 'vendor'].includes(entry.name)) walk(file)
      continue
    }
    if (!/\.(ts|tsx|mjs)$/.test(entry.name) || /Smoke|Perf|\.d\./.test(entry.name)) continue
    const code = readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n')
    // `kill(pid, 0)` only asks whether a process is alive.
    if (!/\.kill\((?![^()]*(?:\([^()]*\))?[^()]*, 0\))|['"]taskkill['"]/.test(code)) continue
    used.add(file)
    assert(ALONE.has(file), `${file} stops a process itself; use killProcessTree, or its children keep running on Windows`)
  }
}
for (const dir of ['lib', 'tui', 'plugins', 'bin', 'app']) walk(dir)
for (const file of ALONE) assert(used.has(file), `${file} no longer kills anything; take it off the list`)
console.log('every stop goes through killProcessTree')

if (process.platform === 'win32') process.exit(0)
const scratch = mkdtempSync(path.join(tmpdir(), 'brumby-process-tree-'))
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail(what)
}
let count = 0
/** A shell that starts a program and waits, which is what an npm shim is. */
async function shim(detached: boolean): Promise<{ child: ChildProcess; inner: number }> {
  const file = path.join(scratch, `inner-${count++}`)
  const child = spawn('/bin/sh', ['-c', `sleep 60 & echo $! > ${file}; wait`], { detached, stdio: 'ignore' })
  await until(() => existsSync(file) && readFileSync(file, 'utf8').trim() !== '', 'the inner program did not start')
  return { child, inner: Number(readFileSync(file, 'utf8')) }
}
const started: number[] = []
const originalPath = process.env.PATH
try {
  const posix = await shim(true)
  started.push(posix.inner, posix.child.pid!)
  killProcessTree(posix.child, 'SIGTERM')
  await until(() => !alive(posix.inner) && posix.child.signalCode !== null, 'POSIX left the inner program running')

  const log = path.join(scratch, 'taskkill.log')
  const fake = path.join(scratch, 'taskkill')
  writeFileSync(fake, `#!/bin/sh\necho "$@" >> ${log}\ntree() { for c in $(pgrep -P $1); do tree $c; done; kill -9 $1; }\ntree $2\n`)
  chmodSync(fake, 0o755)
  process.env.PATH = `${scratch}:${originalPath}`

  // Not detached: here only the tree walk can reach the inner program.
  const windows = await shim(false)
  started.push(windows.inner, windows.child.pid!)
  killProcessTree(windows.child, 'SIGTERM', 'win32')
  await until(() => !alive(windows.inner) && windows.child.signalCode !== null, 'Windows left the inner program running')
  assert.equal(readFileSync(log, 'utf8').trim(), `/PID ${windows.child.pid} /T /F`, 'a console program refuses to stop unless it is forced')

  // Its pid may be another program's by now.
  killProcessTree(windows.child, 'SIGKILL', 'win32')
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 1, 'an exited child was killed again by pid')

  // No taskkill at all still stops the child itself.
  process.env.PATH = path.join(scratch, 'nothing')
  const bare = spawn('/bin/sleep', ['60'], { stdio: 'ignore' })
  started.push(bare.pid!)
  killProcessTree(bare, 'SIGTERM', 'win32')
  await until(() => bare.signalCode !== null, 'without taskkill the child was left running')
  console.log('process tree smoke passed')
} finally {
  process.env.PATH = originalPath
  for (const pid of started)
    if (alive(pid))
      try {
        execFileSync('/bin/kill', ['-9', String(pid)])
      } catch {
        /* gone */
      }
  rmSync(scratch, { recursive: true, force: true })
}

// The background daemon a TUI can attach to, so closing the window does not
// stop the work (herdr's server/client split). `brumby --daemon` starts
// one if none is answering and attaches; `brumby daemon stop` ends it.
//
// The daemon is the ordinary `brumby web` process, detached. Nothing here
// decides what it hosts: turns started through an attached TUI run server-side,
// which is what lets them outlive the client.

import { killProcessTree } from '../lib/processTree.mjs'
import { spawn } from 'node:child_process'
import { existsSync, openSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DAEMON_START_TIMEOUT_MS = 90_000
const PROBE_TIMEOUT_MS = 1_500

export function daemonStateDir() {
  return path.resolve(process.env.BRUMBY_DAEMON_HOME || path.join(os.homedir(), '.brumby', 'daemon'))
}

export function daemonRecordPath(port) {
  return path.join(daemonStateDir(), `${port}.json`)
}

export function daemonLogPath(port) {
  return path.join(daemonStateDir(), `${port}.log`)
}

/**
 * What is answering on this port: a brumby daemon, something else, or
 * nothing. "Something else" must never be attached to or started over.
 */
export async function probeDaemon(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
    const status = response.ok ? await response.json().catch(() => null) : null
    if (status?.name === 'brumby') return { state: 'running', version: status.version, protocol: status.protocol }
    return { state: 'foreign' }
  } catch (error) {
    // A refused connection is a free port; a timeout is a listener that is not ours or not ready.
    // Node puts the reason in `cause`, Bun on the error itself.
    const code = error?.cause?.code ?? error?.code
    return { state: code === 'ECONNREFUSED' ? 'absent' : 'unresponsive' }
  }
}

function processAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

async function readRecord(port) {
  try {
    return JSON.parse(await readFile(daemonRecordPath(port), 'utf8'))
  } catch {
    return null
  }
}

/** The build exists and no source file was changed after it was made. */
function buildIsCurrent() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  let builtAt
  try {
    builtAt = statSync(path.join(root, '.next', 'BUILD_ID')).mtimeMs
  } catch {
    return false
  }
  const newerThanBuild = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return false
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() ? newerThanBuild(full) : statSync(full).mtimeMs > builtAt) return true
    }
    return false
  }
  return !['app', 'lib', 'components', 'bin'].some((dir) => newerThanBuild(path.join(root, dir)))
}

function spawnWebDaemon(port) {
  const launcher = fileURLToPath(new URL('./brumby.mjs', import.meta.url))
  // A built app starts in a fraction of the time and memory of the dev server
  // — but only a build of the code that is actually here. In a working
  // checkout an old `.next` silently served the previous build.
  const built = buildIsCurrent()
  if (!built && existsSync(fileURLToPath(new URL('../.next/BUILD_ID', import.meta.url)))) {
    console.error('The production build is older than the source; starting the dev server instead (run `npm run build` to use the build).')
  }
  const log = openSync(daemonLogPath(port), 'a')
  // The daemon hosts the work itself; an attach target inherited from this
  // shell would make it a client of some other daemon.
  const env = { ...process.env }
  delete env.BRUMBY_ATTACH
  delete env.BRUMBY_DAEMON
  const child = spawn(process.execPath, [launcher, 'web', '--port', String(port), ...(built ? ['--production'] : [])], {
    detached: true,
    stdio: ['ignore', log, log],
    env,
  })
  child.unref()
  return child.pid
}

/**
 * Make sure a daemon answers on `port`, starting one if the port is free.
 * Returns its URL and whether this call started it.
 */
export async function ensureDaemon({ port = 3000, timeoutMs = DAEMON_START_TIMEOUT_MS, start = spawnWebDaemon, onWait } = {}) {
  const url = `http://127.0.0.1:${port}`
  const first = await probeDaemon(port)
  if (first.state === 'running') return { url, started: false, version: first.version }
  if (first.state === 'foreign') throw new Error(`Port ${port} is answering, but not as brumby. Pass --port <n> to run the daemon elsewhere.`)
  const record = await readRecord(port)
  // A daemon still booting has a live record and no listener yet: wait for it
  // rather than starting a second one against the same port.
  const booting = first.state === 'absent' && record?.pid && processAlive(record.pid)
  if (first.state === 'unresponsive' && !booting && !(record?.pid && processAlive(record.pid))) {
    throw new Error(`Port ${port} is held by something that does not answer as brumby. Pass --port <n> to run the daemon elsewhere.`)
  }
  let pid = record?.pid
  if (!booting && first.state === 'absent') {
    await mkdir(daemonStateDir(), { recursive: true, mode: 0o700 })
    pid = await start(port)
    await writeFile(daemonRecordPath(port), `${JSON.stringify({ pid, port, startedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 })
  }
  onWait?.()
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const probe = await probeDaemon(port)
    if (probe.state === 'running') return { url, started: !booting, version: probe.version }
    if (pid && !processAlive(pid)) throw new Error(`The daemon exited while starting. See ${daemonLogPath(port)}.`)
    if (Date.now() >= deadline)
      throw new Error(`The daemon did not answer on port ${port} within ${Math.round(timeoutMs / 1000)}s. See ${daemonLogPath(port)}.`)
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
}

export async function daemonStatus(port = 3000) {
  const [probe, record] = await Promise.all([probeDaemon(port), readRecord(port)])
  return {
    port,
    state: probe.state,
    version: probe.version,
    // Only a daemon this command started has a record; one run by hand is still attachable.
    pid: record?.pid && processAlive(record.pid) ? record.pid : undefined,
    managed: Boolean(record?.pid && processAlive(record.pid)),
    log: daemonLogPath(port),
  }
}

/** Stop a daemon this command started. One run by hand is not ours to kill. */
export async function stopDaemon(port = 3000, graceMs = 8_000) {
  const record = await readRecord(port)
  if (!record?.pid || !processAlive(record.pid)) {
    await rm(daemonRecordPath(port), { force: true })
    return { stopped: false, reason: (await probeDaemon(port)).state === 'running' ? 'not-managed' : 'not-running' }
  }
  // The daemon leads its own process group (detached), so the web server and
  // its sidecar go with it.
  const signal = (name) => killProcessTree({ pid: record.pid }, name)
  signal('SIGTERM')
  const deadline = Date.now() + graceMs
  while (processAlive(record.pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100))
  if (processAlive(record.pid)) signal('SIGKILL')
  await rm(daemonRecordPath(port), { force: true })
  return { stopped: true, pid: record.pid }
}

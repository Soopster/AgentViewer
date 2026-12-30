import { spawn } from 'node:child_process'

const exited = (child) => (child.exitCode ?? null) !== null || (child.signalCode ?? null) !== null

/**
 * Stops a child and everything it started. The one way this app stops a program that may have
 * children of its own (scripts/processTreeSmoke.ts refuses a bare `kill` outside its list).
 *
 * POSIX signals the process group, which is the child's own when it was spawned `detached`, and the
 * child alone when it was not. Windows has neither groups nor signals: `kill` ends one process and
 * leaves the rest running, an npm `.cmd` shim's real program included, so `taskkill /T` walks the tree.
 * It is always forced there: without `/F`, Windows only asks a window to close, and a console
 * program has none, so it refuses and keeps running.
 *
 * @param child A child process, or `{ pid }` of one another process started.
 */
export function killProcessTree(child, signal, platform = process.platform) {
  const pid = child?.pid
  if (!Number.isInteger(pid) || pid <= 0) return
  const alone = () => {
    try {
      if (child.kill) child.kill(signal)
      else process.kill(pid, signal)
    } catch {
      /* gone */
    }
  }
  if (platform === 'win32') {
    // Its pid may already be another program's, and a tree cannot be found from a parent that is gone.
    if (exited(child)) return
    try {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
        .on('error', alone)
        .unref()
    } catch {
      alone()
    }
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    alone()
  }
}

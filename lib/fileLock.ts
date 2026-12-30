import { closeSync, openSync, statSync, unlinkSync } from 'node:fs'
import { open, stat, unlink } from 'node:fs/promises'

/** A holder that died leaves its lock; one older than any write could take is taken over. */
export const FILE_LOCK_STALE_MS = 10_000

/**
 * Cross-process mutual exclusion for a read-modify-write of `target`: a `<target>.lock`
 * file created exclusively. For state files more than one process writes (a TUI and a
 * daemon), where a plain temp-and-rename lets the later writer silently drop the other's change.
 */
export async function withFileLock<T>(target: string, work: () => Promise<T>): Promise<T> {
  const lock = `${target}.lock`
  for (let attempt = 0; ; attempt++) {
    try {
      const handle = await open(lock, 'wx', 0o600)
      await handle.close()
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const age = await stat(lock)
        .then((info) => Date.now() - info.mtimeMs)
        .catch(() => 0)
      if (age > FILE_LOCK_STALE_MS || attempt > 200) await unlink(lock).catch(() => {})
      else await new Promise((resolve) => setTimeout(resolve, 15))
    }
  }
  try {
    return await work()
  } finally {
    await unlink(lock).catch(() => {})
  }
}

/**
 * The synchronous form, for paths that cannot await (a process exiting). It waits at most
 * `maxWaitMs` and then proceeds without the lock rather than lose the write: on exit the
 * state in memory is the only copy.
 */
export function withFileLockSync<T>(target: string, work: () => T, maxWaitMs = 250): T {
  const lock = `${target}.lock`
  const started = Date.now()
  let held = false
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx', 0o600))
      held = true
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      let age = 0
      try {
        age = Date.now() - statSync(lock).mtimeMs
      } catch {
        continue
      }
      if (age > FILE_LOCK_STALE_MS) {
        try {
          unlinkSync(lock)
        } catch {
          /* raced */
        }
        continue
      }
      if (Date.now() - started > maxWaitMs) break
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
    }
  }
  try {
    return work()
  } finally {
    if (held) {
      try {
        unlinkSync(lock)
      } catch {
        /* gone */
      }
    }
  }
}

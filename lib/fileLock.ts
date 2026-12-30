import { closeSync, openSync, statSync, unlinkSync, utimesSync } from 'node:fs'
import { open, stat, unlink } from 'node:fs/promises'

/** A holder that died leaves its lock; one older than this is taken over. A living holder keeps renewing its own. */
export const FILE_LOCK_STALE_MS = 10_000

/** One look at or change to the disk, and what comes back: created or not, dead or not, null when there is no such file. */
export type LockStep = { do: 'create' | 'dead' | 'remove'; file: string } | { do: 'wait' }
export type LockSteps = Generator<LockStep, void, boolean | null>

/**
 * How a lock is taken, one step at a time, so that `fileLockModelSmoke` can try every order in which several
 * processes may take those steps. Change nothing here without it.
 */
export function* takeLock(lock: string): LockSteps {
  const clearing = `${lock}.takeover`
  for (;;) {
    if (yield { do: 'create', file: lock }) return
    const dead = yield { do: 'dead', file: lock }
    if (dead === null) continue
    if (dead) {
      // One at a time, and looked at again: another process may have cleared it, and hold a new one, since.
      if (yield { do: 'create', file: clearing }) {
        if (yield { do: 'dead', file: lock }) yield { do: 'remove', file: lock }
        yield { do: 'remove', file: clearing }
        continue
      }
      if (yield { do: 'dead', file: clearing }) yield { do: 'remove', file: clearing }
    }
    yield { do: 'wait' }
  }
}

/** A time ahead of this clock's is as wrong as an old one, and would never end. */
const isDead = (modified: number) => Math.abs(Date.now() - modified) > FILE_LOCK_STALE_MS

function stepSync(step: Exclude<LockStep, { do: 'wait' }>): boolean | null {
  try {
    if (step.do === 'dead') return isDead(statSync(step.file).mtimeMs)
    if (step.do === 'create') closeSync(openSync(step.file, 'wx', 0o600))
    else unlinkSync(step.file)
    return true
  } catch (error) {
    if (step.do === 'create' && (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    return step.do === 'dead' ? null : false
  }
}

async function step(step: LockStep): Promise<boolean | null> {
  try {
    if (step.do === 'wait') await new Promise((resolve) => setTimeout(resolve, 15))
    else if (step.do === 'dead') return isDead((await stat(step.file)).mtimeMs)
    else if (step.do === 'create') await (await open(step.file, 'wx', 0o600)).close()
    else await unlink(step.file)
    return true
  } catch (error) {
    if (step.do === 'create' && (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    return step.do === 'dead' ? null : false
  }
}

/**
 * Cross-process mutual exclusion for a read-modify-write of `target`: a `<target>.lock`
 * file created exclusively. For state files more than one process writes (a TUI and a
 * daemon), where a plain temp-and-rename lets the later writer silently drop the other's change.
 */
export async function withFileLock<T>(target: string, work: () => Promise<T>): Promise<T> {
  const lock = `${target}.lock`
  const steps = takeLock(lock)
  for (let next = steps.next(); !next.done;) next = steps.next(await step(next.value))
  const renew = setInterval(() => {
    try {
      utimesSync(lock, new Date(), new Date())
    } catch {
      /* gone */
    }
  }, FILE_LOCK_STALE_MS / 4)
  renew.unref?.()
  try {
    return await work()
  } finally {
    clearInterval(renew)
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
  const steps = takeLock(lock)
  let held = true
  for (let next = steps.next(); !next.done;) {
    if (next.value.do !== 'wait') next = steps.next(stepSync(next.value))
    else if (Date.now() - started > maxWaitMs) {
      held = false
      break
    } else {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
      next = steps.next(true)
    }
  }
  try {
    return work()
  } finally {
    if (held) stepSync({ do: 'remove', file: lock })
  }
}

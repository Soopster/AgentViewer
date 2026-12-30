// What each of the TUI's two JavaScript VMs does to stay small.
//
// Nearly all of an isolate's heap is code: the parsed modules, and what the engine compiles from
// them. The engine is tuned for one busy program and compiles eagerly, on helper threads that
// each keep memory of their own. Two of these run side by side here, and are mostly idle.
type Runtime = {
  gc(sync: boolean): void
  shrink?: () => void
  unsafe?: { setJITPolicy?: (scale: number) => void }
}
const runtime = (globalThis as { Bun?: Runtime }).Bun

/**
 * How much more often code must run before it is compiled again, harder. At 30, 20 sessions browsed
 * settled at 108MB against 139MB, for the same CPU: the compiling it saves pays for the slower code.
 * At 100 there is little more to save.
 */
const JIT_SCALE = 30

/** Applies to the whole process, so it is called once, before the app's own code runs. */
export function compileLessEagerly() {
  if (process.env.BRUMBY_TUI_JIT_SCALE === '0') return
  try {
    runtime?.unsafe?.setJITPolicy?.(Number(process.env.BRUMBY_TUI_JIT_SCALE) || JIT_SCALE)
  } catch {
    /* Not in this Bun. */
  }
}

/** What loading a large module graph leaves behind, before the work that comes next adds its own. */
export function collectAfterLoading() {
  runtime?.gc(true)
}

const heapBytes = () => process.memoryUsage().heapUsed
const GROWTH_BYTES = 4 * 1024 * 1024
const SOON_WORTH_BYTES = 1024 * 1024

/**
 * Collects garbage once work has stopped for `settleMs`, if enough has built up. The engine only
 * collects when it allocates, so what a burst leaves behind otherwise stays until the next one.
 *
 * A collection walks everything that is live, however little there is to free. With `later`, less than
 * `soonBytes` waits for a longer quiet, so walking down a list costs one at the end and not one a session.
 */
export function createIdleCollector(settleMs: number, later?: { laterMs: number; soonBytes: number }, collect = () => runtime?.gc(true), read = heapBytes) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled = 0
  const wait = (ms: number, atLeast: number, next?: () => void) => {
    timer = setTimeout(() => {
      if (read() - settled < atLeast) return next?.()
      collect()
      settled = read()
    }, ms)
    timer.unref?.()
  }
  return {
    /** Without waiting for a pause: the app is near its ceiling. */
    now() {
      if (read() - settled < SOON_WORTH_BYTES) return
      collect()
      settled = read()
    },
    /** Something was just read, formatted or drawn. */
    worked() {
      clearTimeout(timer)
      if (later) wait(settleMs, later.soonBytes, () => wait(later.laterMs - settleMs, GROWTH_BYTES))
      else wait(settleMs, GROWTH_BYTES)
    },
  }
}

/** Gives back compiled code too. The next thing drawn compiles again (~30ms), so only for an app nobody is using. */
export function releaseCompiledCode() {
  try {
    runtime?.shrink?.()
  } catch {
    /* Best effort. */
  }
}

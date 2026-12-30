/**
 * Allocator settings the terminal app and the web server start with. Both are read once, when the process starts,
 * so whatever launches them has to set them: nothing inside it can.
 *
 * - MIMALLOC_PURGE_DELAY: Bun's allocator keeps freed pages for ~100ms before giving them back,
 *   and transcript reads leave a large tail that way.
 * - MallocLargeCache: macOS keeps freed large blocks mapped, for good. Reading a big transcript
 *   left ~50MB there, where no garbage collection reaches it. Other systems ignore the variable.
 * - UV_THREADPOOL_SIZE: each helper thread keeps its own allocator pages, and the app's file reads
 *   do not need one per core.
 */
export const TUI_ALLOCATOR_ENV = { MIMALLOC_PURGE_DELAY: '0', MallocLargeCache: '0', UV_THREADPOOL_SIZE: '2' }

/**
 * JavaScript engine settings that trade speed neither the terminal app nor the web server needs for memory and CPU
 * (24 sessions opened over HTTP: 60MB, against 133 with Bun's own settings and 90 in Node, for the same CPU):
 * no helper threads for compiling or collecting, the small-device heap (launch peak 117 -> 97MB), a smaller heap between collections, and compiled
 * code dropped soon after it falls out of use.
 *
 * Bun does not start at all when given a name it does not know, and the names change between
 * releases. So only a setting tried on this very Bun is used: by the bundle's build for the TUI
 * (tuiEngineEnv in bin/tui-bundle.mjs), and at each start for the web server (workingEngineEnv there).
 */
export const TUI_ENGINE_ENV = {
  BUN_JSC_forceMiniVMMode: '1',
  BUN_JSC_numberOfGCMarkers: '1',
  BUN_JSC_useConcurrentJIT: '0',
  BUN_JSC_heapGrowthMaxIncrease: '1',
  BUN_JSC_miniVMHeapGrowthFactor: '1.12',
  BUN_JSC_thresholdForJITAfterWarmUp: '4000',
  BUN_JSC_useEagerCodeBlockJettisonTiming: '1',
  BUN_JSC_evacuateAuxiliaryBlocksAfterEveryFullCollection: '1',
  BUN_JSC_decommitUnusedMarkedBlockPagesAfterEdenCollections: '1',
}
const ADDED = 'BRUMBY_TUI_ALLOCATOR_ENV'
// Next runs instrumentation and route handlers as separate copies of this module.
const OWN = Symbol.for('brumby.ownRuntimeEnv')

/** `env` with the settings above, except any the user has set. `engine` is what tuiEngineEnv allows. */
export function withTuiAllocatorEnv(env, engine = {}) {
  const settings = { ...TUI_ALLOCATOR_ENV, ...engine }
  const added = Object.keys(settings).filter((key) => env[key] === undefined)
  return { ...env, ...Object.fromEntries(added.map((key) => [key, settings[key]])), [ADDED]: added.join(',') }
}

/**
 * Called by the TUI and the web server once they run: the settings are theirs, not for the shells and agents they start.
 * Returns what it took out, for a helper process of their own (ownRuntimeEnv).
 */
export function dropTuiAllocatorEnv(env = process.env) {
  const taken = {}
  for (const key of (env[ADDED] ?? '').split(',')) {
    if (!Object.hasOwn(TUI_ALLOCATOR_ENV, key) && !Object.hasOwn(TUI_ENGINE_ENV, key)) continue
    taken[key] = env[key]
    delete env[key]
  }
  if (env[ADDED]) taken[ADDED] = env[ADDED]
  delete env[ADDED]
  if (env === process.env) globalThis[OWN] ??= taken
  return taken
}

/** The settings this process was started with, for one it starts from its own code. That one drops them too. */
export const ownRuntimeEnv = () => globalThis[OWN] ?? {}

/**
 * Allocator settings the terminal app starts with. Both are read once, when the process starts,
 * so whatever launches the TUI has to set them: nothing inside it can.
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
 * JavaScript engine settings that trade speed the terminal app does not need for memory and CPU:
 * no helper threads for compiling or collecting, the small-device heap (launch peak 117 -> 97MB), a smaller heap between collections, and compiled
 * code dropped soon after it falls out of use.
 *
 * Bun does not start at all when given a name it does not know, and the names change between
 * releases. So only a setting the bundle's build has tried on this very Bun is used
 * (scripts/buildTuiBundle.ts, tuiEngineEnv in bin/tui-bundle.mjs).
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

/** `env` with the settings above, except any the user has set. `engine` is what tuiEngineEnv allows. */
export function withTuiAllocatorEnv(env, engine = {}) {
  const settings = { ...TUI_ALLOCATOR_ENV, ...engine }
  const added = Object.keys(settings).filter((key) => env[key] === undefined)
  return { ...env, ...Object.fromEntries(added.map((key) => [key, settings[key]])), [ADDED]: added.join(',') }
}

/** The same for the web server, which runs in Node: only the macOS allocator is its business. */
export function withWebAllocatorEnv(env) {
  const { MallocLargeCache } = TUI_ALLOCATOR_ENV
  return env.MallocLargeCache === undefined ? { ...env, MallocLargeCache, [ADDED]: 'MallocLargeCache' } : { ...env }
}

/**
 * V8 grows its young generation to 16MB semi-spaces under a burst of reads and keeps much of what
 * lived there. Smaller ones hold less for more collecting: over 24 sessions, 4MB held 163MB at 4.2s of CPU, 8MB 199MB at 3.8s, 16MB 212MB at 3.5s.
 *
 * From a small old generation, each long transcript read collected the whole heap several times over,
 * on every core: that was more CPU than the reading. Starting it at 128MB costs 3.4 -> 2.4s over
 * 24 first visits; lib/web/idleCollect.ts gives the room back once the server is quiet.
 *
 * V8 collects on eight helper threads, and with a heap this small they spend more on sharing the work than
 * they save: without them the same visits cost 10-30% less CPU, and a click shows its transcript as soon.
 */
export const WEB_NODE_ARGS = ['--max-semi-space-size=8', '--initial-old-space-size=128', '--single-threaded-gc']

/** Called by the TUI and the web server once they run: the settings are theirs, not for the shells and agents they start. */
export function dropTuiAllocatorEnv(env = process.env) {
  for (const key of (env[ADDED] ?? '').split(',')) if (Object.hasOwn(TUI_ALLOCATOR_ENV, key) || Object.hasOwn(TUI_ENGINE_ENV, key)) delete env[key]
  delete env[ADDED]
}

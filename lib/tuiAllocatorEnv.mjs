/**
 * Allocator settings the terminal app starts with. Both are read once, when the process starts,
 * so whatever launches the TUI has to set them: nothing inside it can.
 *
 * - MIMALLOC_PURGE_DELAY: Bun's allocator keeps freed pages for ~100ms before giving them back,
 *   and transcript reads leave a large tail that way.
 * - MallocLargeCache: macOS keeps freed large blocks mapped, for good. Reading a big transcript
 *   left ~50MB there, where no garbage collection reaches it. Other systems ignore the variable.
 */
export const TUI_ALLOCATOR_ENV = { MIMALLOC_PURGE_DELAY: '0', MallocLargeCache: '0' }
const ADDED = 'AGENT_VIEWER_TUI_ALLOCATOR_ENV'

/** `env` with the settings above, except any the user has set. */
export function withTuiAllocatorEnv(env) {
  const added = Object.keys(TUI_ALLOCATOR_ENV).filter(key => env[key] === undefined)
  return { ...env, ...Object.fromEntries(added.map(key => [key, TUI_ALLOCATOR_ENV[key]])), [ADDED]: added.join(',') }
}

/** Called by the TUI once it runs: the settings are its own, not for the shells and agents it starts. */
export function dropTuiAllocatorEnv(env = process.env) {
  for (const key of (env[ADDED] ?? '').split(',')) if (Object.hasOwn(TUI_ALLOCATOR_ENV, key)) delete env[key]
  delete env[ADDED]
}

// Gives back what a burst of reads left in the web server's heap once it goes quiet.
//
// The heap starts large enough (WEB_NODE_ARGS) that reading a long transcript does not collect it
// whole, several times over and on every core. V8 then sees no reason to collect at all while idle.
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

const LOOK_EVERY_MS = 2_000
/** Work done between two looks that still counts as quiet: polls, not reads. */
const QUIET_CPU_MS = 60
const WORTH_BYTES = 12 * 1024 * 1024

export function createIdleCollect(collect: () => void, held: () => number, cpuMs: () => number) {
  let settled = 0,
    cpu = cpuMs()
  return () => {
    const now = cpuMs(),
      quiet = now - cpu < QUIET_CPU_MS
    cpu = now
    if (!quiet || held() - settled < WORTH_BYTES) return false
    collect()
    settled = held()
    cpu = cpuMs()
    return true
  }
}

export function startIdleCollect(): void {
  setFlagsFromString('--expose-gc')
  const run = runInNewContext('gc') as (options?: object) => void
  // An ordinary collection keeps the emptied pages; this one gives them back.
  const gc = () => run({ type: 'major', execution: 'sync', flavor: 'last-resort' })
  const look = createIdleCollect(
    gc,
    () => {
      const { heapUsed, external } = process.memoryUsage()
      return heapUsed + external
    },
    () => {
      const { user, system } = process.cpuUsage()
      return (user + system) / 1000
    },
  )
  setInterval(look, LOOK_EVERY_MS).unref()
}

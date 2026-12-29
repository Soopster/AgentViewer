// Keeps the terminal app under 100MB (docs/notes/tui-memory.md, "The ceiling").
//
// Collectors wait for a pause (isolateMemory.ts), and a run of work without one is where the peaks
// were. This reads what the process really costs, ten times a second, and gives back what it can
// before the ceiling: what costs nobody anything first, and compiled code last.
import { footprintReader, type ReadFootprint } from './footprint'

const MB = 1024 * 1024
export const CEILING_BYTES = 100 * MB
/** From here on, memory is tidied before the next piece of work and not after it. */
export const CROWDED_BYTES = 76 * MB
const EVERY_MS = 100
/** What must have built up since a lever last helped before it is worth its cost again. */
const REGROWN_BYTES = 4 * MB
/** Everything is loaded, read and first drawn within a second of launch, all at once. */
const LAUNCH_MS = 1_500
/** At launch, and whenever memory is tight: a large transcript arrives within 50ms. A look costs microseconds. */
const EVERY_TIGHT_MS = 25

/** In the order they are used. `everyMs`: not again within this, whether or not it helped. */
export type Lever = { name: string; from: number; everyMs: number; pull: () => void }

type Runtime = { gc(sync: boolean): void }

export function createMemoryCeiling(read: ReadFootprint, levers: Lever[], now = () => performance.now()) {
  const pulled = new Map<Lever, { at: number; left: number }>()
  let highest = 0
  return {
    /** True when there is little room left. */
    check(): boolean {
      const bytes = read()
      if (bytes === null) return false
      highest = Math.max(highest, bytes)
      // What the app cannot go below is not worth asking for again and again.
      for (const each of pulled.values()) each.left = Math.min(each.left, bytes)
      // One at a time: the next look says whether that was enough.
      const lever = levers.find(each => {
        const before = pulled.get(each)
        return bytes >= each.from && (!before || (now() - before.at >= each.everyMs && bytes >= before.left + REGROWN_BYTES))
      })
      if (!lever) return bytes >= CROWDED_BYTES
      pulled.set(lever, { at: now(), left: Infinity })
      lever.pull()
      return true
    },
    highest: () => highest,
  }
}

export function memoryLevers(options: {
  collectWorker: () => void
  releaseWorker: () => void
  dropCaches: () => void
  release: () => void
  collect?: () => void
}): Lever[] {
  const collect = options.collect ?? (() => (globalThis as unknown as { Bun?: Runtime }).Bun?.gc(true))
  return [
    // On the worker's own thread, so nobody waits for it.
    { name: 'collect-worker', from: CROWDED_BYTES, everyMs: 200, pull: options.collectWorker },
    // A 12-22ms pause between frames.
    { name: 'collect', from: 80 * MB, everyMs: 250, pull: collect },
    { name: 'release-worker', from: 82 * MB, everyMs: 4_000, pull: options.releaseWorker },
    { name: 'drop-caches', from: 84 * MB, everyMs: 1_000, pull: () => { options.dropCaches(); collect() } },
    // The next render compiles again, ~30ms.
    { name: 'release', from: 94 * MB, everyMs: 20_000, pull: options.release },
  ]
}

export async function installMemoryCeiling(levers: Lever[]): Promise<() => void> {
  if (process.env.BRUMBY_TUI_CEILING === '0') return () => {}
  const read = await footprintReader()
  if (read() === null) return () => {}
  const ceiling = createMemoryCeiling(read, levers)
  const started = performance.now()
  let timer: ReturnType<typeof setTimeout>
  const look = () => {
    const tight = ceiling.check()
    timer = setTimeout(look, tight || performance.now() - started < LAUNCH_MS ? EVERY_TIGHT_MS : EVERY_MS)
    timer.unref?.()
  }
  look()
  return () => clearTimeout(timer)
}

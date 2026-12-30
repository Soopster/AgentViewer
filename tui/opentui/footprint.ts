// What this process costs the computer, as Activity Monitor shows it: memory only it uses, in bytes.
// Resident size is no guide: it counts Bun's own shared code, and freed pages the system has not taken back.
import { readFileSync } from 'node:fs'

type Ffi = {
  dlopen(library: string, symbols: Record<string, { args: string[]; returns: string }>): { symbols: Record<string, (...args: unknown[]) => number> }
}

/** Null where it cannot be told. */
export type ReadFootprint = () => number | null

const RUSAGE_INFO_V4 = 4
/** rusage_info_v4: a 16-byte uuid, then 64-bit fields, of which ri_phys_footprint is the eighth. */
const PHYS_FOOTPRINT = 9

async function darwin(): Promise<ReadFootprint> {
  // @ts-expect-error -- Bun-only module
  const { dlopen } = (await import('bun:ffi')) as Ffi
  const { symbols } = dlopen('/usr/lib/libproc.dylib', { proc_pid_rusage: { args: ['i32', 'i32', 'ptr'], returns: 'i32' } })
  const usage = new BigUint64Array(64)
  return () => (symbols.proc_pid_rusage!(process.pid, RUSAGE_INFO_V4, usage) === 0 ? Number(usage[PHYS_FOOTPRINT]) : null)
}

/** Anonymous pages, in memory or swapped out. */
function linux(): number | null {
  try {
    const status = readFileSync('/proc/self/status', 'utf8')
    const kilobytes = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(status)?.[1])
    const bytes = (kilobytes('RssAnon') + (kilobytes('VmSwap') || 0)) * 1024
    return bytes > 0 ? bytes : null
  } catch {
    return null
  }
}

export async function footprintReader(): Promise<ReadFootprint> {
  try {
    if (process.platform === 'darwin') return await darwin()
    if (process.platform === 'linux') return linux
  } catch {
    /* Not in this Bun. */
  }
  return () => null
}

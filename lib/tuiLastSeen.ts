// Reader marks are independent of saved reader positions. Following the tail
// leaves no position, but still needs a mark for the next visit.
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type LastSeen = { cardKey: string; at: number }
type Marks = Record<string, LastSeen>
const MAX_ENTRIES = 200
const file = () => path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'tui-last-seen.json')

function parse(text: string): Marks {
  const parsed: unknown = JSON.parse(text)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Marks) : {}
}

async function readAll(filename: string): Promise<Marks> {
  try {
    return parse(await readFile(filename, 'utf8'))
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
}

// Serialize read-modify-write across panes. A quick return to a tab sees the
// queued mark immediately, even when the filesystem is still busy.
let writes = Promise.resolve()
const pending = new Map<string, Map<string, LastSeen>>()
export async function readLastSeen(key: string): Promise<LastSeen | null> {
  const filename = file()
  const queued = pending.get(filename)?.get(key)
  if (queued) return queued
  try {
    const entry = (await readAll(filename))[key]
    return entry && typeof entry.cardKey === 'string' && typeof entry.at === 'number' ? entry : null
  } catch {
    return null
  }
}

function merge(all: Marks, key: string, entry: LastSeen): boolean {
  const previous = all[key]
  if (previous?.cardKey === entry.cardKey || previous?.at > entry.at) return false
  delete all[key]
  all[key] = entry
  const keys = Object.keys(all)
  for (const old of keys.slice(0, Math.max(keys.length - MAX_ENTRIES, 0))) delete all[old]
  return true
}

export function writeLastSeen(key: string, entry: LastSeen): Promise<void> {
  const filename = file()
  const queue = pending.get(filename) ?? new Map<string, LastSeen>()
  if ((queue.get(key)?.at ?? -Infinity) > entry.at) return writes
  queue.set(key, entry)
  pending.set(filename, queue)
  writes = writes.then(async () => {
    if (queue.get(key) !== entry) return
    const temporary = filename + '.' + process.pid + '.tmp'
    try {
      const all = await readAll(filename)
      if (!merge(all, key, entry)) return
      await mkdir(path.dirname(filename), { recursive: true })
      await writeFile(temporary, JSON.stringify(all), 'utf8')
      await rename(temporary, filename)
    } catch {
      await unlink(temporary).catch(() => {})
    } finally {
      if (queue.get(key) === entry) queue.delete(key)
      if (!queue.size) pending.delete(filename)
    }
  })
  return writes
}

export function flushLastSeen(): Promise<void> {
  return writes
}

// process.exit cannot wait for promises. Only a forced teardown or an active
// pane still mounted at exit needs synchronous I/O.
export function saveLastSeenAtExit(key: string, entry: LastSeen): void {
  const filename = file()
  try {
    let all: Marks
    try {
      all = parse(readFileSync(filename, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return
      all = {}
    }
    if (!merge(all, key, entry)) return
    mkdirSync(path.dirname(filename), { recursive: true })
    const temporary = filename + '.' + process.pid + '.exit.tmp'
    writeFileSync(temporary, JSON.stringify(all), 'utf8')
    renameSync(temporary, filename)
  } catch {
    /* best effort */
  }
}

/** Bound retained highlight data by estimated bytes, including empty-entry bookkeeping. An entry over `budget` is refused. */
export class DiffHighlightCache<T> {
  private entries = new Map<string, { value: T; bytes: number }>()
  bytes = 0
  /** `idleBudget`: what entries the caller no longer shows may keep. */
  constructor(
    readonly budget = 8 * 1024 * 1024,
    readonly idleBudget = budget,
  ) {}
  get size() {
    return this.entries.size
  }
  peek(key: string): T | undefined {
    return this.entries.get(key)?.value
  }
  get(key: string): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }
  set(key: string, value: T, retainedBytes: number): boolean {
    const bytes = retainedBytes + key.length * 2 + 128
    const previous = this.entries.get(key)
    if (previous) {
      this.bytes -= previous.bytes
      this.entries.delete(key)
    }
    if (bytes > this.budget) return false
    this.entries.set(key, { value, bytes })
    this.bytes += bytes
    this.trim(this.budget)
    return true
  }
  private trim(limit: number, shown?: ReadonlySet<string>) {
    for (const [key, entry] of this.entries) {
      if (this.bytes <= limit) return
      if (shown?.has(key)) continue
      this.entries.delete(key)
      this.bytes -= entry.bytes
    }
  }
  /** Let go of the oldest entries that are not shown, down to the idle budget. */
  release(shown: ReadonlySet<string>) {
    this.trim(this.idleBudget, shown)
  }
  clear() {
    this.entries.clear()
    this.bytes = 0
  }
}

/** Account for retained strings, arrays, maps, and span/HAST objects without serializing them. */
export function estimateHighlightBytes(value: unknown): number {
  let bytes = 0
  const pending: unknown[] = [value]
  while (pending.length) {
    const item = pending.pop()
    if (typeof item === 'string') bytes += item.length * 2 + 24
    else if (item instanceof Map) {
      bytes += 64 + item.size * 48
      for (const [key, value] of item) pending.push(key, value)
    } else if (Array.isArray(item)) {
      bytes += 32 + item.length * 8
      for (const child of item) pending.push(child)
    } else if (item && typeof item === 'object') {
      bytes += 96
      for (const child of Object.values(item)) pending.push(child)
    } else bytes += 8
  }
  return bytes
}

/**
 * Answers a slow read from its last result while a fresh one is fetched behind it.
 * One read per key runs at a time. An empty answer is never kept, so a provider
 * that was not ready is asked again. `maxStaleMs` bounds how old a served answer
 * can be; past it the caller waits.
 */
export function createStaleWhileRevalidate<T>(options: { freshMs: number; maxStaleMs: number; maxKeys?: number; isEmpty: (value: T) => boolean }) {
  const entries = new Map<string, { value: T; at: number }>()
  const reads = new Map<string, Promise<T>>()

  const keep = (key: string, value: T) => {
    entries.delete(key)
    entries.set(key, { value, at: Date.now() })
    if (entries.size > (options.maxKeys ?? 32)) entries.delete(entries.keys().next().value!)
  }

  const refresh = (key: string, read: () => Promise<T>): Promise<T> => {
    let pending = reads.get(key)
    if (pending) return pending
    pending = read()
      .then((value) => {
        if (!options.isEmpty(value)) keep(key, value)
        return value
      })
      .finally(() => reads.delete(key))
    reads.set(key, pending)
    return pending
  }

  function get(key: string, read: () => Promise<T>): Promise<T> {
    const entry = entries.get(key)
    const age = entry ? Date.now() - entry.at : Infinity
    if (!entry || age > options.maxStaleMs) return refresh(key, read)
    if (age > options.freshMs) void refresh(key, read).catch(() => {})
    return Promise.resolve(entry.value)
  }
  /** The last answer, however old, without asking for another. */
  get.held = (key: string): T | undefined => entries.get(key)?.value
  /** An answer that was learned some other way. */
  get.keep = keep
  return get
}

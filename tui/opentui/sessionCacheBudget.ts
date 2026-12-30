import { PREPARED_TRANSCRIPTS } from './buildId'
/** Coordinates eviction of every representation of a session in one process.
 * Stores accounting only. Visible leases pin source baselines; warm sessions
 * compete for a byte budget rather than each cache independently retaining N.
 */
export class SessionCacheBudget {
  private sizes = new Map<string, number>()
  private owners = new Set<WeakRef<{ evictSession(key: string): void }>>()
  private pins = new Map<string, number>()
  private pending = false
  private report?: (remaining: number) => void
  constructor(private limit: number) {}
  // The renderer gets first claim. Publish only the final size after all
  // owners have updated and trimmed the same immutable delivery.
  onHeadroom(report: (remaining: number) => void) {
    this.report = report
  }
  get headroom() {
    return Math.max(0, this.limit - this.bytes)
  }
  private changed() {
    if (!this.report || this.pending) return
    this.pending = true
    queueMicrotask(() => {
      this.pending = false
      this.report?.(this.headroom)
    })
  }
  register(owner: { evictSession(key: string): void }) {
    for (const reference of this.owners) if (!reference.deref()) this.owners.delete(reference)
    this.owners.add(new WeakRef(owner))
  }
  touch(key: string, bytes: number) {
    this.sizes.delete(key)
    this.sizes.set(key, Number.isFinite(bytes) ? Math.max(0, bytes) : 0)
    this.changed()
  }
  retain(key: string) {
    this.pins.set(key, (this.pins.get(key) ?? 0) + 1)
  }
  release(key: string) {
    const count = (this.pins.get(key) ?? 0) - 1
    if (count > 0) this.pins.set(key, count)
    else this.pins.delete(key)
  }
  isPinned(key: string) {
    return this.pins.has(key)
  }
  forget(key: string) {
    if (this.sizes.delete(key)) this.changed()
  }
  get bytes() {
    return [...this.sizes.values()].reduce((sum, bytes) => sum + bytes, 0)
  }
  evictSession(key: string) {
    this.forget(key)
    for (const reference of this.owners) {
      const owner = reference.deref()
      if (owner) owner.evictSession(key)
      else this.owners.delete(reference)
    }
  }
  trim(evict: (key: string) => void = () => {}, available = this.limit) {
    const limit = Math.min(this.limit, Math.max(0, available))
    const initialBytes = this.bytes
    let bytes = initialBytes
    for (const [key, size] of this.sizes) {
      if (bytes <= limit) break
      if (this.isPinned(key)) continue
      bytes -= size
      this.evictSession(key)
      evict(key)
    }
    return initialBytes - bytes
  }
}

/** Discarded transcripts stay in the heap until a collection. How much may pile up is its own
 * limit: tied to the cache size, the garbage could grow as large as the cache it came from.
 */
export const DISCARDED_TRANSCRIPT_BYTES = 8 * 1024 * 1024
export class DiscardedTranscripts {
  private bytes = 0
  /** Adds an eviction, however small. True once enough has built up to be worth collecting. */
  add(released: number): boolean {
    this.bytes += released
    if (this.bytes < DISCARDED_TRANSCRIPT_BYTES) return false
    this.bytes = 0
    return true
  }
}

/**
 * Shared by the main-thread delivery layer, workspace loaders and view caches. Small where a
 * session left behind reopens from disk without being parsed again.
 */
export const TRANSCRIPT_CACHE_BYTES = (PREPARED_TRANSCRIPTS ? 1 : 32) * 1024 * 1024
export const mainTranscriptBudget = new SessionCacheBudget(TRANSCRIPT_CACHE_BYTES)

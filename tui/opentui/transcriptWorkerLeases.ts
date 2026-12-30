import type { SessionCacheBudget } from './sessionCacheBudget'

type Lease = { readers: number; requests: number; repeated?: boolean; timer?: ReturnType<typeof setTimeout> }

// A visible pane owns its renderer copy until closed. In the worker protect
// in-flight reads and recently changing sessions. Unchanged polls must
// not keep the last full worker copy pinned overnight.
// Older snapshots can compete for the warm cache under pressure. A missing
// detail baseline gets a full reply and a format delta retries in full.
export class TranscriptWorkerLeases {
  private leases = new Map<string, Lease>()
  private latest?: string

  constructor(
    private budget: SessionCacheBudget,
    private trim: () => void,
    private delay = 15_000,
  ) {}

  hasReader(key: string) {
    return this.leases.has(key)
  }

  // A cold page build allocates another full source graph. Give its
  // predecessor the same budget treatment as a switch to another reader.
  beforePageBuild(key: string) {
    const previous = this.latest
    if (previous === undefined || previous === key) return
    const lease = this.leases.get(previous)!
    if (lease.requests || lease.repeated) return
    this.latest = undefined
    this.demote(previous, lease)
  }

  retain(key: string) {
    const lease = this.leases.get(key)
    if (lease) lease.readers++
    else this.leases.set(key, { readers: 1, requests: 0 })
  }

  release(key: string) {
    const lease = this.leases.get(key)
    if (!lease) return
    lease.readers--
    if (lease.readers > 0) return
    clearTimeout(lease.timer)
    this.leases.delete(key)
    if (this.latest === key) this.latest = undefined
    this.budget.release(key)
    this.trim()
  }

  private demote(key: string, lease: Lease) {
    if (lease.requests || lease.repeated || this.latest === key) return
    clearTimeout(lease.timer)
    lease.timer = undefined
    this.budget.release(key)
    this.trim()
  }

  begin(key: string) {
    const lease = this.leases.get(key)
    if (!lease) return
    const previous = this.latest
    this.latest = key
    if (!this.budget.isPinned(key)) this.budget.retain(key)
    if (previous !== undefined && previous !== key) this.demote(previous, this.leases.get(previous)!)
    if (lease.timer || lease.requests) lease.repeated = true
    lease.requests++
    return (changed = true) => {
      lease.requests--
      if (this.leases.get(key) !== lease) return
      // Expiry during an in-flight request clears protection, but demote
      // waits for every reader of the old baseline to finish.
      if (changed && (lease.repeated || this.latest === key)) {
        clearTimeout(lease.timer)
        lease.timer = setTimeout(() => {
          lease.timer = undefined
          lease.repeated = false
          if (this.latest === key) this.latest = undefined
          this.demote(key, lease)
        }, this.delay)
        lease.timer.unref?.()
      } else if (!lease.timer) {
        if (this.latest === key) this.latest = undefined
        lease.repeated = false
      }
      this.demote(key, lease)
    }
  }
}

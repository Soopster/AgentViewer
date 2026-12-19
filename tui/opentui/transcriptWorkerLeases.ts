import type { SessionCacheBudget } from './sessionCacheBudget'

type Lease = { readers: number; requests: number; lastRead?: number; timer?: ReturnType<typeof setTimeout> }

// A visible pane owns its renderer copy until closed. In the worker protect
// the most recent reader, in-flight reads and frequently polling sessions.
// Older snapshots can compete for the warm cache under pressure. A missing
// detail baseline gets a full reply and a format delta retries in full.
export class TranscriptWorkerLeases {
  private leases = new Map<string, Lease>()
  private latest?: string

  constructor(private budget: SessionCacheBudget, private trim: () => void, private delay = 15_000) {}

  hasReader(key: string) { return this.leases.has(key) }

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
    if (lease.requests || lease.timer || this.latest === key) return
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
    const now = Date.now()
    const repeated = lease.lastRead !== undefined && now - lease.lastRead < this.delay
    lease.lastRead = now
    lease.requests++
    if (repeated) {
      clearTimeout(lease.timer)
      lease.timer = setTimeout(() => {
        lease.timer = undefined
        this.demote(key, lease)
      }, this.delay)
      lease.timer.unref?.()
    }
    return () => {
      lease.requests--
      if (this.leases.get(key) === lease) this.demote(key, lease)
    }
  }
}

import type { Thread as CodexThread } from './codex-schema/v2'

// `thread/list` rescans every rollout file to repair its index, about 250ms of
// app-server work, and the sidebar asks every few seconds. The index alone
// answers in a few milliseconds, so it serves the polls, and a full scan runs
// behind them to pick up whatever the index missed.
const FULL_SCAN_EVERY_MS = 60_000

type Params = { limit: number; useStateDbOnly: boolean }
type Scan = { at: number; threads: Map<string, CodexThread>; running?: boolean }

export function createCodexThreadList(list: (params: Params) => Promise<CodexThread[]>, now = Date.now) {
  const scans = new Map<string, Scan>()
  const full = async (key: string, limit: number) => {
    const threads = await list({ limit, useStateDbOnly: false })
    scans.set(key, { at: now(), threads: new Map(threads.map((thread) => [thread.id, thread])) })
    return threads
  }
  return async function listThreads(instance: string, limit: number): Promise<CodexThread[]> {
    const key = `${instance}:${limit}`
    const scan = scans.get(key)
    if (!scan) return full(key, limit)
    if (!scan.running && now() - scan.at >= FULL_SCAN_EVERY_MS) {
      scan.running = true
      void full(key, limit).catch(() => {
        scan.running = false
        scan.at = now()
      })
    }
    const indexed = await list({ limit, useStateDbOnly: true })
    // Fewer than the scan found means the index cannot be trusted here.
    if (indexed.length < scan.threads.size) return full(key, limit)
    // The index spells a few fields differently (a resolved symlink in `cwd`);
    // keep the scan's spelling so a row does not change between polls.
    return indexed.map((thread) => {
      const scanned = scan.threads.get(thread.id)
      return scanned ? { ...thread, cwd: scanned.cwd, createdAt: scanned.createdAt } : thread
    })
  }
}

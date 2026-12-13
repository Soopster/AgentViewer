// Polling for the Web app that costs nothing while nobody is looking.

export type PollOptions = {
  /** Interval while the page is hidden. Omit to stop until it is visible again. */
  hiddenMs?: number
  /** Where the interval doubles to while the task reports no change (returns `false`). */
  maxMs?: number
  /** Run at once rather than after the first interval. Default true. */
  immediate?: boolean
}

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/** Runs `task` every `everyMs` after the last run finished, so reads never pile up. */
export function startPoll(task: () => unknown, everyMs: number, options: PollOptions = {}): () => void {
  const { hiddenMs, maxMs = everyMs, immediate = true } = options
  let stopped = false
  let running = false
  let delay = everyMs
  let timer: ReturnType<typeof setTimeout> | undefined

  const schedule = () => {
    clearTimeout(timer)
    if (stopped) return
    const wait = isHidden() ? hiddenMs : delay
    if (wait !== undefined) timer = setTimeout(() => { void run() }, wait)
  }
  const run = async () => {
    if (stopped || running) return
    running = true
    try {
      delay = (await task()) === false ? Math.min(delay * 2, maxMs) : everyMs
    } catch {
      delay = Math.min(delay * 2, Math.max(maxMs, everyMs))
    } finally {
      running = false
      schedule()
    }
  }
  const onVisibility = () => {
    delay = everyMs
    if (isHidden()) schedule()
    else void run()
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  if (immediate && (!isHidden() || hiddenMs !== undefined)) void run()
  else schedule()

  return () => {
    stopped = true
    clearTimeout(timer)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
  }
}

export type SharedJson = { ok: boolean; status: number; body: unknown }

const shared = new Map<string, { finishedAt?: number; read: Promise<SharedJson> }>()

/** Share an in-flight GET and, optionally, reuse a recent successful result. */
export function sharedJson(url: string, maxAgeMs = 0): Promise<SharedJson> {
  const now = Date.now()
  const held = shared.get(url)
  if (held && (held.finishedAt === undefined || now - held.finishedAt < maxAgeMs)) return held.read
  const entry = {
    finishedAt: undefined as number | undefined,
    read: fetch(url, { cache: 'no-store' }).then(async response =>
      ({ ok: response.ok, status: response.status, body: await response.json().catch(() => null) })),
  }
  shared.set(url, entry)
  const discard = () => { if (shared.get(url) === entry) shared.delete(url) }
  void entry.read.then(result => {
    // In-flight-only readers can release even large responses immediately.
    if (!result.ok || result.body === null || maxAgeMs <= 0) return discard()
    if (shared.get(url) !== entry) return
    entry.finishedAt = Date.now()
    const expiry = setTimeout(discard, maxAgeMs)
    if (typeof expiry === 'object') expiry.unref?.()
  }, discard)
  return entry.read
}

export function invalidateSharedJson(url: string): void {
  shared.delete(url)
}

/** Fan out one poll to all mounted readers of a resource. */
export function createSharedPoll<T>(read: () => Promise<T>, everyMs: number, options?: PollOptions, changed?: (value: T, previous: T | undefined) => boolean) {
  const listeners = new Set<(value: T) => void>()
  let stop: (() => void) | undefined
  let latest: T | undefined
  let generation = 0

  return {
    subscribe(listener: (value: T) => void, replay = true): () => void {
      listeners.add(listener)
      if (replay && latest !== undefined) listener(latest)
      const current = generation
      stop ??= startPoll(async () => {
        const value = await read()
        if (current !== generation) return
        const active = changed?.(value, latest)
        latest = value
        for (const notify of listeners) notify(value)
        return active
      }, everyMs, options)
      return () => {
        listeners.delete(listener)
        if (listeners.size) return
        generation++
        stop?.()
        stop = undefined
        latest = undefined
      }
    },
    get idle() { return listeners.size === 0 },
  }
}

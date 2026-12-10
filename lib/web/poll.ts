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

const shared = new Map<string, { at: number; read: Promise<SharedJson> }>()

/** One request for everyone who asks for `url` within `maxAgeMs` of each other. */
export function sharedJson(url: string, maxAgeMs: number): Promise<SharedJson> {
  const now = Date.now()
  const held = shared.get(url)
  if (held && now - held.at < maxAgeMs) return held.read
  for (const [key, entry] of shared) if (now - entry.at > 60_000) shared.delete(key)
  const read = fetch(url, { cache: 'no-store' }).then(async response =>
    ({ ok: response.ok, status: response.status, body: await response.json().catch(() => null) }))
  shared.set(url, { at: now, read })
  read.catch(() => { if (shared.get(url)?.read === read) shared.delete(url) })
  return read
}

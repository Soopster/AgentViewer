// What the island must remember when the reader that supplied it goes away. A workspace switch remounts
// the whole app, and a session running in another workspace has no listing or open transcript here.
import type { ActivityInput } from '../../lib/plugins/activityFeed'
import type { PluginActivitySnapshot } from '../../lib/plugins/application'
import { sessionIdentityKey } from '../../lib/sessionIdentity'

type KnownSession = PluginActivitySnapshot['sessions'][number]
const KNOWN_LIMIT = 500
const known = new Map<string, KnownSession>()
/** Null until the host has said what is running; nothing is judged before that. */
let active: ReadonlySet<string> | null = null
/** For a paused session, exactly which tasks the runtime still holds. */
let held: ReadonlyMap<string, ReadonlySet<string>> = new Map()
let signature = ''
// A task cannot outlive its session's runtime: one still listed as running after the session has
// been idle this long lost its completion record, and stays gone when the session runs again.
const IDLE_GRACE_MS = 10_000
const idleSince = new Map<string, number>()
const ended = new Set<string>()
const listeners = new Set<() => void>()
const tasks = new Map<string, readonly ActivityInput[]>()

/** The listed sessions, plus the last listing of any running one this snapshot has no name for. */
function recallSessions(snapshot: PluginActivitySnapshot) {
  const result = new Map<string, KnownSession>()
  for (const session of snapshot.sessions) {
    const previous = known.get(session.key)
    const next = session.title || !previous?.title ? session : { ...session, title: previous.title }
    known.delete(session.key)
    known.set(session.key, next)
    result.set(session.key, next)
  }
  for (const key of snapshot.activity.keys()) {
    const previous = known.get(key)
    if (previous && !result.has(key)) result.set(key, previous)
  }
  for (const key of known.keys()) {
    if (known.size <= KNOWN_LIMIT) break
    if (!snapshot.activity.has(key)) known.delete(key)
  }
  return result
}

// Keep a single index per observer. Selection, focus and elapsed-time ticks
// need the same lookups, but an active key outside the listing may change
// which retained sessions should be included.
export function createSessionIndex() {
  function build(snapshot: PluginActivitySnapshot) {
    const sessions = recallSessions(snapshot)
    const titles = new Map<string, string>()
    const targets = new Map<string, NonNullable<KnownSession['target']>>()
    for (const session of sessions.values()) {
      if (session.title) titles.set(session.key, session.title)
      if (session.target) targets.set(session.key, session.target)
    }
    return { source: snapshot.sessions, activeKeys: new Set(snapshot.activity.keys()), sessions, titles, targets }
  }
  let previous: ReturnType<typeof build> | undefined
  return (snapshot: PluginActivitySnapshot) => {
    if (
      previous &&
      previous.source === snapshot.sessions &&
      Object.isFrozen(snapshot.sessions) &&
      previous.activeKeys.size === snapshot.activity.size &&
      Array.from(previous.activeKeys).every((key) => snapshot.activity.has(key))
    )
      return previous
    previous = build(snapshot)
    return previous
  }
}

export function noteActiveSessions(keys: Iterable<string>, waitingTasks: ReadonlyMap<string, ReadonlySet<string>> = new Map()): void {
  const next = new Set(keys)
  const described = JSON.stringify([[...next].sort(), [...waitingTasks].map(([key, ids]) => [key, [...ids].sort()]).sort()])
  if (described === signature) return
  signature = described
  active = next
  held = waitingTasks
  for (const listener of listeners) listener()
}

export function subscribeActiveSessions(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * `rows` describe the observed sessions; one no longer observed keeps its rows while it is still active.
 * A transcript can claim a task is running long after it died, so only an active session has running work.
 */
export function retainTaskActivities(
  observed: ReadonlyArray<{ readonly target: Parameters<typeof sessionIdentityKey>[0] }>,
  rows: readonly ActivityInput[],
  now = Date.now(),
): ActivityInput[] {
  const seen = new Set(observed.map((entry) => sessionIdentityKey(entry.target)))
  for (const key of seen)
    tasks.set(
      key,
      rows.filter((row) => row.target && sessionIdentityKey(row.target) === key),
    )
  const result: ActivityInput[] = []
  for (const [key, kept] of tasks) {
    const running = !active || active.has(key)
    if (!kept.length || (!seen.has(key) && !running)) {
      tasks.delete(key)
      continue
    }
    for (const row of kept) {
      if (row.status === 'error') {
        result.push(row)
        continue
      }
      const since = idleSince.get(row.id)
      if (since !== undefined && now - since >= IDLE_GRACE_MS) ended.add(row.id)
      const ids = held.get(key)
      const dropped = ids !== undefined && row.context?.taskId !== undefined && !ids.has(row.context.taskId)
      if (running) {
        idleSince.delete(row.id)
        if (!ended.has(row.id) && !dropped) result.push(row)
      } else if (since === undefined) idleSince.set(row.id, now)
    }
  }
  return result
}

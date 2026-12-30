// Back/forward between sessions, and the search behind the bar's inline box.
// No renderer imports: both bars share the trail's and the ranking's rules.
import type { PluginShellOverview, ShellOverviewSession } from '../../lib/plugins/shellOverview'

/** A selection counts as a visit once it has held this long, so rows scrubbed past are not history. */
export const TRAIL_SETTLE_MS = 700
const TRAIL_LIMIT = 100
export const SEARCH_RESULT_LIMIT = 8

/**
 * One history for the whole app. An entry carries what the host needs to reopen
 * it, so it does not depend on the workspace, project or provider list on screen.
 */
export function createSessionTrail() {
  let entries: ShellOverviewSession[] = []
  let index = -1
  let version = 0
  const listeners = new Set<() => void>()
  const emit = () => {
    version += 1
    for (const listener of listeners) listener()
  }
  const target = (delta: 1 | -1, currentKey: string | null): number => {
    for (let at = index + delta; at >= 0 && at < entries.length; at += delta) {
      if (entries[at]!.key !== currentKey) return at
    }
    return -1
  }
  const visit = (session: ShellOverviewSession | null) => {
    if (!session) return
    // Seen again where it is (perhaps in another workspace): remember the latest sighting.
    if (entries[index]?.key === session.key) {
      entries[index] = session
      return
    }
    entries = [...entries.slice(0, index + 1), session].slice(-TRAIL_LIMIT)
    index = entries.length - 1
    emit()
  }
  return {
    visit,
    // A selection that has not settled yet is already somewhere to come back from.
    can: (delta: 1 | -1, currentKey: string | null) =>
      currentKey && entries[index]?.key !== currentKey
        ? delta === -1 && entries.slice(0, index + 1).some((entry) => entry.key !== currentKey)
        : target(delta, currentKey) >= 0,
    step(delta: 1 | -1, current: ShellOverviewSession | null): ShellOverviewSession | null {
      visit(current)
      const at = target(delta, current?.key ?? null)
      if (at < 0) return null
      index = at
      emit()
      return entries[at]!
    },
    /** Latest first, each session once. */
    recent: (): readonly ShellOverviewSession[] => {
      const seen = new Set<string>()
      return [...entries].reverse().filter((entry) => !seen.has(entry.key) && Boolean(seen.add(entry.key)))
    },
    reset() {
      entries = []
      index = -1
      emit()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    version: () => version,
  }
}

export const sessionTrail = createSessionTrail()

export function stepSessionTrail(overview: PluginShellOverview, delta: 1 | -1) {
  if (!overview.openSession) return
  const entry = sessionTrail.step(delta, overview.currentSession?.() ?? null)
  if (entry) overview.openSession(entry)
}

/** Every word must appear. Title matches come first; ties keep the host's order. With no query, recently visited sessions lead. */
export function searchSessions(
  sessions: readonly ShellOverviewSession[],
  query: string,
  recent: readonly ShellOverviewSession[] = [],
  currentKey: string | null = null,
  limit = SEARCH_RESULT_LIMIT,
): ShellOverviewSession[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const listed = new Set(sessions.map((session) => session.key))
  // Recently opened sessions stay findable when the host's list no longer holds them.
  const all = [...sessions, ...recent.filter((session) => !listed.has(session.key))]
  const visited = new Map(recent.map((session, at) => [session.key, at]))
  const rank = (session: ShellOverviewSession): number => {
    if (!words.length) return session.key === currentKey ? recent.length : (visited.get(session.key) ?? recent.length)
    const title = session.title.toLowerCase()
    const text = `${title} ${session.project} ${session.provider ?? ''}`.toLowerCase()
    if (!words.every((word) => text.includes(word))) return -1
    return title.startsWith(words.join(' ')) ? 0 : words.every((word) => title.includes(word)) ? 1 : 2
  }
  return all
    .map((session) => ({ session, score: rank(session) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((entry) => entry.session)
}

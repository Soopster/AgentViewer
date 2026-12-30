// The newest messages across every session of a project: what the web's project view shows.
//
// The view keeps the newest FEED_MESSAGES, at most FEED_PER_SESSION from one session. So sessions
// are read newest first and only until older ones could add nothing, and a poll reads only what
// moved. It used to read every session from its first message, 200 more per poll, sending megabytes
// the view then threw away.
import { compactStableFingerprint } from './compactFingerprint'
import { mapConcurrent } from './adapters/shared'
import { withProviderInstance } from './providerInstances'
import { PROJECT_FEED_MESSAGES, PROJECT_FEED_PER_SESSION, type ProjectFeed, type ProjectFeedCursor } from './projectFeedLimits'
import { listViewSessionMessageWindow, listViewSessions } from './sessionReads'
import { getRunningSession } from './sessionRuntime'
import type { AgentProvider, Session, SessionMessage } from './types'

export type ProjectFeedParams = {
  dir: string
  includeWorktrees: boolean
  provider?: AgentProvider | 'all'
  providerInstanceId?: string
  /** What the caller already has, as the last answer said it. */
  cursors: Record<string, ProjectFeedCursor>
  /** The session list the caller already has. */
  sessionsKey?: string
}

const BACKFILL = 20
const READS_AT_ONCE = 4

// Reading the list is work for every provider; the messages are what a poll is for.
const LIST_TTL_MS = 5_000
const lists = new Map<string, { sessions: Session[]; key: string; at: number }>()

export const projectListsHeld = () => lists.size

async function projectSessions(params: ProjectFeedParams) {
  const cacheKey = JSON.stringify([params.provider, params.providerInstanceId, params.includeWorktrees, params.dir])
  for (const [key, entry] of lists) if (Date.now() - entry.at >= LIST_TTL_MS) lists.delete(key)
  const cached = lists.get(cacheKey)
  if (cached) return cached
  const { dir, includeWorktrees, provider, providerInstanceId } = params
  const sessions = await listViewSessions({ limit: 500, offset: 0, dir, includeWorktrees, provider, providerInstanceId })
  const entry = { sessions, key: compactStableFingerprint(sessions), at: Date.now() }
  lists.set(cacheKey, entry)
  return entry
}

const at = (value: string | number | null | undefined) => {
  const ms = value == null ? NaN : new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}
const sentAt = (message: SessionMessage) => at(message.timestamp) ?? 0
const feedKey = (session: Session) => `${session.providerInstanceId ?? session.provider ?? 'claude'}:${session.sessionId}`

/** When the oldest message the view would still show was sent, once it has all it can hold. */
function oldestShown(times: number[]): number {
  return times.length < PROJECT_FEED_MESSAGES ? -Infinity : times.sort((a, b) => b - a)[PROJECT_FEED_MESSAGES - 1]!
}

export async function readProjectFeed(
  params: ProjectFeedParams,
  slim: (session: Session, message: SessionMessage) => SessionMessage = (_, message) => message,
): Promise<ProjectFeed> {
  const list = await projectSessions(params)
  const cursors: Record<string, ProjectFeedCursor> = {}
  const batches: Array<{ session: Session; messages: SessionMessage[] }> = []

  const read = async (session: Session) => {
    const key = feedKey(session)
    const provider = session.provider ?? 'claude'
    const known = params.cursors[key]
    const modified = at(session.lastModified)
    const window = await withProviderInstance(session.providerInstanceId, provider, async () => {
      const recent = { offset: 0, limit: PROJECT_FEED_PER_SESSION, tail: true }
      if (known?.count == null) return listViewSessionMessageWindow(session.sessionId, recent, provider)
      const next = await listViewSessionMessageWindow(
        session.sessionId,
        { offset: Math.max(0, known.count - BACKFILL), limit: PROJECT_FEED_PER_SESSION + BACKFILL },
        provider,
      )
      // Shorter than it was: compacted or rewound. Further ahead than one page: skip to the end of it.
      return next.total < known.count || next.offset + next.messages.length < next.total
        ? listViewSessionMessageWindow(session.sessionId, recent, provider)
        : next
    })
    cursors[key] = { count: window.total, modified }
    if (window.messages.length) batches.push({ session, messages: window.messages })
    return window.messages.map(sentAt)
  }

  const newestFirst = [...list.sessions].sort((a, b) => (at(b.lastModified) ?? Infinity) - (at(a.lastModified) ?? Infinity) || 0)
  const moved = newestFirst.filter((session) => {
    const known = params.cursors[feedKey(session)]
    const modified = at(session.lastModified)
    return (
      !known ||
      modified === null ||
      known.modified !== modified ||
      Boolean(getRunningSession(session.sessionId, { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId }))
    )
  })
  const times: number[] = []
  for (let i = 0; i < moved.length; i += READS_AT_ONCE) {
    const oldest = oldestShown(times)
    const group = moved.slice(i, i + READS_AT_ONCE).filter((session) => {
      const modified = at(session.lastModified)
      if (modified === null || modified >= oldest) return true
      // Older than everything shown. Remembered without a count, so it is read if it ever moves.
      cursors[feedKey(session)] = { count: null, modified }
      return false
    })
    for (const sent of await mapConcurrent(group, READS_AT_ONCE, read)) times.push(...sent)
  }

  // Read together, still only the newest are worth sending.
  const oldest = oldestShown(times)
  return {
    ...(list.key === params.sessionsKey ? {} : { sessions: list.sessions }),
    sessionsKey: list.key,
    cursors,
    messages: batches.flatMap(({ session, messages }) => messages.filter((message) => sentAt(message) >= oldest).map((message) => slim(session, message))),
  }
}

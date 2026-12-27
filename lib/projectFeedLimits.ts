import type { Session, SessionMessage } from './types'

/** What the project view holds at most, and from any one session. */
export const PROJECT_FEED_MESSAGES = 2500
export const PROJECT_FEED_PER_SESSION = 200

/** How far into a session the view has read; `count` is null for one it has not needed to read. */
export type ProjectFeedCursor = { count: number | null; modified: number | null }

export type ProjectFeed = {
  /** Left out when the caller already has this list. */
  sessions?: Session[]
  sessionsKey: string
  /** Only the sessions looked at this time. */
  cursors: Record<string, ProjectFeedCursor>
  messages: SessionMessage[]
}

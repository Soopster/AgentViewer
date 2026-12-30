// The small reads the Web may ask for together. The browser uses this list to know what it
// can put in one request, and /api/web/batch answers nothing outside it. Every entry must be
// declared `read` in lib/routeScopes.ts, because a read-only device may call the batch.
export const WEB_BATCH_ROUTES = [
  '/api/agent-protocol/attention',
  '/api/beads',
  '/api/bridge-messages',
  '/api/compound',
  '/api/focus',
  '/api/git',
  '/api/github/link',
  '/api/ide',
  '/api/plan-review',
  '/api/projects',
  '/api/proof',
  '/api/schedules',
  '/api/sessions/[sessionId]',
  '/api/sessions/[sessionId]/bookmarks',
  '/api/sessions/[sessionId]/commands',
  '/api/sessions/[sessionId]/composer',
  '/api/sessions/[sessionId]/coordination',
  '/api/sessions/[sessionId]/goal',
  '/api/sessions/[sessionId]/models',
  '/api/sessions/[sessionId]/plan-limits',
  '/api/spaces',
  '/api/spec-kit',
  '/api/views',
] as const
export type WebBatchRoute = (typeof WEB_BATCH_ROUTES)[number]

export const WEB_BATCH_LIMIT = 32

/** One line of the batch's answer. */
export type WebBatchLine = { index: number; ok: boolean; status: number; body: unknown }

const ROUTES = new Set<string>(WEB_BATCH_ROUTES)
// Folders beside [sessionId], which the router never reads as a session.
const NOT_SESSIONS = new Set(['new', 'project', 'reports', 'running'])

export function matchWebBatchRoute(path: string): { route: WebBatchRoute; sessionId?: string } | null {
  const pathname = path.split('?', 1)[0]
  const [, sessionId, rest = ''] = /^\/api\/sessions\/([^/]+)(\/.*)?$/.exec(pathname) ?? []
  if (sessionId) {
    const route = `/api/sessions/[sessionId]${rest}`
    if (NOT_SESSIONS.has(sessionId) || !ROUTES.has(route)) return null
    try {
      return { route: route as WebBatchRoute, sessionId: decodeURIComponent(sessionId) }
    } catch {
      return null
    }
  }
  return ROUTES.has(pathname) && !pathname.includes('[') ? { route: pathname as WebBatchRoute } : null
}

import { NextRequest } from 'next/server'
import { requiredScopeFor } from '@/lib/routeScopes'
import { matchWebBatchRoute, WEB_BATCH_LIMIT, type WebBatchLine, type WebBatchRoute } from '@/lib/web/batchRoutes'

type Get = (request: NextRequest, context: { params: Promise<{ sessionId: string }> }) => Response | Promise<Response>

const handlers: Record<WebBatchRoute, () => Promise<{ GET: Get }>> = {
  '/api/agent-protocol/attention': () => import('../../agent-protocol/attention/route'),
  '/api/beads': () => import('../../beads/route'),
  '/api/bridge-messages': () => import('../../bridge-messages/route'),
  '/api/compound': () => import('../../compound/route'),
  '/api/focus': () => import('../../focus/route'),
  '/api/git': () => import('../../git/route'),
  '/api/github/link': () => import('../../github/link/route'),
  '/api/ide': () => import('../../ide/route'),
  '/api/plan-review': () => import('../../plan-review/route'),
  '/api/projects': () => import('../../projects/route'),
  '/api/proof': () => import('../../proof/route'),
  '/api/schedules': () => import('../../schedules/route'),
  '/api/sessions/[sessionId]': () => import('../../sessions/[sessionId]/route'),
  '/api/sessions/[sessionId]/bookmarks': () => import('../../sessions/[sessionId]/bookmarks/route'),
  '/api/sessions/[sessionId]/commands': () => import('../../sessions/[sessionId]/commands/route'),
  '/api/sessions/[sessionId]/composer': () => import('../../sessions/[sessionId]/composer/route'),
  '/api/sessions/[sessionId]/coordination': () => import('../../sessions/[sessionId]/coordination/route'),
  '/api/sessions/[sessionId]/goal': () => import('../../sessions/[sessionId]/goal/route'),
  '/api/sessions/[sessionId]/models': () => import('../../sessions/[sessionId]/models/route'),
  '/api/sessions/[sessionId]/plan-limits': () => import('../../sessions/[sessionId]/plan-limits/route'),
  '/api/spaces': () => import('../../spaces/route'),
  '/api/spec-kit': () => import('../../spec-kit/route'),
  '/api/views': () => import('../../views/route'),
}

async function answer(request: NextRequest, path: unknown): Promise<Omit<WebBatchLine, 'index'>> {
  const match = typeof path === 'string' ? matchWebBatchRoute(path) : null
  if (!match || requiredScopeFor('GET', (path as string).split('?', 1)[0]) !== 'read') return { ok: false, status: 404, body: null }
  try {
    const { GET } = await handlers[match.route]()
    const headers = new Headers(request.headers)
    headers.delete('content-type')
    headers.delete('content-length')
    const response = await GET(new NextRequest(new URL(path as string, request.nextUrl.origin), { headers, signal: request.signal }), {
      params: Promise.resolve({ sessionId: match.sessionId ?? '' }),
    })
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) }
  } catch (error) {
    return { ok: false, status: 500, body: { error: error instanceof Error ? error.message : String(error) } }
  }
}

/** POST { paths } → one JSON line per path, each sent as soon as its own route has answered. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { paths?: unknown } | null
  const paths = body?.paths
  if (!Array.isArray(paths) || paths.length > WEB_BATCH_LIMIT)
    return Response.json({ error: `paths must list at most ${WEB_BATCH_LIMIT} reads` }, { status: 400 })
  const encoder = new TextEncoder()
  let gone = false
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      await Promise.all(
        paths.map(async (path, index) => {
          const line = await answer(request, path)
          if (!gone) controller.enqueue(encoder.encode(`${JSON.stringify({ index, ...line })}\n`))
        }),
      )
      if (!gone) controller.close()
    },
    cancel() {
      gone = true
    },
  })
  // Typed as JSON so Next compresses it (it flushes after each line); a command list is 47KB plain.
  return new Response(stream, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
}

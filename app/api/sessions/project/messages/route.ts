import { NextRequest, NextResponse } from 'next/server'
import { isProviderSelection } from '@/lib/provider'
import { normalizeProjectPath } from '@/lib/projectPaths'
import { readProjectFeed } from '@/lib/projectFeed'
import type { ProjectFeedCursor } from '@/lib/projectFeedLimits'
import { withProviderRequest } from '@/lib/providerRequest'
import { slimForWire, wireMedia } from '@/lib/web/wireMessages'

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

function readCursors(value: unknown): Record<string, ProjectFeedCursor> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, Partial<ProjectFeedCursor> | null>).map(([key, cursor]) => [
      key,
      { count: count(cursor?.count), modified: count(cursor?.modified) },
    ]),
  )
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const dir = normalizeProjectPath(body?.dir)
  const provider = isProviderSelection(body?.provider) ? body.provider : undefined
  if (!dir) return NextResponse.json({ error: 'Missing project directory' }, { status: 400 })

  try {
    const feed = await withProviderRequest(request, provider === 'all' ? undefined : provider, body, () =>
      readProjectFeed(
        {
          dir,
          provider,
          includeWorktrees: body?.includeWorktrees !== false,
          providerInstanceId: typeof body?.providerInstanceId === 'string' ? body.providerInstanceId : undefined,
          cursors: readCursors(body?.cursors),
          sessionsKey: typeof body?.sessionsKey === 'string' ? body.sessionsKey : undefined,
        },
        (session, message) =>
          slimForWire(
            message,
            wireMedia(
              session.sessionId,
              new URLSearchParams({
                media: 'ref',
                provider: session.provider ?? 'claude',
                ...(session.providerInstanceId ? { providerInstanceId: session.providerInstanceId } : {}),
              }),
            ),
          ),
      ),
    )
    return NextResponse.json(feed)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

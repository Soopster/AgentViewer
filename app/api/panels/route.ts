import { NextResponse } from 'next/server'
import { isPanelId } from '@/lib/panels/types'
import { pluginService } from '@/lib/plugins/services/web'
import { isAgentProvider } from '@/lib/provider'

export const maxDuration = 3600

// Chat import, friction issues, semantic search and the session trash. POST
// only, so every use needs write scope: they read transcripts, publish and delete.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const query = body.request ?? {}
  if (!isPanelId(query.panel) || !['read', 'act'].includes(body.action)) return NextResponse.json({ error: 'Unknown panel or action' }, { status: 400 })
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
  const session = query.session && isAgentProvider(query.session.provider) && typeof query.session.sessionId === 'string' ? query.session : null
  const target = { panel: query.panel, cwd: text(query.cwd) ?? null, session }
  try {
    if (body.action === 'read') return NextResponse.json({ result: await pluginService('panels').read({ ...target, query: text(query.query) }) })
    const { result, build } = await pluginService('panels').act({ ...target, action: text(query.action) ?? '', id: text(query.id), value: text(query.value) })
    // Its progress and its failure are in the panel.
    if (build)
      void pluginService('panels')
        .buildIndex()
        .catch(() => {})
    return NextResponse.json({ result })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

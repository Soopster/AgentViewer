import { NextResponse } from 'next/server'
import { pluginService } from '@/lib/plugins/services/web'
import type { ArchiveExportRequest } from '@/lib/archive/exportTypes'
import { ARCHIVE_RANGES, type ArchiveRequest } from '@/lib/archive/types'
import { REPORT_VIEWS } from '@/lib/archive/reports'
import { isAgentProvider } from '@/lib/provider'

export const maxDuration = 300

// Its progress and its failure are in the next report.
const scan = (full: boolean) => {
  void pluginService('archive')
    .scan(full)
    .catch(() => {})
}

// The session archive: reports, rescans and session export. POST only, so the
// route needs write scope: transcripts, secret findings and gists are not for a
// read-only device.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  try {
    if (body.action === 'read' || body.action === 'insight') {
      const query = (body.request ?? {}) as ArchiveRequest
      if (!REPORT_VIEWS[query.report]) return NextResponse.json({ error: 'Unknown report' }, { status: 400 })
      const text = (value: unknown) => (typeof value === 'string' ? value : null)
      const session = query.session && isAgentProvider(query.session.provider) && typeof query.session.sessionId === 'string' ? query.session : null
      const request: ArchiveRequest = {
        report: query.report,
        view: text(query.view) ?? undefined,
        range: ARCHIVE_RANGES.find((range) => range === query.range),
        cwd: text(query.cwd),
        provider: isAgentProvider(query.provider) ? query.provider : null,
        model: text(query.model),
        from: text(query.from),
        to: text(query.to),
        session,
        options: Object.fromEntries(Object.entries(query.options ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
      }
      if (body.action === 'insight') return NextResponse.json({ result: await pluginService('archive').insight(request) })
      const { document, stale } = await pluginService('archive').report(request)
      if (stale) scan(false)
      return NextResponse.json({ result: document })
    }
    if (body.action === 'rescan') {
      scan(body.full === true)
      return NextResponse.json({ result: null })
    }
    if (body.action === 'export') {
      const query = (body.request ?? {}) as ArchiveExportRequest
      if (!isAgentProvider(query.provider) || typeof query.sessionId !== 'string' || !query.sessionId) {
        return NextResponse.json({ error: 'A session is required' }, { status: 400 })
      }
      if (!['text', 'file', 'gist', 'gist-public'].includes(query.target) || !['markdown', 'html'].includes(query.format)) {
        return NextResponse.json({ error: 'Unknown export target or format' }, { status: 400 })
      }
      return NextResponse.json({ result: await pluginService('archive').exportSession(query) })
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 })
  }
}

import type { NextRequest } from 'next/server'
import { GET as readInfo } from '../route'
import { GET as readBookmarks } from '../bookmarks/route'
import { GET as readComposer } from '../composer/route'
import { GET as readCommands } from '../commands/route'
import { WEB_READER_SECTIONS } from '@/lib/web/readerBootstrap'

const readers = { info: readInfo, bookmarks: readBookmarks, composer: readComposer, commands: readCommands }

export async function GET(request: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  const pending = request.nextUrl.searchParams.get('pending') === '1'
  const entries = await Promise.all(WEB_READER_SECTIONS.map(async section => {
    if (pending && section === 'bookmarks') return [section, { ok: true, status: 200, body: { ids: [] } }] as const
    try {
      const response = await readers[section](request, context)
      return [section, { ok: response.ok, status: response.status, body: await response.json() }] as const
    } catch {
      return [section, { ok: false, status: 500, body: null }] as const
    }
  }))
  return Response.json(Object.fromEntries(entries), { headers: { 'Cache-Control': 'no-store' } })
}

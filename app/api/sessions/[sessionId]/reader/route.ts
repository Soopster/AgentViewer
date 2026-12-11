import type { NextRequest } from 'next/server'
import { GET as readInfo } from '../route'
import { GET as readBookmarks } from '../bookmarks/route'
import { GET as readComposer } from '../composer/route'
import { GET as readCommands } from '../commands/route'
import { WEB_READER_SECTIONS } from '@/lib/web/readerBootstrap'

const readers = { info: readInfo, bookmarks: readBookmarks, composer: readComposer, commands: readCommands }

const COMMANDS_WAIT_MS = 60

export async function GET(request: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  const pending = request.nextUrl.searchParams.get('pending') === '1'
  const read = async (section: typeof WEB_READER_SECTIONS[number]) => {
    if (pending && section === 'bookmarks') return { ok: true, status: 200, body: { ids: [] } }
    try {
      const response = await readers[section](request, context)
      return { ok: response.ok, status: response.status, body: await response.json() }
    } catch {
      return { ok: false, status: 500, body: null }
    }
  }
  const entries = await Promise.all(WEB_READER_SECTIONS.map(async section => {
    const result = read(section)
    // A cold command list costs a provider CLI spawn. Leave it out rather than hold
    // the rest back: the client asks for a missing section itself.
    if (section !== 'commands') return [section, await result] as const
    return [section, await Promise.race([result, new Promise<undefined>(resolve => setTimeout(resolve, COMMANDS_WAIT_MS))])] as const
  }))
  return Response.json(Object.fromEntries(entries), { headers: { 'Cache-Control': 'no-store' } })
}

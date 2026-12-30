import { NextRequest, NextResponse } from 'next/server'
import { withCooperativeInbox } from '@/lib/agentCoordination'
import { isAgentProvider } from '@/lib/provider'
import { providerInstanceIdFromRequest, withProviderRequest } from '@/lib/providerRequest'
import { tuiHistoryResponse } from '@/lib/web/tuiHistory'
import { jsonWithEtag } from '@/lib/web/etagJson'
import { SESSION_INITIAL_TAIL_LIMIT } from '@/lib/sessionMessageWindow'
import { slimForWire, wireMedia } from '@/lib/web/wireMessages'
import { listViewSessionMessageWindow, streamViewSessionTurn } from '@/lib/sessionBackend'

export const maxDuration = 3600

export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const { searchParams } = new URL(request.url)
  const rawLimit = parseInt(searchParams.get('limit') ?? '', 10)
  const maxLimit = searchParams.get('all') === '1' ? 100_000 : 2000
  const limit = Math.min(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 500, maxLimit)
  const rawOffset = parseInt(searchParams.get('offset') ?? '', 10)
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0
  const tail = searchParams.get('tail') === '1'
  // Optional cursor check: the uuid the client believes sits at `offset`. A
  // mismatch means the transcript was rewritten under it, and the response
  // comes back as a replace-tail. See MessageListParams.expectUuid.
  const expectUuid = searchParams.get('expectUuid') || undefined
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined

  try {
    if (searchParams.get('history') === '1' && !tail && !searchParams.has('media')) {
      const source = await withProviderRequest(request, provider, undefined, () =>
        listViewSessionMessageWindow(sessionId, { limit: Number.MAX_SAFE_INTEGER, offset: 0 }, provider, providerInstanceIdFromRequest(request)),
      )
      return tuiHistoryResponse(request, { ...source, offset }, limit)
    }
    const window = await withProviderRequest(request, provider, undefined, async () => {
      const page = await listViewSessionMessageWindow(sessionId, { limit, offset, tail, expectUuid }, provider, providerInstanceIdFromRequest(request))
      // The web replaces its whole transcript with this, so a page is not enough.
      if (!page.replace || limit >= SESSION_INITIAL_TAIL_LIMIT || searchParams.get('media') !== 'ref') return page
      return {
        ...(await listViewSessionMessageWindow(
          sessionId,
          { limit: SESSION_INITIAL_TAIL_LIMIT, offset: 0, tail: true },
          provider,
          providerInstanceIdFromRequest(request),
        )),
        replace: true,
      }
    })
    return jsonWithEtag(request, {
      sessionId,
      provider,
      ...window,
      messages: window.messages.map((message) => slimForWire(message, wireMedia(sessionId, searchParams))),
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const body = await request.json().catch(() => ({}))
  const provider = isAgentProvider(body?.provider) ? body.provider : undefined
  return withCooperativeInbox(sessionId, body, (outgoing) =>
    withProviderRequest(request, provider, outgoing, () => streamViewSessionTurn({ sessionId, signal: request.signal, body: outgoing, provider })),
  )
}

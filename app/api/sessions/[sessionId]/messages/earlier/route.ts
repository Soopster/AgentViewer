import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { listViewEarlierMessages } from '@/lib/sessionBackend'
import { slimForWire, wireMedia } from '@/lib/web/wireMessages'

/** The conversation from `back` compactions before the newest one on. Read only on request. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const { searchParams } = new URL(request.url)
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  const back = Math.max(1, Math.trunc(Number(searchParams.get('back'))) || 1)
  try {
    const { messages, more } = await withProviderRequest(request, provider, undefined, () =>
      listViewEarlierMessages(sessionId, back, provider))
    const media = wireMedia(sessionId, searchParams)
    return NextResponse.json({ messages: messages.map(message => slimForWire(message, media)), more })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { listViewEarlierMessages } from '@/lib/sessionBackend'
import { keepTranscriptImages } from '@/lib/web/transcriptImages'
import { slimForWire, wireMedia } from '@/lib/web/wireMessages'

/** The stretch of the conversation before the compaction `before` names. Read only on request. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const { searchParams } = new URL(request.url)
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  const before = searchParams.get('before')
  if (!before) return NextResponse.json({ error: 'before is required' }, { status: 400 })
  try {
    const { messages, before: next } = await withProviderRequest(request, provider, undefined, () =>
      listViewEarlierMessages(sessionId, before, provider))
    const media = wireMedia(sessionId, searchParams)
    if (media) keepTranscriptImages(sessionId, messages)
    return NextResponse.json({ messages: messages.map(message => slimForWire(message, media)), before: next })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { listViewEarlierMessages, listViewSessionMessages } from '@/lib/sessionBackend'
import { imageKey, messageImages } from '@/lib/web/wireMessages'

/** One image of one message, which the transcript names instead of carrying. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string; uuid: string }> },
) {
  const { sessionId, uuid } = await params
  const { searchParams } = new URL(request.url)
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  const key = searchParams.get('v')

  try {
    const messages = await withProviderRequest(request, provider, undefined, async () => {
      const current = await listViewSessionMessages(sessionId, { limit: 100_000, offset: 0 }, provider)
      if (current.some(message => message.uuid === uuid)) return current
      // One from before a compaction, usually not long before.
      for (let back = 1; ; back *= 4) {
        const { messages, more } = await listViewEarlierMessages(sessionId, back, provider)
        if (!more || messages.some(message => message.uuid === uuid)) return messages
      }
    })
    for (const message of messages) {
      if (message.uuid !== uuid) continue
      const image = messageImages((message.message as { content?: unknown } | undefined)?.content)
        .find(candidate => imageKey(candidate.data) === key)
      if (!image) continue
      return new Response(Buffer.from(image.data, 'base64'), {
        headers: {
          'Content-Type': image.mediaType,
          // The address names the bytes, so they never change under it.
          'Cache-Control': 'private, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }
    return NextResponse.json({ error: 'Image not found' }, { status: 404 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

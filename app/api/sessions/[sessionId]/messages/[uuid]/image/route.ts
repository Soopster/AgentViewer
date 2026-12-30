import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { listViewEarlierMessages, listViewSessionMessages } from '@/lib/sessionBackend'
import { shownImage } from '@/lib/web/shownImages'
import { transcriptImage } from '@/lib/web/transcriptImages'

const notFound = () => NextResponse.json({ error: 'Image not found' }, { status: 404 })
const imageResponse = (bytes: Uint8Array<ArrayBuffer>, mediaType: string) =>
  new Response(bytes, {
    headers: {
      'Content-Type': mediaType,
      // The address names the bytes, so they never change under it.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })

/** One image of one message, which the transcript names instead of carrying. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string; uuid: string }> }) {
  const { sessionId, uuid } = await params
  const { searchParams } = new URL(request.url)
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  const key = searchParams.get('v')

  try {
    // One from before a compaction names the stretch it is in, as the read that sent it did.
    const before = searchParams.get('before')
    if (!key) return notFound()
    const image = await withProviderRequest(request, provider, undefined, () =>
      transcriptImage(sessionId, uuid, key, before, async () =>
        before
          ? (await listViewEarlierMessages(sessionId, before, provider)).messages
          : listViewSessionMessages(sessionId, { limit: 100_000, offset: 0 }, provider),
      ),
    )
    if (!image) return notFound()
    const { bytes, mediaType } = searchParams.get('size') === 'shown' ? await shownImage(image) : image
    return imageResponse(bytes, mediaType)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

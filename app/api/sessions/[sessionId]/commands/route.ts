import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { readViewSessionKnownSlashCommands, readViewSessionSlashCommands } from '@/lib/sessionBackend'

export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const { searchParams } = new URL(request.url)
  const providerParam = searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  try {
    const answer = await withProviderRequest(request, provider, undefined, async () =>
      searchParams.get('known') === '1'
        ? readViewSessionKnownSlashCommands(sessionId, provider)
        : { commands: await readViewSessionSlashCommands(sessionId, provider) },
    )
    return NextResponse.json(answer)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

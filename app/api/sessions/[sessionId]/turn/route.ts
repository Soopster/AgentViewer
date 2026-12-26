import { NextResponse } from 'next/server'
import { currentProviderInstanceId } from '@/lib/providerInstances'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { withStreamHeartbeat } from '@/lib/streamHeartbeat'
import { joinTurn } from '@/lib/turnRelay'

export const maxDuration = 3600

/** Watch the turn this session is running, from its start (lib/turnRelay.ts). 404 when there is none to join. */
export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const provider = new URL(request.url).searchParams.get('provider')
  if (!isAgentProvider(provider)) return NextResponse.json({ error: 'provider is required' }, { status: 400 })
  return withProviderRequest(request, provider, undefined, () => {
    const turn = joinTurn({ provider, providerInstanceId: currentProviderInstanceId(provider), sessionId })
    return turn ? withStreamHeartbeat(turn) : NextResponse.json({ error: 'No running turn to join' }, { status: 404 })
  })
}

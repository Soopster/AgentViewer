import { NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { FactsRefreshError, factsTarget } from '@/lib/didYouKnow/model'
import { refreshProjectFacts } from '@/lib/didYouKnow/server'

export const maxDuration = 90

export async function POST(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  const body = await request.json().catch(() => null)
  if (!isAgentProvider(body?.provider) || typeof body.providerInstanceId !== 'string' || !body.providerInstanceId.trim()) {
    return NextResponse.json({ error: 'A provider and provider instance are required.' }, { status: 400 })
  }

  try {
    const target = factsTarget({ sessionId, provider: body.provider, providerInstanceId: body.providerInstanceId.trim() })
    return NextResponse.json(await refreshProjectFacts(target, body.force === true))
  } catch (error) {
    const failure = error instanceof FactsRefreshError ? error : new FactsRefreshError('refresh')
    return NextResponse.json({ code: failure.code, error: failure.message }, { status: failure.code === 'timeout' ? 504 : 502 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { providerInstanceIdFromRequest, withProviderRequest } from '@/lib/providerRequest'
import { deleteViewSession, patchViewSession, readViewSessionInfo } from '@/lib/sessionBackend'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const providerParam = new URL(request.url).searchParams.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined
  try {
    const info = await withProviderRequest(request, provider, undefined, () => readViewSessionInfo(sessionId, provider, providerInstanceIdFromRequest(request)))
    if (!info) return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    return NextResponse.json({ info })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const body = await request.json().catch(() => ({}))
  const provider = isAgentProvider(body?.provider) ? body.provider : undefined
  try {
    await withProviderRequest(request, provider, body, () => patchViewSession(sessionId, body, provider))
    return NextResponse.json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const body = await request.json().catch(() => ({}))
  const providerParam = new URL(request.url).searchParams.get('provider')
  const provider = isAgentProvider(body?.provider) ? body.provider : isAgentProvider(providerParam) ? providerParam : undefined
  try {
    await withProviderRequest(request, provider, body, () => deleteViewSession(sessionId, provider))
    return NextResponse.json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

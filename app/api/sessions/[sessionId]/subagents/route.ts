import { NextRequest, NextResponse } from 'next/server'
import { isAgentProvider } from '@/lib/provider'
import { withProviderRequest } from '@/lib/providerRequest'
import { currentProviderInstanceId } from '@/lib/providerInstances'
import { getProviderSubagentSummaries } from '@/lib/sessionBackend'
import { getViewWorkingSubagents } from '@/lib/sessionReads'
import { subagentsOfExternalSession } from '@/lib/liveSubagents'

export const maxDuration = 3600

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params
  const query = new URL(request.url).searchParams
  const providerParam = query.get('provider')
  const provider = isAgentProvider(providerParam) ? providerParam : undefined

  try {
    if (query.has('working')) {
      const working = await withProviderRequest(request, provider, undefined, () =>
        subagentsOfExternalSession(sessionId, currentProviderInstanceId(provider ?? 'claude'), () => getViewWorkingSubagents(sessionId, provider ?? 'claude')))
      return NextResponse.json({ working })
    }
    const subagents = await withProviderRequest(request, provider, undefined, () =>
      getProviderSubagentSummaries(sessionId, provider))
    return NextResponse.json({ subagents })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

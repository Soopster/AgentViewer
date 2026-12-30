import type { AdvisorService } from '../../lib/plugins/advisor'
async function request<T>(method: 'GET' | 'POST', payload: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(method === 'GET' ? `/api/advisor?${new URLSearchParams(payload as Record<string, string>)}` : '/api/advisor', {
    method,
    signal,
    ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) } : {}),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Advisor request failed')
  return data.result
}
export const webAdvisor: AdvisorService = {
  read: (session, signal) =>
    request('GET', session ? { ...(session.provider ? { provider: session.provider } : {}), sessionId: session.sessionId } : {}, signal),
  configure: (change) => request('POST', { action: 'configure', change }),
  resolve: (id, accept) => request('POST', { action: 'resolve', id, accept }),
  ask: (input, signal) =>
    request(
      'POST',
      { action: 'ask', cwd: input.cwd, question: input.question, provider: input.session?.provider, sessionId: input.session?.sessionId },
      signal,
    ),
}

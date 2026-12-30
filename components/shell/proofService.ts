import { invalidateSharedJson, sharedJson } from '@/lib/web/poll'
import type { ProofService } from '../../lib/plugins/proof'
async function request<T>(method: 'GET' | 'POST', body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(method === 'GET' ? `/api/proof?${new URLSearchParams(body as Record<string, string>)}` : '/api/proof', {
    method,
    signal,
    ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Proof request failed')
  if (method === 'POST') invalidateSharedJson(proofReadUrl(String(body.cwd)))
  return data.result
}

const proofReadUrl = (cwd: string) => `/api/proof?${new URLSearchParams({ cwd, action: 'read' })}`
export const webProof: ProofService = {
  async read(cwd, signal) {
    signal?.throwIfAborted()
    const response = await sharedJson(proofReadUrl(cwd))
    signal?.throwIfAborted()
    const body = response.body as { result?: Awaited<ReturnType<ProofService['read']>>; error?: string } | null
    if (!response.ok || !body?.result) throw new Error(body?.error || 'Proof request failed')
    return body.result
  },
  configure: (cwd, checks, version) => request('POST', { cwd, action: 'configure', checks, version }),
  start: (cwd, ids, version, origin) => request('POST', { cwd, action: 'start', ids, version, origin }),
  cancel: (cwd, id) => request('POST', { cwd, action: 'cancel', id }),
  output: (cwd, id, checkId, signal) => request('GET', { cwd, action: 'output', id, checkId }, signal),
}

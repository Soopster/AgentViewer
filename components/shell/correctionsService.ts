import type { CorrectionsService, CorrectionsSnapshot } from '../../lib/corrections/types'
async function request(cwd: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<CorrectionsSnapshot> {
  const response = await fetch(
    body ? '/api/corrections' : `/api/corrections?${new URLSearchParams({ cwd })}`,
    body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, ...body }), signal } : { signal, cache: 'no-store' },
  )
  const json = (await response.json()) as { result?: CorrectionsSnapshot; error?: string }
  if (!response.ok || !json.result) throw new Error(json.error ?? `Correction Memory request failed (${response.status})`)
  return json.result
}
export const webCorrections: CorrectionsService = {
  read: (cwd, signal) => request(cwd, undefined, signal),
  mutate: (cwd, operation, signal) => request(cwd, { operation }, signal),
  mine: (cwd, signal) => request(cwd, { action: 'mine' }, signal),
}

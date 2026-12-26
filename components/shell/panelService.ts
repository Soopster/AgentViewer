import type { PanelDocument, PanelService } from '../../lib/panels/types'

async function post<T>(body: unknown): Promise<T> {
  const response = await fetch('/api/panels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || result.error) throw new Error(result.error || `Request failed (${response.status})`)
  return result.result as T
}

export const webPanels: PanelService = {
  read: (request) => post<PanelDocument>({ action: 'read', request }),
  act: (request) => post<string>({ action: 'act', request }),
}

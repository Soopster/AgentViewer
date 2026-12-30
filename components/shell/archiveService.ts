import type { ArchiveDocument, ArchiveExportResult, ArchiveService, SessionExportService } from '../../lib/plugins/archive'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.error) throw new Error(body.error || `Request failed (${response.status})`)
  return body.result as T
}
const post = <T>(url: string, body: unknown, signal?: AbortSignal) =>
  request<T>(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })

export const webArchive: ArchiveService = {
  // A POST so that a read-only paired device cannot ask for the secret report.
  read: (query, signal) => post<ArchiveDocument>('/api/archive', { action: 'read', request: query }, signal),
  insight: (query) => post<{ id: string }>('/api/archive', { action: 'insight', request: query }),
  rescan: (full) => post<void>('/api/archive', { action: 'rescan', full }),
}

export const webSessionExport: SessionExportService = {
  export: (query, signal) => post<ArchiveExportResult>('/api/archive', { action: 'export', request: query }, signal),
}

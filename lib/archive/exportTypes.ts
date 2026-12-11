// Exporting one session. Browser-safe types.
import type { AgentProvider } from '../types'

export type ArchiveExportRequest = {
  provider: AgentProvider
  sessionId: string
  providerInstanceId?: string
  title?: string
  /** Tool calls and their output as well as the conversation. */
  includeTools: boolean
  /** `text` returns the markdown; `file` writes it; `gist` publishes a secret gist with `gh`, `gist-public` a listed one. */
  target: 'text' | 'file' | 'gist' | 'gist-public'
  format: 'markdown' | 'html'
}

export type ArchiveExportResult = {
  /** The path or gist URL written; null for `text`. */
  location: string | null
  content: string | null
  /** Secrets replaced before anything was written. */
  redacted: number
}

export type SessionExportService = {
  readonly export: (request: ArchiveExportRequest, signal?: AbortSignal) => Promise<ArchiveExportResult>
}

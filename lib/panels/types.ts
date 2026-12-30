// A list panel: rows, and actions on them. Chat import, friction issues,
// semantic search and the session trash are all drawn this way. Browser-safe.
import type { AgentProvider } from '../types'

export const PANEL_IDS = [
  'chat-import',
  'friction-issues',
  'semantic-search',
  'session-trash',
  'session-recall',
  'image-search',
  'archive-sync',
  'project-map',
  'session-filter',
  'language',
  'about',
] as const
export type PanelId = (typeof PANEL_IDS)[number]

export type PanelRow = {
  id: string
  label: string
  detail?: string
  right?: string
  /** Text shown when the row is opened. */
  body?: string
  /** A session this row can jump to. */
  ref?: { provider: AgentProvider; sessionId: string; providerInstanceId?: string; messageUuid?: string }
}

export type PanelAction = {
  id: string
  /** The terminal's key for it. */
  key: string
  label: string
  /** Acts on the selected row. */
  row?: boolean
  /** Shown before it runs; it takes a second press. */
  confirm?: string
  /** Asks for a line of text first. */
  input?: string
}

export type PanelDocument = { title: string; note: string; rows: PanelRow[]; actions: PanelAction[] }

export type PanelTarget = { cwd?: string | null; session?: { provider: AgentProvider; sessionId: string; providerInstanceId?: string; title?: string } | null }
export type PanelRequest = PanelTarget & { panel: PanelId; query?: string }
export type PanelActRequest = PanelTarget & { panel: PanelId; action: string; id?: string; value?: string }

export type PanelModule = {
  read: (request: PanelRequest) => Promise<PanelDocument>
  act: (request: PanelActRequest) => Promise<string>
}

export type PanelService = {
  readonly read: (request: PanelRequest) => Promise<PanelDocument>
  /** Resolves to a line saying what happened. */
  readonly act: (request: PanelActRequest) => Promise<string>
}

export const isPanelId = (value: unknown): value is PanelId => PANEL_IDS.includes(value as PanelId)

/**
 * The Web's half of a workspace: what `/api/spaces` sends and accepts. No Node imports.
 * A workspace's Web state is stored in its `values` under `web:` keys, beside the terminal
 * app's own keys, so each app restores its own tabs in the same workspace.
 */
import type { Session } from '@/lib/types'

export type WebWorkspaceTab = Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId' | 'cwd' | 'summary' | 'customTitle' | 'firstPrompt'>
export type WebWorkspaceLocation = { kind: 'empty' } | { kind: 'session'; key: string } | { kind: 'project'; dir: string }
export type WebWorkspaceState = {
  tabs: WebWorkspaceTab[]
  pinned: string[]
  location: WebWorkspaceLocation
  scope: 'all' | 'project' | null
}
export type WebWorkspace = {
  id: string
  name: string
  web: WebWorkspaceState
  /** Sessions open in the terminal app's half of it. */
  terminal: WebWorkspaceTab[]
  /** What closing it would discard in the terminal app (drafts, queued prompts, unsaved buffers). */
  closeWarnings: string[]
}
export type WebSpace = { id: string; name: string; cwd: string; workspaces: WebWorkspace[] }
export type WebSpacesSnapshot = { spaces: WebSpace[]; workspacesEnabled: boolean; warning: string | null }

export type SpacesAction =
  | { action: 'add-space'; cwd: string; name?: string }
  | { action: 'add-workspace'; spaceId: string; name?: string }
  | { action: 'rename'; id: string; name: string }
  | { action: 'move'; id: string; delta: -1 | 1 }
  | { action: 'close'; id: string }
  | { action: 'set-web'; workspaceId: string; web: Partial<WebWorkspaceState> }

export const WEB_WORKSPACE_TAB_LIMIT = 50
export const WEB_SPACE_KEYS = { tabs: 'web:tabs', pinned: 'web:pinned', location: 'web:location', scope: 'web:scope' } as const

const text = (value: unknown, max = 4096) => (typeof value === 'string' && value.length <= max ? value : undefined)

/** Reads a workspace's Web state out of its stored values, dropping anything malformed. */
export function webWorkspaceState(values: Record<string, unknown>): WebWorkspaceState {
  return {
    tabs: normalizeWebTabs(values[WEB_SPACE_KEYS.tabs]) ?? [],
    pinned: normalizeWebPinned(values[WEB_SPACE_KEYS.pinned]) ?? [],
    location: normalizeWebLocation(values[WEB_SPACE_KEYS.location]) ?? { kind: 'empty' },
    scope: values[WEB_SPACE_KEYS.scope] === 'all' || values[WEB_SPACE_KEYS.scope] === 'project' ? (values[WEB_SPACE_KEYS.scope] as 'all' | 'project') : null,
  }
}

/** The sessions the terminal app has open in a workspace, the one being read first, from its own stored values. */
export function terminalSessions(values: Record<string, unknown>): WebWorkspaceTab[] {
  const open = Array.isArray(values.openTabSessions) ? values.openTabSessions : []
  return normalizeWebTabs(values.readerSession ? [values.readerSession, ...open] : open) ?? []
}

export function normalizeWebTabs(value: unknown): WebWorkspaceTab[] | null {
  if (!Array.isArray(value)) return null
  const tabs: WebWorkspaceTab[] = []
  for (const entry of value.slice(0, WEB_WORKSPACE_TAB_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const sessionId = text(record.sessionId, 512)
    if (!sessionId) continue
    const tab: WebWorkspaceTab = { sessionId }
    const provider = text(record.provider, 64)
    if (provider) tab.provider = provider as WebWorkspaceTab['provider']
    const instance = text(record.providerInstanceId, 128)
    if (instance) tab.providerInstanceId = instance as WebWorkspaceTab['providerInstanceId']
    for (const field of ['cwd', 'summary', 'customTitle', 'firstPrompt'] as const) {
      const value = text(record[field], 500)
      if (value) tab[field] = value
    }
    tabs.push(tab)
  }
  return tabs
}
export function normalizeWebPinned(value: unknown): string[] | null {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && entry.length <= 700).slice(0, WEB_WORKSPACE_TAB_LIMIT)
    : null
}
export function normalizeWebLocation(value: unknown): WebWorkspaceLocation | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (record.kind === 'empty') return { kind: 'empty' }
  if (record.kind === 'session' && text(record.key, 700)) return { kind: 'session', key: record.key as string }
  if (record.kind === 'project' && text(record.dir)) return { kind: 'project', dir: record.dir as string }
  return null
}

/** The `web:` values a `set-web` request stores; `null` for a field that was sent malformed. */
export function webStateToValues(web: Partial<WebWorkspaceState>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  if ('tabs' in web) {
    const tabs = normalizeWebTabs(web.tabs)
    if (!tabs) throw new Error('tabs must be a list')
    values[WEB_SPACE_KEYS.tabs] = tabs
  }
  if ('pinned' in web) {
    const pinned = normalizeWebPinned(web.pinned)
    if (!pinned) throw new Error('pinned must be a list')
    values[WEB_SPACE_KEYS.pinned] = pinned
  }
  if ('location' in web) {
    const location = normalizeWebLocation(web.location)
    if (!location) throw new Error('location is not valid')
    values[WEB_SPACE_KEYS.location] = location
  }
  if ('scope' in web) {
    if (web.scope !== null && web.scope !== 'all' && web.scope !== 'project') throw new Error('scope must be all or project')
    values[WEB_SPACE_KEYS.scope] = web.scope ?? undefined
  }
  return values
}

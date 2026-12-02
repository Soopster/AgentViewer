'use client'

import { useEffect, useRef } from 'react'
import type { Session } from '@/lib/types'
import { pathBasename } from '@/lib/projectPaths'
import { viewerSessionKey, type ViewerLocation, type ViewerNavigationState } from '@/components/viewer-navigation/model'
import type { WebWorkspaceLocation, WebWorkspaceState, WebWorkspaceTab } from '@/lib/spaces/web'
import type { SpacesModel } from './useSpaces'

const SAVE_DELAY_MS = 400

function tabOf(session: Session): WebWorkspaceTab {
  const tab: WebWorkspaceTab = { sessionId: session.sessionId }
  if (session.provider) tab.provider = session.provider
  if (session.providerInstanceId) tab.providerInstanceId = session.providerInstanceId
  for (const field of ['cwd', 'summary', 'customTitle', 'firstPrompt'] as const) {
    const value = session[field]
    if (typeof value === 'string' && value) tab[field] = value.slice(0, 500)
  }
  return tab
}

function locationOf(state: ViewerNavigationState): WebWorkspaceLocation {
  const location = state.location
  if (location.kind === 'session') return { kind: 'session', key: location.key }
  if (location.kind === 'project') return { kind: 'project', dir: location.project.dir }
  if (location.kind === 'dashboard' && location.context) return { kind: 'session', key: viewerSessionKey(location.context) }
  return { kind: 'empty' }
}

function viewerLocation(location: WebWorkspaceLocation): ViewerLocation {
  if (location.kind === 'session') return { kind: 'session', key: location.key, target: null }
  if (location.kind === 'project') return { kind: 'project', project: { key: pathBasename(location.dir) || location.dir, dir: location.dir, sessions: [] } }
  return { kind: 'empty' }
}

/**
 * Keeps the Web's tabs, pins, selection and sidebar scope with the active workspace:
 * switching restores the workspace's own, and changes are saved to it (debounced). A save
 * is addressed to the workspace it was made in, so one landing after a switch cannot
 * write into the next workspace.
 */
export function useWorkspaceNavigation({ spaces, navigation, restore, scope, setScope }: {
  spaces: SpacesModel
  navigation: ViewerNavigationState
  restore: (tabs: Session[], pinned: string[], location: ViewerLocation) => void
  scope: 'all' | 'project'
  setScope: (scope: 'all' | 'project') => void
}) {
  const workspace = spaces.activeWorkspace
  const workspaceId = workspace?.id ?? null
  const restoredFor = useRef<string | null>(null)
  // The navigation a restore replaces: until the restore commits, it still describes the workspace left.
  const staleNavigation = useRef<ViewerNavigationState | null>(null)
  const lastSaved = useRef(new Map<string, string>())
  const pending = useRef<{ id: string; web: WebWorkspaceState; timer: ReturnType<typeof setTimeout> } | null>(null)
  const { saveWeb } = spaces

  const flush = useRef(() => {})
  flush.current = () => {
    const entry = pending.current
    if (!entry) return
    clearTimeout(entry.timer)
    pending.current = null
    lastSaved.current.set(entry.id, JSON.stringify(entry.web))
    void saveWeb(entry.id, entry.web).catch(() => { lastSaved.current.delete(entry.id) })
  }

  // Switching workspace: save what is pending for the one being left, then show the new one's.
  useEffect(() => {
    if (!workspace || restoredFor.current === workspace.id) return
    flush.current()
    restoredFor.current = workspace.id
    staleNavigation.current = navigation
    const web = workspace.web
    lastSaved.current.set(workspace.id, JSON.stringify(web))
    restore(web.tabs as Session[], web.pinned, viewerLocation(web.location))
    if (web.scope) setScope(web.scope)
    // Only the identity of the workspace decides a restore; a poll of the same one does not.
  }, [workspaceId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!workspaceId || restoredFor.current !== workspaceId || navigation === staleNavigation.current) return
    const web: WebWorkspaceState = { tabs: navigation.tabs.map(tabOf), pinned: navigation.pinned, location: locationOf(navigation), scope }
    const text = JSON.stringify(web)
    if (lastSaved.current.get(workspaceId) === text) { if (pending.current?.id === workspaceId) { clearTimeout(pending.current.timer); pending.current = null } return }
    if (pending.current && pending.current.id !== workspaceId) flush.current()
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = { id: workspaceId, web, timer: setTimeout(() => flush.current(), SAVE_DELAY_MS) }
  }, [workspaceId, navigation, scope])

  useEffect(() => {
    const leave = () => flush.current()
    window.addEventListener('pagehide', leave)
    return () => { window.removeEventListener('pagehide', leave); leave() }
  }, [])
}

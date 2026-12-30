'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { Session } from '@/lib/types'
import { sessionIdentityKey, type SessionIdentity } from '@/lib/sessionIdentity'
import { pathBasename } from '@/lib/projectPaths'
import { brumbySessionKey, type BrumbyLocation, type BrumbyNavigationState } from '@/components/brumby-navigation/model'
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

function locationOf(state: BrumbyNavigationState): WebWorkspaceLocation {
  const location = state.location
  if (location.kind === 'session') return { kind: 'session', key: location.key }
  if (location.kind === 'project') return { kind: 'project', dir: location.project.dir }
  if (location.kind === 'dashboard' && location.context) return { kind: 'session', key: brumbySessionKey(location.context) }
  return { kind: 'empty' }
}

function brumbyLocation(location: WebWorkspaceLocation): BrumbyLocation {
  if (location.kind === 'session') return { kind: 'session', key: location.key, target: null }
  if (location.kind === 'project') return { kind: 'project', project: { key: pathBasename(location.dir) || location.dir, dir: location.dir, sessions: [] } }
  return { kind: 'empty' }
}

/**
 * Keeps the Web's tabs, pins, selection and sidebar scope with the active workspace:
 * switching restores the workspace's own, and changes are saved to it (debounced). A save
 * is addressed to the workspace it was made in, so one landing after a switch cannot
 * write into the next workspace.
 *
 * Returns `reveal`: a session another workspace has as a tab is shown there. True when it was
 * found, and then `arrive` runs once that workspace's own tabs are back. `within` names the workspace to show it in.
 */
export function useWorkspaceNavigation({
  spaces,
  navigation,
  restore,
  scope,
  setScope,
}: {
  spaces: SpacesModel
  navigation: BrumbyNavigationState
  restore: (tabs: Session[], pinned: string[], location: BrumbyLocation) => void
  scope: 'all' | 'project'
  setScope: (scope: 'all' | 'project') => void
}) {
  const workspace = spaces.activeWorkspace
  const workspaceId = workspace?.id ?? null
  const restoredFor = useRef<string | null>(null)
  // The navigation a restore replaces: until the restore commits, it still describes the workspace left.
  const staleNavigation = useRef<BrumbyNavigationState | null>(null)
  const lastSaved = useRef(new Map<string, string>())
  const pending = useRef<{ id: string; web: WebWorkspaceState; timer: ReturnType<typeof setTimeout> } | null>(null)
  const arrival = useRef<{ id: string; arrive: () => void } | null>(null)
  const latest = useRef({ spaces, navigation })
  latest.current = { spaces, navigation }
  const { saveWeb } = spaces

  const flush = useRef(() => {})
  flush.current = () => {
    const entry = pending.current
    if (!entry) return
    clearTimeout(entry.timer)
    pending.current = null
    lastSaved.current.set(entry.id, JSON.stringify(entry.web))
    void saveWeb(entry.id, entry.web).catch(() => {
      lastSaved.current.delete(entry.id)
    })
  }

  // Switching workspace: save what is pending for the one being left, then show the new one's.
  useEffect(() => {
    if (!workspace || restoredFor.current === workspace.id) return
    flush.current()
    restoredFor.current = workspace.id
    staleNavigation.current = navigation
    const web = workspace.web
    lastSaved.current.set(workspace.id, JSON.stringify(web))
    restore(web.tabs as Session[], web.pinned, brumbyLocation(web.location))
    if (web.scope) setScope(web.scope)
    const arrived = arrival.current
    arrival.current = null
    if (arrived?.id === workspace.id) arrived.arrive()
    // Only the identity of the workspace decides a restore; a poll of the same one does not.
  }, [workspaceId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!workspaceId || restoredFor.current !== workspaceId || navigation === staleNavigation.current) return
    const web: WebWorkspaceState = { tabs: navigation.tabs.map(tabOf), pinned: navigation.pinned, location: locationOf(navigation), scope }
    const text = JSON.stringify(web)
    if (lastSaved.current.get(workspaceId) === text) {
      if (pending.current?.id === workspaceId) {
        clearTimeout(pending.current.timer)
        pending.current = null
      }
      return
    }
    if (pending.current && pending.current.id !== workspaceId) flush.current()
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = { id: workspaceId, web, timer: setTimeout(() => flush.current(), SAVE_DELAY_MS) }
  }, [workspaceId, navigation, scope])

  useEffect(() => {
    const leave = () => flush.current()
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])

  return useCallback((session: SessionIdentity, arrive: () => void, within?: string): boolean => {
    const {
      spaces: { spaces: all, activeSpace, activeWorkspace, workspacesEnabled, activate },
      navigation: { tabs },
    } = latest.current
    const key = sessionIdentityKey(session)
    const open = (sessions: readonly SessionIdentity[]) => sessions.some((tab) => sessionIdentityKey(tab) === key)
    if (within ? within === activeWorkspace?.id : !workspacesEnabled || open(tabs)) return false
    // This Space's workspaces first.
    for (const space of [...all].sort((a, b) => Number(b.id === activeSpace?.id) - Number(a.id === activeSpace?.id))) {
      const holder = space.workspaces.find((workspace) => (within ? workspace.id === within : workspace.id !== activeWorkspace?.id && open(workspace.web.tabs)))
      if (!holder) continue
      arrival.current = { id: holder.id, arrive }
      activate(space.id, holder.id)
      return true
    }
    return false
  }, [])
}

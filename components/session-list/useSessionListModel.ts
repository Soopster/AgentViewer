'use client'

import { useWebStartup } from '@/components/shell/WebStartupProvider'
import { invalidateSharedJson } from '@/lib/web/poll'
import { subscribeSessionsRunning } from '@/lib/web/sessionsRunning'
import { useState, useEffect, useMemo, useDeferredValue } from 'react'
import type { Session } from '@/lib/types'
import { isSessionPinned, useSessionInboxVersion } from './useSessionInbox'
import { createSessionListIndexer, matchesIndexedSessionSearch, groupByProject, buildSessionTimeEntries, type IndexedSession } from '@/lib/sessionListModel'
import {
  COORDINATOR_RUNS_LABEL,
  filterSessionsByActivity,
  hideScratchSessions,
  hideSettledSessions,
  isCoordinatorRunProject,
  isInboxPinned,
  isSidebarActivity,
  openTranscriptSessions,
  liftSidebarActivity,
  liveStateKey,
  liveStatesFromRegistry,
  type SidebarLiftedGroup,
  type SharedSidebarPreferences,
  type SidebarActivity,
  type SidebarLiveState,
} from '@/lib/sessionSidebarModel'

const ACTIVITY_KEY = 'brumby:sidebarActivity'

export function useSessionListModel(
  sessions: Session[],
  selectedKey?: string | null,
  keyOf?: (session: Session) => string,
  openSessions: readonly Session[] = [],
  { explorer = false, searchEnabled = true, liftActivity = true, includeSettled = false } = {},
) {
  const startup = useWebStartup()
  const [searchText, setSearchText] = useState('')
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<'project' | 'time'>('project')
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('brumby:sessionSort')
      if (stored === 'time' || stored === 'project') {
        setSortMode(stored)
      }
    } catch {
      // ignore storage failures
    }
  }, [])
  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem('brumby:sessionSort', sortMode)
  }, [sortMode])
  // Sort, scratch hiding and settled visibility are shared with the TUI (tui.json).
  const [hideScratch, setHideScratchState] = useState(false)
  const [showSettled, setShowSettledState] = useState(false)
  const [activity, setActivityState] = useState<SidebarActivity>(null)
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(ACTIVITY_KEY)
      if (isSidebarActivity(stored)) setActivityState(stored)
    } catch {
      /* ignore storage failures */
    }
    let live = true
    void startup
      .read('/api/sidebar-preferences', 1000)
      .then((response) => {
        if (!live || !response.ok || !response.body) return
        const prefs = response.body as SharedSidebarPreferences
        setSortMode(prefs.sort)
        setHideScratchState(prefs.hideScratch)
        setShowSettledState(prefs.showSettled)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [startup])
  const patchShared = (patch: Partial<SharedSidebarPreferences>) => {
    startup.invalidate('/api/sidebar-preferences')
    void fetch('/api/sidebar-preferences', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }).then(
      () => invalidateSharedJson('/api/sidebar-preferences'),
      () => {},
    )
  }
  const setSort = (mode: 'project' | 'time') => {
    setSortMode(mode)
    patchShared({ sort: mode })
  }
  const setHideScratch = (value: boolean) => {
    setHideScratchState(value)
    patchShared({ hideScratch: value })
  }
  const setShowSettled = (value: boolean) => {
    setShowSettledState(value)
    patchShared({ showSettled: value })
  }
  const setActivity = (value: SidebarActivity) => {
    setActivityState(value)
    try {
      window.localStorage.setItem(ACTIVITY_KEY, value ?? '')
    } catch {
      /* ignore */
    }
  }
  // Running / needs-input, from the same registry the TUI polls.
  const [liveStates, setLiveStates] = useState<Map<string, SidebarLiveState>>(() => new Map())
  useEffect(() => {
    return subscribeSessionsRunning((body) => {
      const next = liveStatesFromRegistry(body)
      setLiveStates((previous) => (previous.size === next.size && [...next].every(([key, value]) => previous.get(key) === value) ? previous : next))
    })
  }, [])
  const inboxVersion = useSessionInboxVersion()
  // Filtering is local. Let React defer the work without a fixed typing delay.
  const deferredSearchText = useDeferredValue(searchText)
  const normalizedSearch = searchEnabled ? deferredSearchText.trim().toLowerCase() : ''
  const indexSessions = useMemo(() => createSessionListIndexer(), [])
  // The rail's resting filters, as the TUI applies them: a search shows
  // everything (scratch and settled included); the selected and live sessions
  // are never hidden.
  const restingFilter = useMemo(() => {
    // Open transcripts are shown whatever the resting filters say; a search looks among them.
    if (activity === 'open') return { sessions: openTranscriptSessions(openSessions, sessions, keyOf ?? liveStateKey), hiddenScratch: 0, hiddenSettled: 0 }
    if (normalizedSearch) return { sessions, hiddenScratch: 0, hiddenSettled: 0 }
    const keep = (session: Session) => (selectedKey != null && keyOf?.(session) === selectedKey) || liveStates.has(liveStateKey(session))
    const scratch = hideScratch && activity !== 'settled' ? hideScratchSessions(sessions, keep) : { sessions, hidden: 0 }
    const settled =
      includeSettled || showSettled || activity === 'settled' ? { sessions: scratch.sessions, hidden: 0 } : hideSettledSessions(scratch.sessions, keep)
    const narrowed = filterSessionsByActivity(settled.sessions, activity, (session) => liveStates.get(liveStateKey(session)), isSessionPinned)
    return { sessions: narrowed, hiddenScratch: scratch.hidden, hiddenSettled: settled.hidden }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeSettled, activity, hideScratch, keyOf, liveStates, normalizedSearch, openSessions, selectedKey, sessions, showSettled, inboxVersion])
  const indexedSessions = useMemo(() => indexSessions(restingFilter.sessions), [indexSessions, restingFilter.sessions])
  const filteredSessions = useMemo(
    () =>
      !normalizedSearch && !activeTag
        ? indexedSessions
        : indexedSessions.filter((session) => matchesIndexedSessionSearch(session, normalizedSearch, activeTag)),
    [indexedSessions, normalizedSearch, activeTag],
  )
  // As the TUI's rail: needs-you, running and pinned sessions lead (a search
  // shows results in place; with rail sections on, Needs you has its own
  // section and live sessions stay in their folder), and COORD-* projects fold into one trailing group.
  const { lifted, rest } = useMemo(
    (): { lifted: SidebarLiftedGroup<IndexedSession>[]; rest: IndexedSession[] } =>
      normalizedSearch
        ? { lifted: [], rest: filteredSessions }
        : liftSidebarActivity(
            filteredSessions,
            (entry) => entry.session,
            (session) => (liftActivity ? liveStates.get(liveStateKey(session)) : undefined),
            isSessionPinned,
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredSessions, liftActivity, liveStates, normalizedSearch, inboxVersion],
  )
  const grouped = useMemo(() => groupByProject(filteredSessions), [filteredSessions])
  const { childrenByParentId } = grouped
  const groups = useMemo(() => {
    const projectGroups = lifted.length ? groupByProject(rest).groups : grouped.groups
    const coordinator = projectGroups.filter((group) => isCoordinatorRunProject(group.projectName))
    if (coordinator.length === 0) return projectGroups
    return [
      ...projectGroups.filter((group) => !isCoordinatorRunProject(group.projectName)),
      { projectDir: 'coordinator-runs', projectName: COORDINATOR_RUNS_LABEL, sessions: coordinator.flatMap((group) => group.sessions) },
    ]
  }, [grouped, lifted.length, rest])
  const liftedGroups = useMemo(
    () => lifted.map((group) => ({ key: group.key, label: group.label, sessions: group.items.map((entry) => entry.session) })),
    [lifted],
  )
  const showProviderPerRow = useMemo(
    () => filteredSessions.some((entry) => (entry.session.provider ?? 'claude') !== (filteredSessions[0]?.session.provider ?? 'claude')),
    [filteredSessions],
  )
  const effectiveSort = explorer ? 'project' : sortMode
  const timeEntries = useMemo(() => (effectiveSort === 'time' ? buildSessionTimeEntries(rest) : []), [rest, effectiveSort])
  const tagCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const session of indexedSessions) {
      for (const tag of session.tags) {
        map.set(tag, (map.get(tag) ?? 0) + 1)
      }
    }
    return map
  }, [indexedSessions])
  const popularTags = useMemo(() => [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8), [tagCounts])

  useEffect(() => {
    if (!activeTag) return
    if (tagCounts.has(activeTag)) return
    setActiveTag(null)
  }, [activeTag, tagCounts])

  return {
    searchText,
    setSearchText,
    activeTag,
    setActiveTag,
    sortMode: effectiveSort,
    setSortMode: setSort,
    filteredSessions,
    groups,
    childrenByParentId,
    showProviderPerRow,
    timeEntries,
    popularTags,
    hideScratch,
    setHideScratch,
    showSettled,
    setShowSettled,
    activity,
    setActivity,
    liveStates,
    liftedGroups,
    hiddenScratch: restingFilter.hiddenScratch,
    hiddenSettled: restingFilter.hiddenSettled,
  }
}

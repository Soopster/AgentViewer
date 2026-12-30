/** @jsxImportSource @opentui/react */
// The session rail's rows: sections, sorting, filters, folds, and moving through them.
import { NO_SESSIONS, workspaceOpenSessions, pendingOverviewOpen, type SessionArrival } from './shared'
import { useStableEvent } from '../../useStableEvent'
import type { Session } from '../../../../lib/types'
import { runSelectSidebarSession } from '../actions/interaction'
import {
  sessionKey,
  activitySidebarEntries,
  buildSidebarEntries,
  liftSidebarGroup,
  PINNED_SESSIONS_KEY,
  RUNNING_SESSIONS_KEY,
  mergeCoordinatorGroups,
  liftNeedsInput,
  groupSidebarDates,
  sidebarEntrySession,
} from '../sessionList'
import { useCallback, useRef, useEffect, useSyncExternalStore } from 'react'
import { writeTuiHideScratchSessions, writeTuiShowSettledSessions, readTuiShowSettledSessions } from '../../../../lib/tui/service'
import { useWorkspaceState, useWorkspaceCell } from '../../workspaceContext'
import { type RailSection, availableRailSections, railSectionTitle } from '../RailSections'
import { useDerivedCell, useCellEffect, useCell } from '../../cell'
import { useToggleSidebarSortGroup } from '../slices/toggleSidebarSort'
import { runProviderSubagentSummariesEffect } from '../effects/session'
import { SIDEBAR_ACTIVITY_OPTIONS, filterSessionsByActivity } from '../../../../lib/sessionSidebarModel'
import type { SidebarSubagentEntry, SidebarEntry } from '../types'
import { subscribeCoordinator, getCoordinatorState, setCoordinatorSelectedKey, navigateCoordinatorTree } from '../../coordinatorStore'
import { clamp } from '../util'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { Later } from './later'

export type RailModel = ReturnType<typeof useRailModel>

export function useRailModel({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  transcript: TranscriptModel
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey } = props
  const {
    workspaceContext,
    workspaceId,
    workspaceCwd,
    workspacesEnabled,
    setWorkspaceLaunched,
    setWorkspaceHasSession,
    allProjects,
    includeWorktrees,
    sidebarTag,
    liftAcrossSpaces,
    setLiftAcrossSpaces,
    renderer,
    provider,
    transcriptView,
    isChatLikeView,
    viewSpec,
    setWindowSplitTree,
    setOverviewPendingTarget,
    setActivePopoverTab,
    sidebarActivity,
    setWindowStacks,
    floatingWindow,
    setFloatingWindow,
    splitFocusIndex,
  } = shell
  const {
    sidebarSort,
    setSidebarSort,
    hideScratch,
    setHideScratch,
    showSettled,
    setShowSettled,
    sidebarView,
    setSidebarView,
    sessions,
    worktreePathsCell,
    sidebarPinnedKeys,
    otherSpaceOpenSessions,
    otherSpaceProviders,
    setSelectedSessionKey,
    browsedKeyCell,
    sessionDetail,
  } = selection
  const {
    setError,
    setFocusedPane,
    searchQueryCell,
    sessionSearchMode,
    setSessionSearchMode,
    sessionSearchQueryCell,
    readTranscriptCursorKey,
    expandedCardKeys,
    collapsedCardKeys,
    followTail,
    unreadBoundaryKey,
    setComposerActive,
    composerSendState,
    hasLiveText,
    openTabSessions,
    setOpenTabSessions,
    setRemoteCoordinatorTarget,
  } = interaction
  const { theme, selectedIndex, selectedSession } = lifecycle
  const { selectedSessionTarget, focusedSplitPaneSession, teamAttention, recentlyWrittenSessionsCell, sidebarSessionActivityCell } = attention
  const { visibleTranscriptCards, transcriptIndexByKey } = transcript

  const selectSidebarSession = useStableEvent((session: Session) =>
    runSelectSidebarSession(
      {
        setSidebarSubagentCursor,
        windowItems: later.windowItems,
        focusSplitPane: later.focusSplitPane,
        floatingItem: later.floatingItem,
        splitFocusIndex,
        checkpointWindowLayout: later.checkpointWindowLayout,
        setWorkspaceLaunched,
        setOpenTabSessions,
        focusedWindowItem: later.focusedWindowItem,
        windowItemKey: later.windowItemKey,
        orderedWindowKeys: later.orderedWindowKeys,
        floatingWindow,
        setFloatingWindow,
        commitWindowKeys: later.commitWindowKeys,
        setWindowSplitTree,
        reconciledSplitTree: later.reconciledSplitTree,
        setWindowStacks,
        liveWindowStacks: later.liveWindowStacks,
        setComposerPaneTargetKey,
        setOverviewPendingTarget,
        setFocusedPane,
        setActivePopoverTab,
        setWorkspaceHasSession,
        setSelectedSessionKey,
        setError,
      },
      session,
    ),
  )

  // A transcript another workspace has open is shown there rather than opened a second time here.
  // A tab, floating window or window tab here wins; a preview left by browsing the rail does not.
  const revealInOtherWorkspace = useStableEvent((session: Session, arrival?: SessionArrival): boolean => {
    const controller = workspaceContext?.controller
    const key = sessionKey(session)
    if (!workspacesEnabled || !controller || openTabSessions.some((tab) => sessionKey(tab) === key) || later.floatingKey === key || later.windowStackFor(key))
      return false
    // This Space's workspaces first.
    const spaces = [...controller.getSnapshot().spaces].sort((a, b) => Number(b.id === workspaceContext.space.id) - Number(a.id === workspaceContext.space.id))
    for (const space of spaces)
      for (const workspace of space.workspaces) {
        if (workspace.id === workspaceId || !workspaceOpenSessions(controller.runtime(workspace)).some((open) => sessionKey(open) === key)) continue
        pendingOverviewOpen.current = { ...arrival, workspaceId: workspace.id, session }
        controller.activate(space.id, workspace.id)
        return true
      }
    return false
  })
  const openRailSession = useStableEvent((session: Session) => {
    if (!revealInOtherWorkspace(session)) selectSidebarSession(session)
  })

  const toggleLiftAcrossSpaces = useCallback(() => {
    if (!workspacesEnabled) {
      later.showNotice('info', 'Enable workspaces with Ctrl+B, Shift+W')
      return
    }
    later.showToggleOutcome("Other Spaces' pinned/running/open/needs-you:", liftAcrossSpaces ? 'hidden' : 'shown')
    setLiftAcrossSpaces(!liftAcrossSpaces)
  }, [workspacesEnabled, liftAcrossSpaces])
  // The list was read without (or with) the other Spaces' providers: read it again once that set changes.
  const otherSpaceProvidersKey = otherSpaceProviders.join(',')
  const otherSpaceProvidersSeenRef = useRef(otherSpaceProvidersKey)
  useEffect(() => {
    if (otherSpaceProvidersSeenRef.current === otherSpaceProvidersKey) return
    otherSpaceProvidersSeenRef.current = otherSpaceProvidersKey
    void later.refreshSessions(provider, true, false)
  }, [otherSpaceProvidersKey])
  const toggleHideScratch = useCallback(() => {
    setHideScratch((current) => {
      const next = !current
      later.showToggleOutcome('Scratch sessions', next ? 'hidden' : 'shown')
      void writeTuiHideScratchSessions(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store scratch visibility'))
      return next
    })
  }, [])
  const toggleShowSettled = useCallback(() => {
    setShowSettled((current) => {
      const next = !current
      later.showToggleOutcome('Settled sessions', next ? 'shown' : 'hidden')
      void writeTuiShowSettledSessions(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store settled visibility'))
      return next
    })
  }, [])
  useEffect(() => {
    void readTuiShowSettledSessions()
      .then(setShowSettled)
      .catch(() => {})
  }, [])
  // Sections (`railSections`): the bar picks what the rail shows. Coordinator is the rail's other view.
  const railSectionsOn = viewSpec.railSections !== 'off'
  const [storedRailSection, setStoredRailSection] = useWorkspaceState<RailSection>('railSection', 'sessions')
  const railSection: RailSection =
    sidebarView === 'coordinator'
      ? 'coordinator'
      : storedRailSection === 'coordinator' || (storedRailSection === 'spaces' && !workspacesEnabled)
        ? 'sessions'
        : storedRailSection
  // Open and Needs-you are lists of their own: the stored filters and search do not narrow them.
  const railFixed = railSectionsOn && (railSection === 'open' || railSection === 'active')
  const railQueryCell = useDerivedCell([sessionSearchQueryCell], () => (railSectionsOn && railSection !== 'search' ? '' : sessionSearchQueryCell.get()), [
    railSectionsOn,
    railSection,
  ])
  const activitySidebar = viewSpec.activitySidebar && !railSectionsOn && viewSpec.railStyle !== 'explorer'
  const listActivity = railFixed ? 'open' : sidebarActivity
  const activeRailSessionsCell = useDerivedCell(
    [sidebarSessionActivityCell],
    () => {
      const sidebarSessionActivity = sidebarSessionActivityCell.get()
      if (!railSectionsOn) return NO_SESSIONS
      const busy = new Map<string, Session>()
      for (const session of [...openTabSessions, ...sessions]) {
        const activity = sidebarSessionActivity.get(sessionKey(session))
        if (activity === 'running' || activity === 'needs-input') busy.set(sessionKey(session), session)
      }
      return [...busy.values()]
    },
    [railSectionsOn, openTabSessions, sessions],
  )
  const selectRailSection = useStableEvent((next: RailSection) => {
    setStoredRailSection(next)
    setSidebarView(next === 'coordinator' ? 'coordinator' : 'sessions')
    setComposerActive(false)
    setFocusedPane('sessions')
    setSessionSearchMode(next === 'search')
  })
  const cycleRailSection = useStableEvent(() => {
    const all = availableRailSections(workspacesEnabled)
    const next = all[(all.indexOf(railSection) + 1) % all.length]!
    setStoredRailSection(next)
    setSidebarView(next === 'coordinator' ? 'coordinator' : 'sessions')
    later.showToggleOutcome('Rail section:', railSectionTitle(next))
  })
  // `/` means search wherever the rail is, so it opens the section that has the field.
  useEffect(() => {
    if (railSectionsOn && sessionSearchMode && sidebarView === 'sessions' && railSection !== 'search') setStoredRailSection('search')
  }, [sessionSearchMode])
  // "Open transcripts": this workspace's tabs and the transcript on screen, and every Space's when they are lifted.
  const openOnlySessionsCell = useDerivedCell(
    [activeRailSessionsCell],
    () =>
      railSectionsOn && railSection === 'active'
        ? activeRailSessionsCell.get()
        : listActivity === 'open'
          ? [...otherSpaceOpenSessions, ...openTabSessions, ...(selectedSession ? [selectedSession] : [])]
          : null,
    [railSectionsOn, railSection, listActivity, otherSpaceOpenSessions, openTabSessions, selectedSession],
  )
  const toggleSidebarSortGroup = useToggleSidebarSortGroup({
    setSidebarSort,
    setError,
    visibleTranscriptCards,
    transcriptView,
    isChatLikeView,
    expandedCardKeys,
    collapsedCardKeys,
    searchQueryCell,
    followTail,
    readTranscriptCursorKey,
    transcriptIndexByKey,
    unreadBoundaryKey,
    sessionDetail,
    selectedSession,
    focusedSplitPaneSession,
    workspaceCwd,
    sessions,
    composerSendState,
    hasLiveText,
    theme,
    renderer,
    railQueryCell,
    allProjects,
    worktreePathsCell,
    includeWorktrees,
    sidebarTag: railFixed ? null : sidebarTag,
    hideScratch: listActivity === 'settled' || listActivity === 'open' ? false : hideScratch,
    openOnlySessionsCell,
    otherSpaceOpenSessions,
    selectedSessionKey,
    liftAcrossSpaces: liftAcrossSpaces && workspacesEnabled,
    sidebarPinnedKeys,
    sidebarSessionActivityCell,
    recentlyWrittenSessionsCell,
    teamAttention,
    showSettled: activitySidebar || showSettled || listActivity === 'settled' || listActivity === 'open',
  })
  const {
    normalizedSessionQueryCell,
    scratchFilterCell,
    settledFilterCell,
    filteredSessionsForSidebarCell,
    collapsedSubagentSetCell,
    providerSubagentSummariesCell,
    setProviderSubagentSummaries,
    subagentSummariesReadRef,
  } = toggleSidebarSortGroup
  useEffect(
    () =>
      runProviderSubagentSummariesEffect({
        selectedSessionTarget,
        subagentSummariesReadRef,
        setProviderSubagentSummaries,
      }),
    [selectedSessionTarget],
  )

  // Why the rail shows fewer sessions than the scope holds (the bottom border's `n of m`): what is hidden, and
  // which filter narrows it. A click clears the tag and activity filters.
  const sidebarFilterNoteCell = useDerivedCell(
    [scratchFilterCell, settledFilterCell],
    () => {
      const scratchFilter = scratchFilterCell.get(),
        settledFilter = settledFilterCell.get()
      const hiddenNote = [scratchFilter.hidden ? `${scratchFilter.hidden} scratch` : '', settledFilter.hidden ? `${settledFilter.hidden} settled` : '']
        .filter(Boolean)
        .join(' · ')
      const narrowingNote = [
        sidebarActivity ? (SIDEBAR_ACTIVITY_OPTIONS.find(([value]) => value === sidebarActivity)?.[1] ?? '') : '',
        sidebarTag ? `#${sidebarTag}` : '',
      ].filter(Boolean)
      // Short enough to sit beside the count in the bottom border: the count alone when
      // hidden sessions are the only reason; the kinds are named once a filter makes it a longer note.
      const hiddenCount = scratchFilter.hidden + settledFilter.hidden
      return narrowingNote.length
        ? [hiddenNote ? `${hiddenNote} hidden` : '', ...narrowingNote].filter(Boolean).join(' · ') + '  ×'
        : hiddenCount
          ? `${hiddenCount} hidden`
          : ''
    },
    [sidebarActivity, sidebarTag],
  )
  const sidebarFilteredSessionsCell = useDerivedCell(
    [filteredSessionsForSidebarCell, sidebarSessionActivityCell],
    () => {
      const filteredSessionsForSidebar = filteredSessionsForSidebarCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get()
      return filterSessionsByActivity(
        filteredSessionsForSidebar,
        listActivity,
        (session) => sidebarSessionActivity.get(sessionKey(session)),
        (session) => sidebarPinnedKeys.has(sessionKey(session)),
      )
    },
    [listActivity, sidebarPinnedKeys],
  )

  const childrenByParentIdCell = useDerivedCell(
    [filteredSessionsForSidebarCell, providerSubagentSummariesCell],
    () => {
      const filteredSessionsForSidebar = filteredSessionsForSidebarCell.get(),
        providerSubagentSummaries = providerSubagentSummariesCell.get()
      const map = new Map<string, SidebarSubagentEntry[]>()
      for (const session of filteredSessionsForSidebar) {
        if (!session.parentSessionId) continue
        const parentKey = sessionKey({ sessionId: session.parentSessionId, provider: session.provider, providerInstanceId: session.providerInstanceId })
        const siblings = map.get(parentKey)
        const entry: SidebarSubagentEntry = { kind: 'session', session }
        if (siblings) siblings.push(entry)
        else map.set(parentKey, [entry])
      }
      for (const [parentKey, summaries] of providerSubagentSummaries) {
        if (summaries.length === 0) continue
        const parentSession = filteredSessionsForSidebar.find((session) => sessionKey(session) === parentKey)
        if (!parentSession) continue
        const existing = map.get(parentKey)
        const listed = new Set(existing?.flatMap((child) => (child.kind === 'session' ? [child.session.sessionId] : [])))
        const entries: SidebarSubagentEntry[] = summaries.filter((summary) => !listed.has(summary.agentId)).map((summary) => ({ kind: 'summary', summary }))
        if (existing) existing.push(...entries)
        else map.set(parentKey, entries)
      }
      return map
    },
    [],
  )

  const sidebarFolderBySessionRef = useRef<Map<string, string>>(new Map())
  // Folded groups are toggles against each group's default, kept per workspace so an opened "This month" stays open.
  const collapsedDateGroupKeysCell = useWorkspaceCell<string[]>('sidebarCollapsedGroups', []),
    setCollapsedDateGroupKeys = collapsedDateGroupKeysCell.set
  const collapsedDateGroupsCell = useDerivedCell([collapsedDateGroupKeysCell], () => new Set(collapsedDateGroupKeysCell.get()), [])
  const toggleDateGroup = useCallback(
    (key: string) => setCollapsedDateGroupKeys((previous) => (previous.includes(key) ? previous.filter((value) => value !== key) : [...previous, key])),
    [setCollapsedDateGroupKeys],
  )
  const sidebarEntriesCell = useDerivedCell(
    [
      sidebarFilteredSessionsCell,
      filteredSessionsForSidebarCell,
      childrenByParentIdCell,
      collapsedSubagentSetCell,
      normalizedSessionQueryCell,
      collapsedDateGroupsCell,
      sidebarSessionActivityCell,
    ],
    () => {
      const sidebarFilteredSessions = sidebarFilteredSessionsCell.get(),
        childrenByParentId = childrenByParentIdCell.get(),
        collapsedSubagentSet = collapsedSubagentSetCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get(),
        normalizedSessionQuery = normalizedSessionQueryCell.get(),
        collapsedDateGroups = collapsedDateGroupsCell.get()
      // A tree shows each folder once, so the explorer is always grouped by project (folders ordered by their latest session).
      const builtEntries = buildSidebarEntries(
        sidebarFilteredSessions,
        viewSpec.railStyle === 'explorer' ? 'project' : sidebarSort,
        childrenByParentId,
        collapsedSubagentSet,
      )
      // Sessions waiting on the user lead the rail; a search shows results in place.
      const liftsActivity = !activitySidebar && (!railSectionsOn || railSection === 'active')
      const pinnedEntries =
        activitySidebar || (railSectionsOn && railSection === 'active')
          ? builtEntries
          : liftSidebarGroup(builtEntries, (session) => sidebarPinnedKeys.has(sessionKey(session)), PINNED_SESSIONS_KEY, 'PINNED')
      const runningEntries = !liftsActivity
        ? pinnedEntries
        : liftSidebarGroup(pinnedEntries, (session) => sidebarSessionActivity.get(sessionKey(session)) === 'running', RUNNING_SESSIONS_KEY, 'RUNNING')
      const active = new Set<string>()
      if (activitySidebar) {
        if (selectedSessionKey) active.add(selectedSessionKey)
        for (const key of sidebarPinnedKeys) active.add(key)
        for (const key of sidebarSessionActivity.keys()) active.add(key)
        for (const tab of openTabSessions) if (!tab.inbox?.settledAt) active.add(sessionKey(tab))
      }
      const rawEntries = activitySidebar
        ? activitySidebarEntries(
            builtEntries,
            active,
            collapsedDateGroups,
            viewSpec.recentExpanded,
            viewSpec.settledExpanded,
            !!normalizedSessionQuery || !!listActivity || !!sidebarTag,
          )
        : normalizedSessionQuery
          ? builtEntries
          : mergeCoordinatorGroups(
              liftsActivity ? liftNeedsInput(runningEntries, (session) => sidebarSessionActivity.get(sessionKey(session)) === 'needs-input') : runningEntries,
            )
      // Folding hides a session's row, so remember each session's folder from the unfolded list.
      const folders = new Map<string, string>()
      let folderKey = ''
      for (const entry of rawEntries) {
        if (entry.type === 'project') folderKey = entry.key
        else if (entry.type === 'session') folders.set(entry.key, folderKey)
      }
      sidebarFolderBySessionRef.current = folders
      const entries = activitySidebar || normalizedSessionQuery ? rawEntries : groupSidebarDates(rawEntries, collapsedDateGroups)
      if (sidebarFilteredSessions === sessions) return entries
      const originalIndex = new Map<string, number>()
      sessions.forEach((s, i) => {
        originalIndex.set(sessionKey(s), i)
      })
      return entries.map((entry) => {
        if (entry.type !== 'session') return entry
        const idx = originalIndex.get(sessionKey(entry.session))
        return idx === undefined ? entry : { ...entry, absoluteIndex: idx }
      })
    },
    [
      sessions,
      sidebarSort,
      sidebarPinnedKeys,
      viewSpec.railStyle,
      railSectionsOn,
      railSection,
      activitySidebar,
      viewSpec.recentExpanded,
      viewSpec.settledExpanded,
      selectedSessionKey,
      openTabSessions,
      listActivity,
      sidebarTag,
    ],
  )
  // Keep keyboard navigation and neighbour prefetch on the same flattened
  // session order as the rendered sidebar. Rebuilding this array inside every
  // j/k handler was needlessly allocating one wrapper array per keypress.
  const sidebarSessionEntriesCell = useDerivedCell(
    [sidebarEntriesCell],
    () => {
      const sidebarEntries = sidebarEntriesCell.get()
      const sessionsInOrder: Session[] = []
      for (const entry of sidebarEntries) {
        const session = sidebarEntrySession(entry)
        if (session) sessionsInOrder.push(session)
      }
      return sessionsInOrder
    },
    [],
  )
  // Ref mirror for the neighbour-prefetch effect: it needs the current sidebar
  // order at fire time without re-triggering on every 5s sessions poll (the
  // entries array gets a fresh identity each refresh).
  const sidebarEntriesRef = useRef<SidebarEntry[]>([])
  const sidebarSessionEntriesRef = useRef<Session[]>([])
  useCellEffect([sidebarEntriesCell, sidebarSessionEntriesCell], () => {
    const sidebarEntries = sidebarEntriesCell.get(),
      sidebarSessionEntries = sidebarSessionEntriesCell.get()
    sidebarEntriesRef.current = sidebarEntries
    sidebarSessionEntriesRef.current = sidebarSessionEntries
  })
  const sidebarSortLabel = sidebarSort === 'project' ? 'PROJECT' : 'TIME'
  const sidebarSubagentCursorCell = useCell<string | null>(null),
    setSidebarSubagentCursor = sidebarSubagentCursorCell.set
  useEffect(() => {
    setSidebarSubagentCursor(null)
  }, [selectedSessionKey])
  useCellEffect([sidebarEntriesCell, sidebarSubagentCursorCell], () => {
    const sidebarSubagentCursor = sidebarSubagentCursorCell.get(),
      sidebarEntries = sidebarEntriesCell.get()
    if (sidebarSubagentCursor && !sidebarEntries.some((entry) => entry.key === sidebarSubagentCursor)) setSidebarSubagentCursor(null)
  })
  // The row the rail highlights. Selecting the session it is already on leaves this as it was, and the rail with it.
  const listedSelectionKey = selectedIndex >= 0 && sessions[selectedIndex] ? sessionKey(sessions[selectedIndex]) : null
  const highlightedSessionKeyCell = useDerivedCell([browsedKeyCell], () => browsedKeyCell.get() ?? listedSelectionKey, [listedSelectionKey])
  const selectedSidebarEntryIndexCell = useDerivedCell(
    [sidebarEntriesCell, sidebarSubagentCursorCell, highlightedSessionKeyCell],
    () => {
      const sidebarSubagentCursor = sidebarSubagentCursorCell.get(),
        sidebarEntries = sidebarEntriesCell.get()
      if (sidebarSubagentCursor) {
        const child = sidebarEntries.findIndex((entry) => entry.key === sidebarSubagentCursor)
        if (child >= 0) return child
      }
      const selectedKey = highlightedSessionKeyCell.get()
      const idx = selectedKey
        ? sidebarEntries.findIndex((entry) => {
            const entrySession = sidebarEntrySession(entry)
            return entrySession ? sessionKey(entrySession) === selectedKey : false
          })
        : -1
      return idx >= 0 ? idx : 0
    },
    [],
  )

  // The rail owns this state now (coordinatorStore). The root needs only the
  // run count, for the rail's box title — a string prop, so it cannot come
  // from a memoized child; the agent counts are drawn by the rail itself, in
  // its bottom border. Key handlers read the store imperatively instead, so
  // this is the root's ONLY coordinator subscription, and a refresh that
  // changes rows without changing the run count never reaches this component.
  const coordinatorHeaderCounts = useSyncExternalStore(
    subscribeCoordinator,
    () => `${getCoordinatorState().runs.length}`,
    () => '0',
  )
  const moveCoordinatorSelection = useStableEvent((delta: number) => {
    const { navigationEntries, selectedKey } = getCoordinatorState()
    if (navigationEntries.length === 0) return
    const currentPos = navigationEntries.findIndex((entry) => entry.key === selectedKey)
    const nextPos = clamp((currentPos >= 0 ? currentPos : 0) + delta, 0, navigationEntries.length - 1)
    setCoordinatorSelectedKey(navigationEntries[nextPos]?.key ?? null)
  })
  const jumpCoordinatorSelection = useStableEvent((edge: 'first' | 'last') => {
    const { navigationEntries } = getCoordinatorState()
    const target = edge === 'first' ? navigationEntries[0] : navigationEntries.at(-1)
    if (target) setCoordinatorSelectedKey(target.key)
  })
  const openSelectedCoordinatorAgent = useStableEvent(() => {
    const { navigationEntries, selectedKey: coordinatorSelectedKey } = getCoordinatorState()
    const selected = navigationEntries.find((entry) => entry.key === coordinatorSelectedKey)
    if (selected?.type !== 'agent') {
      navigateCoordinatorTree('return')
      return
    }
    if (selected?.machine) {
      setRemoteCoordinatorTarget({
        machine: selected.machine,
        runId: selected.runId,
        agentId: selected.agent.id,
        sessionId: selected.agent.sessionId,
        provider: selected.agent.provider,
      })
      return
    }
    later.openCoordinationAgentSession(selected.agent)
  })

  return {
    ...toggleSidebarSortGroup,
    selectSidebarSession,
    revealInOtherWorkspace,
    openRailSession,
    toggleLiftAcrossSpaces,
    toggleHideScratch,
    toggleShowSettled,
    railSectionsOn,
    railSection,
    railFixed,
    activeRailSessionsCell,
    selectRailSection,
    cycleRailSection,
    sidebarFilterNoteCell,
    sidebarFilteredSessionsCell,
    childrenByParentIdCell,
    sidebarFolderBySessionRef,
    setCollapsedDateGroupKeys,
    toggleDateGroup,
    sidebarEntriesCell,
    sidebarSessionEntriesRef,
    sidebarSortLabel,
    sidebarSubagentCursorCell,
    setSidebarSubagentCursor,
    highlightedSessionKeyCell,
    selectedSidebarEntryIndexCell,
    coordinatorHeaderCounts,
    moveCoordinatorSelection,
    jumpCoordinatorSelection,
    openSelectedCoordinatorAgent,
  } as const
}

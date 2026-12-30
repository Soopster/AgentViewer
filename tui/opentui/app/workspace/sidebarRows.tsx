/** @jsxImportSource @opentui/react */
// What the sidebar draws for its rows, and renaming and tagging in it.
import { useRef, useSyncExternalStore, useEffect, useMemo } from 'react'
import { useCellEffect, useDerivedCell } from '../../cell'
import { sessionKey } from '../sessionList'
import { serializeSessionTags, parseSessionTagInput, parseStoredSessionTags } from '../../../../lib/sessionTags'
import { patchTuiSession } from '../../../../lib/tui/service'
import { useStableEvent } from '../../useStableEvent'
import { runCommitRename } from '../actions/interaction'
import { usePinnedTabs, usePinnedTabsRow } from '../../tabPinsStore'
import { useDisabledPlugins } from '../../../../lib/plugins/useDisabledPlugins'
import { subscribeCoordinatorRunGoals, getCoordinatorRunGoals, requestCoordinatorRunGoals } from '../../coordinatorRunGoalStore'
import { parseCoordinatorSessionTitle } from '../../../../lib/coordinatorSessionTitle'
import type { RailBadges } from '../RailSections'
import { formatSessionProject } from '../../../format'
import { hasMixedProviders } from '../ExplorerRail'
import { useWorkspaceCell } from '../../workspaceContext'
import type { SidebarEntry } from '../types'
import { runBuildSidebarRow } from '../actions/sidebarRow'
import type { RevealRow } from '../../VirtualTranscriptRows'
import { VirtualSidebarRows } from '../VirtualSidebarRows'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { RailModel } from './rail'
import type { ReaderGeometry } from './reader'
import type { Later } from './later'

export type SidebarRows = ReturnType<typeof useSidebarRows>

export function useSidebarRows({
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  rail,
  reader,
  later,
}: {
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  rail: RailModel
  reader: ReaderGeometry
  later: Later
}) {
  const { provider, density, viewSpec, splitPaneActions, sessionDragHandlers } = shell
  const { sessions, setSessions, sidebarPinnedKeys, otherWorkspaceOpenSessions, toggleSidebarPin, setSessionDetail } = selection
  const {
    setPluginOverlay,
    renameSessionKeyCell,
    setRenameSessionKey,
    renameDraftCell,
    setRenameDraft,
    openTabSessions,
    setOpenTabSessions,
    sidebarScrollRef,
    sessionDetailCacheRef,
  } = interaction
  const { theme, effectiveFocus, railIconSet, railGlyphs, railTheme, selectedSession } = lifecycle
  const { beadMarks, teamAttention, recentlyWrittenKeysCell, sidebarSessionActivityCell } = attention
  const {
    openRailSession,
    railSectionsOn,
    activeRailSessionsCell,
    isLiftedFromOtherSpaceCell,
    collapsedSubagentSetCell,
    setSubagentTranscriptSelection,
    toggleSidebarSubagents,
    sidebarFilteredSessionsCell,
    childrenByParentIdCell,
    sidebarFolderBySessionRef,
    toggleDateGroup,
    sidebarEntriesCell,
    sidebarSubagentCursorCell,
    setSidebarSubagentCursor,
    highlightedSessionKeyCell,
  } = rail
  const { sidebarInnerWidth, showProviderInSessionRows, refreshSessions } = reader

  // The inline editor on a rail row renames a session, or (from the menu's Add tags) edits its tags.
  const renameModeRef = useRef<'title' | 'tag'>('title')
  // Closing the editor any way (Escape included) returns it to renaming, so ⌃R never saves tags.
  useCellEffect([renameSessionKeyCell], () => {
    const renameSessionKey = renameSessionKeyCell.get()
    if (!renameSessionKey) renameModeRef.current = 'title'
  })
  const commitTags = async () => {
    const renameSessionKey = renameSessionKeyCell.get(),
      renameDraft = renameDraftCell.get()
    const key = renameSessionKey
    const target = key ? sessions.find((session) => sessionKey(session) === key) : null
    const tag = serializeSessionTags(parseSessionTagInput(renameDraft))
    renameModeRef.current = 'title'
    setRenameSessionKey(null)
    setRenameDraft('')
    if (!target || (tag ?? null) === (target.tag ?? null)) return
    setSessions((current) => current.map((session) => (sessionKey(session) === key ? { ...session, tag: tag ?? undefined } : session)))
    try {
      await patchTuiSession(target, { tag })
      later.showNotice(
        'info',
        tag
          ? `Tagged ${parseStoredSessionTags(tag)
              .map((value) => `#${value}`)
              .join(' ')}`
          : 'Tags cleared',
      )
    } catch (err) {
      setSessions((current) => current.map((session) => (sessionKey(session) === key ? { ...session, tag: target.tag } : session)))
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to save the tags')
    }
  }
  const commitRename = useStableEvent(async () =>
    renameModeRef.current === 'tag'
      ? commitTags()
      : runCommitRename({
          renameSessionKey: renameSessionKeyCell.get(),
          selectedSession,
          renameDraft: renameDraftCell.get(),
          setRenameSessionKey,
          setRenameDraft,
          setSessions,
          setOpenTabSessions,
          setSessionDetail,
          sessionDetailCacheRef,
          refreshSessions,
          provider,
        }),
  )

  // Build the sidebar row elements once per relevant-state change instead of
  // on every App render. The per-row formatting (fitText/timeAgo/joinMeta/
  // formatSessionTitle/getProviderAccent) is O(sessions) and previously re-ran
  // on every 2s poll, keystroke, and live-stream RAF flush; a stable element
  // array also lets OpenTUI's reconciler bail on the whole subtree when nothing
  // here changed. `timeAgo` output refreshes whenever sidebarEntries does (the
  // 5s sessions poll produces a new array), which is frequent enough.
  const firstSidebarEntryKeyCell = useDerivedCell([sidebarEntriesCell], () => sidebarEntriesCell.get()[0]?.key ?? null, [])
  const pinnedTabs = usePinnedTabs()
  const pinnedTabsRowOption = usePinnedTabsRow()
  const sessionInsightsOn = !useDisabledPlugins().has('session-insights')
  const tabManagerPluginOn = !useDisabledPlugins().has('tab-manager')
  const coordinatorRunGoals = useSyncExternalStore(subscribeCoordinatorRunGoals, getCoordinatorRunGoals)
  useEffect(() => {
    const ids = sessions.flatMap((session) => parseCoordinatorSessionTitle(session.customTitle ?? session.summary ?? '')?.runId ?? [])
    if (ids.length > 0) void requestCoordinatorRunGoals([...new Set(ids)])
  }, [sessions])
  // Which rail rows are open: in a tab in this workspace, or only in another.
  // The cursor row is on screen and marks itself, so browsing the rail does not rebuild every row.
  const openSessionMarks = useMemo(() => {
    const marks = new Map<string, 'here' | 'elsewhere'>()
    for (const session of otherWorkspaceOpenSessions) marks.set(sessionKey(session), 'elsewhere')
    for (const session of openTabSessions) marks.set(sessionKey(session), 'here')
    return marks
  }, [otherWorkspaceOpenSessions, openTabSessions])
  const railExplorer = viewSpec.railStyle === 'explorer'
  const railBadgesCell = useDerivedCell(
    [activeRailSessionsCell, sidebarSessionActivityCell],
    (): RailBadges => {
      const activeRailSessions = activeRailSessionsCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get()
      if (!railSectionsOn) return {}
      const count = (value: number, urgent = false) => (value ? { text: value > 99 ? '99+' : String(value), urgent } : undefined)
      const needsYou = activeRailSessions.some((session) => sidebarSessionActivity.get(sessionKey(session)) === 'needs-input')
      const teamWaiting = [...teamAttention.values()].reduce((total, team) => total + team.waiting, 0)
      return { open: count(openTabSessions.length), active: count(activeRailSessions.length, needsYou), coordinator: count(teamWaiting, true) }
    },
    [railSectionsOn, openTabSessions, teamAttention],
  )
  // Each project heading's name as its directory spells it, and whether anything in it (folded or not) is busy.
  const explorerFoldersCell = useDerivedCell(
    [sidebarEntriesCell, sidebarFilteredSessionsCell, sidebarSessionActivityCell],
    () => {
      const sidebarFilteredSessions = sidebarFilteredSessionsCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get()
      if (!railExplorer) return undefined
      const folders = new Map<string, { name: string | null; active: boolean }>()
      for (const session of sidebarFilteredSessions) {
        const key = sidebarFolderBySessionRef.current.get(`session:${sessionKey(session)}`)
        if (!key) continue
        const activity = sidebarSessionActivity.get(sessionKey(session))
        const folder = folders.get(key) ?? { name: formatSessionProject(session), active: false }
        if (activity === 'running' || activity === 'needs-input') folder.active = true
        folders.set(key, folder)
      }
      return folders
    },
    [railExplorer],
  )
  // Judged over everything listed (folded rows and open tabs too), so folding never changes how rows read.
  const explorerBadgesCell = useDerivedCell(
    [sidebarFilteredSessionsCell],
    () => railExplorer && hasMixedProviders([...sidebarFilteredSessionsCell.get(), ...openTabSessions]),
    [railExplorer, openTabSessions],
  )
  const explorerOpenCollapsedCell = useWorkspaceCell('explorerOpenSessionsCollapsed', false),
    setExplorerOpenCollapsed = explorerOpenCollapsedCell.set
  const buildSidebarRowCell = useDerivedCell(
    [
      sidebarEntriesCell,
      explorerBadgesCell,
      explorerFoldersCell,
      collapsedSubagentSetCell,
      childrenByParentIdCell,
      firstSidebarEntryKeyCell,
      renameSessionKeyCell,
      renameDraftCell,
      isLiftedFromOtherSpaceCell,
      sidebarSessionActivityCell,
      recentlyWrittenKeysCell,
    ],
    () => (entry: SidebarEntry, selected: boolean) =>
      runBuildSidebarRow(
        {
          neutralSelection: viewSpec.neutralSelection,
          providerIcons: viewSpec.providerIcons,
          activitySidebar: viewSpec.activitySidebar && viewSpec.railSections === 'off' && viewSpec.railStyle !== 'explorer',
          sessionCards: viewSpec.sessionCards,
          cardMetadata: viewSpec.cardMetadata,
          pinnedSessionKeys: sidebarPinnedKeys,
          toggleSessionPin: toggleSidebarPin,
          sessionInsightsOn,
          toggleDateGroup,
          coordinatorRunGoals,
          sidebarEntries: sidebarEntriesCell.get(),
          sidebarInnerWidth,
          firstSidebarEntryKey: firstSidebarEntryKeyCell.get(),
          theme: railTheme,
          iconSet: railIconSet,
          railGlyphs,
          sidebarSessionActivity: sidebarSessionActivityCell.get(),
          explorer: explorerFoldersCell.get(),
          explorerBadges: explorerBadgesCell.get(),
          openSessionMarks,
          showProviderInSessionRows,
          selectSidebarSession: openRailSession,
          setSidebarSubagentCursor,
          isLiftedFromOtherSpace: isLiftedFromOtherSpaceCell.get(),
          setSubagentTranscriptSelection,
          setPluginOverlay,
          recentlyWrittenKeys: recentlyWrittenKeysCell.get(),
          teamAttention,
          beadMarks,
          density,
          renameSessionKey: renameSessionKeyCell.get(),
          childrenByParentId: childrenByParentIdCell.get(),
          splitPaneActions,
          sessionDragHandlers,
          renameDraft: renameDraftCell.get(),
          setRenameDraft,
          commitRename,
          toggleSidebarSubagents,
          collapsedSubagentSet: collapsedSubagentSetCell.get(),
        },
        entry,
        selected,
      ),
    [
      viewSpec.neutralSelection,
      viewSpec.providerIcons,
      viewSpec.activitySidebar,
      viewSpec.railSections,
      viewSpec.railStyle,
      viewSpec.sessionCards,
      viewSpec.cardMetadata,
      openSessionMarks,
      sidebarPinnedKeys,
      toggleSidebarPin,
      sessionInsightsOn,
      coordinatorRunGoals,
      toggleSidebarSubagents,
      railTheme,
      railIconSet,
      railGlyphs,
      density,
      sidebarInnerWidth,
      commitRename,
      openRailSession,
      showProviderInSessionRows,
      teamAttention,
      beadMarks,
      sessionDragHandlers,
      splitPaneActions,
    ],
  )

  const revealSidebarRow = useRef<RevealRow | null>(null)
  const sidebarRowElementsCell = useDerivedCell(
    [sidebarEntriesCell, sidebarSubagentCursorCell, highlightedSessionKeyCell, buildSidebarRowCell],
    () => {
      const sidebarEntries = sidebarEntriesCell.get(),
        sidebarSubagentCursor = sidebarSubagentCursorCell.get(),
        buildSidebarRow = buildSidebarRowCell.get()
      return (
        <VirtualSidebarRows
          historyBottom={viewSpec.historyBottom}
          entries={sidebarEntries}
          selectedKey={sidebarSubagentCursor ?? highlightedSessionKeyCell.get()}
          build={buildSidebarRow}
          density={density}
          explorer={railExplorer}
          scroll={sidebarScrollRef}
          reveal={revealSidebarRow}
        />
      )
    },
    [density, railExplorer, sidebarScrollRef, viewSpec.historyBottom],
  )

  // Stable scrollbar config objects so the two long-lived <scrollbox>
  // renderables don't see a fresh prop reference on every render.
  // The rail's thumb in its frame's border colour (lit when the rail has focus): visible, but quieter than the
  // selected row beside it. Transcript windows do the same with theirs.
  const sidebarFocused = effectiveFocus === 'sessions'
  const sidebarScrollbarOptions = useMemo(
    () => ({ trackOptions: { foregroundColor: sidebarFocused ? theme.border2 : theme.border, backgroundColor: railTheme.surface } }),
    [sidebarFocused, theme.border2, theme.border, railTheme.surface],
  )

  return {
    renameModeRef,
    commitRename,
    pinnedTabs,
    pinnedTabsRowOption,
    tabManagerPluginOn,
    railExplorer,
    railBadgesCell,
    explorerBadgesCell,
    explorerOpenCollapsedCell,
    setExplorerOpenCollapsed,
    revealSidebarRow,
    sidebarRowElementsCell,
    sidebarScrollbarOptions,
  } as const
}

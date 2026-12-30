/** @jsxImportSource @opentui/react */
import { type Cell, useDerivedCell, type ReadableCell } from '../../cell'
import type { TranscriptDiffSource } from '../transcriptDiffState'
import type { SpacesState } from '../../spacesStore'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { RefObject } from 'react'
import React, { useCallback, useMemo } from 'react'
import { type SelectedLineRange } from '@pierre/diffs'
import { TranscriptDetailCache } from '../../transcriptDetailCache'
import { formatProviderLabel, type TuiTranscriptCard } from '../../../format'
import { getProviderAccent, type TuiThemeMode } from '../../../theme'
import { type TuiSessionDetail, type TuiProviderInstanceChoice } from '../../../../lib/tui/service'
import { type ContextUsage, type ProviderSelection, type RunningSessionRef, type Session } from '../../../../lib/types'
import { fitText, joinMeta } from '../../textLayout'
import { coordinatorSidebarHeaderText } from '../../CoordinatorSidebar'
import { type PendingInboxEdit } from '../types'
import { type TranscriptDiffNoteDraft, type TranscriptDiffNote } from '../transcriptDiffSelection'
import { runRefreshSessionMetadata, runRefreshSessions } from '../actions/sessionData'
import { railBadgeArrow, railTitleText } from '../chromeText'

export type UseActiveStripIndexGroupContext = {
  shownPopoverTab: string | null
  visibleTabSessions: Session[]
  popoverTabs: string[]
  activeTabIndex: number
  mainContentHeight: number
  effectiveSurfacePanelRows: number
  composerStatusBlockHeight: number
  composerPopoverHeight: number
  embeddedComposer: boolean
  composerDockHeight: number
  fullscreenMode: boolean
  rightSidePanelVisible: boolean
  composerAreaOffset: number
  composerAccessoryRows: number
  workspacesEnabled: boolean
  spacesState: SpacesState
  sidebarWidth: number
  provider: ProviderSelection
  sessions: Session[]
  normalizedSessionQueryCell: ReadableCell<string>
  scratchFilterCell: ReadableCell<{ sessions: Session[]; hidden: number }>
  settledFilterCell: ReadableCell<{ sessions: Session[]; hidden: number }>
  sidebarFilteredSessionsCell: ReadableCell<Session[]>
  spaceSessionsCell: ReadableCell<Session[]>
  providerInstances: TuiProviderInstanceChoice[]
  providerInstanceId: string | null
  sidebarSortLabel: 'PROJECT' | 'TIME'
  sessionSearchQueryCell: Cell<string>
  coordinatorHeaderCounts: string
  themeMode: TuiThemeMode
  transcriptDiffNotesCell: Cell<Map<string, TranscriptDiffNote>>
  transcriptDiffDraftCell: Cell<TranscriptDiffNoteDraft | null>
  hoveredTranscriptDiffAnchorCell: Cell<string | null>
  activateTranscriptDiffHover: (anchor: string, position?: { namespace: string; scrollTop: number | null }, active?: boolean) => void
  openScopedTranscriptDiffNote: (namespace: string, selection: SelectedLineRange, cardKey?: string) => void
  sendScopedTranscriptDiffNote: (namespace: string, card: TuiTranscriptCard, note: TranscriptDiffNote, label: string, diffText: string | null) => void
  transcriptDiffPlainCardKeysCell: Cell<Set<string>>
  transcriptDiffHiddenLineNumberCardKeysCell: Cell<Set<string>>
  transcriptDiffHiddenHunkHeaderCardKeysCell: Cell<Set<string>>
  transcriptDiffRowCursorByCardKeyCell: Cell<Record<string, number>>
  transcriptDiffSelectionAnchorByCardKeyCell: Cell<Record<string, number>>
  setTranscriptDiffRowCursorForCard: (cardKey: string, rowIndex: number, preserveSelection?: boolean) => void
  setTranscriptDiffSelectionAnchorForCard: (cardKey: string, rowIndex: number) => void
  setAgentToolCursorByGroupKey: React.Dispatch<React.SetStateAction<Record<string, string>>>
  sessionRequestRef: React.RefObject<number>
  setLoadingSessions: React.Dispatch<React.SetStateAction<boolean>>
  providerSwitchRef: React.RefObject<boolean>
  setError: React.Dispatch<React.SetStateAction<string | null>>
  providerInstanceIdRef: React.RefObject<string | null>
  pendingInboxEditsRef: React.RefObject<Map<string, PendingInboxEdit>>
  selectedSessionKeyRef: React.RefObject<string | null>
  sessionsRef: React.RefObject<Session[]>
  setSessions: React.Dispatch<React.SetStateAction<Session[]>>
  setSelectedSessionKey: React.Dispatch<React.SetStateAction<string | null>>
  openTabSessionsRef: React.RefObject<Session[]>
  otherSpaceProvidersRef: React.RefObject<ProviderSelection[]>
  setRunningSessions: React.Dispatch<React.SetStateAction<RunningSessionRef[]>>
  runningSessionsRef: React.RefObject<RunningSessionRef[]>
  tabsEnabledRef: React.RefObject<boolean>
  composerTargetSessionRef: React.RefObject<Session | null>
  sessionContextUsageCacheRef: React.RefObject<Map<string, ContextUsage | null>>
  sessionMetadataFetchedAtRef: React.RefObject<Map<string, number>>
  sessionDetailCacheRef: React.RefObject<TranscriptDetailCache>
  sessionMetadataInFlightRef: React.RefObject<Set<string>>
  setContextUsageStatus: React.Dispatch<React.SetStateAction<'idle' | 'loading' | 'unavailable' | 'ready'>>
  setTuiReportedModelByKey: React.Dispatch<React.SetStateAction<Record<string, string | null>>>
  setContextUsage: React.Dispatch<React.SetStateAction<ContextUsage | null>>
  setSessionDetail: React.Dispatch<React.SetStateAction<TuiSessionDetail | null>>
}

export function useActiveStripIndexGroup(ctx: UseActiveStripIndexGroupContext) {
  const {
    shownPopoverTab,
    visibleTabSessions,
    popoverTabs,
    activeTabIndex,
    mainContentHeight,
    effectiveSurfacePanelRows,
    composerStatusBlockHeight,
    composerPopoverHeight,
    embeddedComposer,
    composerDockHeight,
    fullscreenMode,
    rightSidePanelVisible,
    composerAreaOffset,
    composerAccessoryRows,
    workspacesEnabled,
    spacesState,
    sidebarWidth,
    provider,
    sessions,
    normalizedSessionQueryCell,
    scratchFilterCell,
    settledFilterCell,
    sidebarFilteredSessionsCell,
    spaceSessionsCell,
    providerInstances,
    providerInstanceId,
    sidebarSortLabel,
    sessionSearchQueryCell,
    coordinatorHeaderCounts,
    themeMode,
    transcriptDiffNotesCell,
    transcriptDiffDraftCell,
    hoveredTranscriptDiffAnchorCell,
    activateTranscriptDiffHover,
    openScopedTranscriptDiffNote,
    sendScopedTranscriptDiffNote,
    transcriptDiffPlainCardKeysCell,
    transcriptDiffHiddenLineNumberCardKeysCell,
    transcriptDiffHiddenHunkHeaderCardKeysCell,
    transcriptDiffRowCursorByCardKeyCell,
    transcriptDiffSelectionAnchorByCardKeyCell,
    setTranscriptDiffRowCursorForCard,
    setTranscriptDiffSelectionAnchorForCard,
    setAgentToolCursorByGroupKey,
    sessionRequestRef,
    setLoadingSessions,
    providerSwitchRef,
    setError,
    providerInstanceIdRef,
    pendingInboxEditsRef,
    selectedSessionKeyRef,
    sessionsRef,
    setSessions,
    setSelectedSessionKey,
    openTabSessionsRef,
    otherSpaceProvidersRef,
    setRunningSessions,
    runningSessionsRef,
    tabsEnabledRef,
    composerTargetSessionRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    sessionDetailCacheRef,
    sessionMetadataInFlightRef,
    setContextUsageStatus,
    setTuiReportedModelByKey,
    setContextUsage,
    setSessionDetail,
  } = ctx

  // Index in the strip: session tabs, then popover tabs.
  const activeStripIndex = shownPopoverTab ? visibleTabSessions.length + popoverTabs.indexOf(shownPopoverTab) : activeTabIndex
  const tabStripLength = visibleTabSessions.length + popoverTabs.length

  // The right-hand panels share the full vertical column with the reader and
  // composer. Add back the rows the main content budget reserves for the
  // status block, composer popovers, and dock so the panel stays beside the
  // composer instead of leaving a blank block below itself.
  const surfacePanelHeight = Math.max(
    8,
    mainContentHeight +
      effectiveSurfacePanelRows +
      composerStatusBlockHeight +
      composerPopoverHeight +
      composerAccessoryRows +
      (embeddedComposer ? 0 : composerDockHeight) +
      (fullscreenMode ? 0 : 2),
  )

  // A dock kept to the reader column (a right-hand panel is open, or the view
  // asks for it) leaves the rows beside it to the rail, which runs down them.
  // A panel docked under the reader leaves the rail running down beside it too.
  const sidebarExtraRows = rightSidePanelVisible || composerAreaOffset > 0 ? Math.max(surfacePanelHeight - mainContentHeight, 0) : effectiveSurfacePanelRows
  // Extended, the rail outgrows its row, so nothing clips the list to the
  // frame any more: budget the list to the frame's inside.
  const sidebarRowBudget = Math.max(
    (sidebarExtraRows > 0 ? mainContentHeight + sidebarExtraRows - 2 : mainContentHeight) -
      (workspacesEnabled ? (spacesState.spaces.length === 1 ? 1 : Math.min(4, spacesState.spaces.length) + 2) + 1 : 0),
    4,
  )
  const sidebarInnerWidth = Math.max(sidebarWidth - 5, 17)
  // A provider listed across several instances (ACP agents, accounts) is
  // several stores' sessions, and a row has to say whose it is.
  const showProviderInSessionRows = provider === 'all' || new Set(sessions.map((session) => session.providerInstanceId ?? session.provider)).size > 1
  // The count lives in the rail's bottom border (`58 of 59`); the title only names the list.
  const sidebarCountLabelCell = useDerivedCell(
    [normalizedSessionQueryCell, scratchFilterCell, settledFilterCell, sidebarFilteredSessionsCell, spaceSessionsCell],
    () =>
      normalizedSessionQueryCell.get() ||
      scratchFilterCell.get().hidden > 0 ||
      settledFilterCell.get().hidden > 0 ||
      sidebarFilteredSessionsCell.get().length !== spaceSessionsCell.get().length
        ? `${sidebarFilteredSessionsCell.get().length} of ${spaceSessionsCell.get().length}`
        : `${spaceSessionsCell.get().length}`,
    [],
  )
  const sidebarSessionCountLabel = railTitleText()
  const sidebarProviderLabel =
    provider === 'all'
      ? 'ALL'
      : (providerInstances.find((instance) => instance.providerInstanceId === providerInstanceId)?.label.toUpperCase() ?? formatProviderLabel(provider))
  const sidebarHeaderWidth = Math.max(sidebarInnerWidth, 12)
  const sidebarProviderBadgeText = ` ${fitText(sidebarProviderLabel, Math.max(sidebarHeaderWidth - 13, 3)).trimEnd()} ${railBadgeArrow()} `
  const sidebarHeaderPrefix = `${sidebarSessionCountLabel} · `
  const sidebarHeaderPrefixWidth = Math.min(sidebarHeaderPrefix.length, Math.max(sidebarHeaderWidth - sidebarProviderBadgeText.length - 1, 8))
  const sidebarHeaderBaseTextCell = useDerivedCell(
    [scratchFilterCell, settledFilterCell, normalizedSessionQueryCell, sessionSearchQueryCell],
    () => {
      const scratchFilter = scratchFilterCell.get(),
        settledFilter = settledFilterCell.get(),
        normalizedSessionQuery = normalizedSessionQueryCell.get(),
        sessionSearchQuery = sessionSearchQueryCell.get()
      const sidebarHeaderSuffix = ` · ${joinMeta([
        `sort ${sidebarSortLabel}`,
        scratchFilter.hidden > 0 ? `${scratchFilter.hidden} scratch hidden` : null,
        settledFilter.hidden > 0 ? `${settledFilter.hidden} settled` : null,
        normalizedSessionQuery ? `/${sessionSearchQuery}` : '/ search',
        'a agents',
      ])}`
      const sidebarHeaderSuffixWidth = Math.max(sidebarHeaderWidth - sidebarHeaderPrefixWidth - sidebarProviderBadgeText.length, 0)
      return `${fitText(sidebarHeaderPrefix, sidebarHeaderPrefixWidth)}${sidebarProviderBadgeText}${
        sidebarHeaderSuffixWidth >= sidebarHeaderSuffix.length ? sidebarHeaderSuffix : ''
      }`
    },
    [sidebarSortLabel, sidebarHeaderWidth, sidebarHeaderPrefix, sidebarHeaderPrefixWidth, sidebarProviderBadgeText],
  )
  const sidebarProviderAccent = getProviderAccent(provider)
  const coordinatorSidebarHeader = useMemo(
    () => fitText(coordinatorSidebarHeaderText(Number(coordinatorHeaderCounts) || 0), Math.max(sidebarInnerWidth - 2, 12)).trimEnd(),
    [sidebarInnerWidth, coordinatorHeaderCounts],
  )
  const imessageStyle = themeMode === 'imessage'
  const transcriptDiffControls = useMemo<TranscriptDiffSource>(
    () => ({
      cells: {
        diffNotes: transcriptDiffNotesCell,
        diffDraft: transcriptDiffDraftCell,
        hoveredDiffAnchor: hoveredTranscriptDiffAnchorCell,
        diffPlainCardKeys: transcriptDiffPlainCardKeysCell,
        diffHiddenLineNumberCardKeys: transcriptDiffHiddenLineNumberCardKeysCell,
        diffHiddenHunkHeaderCardKeys: transcriptDiffHiddenHunkHeaderCardKeysCell,
        diffRowCursorByCardKey: transcriptDiffRowCursorByCardKeyCell,
        diffSelectionAnchorByCardKey: transcriptDiffSelectionAnchorByCardKeyCell,
      },
      activateDiffHover: activateTranscriptDiffHover,
      openDiffNote: openScopedTranscriptDiffNote,
      sendDiffNoteToComposer: sendScopedTranscriptDiffNote,
      setDiffRowCursor: setTranscriptDiffRowCursorForCard,
      setDiffSelectionAnchor: setTranscriptDiffSelectionAnchorForCard,
    }),
    [
      transcriptDiffNotesCell,
      transcriptDiffDraftCell,
      hoveredTranscriptDiffAnchorCell,
      transcriptDiffPlainCardKeysCell,
      transcriptDiffHiddenLineNumberCardKeysCell,
      transcriptDiffHiddenHunkHeaderCardKeysCell,
      transcriptDiffRowCursorByCardKeyCell,
      transcriptDiffSelectionAnchorByCardKeyCell,
      activateTranscriptDiffHover,
      openScopedTranscriptDiffNote,
      sendScopedTranscriptDiffNote,
      setTranscriptDiffRowCursorForCard,
      setTranscriptDiffSelectionAnchorForCard,
    ],
  )
  const selectAgentTool = useCallback((groupKey: string, toolKey: string) => {
    setAgentToolCursorByGroupKey((current) => (current[groupKey] === toolKey ? current : { ...current, [groupKey]: toolKey }))
  }, [])
  const refreshSessions = useCallback(
    async (nextProvider: ProviderSelection, preserveSelection = true, foreground = true, poll = false) =>
      runRefreshSessions(
        {
          sessionRequestRef,
          setLoadingSessions,
          providerSwitchRef,
          setError,
          providerInstanceIdRef,
          pendingInboxEditsRef,
          selectedSessionKeyRef,
          sessionsRef,
          setSessions,
          setSelectedSessionKey,
          openTabSessionsRef,
          otherSpaceProvidersRef,
          runningSessionsRef,
        },
        nextProvider,
        preserveSelection,
        foreground,
        poll,
      ),
    [],
  )

  const markSessionRunning = useCallback((ref: RunningSessionRef) => {
    setRunningSessions((prev) => {
      if (prev.some((entry) => entry.sessionId === ref.sessionId && entry.provider === ref.provider)) return prev
      return [...prev, ref]
    })
  }, [])

  const clearSessionRunning = useCallback((ref: RunningSessionRef) => {
    setRunningSessions((prev) => {
      const next = prev.filter((entry) => !(entry.sessionId === ref.sessionId && entry.provider === ref.provider))
      return next.length === prev.length ? prev : next
    })
  }, [])

  const refreshSessionMetadata = useCallback(
    (session: Session, foreground = false, detailSnapshot?: TuiSessionDetail, cachedDetailSnapshot?: TuiSessionDetail | null, includeContextUsage = true) =>
      runRefreshSessionMetadata(
        {
          selectedSessionKeyRef,
          runningSessionsRef,
          tabsEnabledRef,
          openTabSessionsRef,
          composerTargetSessionRef,
          sessionContextUsageCacheRef,
          sessionMetadataFetchedAtRef,
          sessionDetailCacheRef,
          sessionMetadataInFlightRef,
          setContextUsageStatus,
          setTuiReportedModelByKey,
          setContextUsage,
          setSessionDetail,
        },
        session,
        foreground,
        detailSnapshot,
        cachedDetailSnapshot,
        includeContextUsage,
      ),
    [],
  )

  return {
    activeStripIndex,
    tabStripLength,
    surfacePanelHeight,
    sidebarExtraRows,
    sidebarRowBudget,
    sidebarInnerWidth,
    showProviderInSessionRows,
    sidebarProviderBadgeText,
    sidebarHeaderPrefixWidth,
    sidebarHeaderBaseTextCell,
    sidebarProviderAccent,
    sidebarCountLabelCell,
    coordinatorSidebarHeader,
    imessageStyle,
    transcriptDiffControls,
    selectAgentTool,
    refreshSessions,
    markSessionRunning,
    clearSessionRunning,
    refreshSessionMetadata,
  }
}

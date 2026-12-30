/** @jsxImportSource @opentui/react */
import { useCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import { type WorkspaceContextValue, useWorkspaceCell } from '../../workspaceContext'
import { useComposerSessionState } from '../../../../lib/composerSessions'
import { useCallback, useRef } from 'react'
import { useEngineeringWorkspaceState, useEngineeringStateKey } from '../../engineering/state'
import { useStableEvent } from '../../useStableEvent'
import { type Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { useBridgeAttentionState } from '../state/bridgeAttentionState'

export type UseLastBridgeChatIdRefGroupContext = {
  composerPaneTargetKey: string | null
  selectedSessionKey: string | null
  sessions: Session[]
  workspaceContext: WorkspaceContextValue
}

export function useLastBridgeChatIdRefGroup(ctx: UseLastBridgeChatIdRefGroupContext) {
  const { composerPaneTargetKey, selectedSessionKey, sessions, workspaceContext } = ctx

  const {
    lastBridgeChatIdRef,
    bridgeTranscriptEntries,
    setBridgeTranscriptEntries,
    persistedBridgeCountRef,
    attentionOpen,
    setAttentionOpen,
    attentionKeyHandlerRef,
    backgroundPromptsCell,
    setBackgroundPrompts,
    attentionDoneCell,
    setAttentionDone,
    attentionRespondingIdCell,
    setAttentionRespondingId,
    attentionNotifiedRef,
    worktreeModalOpen,
    setWorktreeModalOpen,
    worktreeDraftCell,
    setWorktreeDraft,
    worktreeBusyCell,
    setWorktreeBusy,
    selectedWorktreeTaskCell,
    setSelectedWorktreeTask,
    selectedWorktreeTaskCacheRef,
    worktreeConfirm,
    setWorktreeConfirm,
    worktreeSubmitInFlightRef,
    coordWatchIdsCell,
    setCoordWatchIds,
    coordWatchStateRef,
    coordinationActionBusyCell,
    setCoordinationActionBusy,
    coordBoardRunIdCell,
    setCoordBoardRunId,
    fleetStripEnabled,
    setFleetStripEnabled,
    fleetPageCell,
    setFleetPage,
    checkpointFocusPromptCell,
    setCheckpointFocusPrompt,
    fileHistoryPath,
    setFileHistoryPath,
    fileHistoryKeyHandlerRef,
    taskPanelOpen,
    setTaskPanelOpen,
    taskPanelTabCell,
    setTaskPanelTab,
    composerSessions,
  } = useBridgeAttentionState()
  const composerOwnerKey = composerPaneTargetKey ?? selectedSessionKey ?? (sessions[0] ? sessionKey(sessions[0]) : 'unselected')
  const ownsComposerStream = useCallback(
    (key: string) => Boolean(composerSessions.peekRef<AbortController | null>(key, 'composerAbortRef')?.current),
    [composerSessions],
  )
  const [awaitingPersistedTurn, setAwaitingPersistedTurn] = useComposerSessionState(composerSessions, composerOwnerKey, 'awaitingPersistedTurn', false)
  const [searchMode, setSearchMode] = useDistinctState(false)
  const searchQueryCell = useWorkspaceCell('searchQuery', ''),
    setSearchQuery = searchQueryCell.set
  const searchMatchIndexCell = useWorkspaceCell('searchMatchIndex', 0),
    setSearchMatchIndex = searchMatchIndexCell.set
  const [sessionSearchMode, setSessionSearchMode] = useDistinctState(false)
  const sessionSearchQueryCell = useWorkspaceCell('sessionSearchQuery', ''),
    setSessionSearchQuery = sessionSearchQueryCell.set

  // The selected window's cursor, for the root's key handlers and the saved
  // reader position. It lives in the workspace runtime and the root does not
  // subscribe to it: a window reports every j/k here, and as root state each
  // report re-rendered the whole app with nothing on screen depending on it.
  const cursorRuntime = workspaceContext.runtime
  const cursorStorageKey = useEngineeringStateKey('transcriptCursorKey')
  const readTranscriptCursorKey = () => cursorRuntime.get<string | null>(cursorStorageKey, null, true)
  const setTranscriptCursorKey = useStableEvent((action: string | null | ((previous: string | null) => string | null)) => {
    readTranscriptCursorKey()
    cursorRuntime.set(cursorStorageKey, action)
  })
  const [expandedCardKeys, setExpandedCardKeys] = useEngineeringWorkspaceState<Set<string>>('expandedCardKeys', () => new Set())
  const [collapsedCardKeys, setCollapsedCardKeys] = useEngineeringWorkspaceState<Set<string>>('collapsedCardKeys', () => new Set())
  // Bookmarked message uuids (== card keys) for the active session.
  const bookmarkKeysCell = useCell<Set<string>>(() => new Set()),
    setBookmarkKeys = bookmarkKeysCell.set

  return {
    lastBridgeChatIdRef,
    bridgeTranscriptEntries,
    setBridgeTranscriptEntries,
    persistedBridgeCountRef,
    attentionOpen,
    setAttentionOpen,
    attentionKeyHandlerRef,
    backgroundPromptsCell,
    setBackgroundPrompts,
    attentionDoneCell,
    setAttentionDone,
    attentionRespondingIdCell,
    setAttentionRespondingId,
    attentionNotifiedRef,
    worktreeModalOpen,
    setWorktreeModalOpen,
    worktreeDraftCell,
    setWorktreeDraft,
    worktreeBusyCell,
    setWorktreeBusy,
    selectedWorktreeTaskCell,
    setSelectedWorktreeTask,
    selectedWorktreeTaskCacheRef,
    worktreeConfirm,
    setWorktreeConfirm,
    worktreeSubmitInFlightRef,
    coordWatchIdsCell,
    setCoordWatchIds,
    coordWatchStateRef,
    coordinationActionBusyCell,
    setCoordinationActionBusy,
    coordBoardRunIdCell,
    setCoordBoardRunId,
    fleetStripEnabled,
    setFleetStripEnabled,
    fleetPageCell,
    setFleetPage,
    checkpointFocusPromptCell,
    setCheckpointFocusPrompt,
    fileHistoryPath,
    setFileHistoryPath,
    fileHistoryKeyHandlerRef,
    taskPanelOpen,
    setTaskPanelOpen,
    taskPanelTabCell,
    setTaskPanelTab,
    composerSessions,
    composerOwnerKey,
    ownsComposerStream,
    awaitingPersistedTurn,
    setAwaitingPersistedTurn,
    searchMode,
    setSearchMode,
    searchQueryCell,
    setSearchQuery,
    searchMatchIndexCell,
    setSearchMatchIndex,
    sessionSearchMode,
    setSessionSearchMode,
    sessionSearchQueryCell,
    setSessionSearchQuery,
    cursorRuntime,
    readTranscriptCursorKey,
    setTranscriptCursorKey,
    expandedCardKeys,
    setExpandedCardKeys,
    collapsedCardKeys,
    setCollapsedCardKeys,
    bookmarkKeysCell,
    setBookmarkKeys,
  }
}

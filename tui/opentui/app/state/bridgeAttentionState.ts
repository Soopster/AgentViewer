/** @jsxImportSource @opentui/react */
import { useCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import { useEngineeringLocalState, useEngineeringLocalCell } from '../../engineering/state'
import { createComposerSessions } from '../../../../lib/composerSessions'
import { useRef } from 'react'
import { type TextareaRenderable } from '@opentui/core'
import { type WorktreeTask } from '../../../../lib/tui/service'
import { type PlaybookSummary, type ProtocolAutonomy } from '../../../../lib/agentProtocol'
import { type AgentProvider } from '../../../../lib/types'
import { type PendingPermission } from '../../../../lib/permissions'
import { sessionKey } from '../sessionList'

export function useBridgeAttentionState() {
  const lastBridgeChatIdRef = useRef<string | undefined>(undefined)
  // Track bridge sent/reply entries for inline display in the transcript
  const [bridgeTranscriptEntries, setBridgeTranscriptEntries] = useDistinctState<Array<{ kind: 'sent' | 'reply'; text: string; timestamp: string }>>([])
  // Track which bridge entries we've persisted to disk
  const persistedBridgeCountRef = useRef(0)
  // Attention inbox — cross-session triage of prompts blocked on a human and
  // background turns that finished while the user was elsewhere.
  const [attentionOpen, setAttentionOpen] = useDistinctState(false)
  const attentionKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)
  // Pending Claude prompts from running sessions OTHER than the selected one
  // (the selected session's prompts live in pendingPermissions). Fed by the
  // registry poll.
  const backgroundPromptsCell = useCell<PendingPermission[]>([]),
    setBackgroundPrompts = backgroundPromptsCell.set
  // Turns that finished on sessions the user wasn't viewing; dismissed by
  // opening the session, pressing x in the inbox, or falling off the cap.
  const attentionDoneCell = useCell<
      Array<{
        key: string
        sessionId: string
        provider: AgentProvider
        sessionKey: string
        title: string
        createdAt: number
      }>
    >([]),
    setAttentionDone = attentionDoneCell.set
  const attentionRespondingIdCell = useCell<string | null>(null),
    setAttentionRespondingId = attentionRespondingIdCell.set
  // Prompt ids already announced via desktop notification (notify once each).
  const attentionNotifiedRef = useRef(new Set<string>())
  // Worktree task orchestration: ⇧F names a task, which spawns a session in an
  // isolated git worktree; merge/discard act on the selected session's task.
  const [worktreeModalOpen, setWorktreeModalOpen] = useDistinctState(false)
  const worktreeDraftCell = useCell(''),
    setWorktreeDraft = worktreeDraftCell.set
  const worktreeBusyCell = useCell(false),
    setWorktreeBusy = worktreeBusyCell.set
  // The selected session's worktree task (cwd inside .brumby-worktrees),
  // or null. Drives the composer badge and gates merge/discard.
  const selectedWorktreeTaskCell = useCell<WorktreeTask | null>(null),
    setSelectedWorktreeTask = selectedWorktreeTaskCell.set
  const selectedWorktreeTaskCacheRef = useRef(new Map<string, WorktreeTask | null>())
  const [worktreeConfirm, setWorktreeConfirm] = useDistinctState<'merge' | 'discard' | null>(null)
  const worktreeSubmitInFlightRef = useRef(false)
  // Runs started this session being watched for terminal/blocked transitions.
  const coordWatchIdsCell = useCell<string[]>([]),
    setCoordWatchIds = coordWatchIdsCell.set
  const coordWatchStateRef = useRef(new Map<string, { status: string; blockedAgents: Set<string> }>())
  const coordinationActionBusyCell = useCell(false),
    setCoordinationActionBusy = coordinationActionBusyCell.set
  // Run the board opens on (a just-started run); null = latest.
  const coordBoardRunIdCell = useCell<string | null>(null),
    setCoordBoardRunId = coordBoardRunIdCell.set
  // Fleet strip visibility preference (the strip only renders when it has
  // cells: running sessions or fresh background completions).
  const [fleetStripEnabled, setFleetStripEnabled] = useDistinctState(true)
  const fleetPageCell = useCell(0),
    setFleetPage = fleetPageCell.set
  // The turn the checkpoints plugin overlay (⇧U) opened on, when a turn summary opened it.
  const checkpointFocusPromptCell = useCell<{ sessionId: string; text: string; timestamp?: string } | null>(null),
    setCheckpointFocusPrompt = checkpointFocusPromptCell.set
  // The file-history plugin's overlay. It is a slot of its own rather than the
  // plugin overlay: it sits above whichever surface opened it (the editor, the
  // checkpoints overlay), which stay mounted beneath and get the keys back.
  const [fileHistoryPath, setFileHistoryPath] = useDistinctState<string | null>(null)
  const fileHistoryKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean | void) | null>(null)
  const [taskPanelOpen, setTaskPanelOpen] = useEngineeringLocalState('taskPanelOpen', false)
  const taskPanelTabCell = useEngineeringLocalCell<'tasks' | 'agents'>('taskPanelTab', 'tasks'),
    setTaskPanelTab = taskPanelTabCell.set
  const [composerSessions] = useDistinctState(createComposerSessions)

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
  }
}

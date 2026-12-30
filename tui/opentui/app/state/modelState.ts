/** @jsxImportSource @opentui/react */
import { useDistinctState } from '../../useDistinctState'
import { useCell } from '../../cell'
import { EMPTY_MODEL_PICKER } from '../modelPickerState'
import { useRef } from 'react'
import { useWorkspaceState, useWorkspaceCell } from '../../workspaceContext'
import { readComposerSentHistory } from '../../../../lib/tuiComposerState'
import { type ScrollBoxRenderable } from '@opentui/core'
import { type Session } from '../../../../lib/types'
import { type ComposerDraftSnapshot, type TuiCopilotPermissionMode, type TuiCopilotContextTier } from '../types'

export function useModelState() {
  const tuiCopilotPermissionModeByKeyCell = useCell<Record<string, TuiCopilotPermissionMode>>({}),
    setTuiCopilotPermissionModeByKey = tuiCopilotPermissionModeByKeyCell.set
  // Mirrors web's CONTEXT selector (components/MessageView.tsx) — GitHub
  // Copilot's long-context tier. Toggled with ⌃L while the model picker is
  // open; only reachable when the selected model reports supportsLongContext.
  const tuiCopilotContextTierByKeyCell = useCell<Record<string, TuiCopilotContextTier>>({}),
    setTuiCopilotContextTierByKey = tuiCopilotContextTierByKeyCell.set
  const tuiCopilotModeCell = useCell<'interactive' | 'plan' | 'autopilot' | 'shell'>('interactive'),
    setTuiCopilotMode = tuiCopilotModeCell.set
  const tuiOpenCodeAgentCell = useCell(''),
    setTuiOpenCodeAgent = tuiOpenCodeAgentCell.set
  const tuiModelOverrideCell = useCell<Record<string, string>>({}),
    setTuiModelOverride = tuiModelOverrideCell.set
  // Provider-reported models are separate from explicit overrides: using the
  // latter for discovery would silently force a model on the next send. Keep
  // null as a settled "provider default" result so the footer cannot claim it
  // is loading forever after a completed lookup with no concrete model.
  // Kept by the workspace (not persisted), so a remount does not re-learn each session's model.
  const tuiReportedModelByKeyCell = useWorkspaceCell<Record<string, string | null>>('reportedModelByKey', {}, false),
    setTuiReportedModelByKey = tuiReportedModelByKeyCell.set
  const modelPickerOpenCell = useCell(false),
    setModelPickerOpen = modelPickerOpenCell.set
  const modelPicker = useCell(EMPTY_MODEL_PICKER)
  const sentHistoryCell = useCell<ComposerDraftSnapshot[]>(() =>
      readComposerSentHistory().map(({ text, session }) => ({ text, attachments: [], promptParts: [], sessionKey: session })),
    ),
    setSentHistory = sentHistoryCell.set
  const historyIndexCell = useCell(-1),
    setHistoryIndex = historyIndexCell.set
  const draftBeforeHistoryCell = useCell<ComposerDraftSnapshot>({
      text: '',
      attachments: [],
      promptParts: [],
    }),
    setDraftBeforeHistory = draftBeforeHistoryCell.set
  const thinkingModeCell = useCell(false),
    setThinkingMode = thinkingModeCell.set

  // Store full Session objects so tabs retain provider context across
  // provider switches (looking them up in `sessions` loses other-provider tabs).
  const [openTabSessions, setOpenTabSessions] = useWorkspaceState<Session[]>('openTabSessions', [])

  const sidebarScrollRef = useRef<ScrollBoxRenderable>(null)
  // The window area's real height: the estimate from the content budget runs
  // a couple of rows short of what flex gives it.
  // Kept by the workspace, so a switch back starts from the last measurement instead of
  // laying out once with the estimate and again with the real height.
  const [measuredWindowAreaHeight, setMeasuredWindowAreaHeight] = useWorkspaceState('measuredWindowAreaHeight', 0, false)
  // The cursor key SCROLLBACK last placed by scrolling. The reveal and recenter
  // effects skip a cursor that matches it: scrolling it back into view would
  // undo the scroll that moved it.
  const scrollbackSyncedCursorKeyRef = useRef<string | null>(null)

  return {
    tuiCopilotPermissionModeByKeyCell,
    setTuiCopilotPermissionModeByKey,
    tuiCopilotContextTierByKeyCell,
    setTuiCopilotContextTierByKey,
    tuiCopilotModeCell,
    setTuiCopilotMode,
    tuiOpenCodeAgentCell,
    setTuiOpenCodeAgent,
    tuiModelOverrideCell,
    setTuiModelOverride,
    tuiReportedModelByKeyCell,
    setTuiReportedModelByKey,
    modelPickerOpenCell,
    setModelPickerOpen,
    modelPicker,
    sentHistoryCell,
    setSentHistory,
    historyIndexCell,
    setHistoryIndex,
    draftBeforeHistoryCell,
    setDraftBeforeHistory,
    thinkingModeCell,
    setThinkingMode,
    openTabSessions,
    setOpenTabSessions,
    sidebarScrollRef,
    measuredWindowAreaHeight,
    setMeasuredWindowAreaHeight,
    scrollbackSyncedCursorKeyRef,
  }
}

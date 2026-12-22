/** @jsxImportSource @opentui/react */
import { useDistinctState } from '../../useDistinctState'
import { useRef,  } from 'react'
import { useWorkspaceState } from '../../workspaceContext'
import { readComposerSentHistory } from '../../../../lib/tuiComposerState'
import { type ScrollBoxRenderable, type SelectOption } from '@opentui/core'
import { type Session } from '../../../../lib/types'
import { type ComposerDraftSnapshot, type ModelPickerOption, type TuiCopilotPermissionMode, type TuiCopilotContextTier, type ModelPickerFocus } from '../types'

export function useModelState() {
  const [tuiCopilotPermissionModeByKey, setTuiCopilotPermissionModeByKey] = useDistinctState<Record<string, TuiCopilotPermissionMode>>({})
  // Mirrors web's CONTEXT selector (components/MessageView.tsx) — GitHub
  // Copilot's long-context tier. Toggled with ⌃L while the model picker is
  // open; only reachable when the selected model reports supportsLongContext.
  const [tuiCopilotContextTierByKey, setTuiCopilotContextTierByKey] = useDistinctState<Record<string, TuiCopilotContextTier>>({})
  const [tuiCopilotMode, setTuiCopilotMode] = useDistinctState<'interactive' | 'plan' | 'autopilot' | 'shell'>('interactive')
  const [tuiOpenCodeAgent, setTuiOpenCodeAgent] = useDistinctState('')
  const [tuiModelOverride, setTuiModelOverride] = useDistinctState<Record<string, string>>({})
  // Provider-reported models are separate from explicit overrides: using the
  // latter for discovery would silently force a model on the next send. Keep
  // null as a settled "provider default" result so the footer cannot claim it
  // is loading forever after a completed lookup with no concrete model.
  // Kept by the workspace (not persisted), so a remount does not re-learn each session's model.
  const [tuiReportedModelByKey, setTuiReportedModelByKey] = useWorkspaceState<Record<string, string | null>>('reportedModelByKey', {}, false)
  const [modelPickerOpen, setModelPickerOpen] = useDistinctState(false)
  const [modelPickerTarget, setModelPickerTarget] = useDistinctState<Session | null>(null)
  const [modelPickerFocus, setModelPickerFocus] = useDistinctState<ModelPickerFocus>('model')
  const [modelPickerOptions, setModelPickerOptions] = useDistinctState<ModelPickerOption[]>([])
  const [modelPickerPermissionOptions, setModelPickerPermissionOptions] = useDistinctState<SelectOption[]>([])
  const [modelPickerQuery, setModelPickerQuery] = useDistinctState('')
  const [modelPickerIndex, setModelPickerIndex] = useDistinctState(0)
  const [modelPickerEffortIndex, setModelPickerEffortIndex] = useDistinctState(0)
  const [modelPickerPermissionIndex, setModelPickerPermissionIndex] = useDistinctState(0)
  const [modelPickerLoading, setModelPickerLoading] = useDistinctState(false)
  const [modelPickerError, setModelPickerError] = useDistinctState<string | null>(null)
  const [sentHistory, setSentHistory] = useDistinctState<ComposerDraftSnapshot[]>(() =>
    readComposerSentHistory().map(({ text, session }) => ({ text, attachments: [], promptParts: [], sessionKey: session })),
  )
  const [historyIndex, setHistoryIndex] = useDistinctState(-1)
  const [draftBeforeHistory, setDraftBeforeHistory] = useDistinctState<ComposerDraftSnapshot>({
    text: '',
    attachments: [],
    promptParts: [],
  })
  const [thinkingMode, setThinkingMode] = useDistinctState(false)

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
    tuiCopilotPermissionModeByKey, setTuiCopilotPermissionModeByKey, tuiCopilotContextTierByKey,
    setTuiCopilotContextTierByKey, tuiCopilotMode, setTuiCopilotMode, tuiOpenCodeAgent,
    setTuiOpenCodeAgent, tuiModelOverride, setTuiModelOverride, tuiReportedModelByKey,
    setTuiReportedModelByKey, modelPickerOpen, setModelPickerOpen, modelPickerTarget,
    setModelPickerTarget, modelPickerFocus, setModelPickerFocus, modelPickerOptions,
    setModelPickerOptions, modelPickerPermissionOptions, setModelPickerPermissionOptions,
    modelPickerQuery, setModelPickerQuery, modelPickerIndex, setModelPickerIndex,
    modelPickerEffortIndex, setModelPickerEffortIndex, modelPickerPermissionIndex,
    setModelPickerPermissionIndex, modelPickerLoading, setModelPickerLoading, modelPickerError,
    setModelPickerError, sentHistory, setSentHistory, historyIndex, setHistoryIndex,
    draftBeforeHistory, setDraftBeforeHistory, thinkingMode, setThinkingMode, openTabSessions,
    setOpenTabSessions, sidebarScrollRef, measuredWindowAreaHeight, setMeasuredWindowAreaHeight,
    scrollbackSyncedCursorKeyRef,
  }
}

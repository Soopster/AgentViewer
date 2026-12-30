/** @jsxImportSource @opentui/react */
import { useComposerSessionCell } from '../composerSessionCell'
import { useCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import type { ComposerSessions } from '../../../../lib/composerSessions'
import { useComposerSessionSelect, useComposerSessionState } from '../../../../lib/composerSessions'
import { NO_SUBAGENT_TEXT, speakingSubagents } from '../../liveTurn'
import { turnBurst } from '../../turnBurst'
import React, { useRef } from 'react'
import { type TuiLiveToolActivity, type TuiEffort, type TuiPermissionMode, type TuiCodexApproval } from '../types'
import { type LiveTurnStatus } from '../../../../lib/liveTurnStatus'

export type UseLiveTurnStateContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
}

export function useLiveTurnState(ctx: UseLiveTurnStateContext) {
  const { composerSessions, composerOwnerKey } = ctx

  const livePromptSuggestionCell = useComposerSessionCell<string | null>(composerSessions, composerOwnerKey, 'livePromptSuggestion', null),
    setLivePromptSuggestion = livePromptSuggestionCell.set
  const liveStatusCell = useComposerSessionCell<LiveTurnStatus>(composerSessions, composerOwnerKey, 'liveStatus', null),
    setLiveStatus = liveStatusCell.set
  const [speakingSubagentIds, setLiveSubagentText] = useComposerSessionSelect<Record<string, string>, string>(
    composerSessions,
    composerOwnerKey,
    'liveSubagentText',
    NO_SUBAGENT_TEXT,
    speakingSubagents,
  )
  const liveOutputTokensCell = useComposerSessionCell(composerSessions, composerOwnerKey, 'liveOutputTokens', 0),
    setLiveOutputTokens = liveOutputTokensCell.set
  const liveToolActivitiesCell = useComposerSessionCell<TuiLiveToolActivity[]>(composerSessions, composerOwnerKey, 'liveToolActivities', [], turnBurst),
    setLiveToolActivities = liveToolActivitiesCell.set
  const taskBudgetTokensCell = useCell<number | null>(null),
    setTaskBudgetTokens = taskBudgetTokensCell.set
  // Per session: it is billed, so turning it on in one chat must not turn it on in another.
  const composerFastModeCell = useComposerSessionCell(composerSessions, composerOwnerKey, 'fastMode', false)
  const composerEnableWorkflowCell = useCell(false),
    setComposerEnableWorkflow = composerEnableWorkflowCell.set
  // Provider-agnostic send knobs. Forwarded into the streamTuiSessionTurn
  // body so the TUI composer matches the web composer's send-time controls
  // (model / reasoning effort / provider permission mode). Defaults of `auto`
  // / `default` mean "let the SDK keep whatever the session was using".
  const tuiEffortCell = useCell<TuiEffort>('auto'),
    setTuiEffort = tuiEffortCell.set
  const tuiPermissionModeByKeyCell = useCell<Record<string, TuiPermissionMode>>({}),
    setTuiPermissionModeByKey = tuiPermissionModeByKeyCell.set
  const tuiPermissionModeByKeyRef = useRef<Record<string, TuiPermissionMode>>({})
  const tuiCodexApprovalByKeyCell = useCell<Record<string, TuiCodexApproval>>({}),
    setTuiCodexApprovalByKey = tuiCodexApprovalByKeyCell.set
  // Codex's collaboration mode per session (the CLI's ⇧Tab Plan/Default). Read
  // through the ref at send time, so `/plan <goal>` sends in the mode it just set.
  // /add-dir roots per Claude session; sent with every turn (spawn-time option).
  const tuiAddedDirsByKeyCell = useCell<Record<string, string[]>>({}),
    setTuiAddedDirsByKey = tuiAddedDirsByKeyCell.set

  return {
    livePromptSuggestionCell,
    setLivePromptSuggestion,
    liveStatusCell,
    setLiveStatus,
    speakingSubagentIds,
    setLiveSubagentText,
    liveOutputTokensCell,
    setLiveOutputTokens,
    liveToolActivitiesCell,
    setLiveToolActivities,
    taskBudgetTokensCell,
    composerEnableWorkflowCell,
    setComposerEnableWorkflow,
    composerFastModeCell,
    tuiEffortCell,
    setTuiEffort,
    tuiPermissionModeByKeyCell,
    setTuiPermissionModeByKey,
    tuiPermissionModeByKeyRef,
    tuiCodexApprovalByKeyCell,
    setTuiCodexApprovalByKey,
    tuiAddedDirsByKeyCell,
    setTuiAddedDirsByKey,
  }
}

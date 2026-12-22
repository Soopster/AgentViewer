/** @jsxImportSource @opentui/react */
import { useSteadyState } from '../../../../lib/plugins/steady'
import { useDistinctState } from '../../useDistinctState'
import type { RawDocument } from '../../rawTranscript'
import type { ViewSpec } from '../../../viewSpec'
import { stripWantsStats } from '../../../../lib/composerStrip'
import { computeSessionStripStats, stripPrEntry, stripStatEntries } from '../../../../lib/sessionStripStats'
import { useSessionPr } from '../../sessionPrStore'
import type { RefObject } from 'react'
import type { TuiThemePalette } from '../../../theme'
import type { SessionInfo } from '../../../../lib/types'
import React, { useMemo,  } from 'react'
import { type SelectOption } from '@opentui/core'
import { type ClaudePlanLimits } from '../../../../lib/claudePlanLimits'
import { type ContextUsage, type Session } from '../../../../lib/types'
import { type GitSummary } from '../../../../lib/gitProvider'
import { type TuiEffort, type TuiCodexApproval, type TuiCopilotPermissionMode, type TuiCopilotContextTier } from '../types'
import { sessionKey } from '../sessionList'
import { estimateSessionCostUsd } from '../../../../lib/analytics'
import { runComposerKnobSegments } from '../derived/composerStatus'

export type UseModelPickerFocusedDescriptionGroupContext = {
  modelPickerFocusedOption: SelectOption
  composerTargetSession: Session | null
  selectedSessionKey: string | null
  contextUsage: ContextUsage | null
  sessionContextUsageCacheRef: React.RefObject<Map<string, ContextUsage | null>>
  composerPermissionMode: 'auto' | 'default' | 'plan' | 'acceptEdits' | 'bypassPermissions' | 'dontAsk'
  theme: TuiThemePalette
  composerCurrentModel: string | null
  composerAccentColor: string
  composerModelLookupSettled: boolean
  tuiEffort: TuiEffort
  tuiOpenCodeAgent: string
  composerCodexMode: 'default' | 'plan'
  composerCodexApproval: TuiCodexApproval
  tuiCopilotMode: 'interactive' | 'plan' | 'autopilot' | 'shell'
  composerCopilotPermissionMode: TuiCopilotPermissionMode
  composerCopilotContextTier: TuiCopilotContextTier
  composerEnableWorkflow: boolean
  composerTargetSessionInfo: SessionInfo | null
  /** Messages of the session on screen, for the cost estimate. */
  selectedDocument: RawDocument | null
  viewSpec: ViewSpec
}

export function useModelPickerFocusedDescriptionGroup(ctx: UseModelPickerFocusedDescriptionGroupContext) {
  const {
    modelPickerFocusedOption, composerTargetSession, selectedSessionKey, contextUsage,
    sessionContextUsageCacheRef, composerPermissionMode, theme, composerCurrentModel,
    composerAccentColor, composerModelLookupSettled, tuiEffort, tuiOpenCodeAgent,
    composerCodexMode, composerCodexApproval, tuiCopilotMode, composerCopilotPermissionMode,
    composerCopilotContextTier, composerEnableWorkflow, composerTargetSessionInfo, selectedDocument, viewSpec,
  } = ctx

  const modelPickerFocusedDescription = modelPickerFocusedOption?.description
    || String(modelPickerFocusedOption?.value ?? '')
  const composerContextUsage = useMemo(() => {
    if (!composerTargetSession) return null
    const targetKey = sessionKey(composerTargetSession)
    const usage = selectedSessionKey === targetKey
      ? contextUsage
      : sessionContextUsageCacheRef.current.get(targetKey) ?? null
    return usage ?? null
  }, [composerTargetSession, contextUsage, selectedSessionKey])
  // Re-priced only when the transcript's length or last message changes, not on every render.
  const costTail = selectedDocument?.at(selectedDocument.length - 1)?.uuid
  const sessionCostUsd = useMemo(
    () => composerTargetSession && selectedSessionKey === sessionKey(composerTargetSession) && selectedDocument
      ? estimateSessionCostUsd(selectedDocument.pricingRows(), composerCurrentModel) : null,
    [composerTargetSession, selectedSessionKey, selectedDocument?.length, costTail, composerCurrentModel])
  const [composerPlanLimits, setComposerPlanLimits] = useDistinctState<ClaudePlanLimits | null>(null)
  const wantsStats = stripWantsStats(viewSpec)
  const sessionStats = useMemo(
    () => wantsStats && composerTargetSession && selectedSessionKey === sessionKey(composerTargetSession) && selectedDocument
      ? computeSessionStripStats(selectedDocument.array()) : null,
    [wantsStats, composerTargetSession, selectedSessionKey, selectedDocument?.length, costTail])
  // The pull request's feed runs `gh`, so only a view that shows it subscribes.
  const linkedPr = viewSpec.stripPr ? composerTargetSession?.inbox?.linkedPr : undefined
  const prDetail = useSessionPr(linkedPr?.cwd ?? composerTargetSession?.cwd ?? '', linkedPr).detail
  const stripStats = useMemo(
    () => [...(linkedPr && prDetail ? [stripPrEntry(prDetail)] : []), ...stripStatEntries(sessionStats)],
    [linkedPr?.url, prDetail, sessionStats])
  // One-line chip summarising the active model, explicit effort, and any
  // provider-specific send knobs.
  const composerKnobSegments = useMemo(() => runComposerKnobSegments({
    composerTargetSession, composerPermissionMode, theme, composerCurrentModel,
    composerAccentColor, composerModelLookupSettled, composerContextUsage, composerPlanLimits, sessionCostUsd, stripStats,
    tuiEffort, tuiOpenCodeAgent, composerCodexMode, composerCodexApproval, tuiCopilotMode,
    composerCopilotPermissionMode, composerCopilotContextTier, composerEnableWorkflow,
    permissionGlyphs: viewSpec.permissionGlyphs, iconSet: viewSpec.composerIconSet ?? viewSpec.iconSet,
  }), [viewSpec.permissionGlyphs, viewSpec.composerIconSet, viewSpec.iconSet, composerAccentColor, composerCodexApproval, composerCodexMode, composerContextUsage, composerPlanLimits, sessionCostUsd, stripStats, theme, composerCopilotContextTier, composerCopilotPermissionMode, composerCurrentModel, composerEnableWorkflow, composerModelLookupSettled, composerPermissionMode, composerTargetSession?.provider, theme.amber, theme.cyan, theme.dim, theme.green, theme.red, theme.violet, tuiCopilotMode, tuiEffort, tuiOpenCodeAgent])
  const composerWorkingDirectory = composerTargetSessionInfo?.cwd ?? composerTargetSession?.cwd ?? null
  const composerGitBranch = composerTargetSessionInfo?.gitBranch ?? null
  const [composerGitSummary, setComposerGitSummary] = useSteadyState<GitSummary | null>(null)

  return {
    modelPickerFocusedDescription, setComposerPlanLimits, composerKnobSegments,
    composerContextUsage, composerPlanLimits, sessionCostUsd,
    composerWorkingDirectory, composerGitBranch, composerGitSummary, setComposerGitSummary,
  }
}

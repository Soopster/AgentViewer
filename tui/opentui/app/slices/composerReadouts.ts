/** @jsxImportSource @opentui/react */
import { useCell, useDerivedCell, useSteadyCell, createStoredCell, type Cell, type ReadableCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import type { RawDocument } from '../../rawTranscript'
import type { ViewSpec } from '../../../viewSpec'
import { stripWantsStats } from '../../../../lib/composerStrip'
import { computeSessionStripStats, stripPrEntry, stripStatEntries } from '../../../../lib/sessionStripStats'
import { peekSessionPr, subscribeSessionPr } from '../../sessionPrStore'
import type { RefObject } from 'react'
import type { TuiThemePalette } from '../../../theme'
import type { SessionInfo } from '../../../../lib/types'
import React, { useMemo } from 'react'
import { type SelectOption } from '@opentui/core'
import { type ClaudePlanLimits } from '../../../../lib/claudePlanLimits'
import { type ContextUsage, type Session } from '../../../../lib/types'
import { type GitSummary } from '../../../../lib/gitProvider'
import { type TuiEffort, type TuiCodexApproval, type TuiCopilotPermissionMode, type TuiCopilotContextTier } from '../types'
import { sessionKey } from '../sessionList'
import { estimateSessionCostUsd } from '../../../../lib/analytics'
import { runComposerKnobSegments } from '../derived/composerStatus'

export type ComposerReadoutsContext = {
  composerTargetSession: Session | null
  selectedSessionKey: string | null
  contextUsageCell: Cell<ContextUsage | null>
  sessionContextUsageCacheRef: React.RefObject<Map<string, ContextUsage | null>>
  composerPermissionModeCell: ReadableCell<'auto' | 'default' | 'plan' | 'acceptEdits' | 'bypassPermissions' | 'dontAsk'>
  theme: TuiThemePalette
  composerCurrentModelCell: ReadableCell<string | null>
  composerAccentColor: string
  composerModelLookupSettledCell: ReadableCell<boolean>
  tuiEffortCell: Cell<TuiEffort>
  tuiOpenCodeAgentCell: Cell<string>
  composerCodexModeCell: ReadableCell<'default' | 'plan'>
  composerCodexApprovalCell: ReadableCell<TuiCodexApproval>
  tuiCopilotModeCell: Cell<'interactive' | 'plan' | 'autopilot' | 'shell'>
  composerCopilotPermissionModeCell: ReadableCell<TuiCopilotPermissionMode>
  composerCopilotContextTierCell: ReadableCell<TuiCopilotContextTier>
  composerEnableWorkflowCell: Cell<boolean>
  composerFastModeCell: Cell<boolean>
  composerTargetSessionInfo: SessionInfo | null
  /** Messages of the session on screen, for the cost estimate. */
  selectedDocument: RawDocument | null
  viewSpec: ViewSpec
}

export function useComposerReadouts(ctx: ComposerReadoutsContext) {
  const {
    composerTargetSession,
    selectedSessionKey,
    contextUsageCell,
    sessionContextUsageCacheRef,
    composerPermissionModeCell,
    theme,
    composerCurrentModelCell,
    composerAccentColor,
    composerModelLookupSettledCell,
    tuiEffortCell,
    tuiOpenCodeAgentCell,
    composerCodexModeCell,
    composerCodexApprovalCell,
    tuiCopilotModeCell,
    composerCopilotPermissionModeCell,
    composerCopilotContextTierCell,
    composerEnableWorkflowCell,
    composerFastModeCell,
    composerTargetSessionInfo,
    selectedDocument,
    viewSpec,
  } = ctx

  const composerContextUsageCell = useDerivedCell(
    [contextUsageCell],
    () => {
      const contextUsage = contextUsageCell.get()
      if (!composerTargetSession) return null
      const targetKey = sessionKey(composerTargetSession)
      const usage = selectedSessionKey === targetKey ? contextUsage : (sessionContextUsageCacheRef.current.get(targetKey) ?? null)
      return usage ?? null
    },
    [composerTargetSession, selectedSessionKey],
  )
  // Re-priced only when the transcript's length or last message changes, not on every render.
  const costTail = selectedDocument?.at(selectedDocument.length - 1)?.uuid
  const sessionCostUsdCell = useDerivedCell(
    [composerCurrentModelCell],
    () =>
      composerTargetSession && selectedSessionKey === sessionKey(composerTargetSession) && selectedDocument
        ? estimateSessionCostUsd(selectedDocument.pricingRows(), composerCurrentModelCell.get())
        : null,
    [composerTargetSession, selectedSessionKey, selectedDocument?.length, costTail],
  )
  const composerPlanLimitsCell = useCell<ClaudePlanLimits | null>(null),
    setComposerPlanLimits = composerPlanLimitsCell.set
  const wantsStats = stripWantsStats(viewSpec)
  const sessionStats = useMemo(
    () =>
      wantsStats && composerTargetSession && selectedSessionKey === sessionKey(composerTargetSession) && selectedDocument
        ? computeSessionStripStats(selectedDocument.array())
        : null,
    [wantsStats, composerTargetSession, selectedSessionKey, selectedDocument?.length, costTail],
  )
  // The pull request's feed runs `gh`, so only a view that shows it subscribes.
  const linkedPr = viewSpec.stripPr ? composerTargetSession?.inbox?.linkedPr : undefined
  const prCwd = linkedPr?.cwd ?? composerTargetSession?.cwd ?? ''
  const prDetailCell = useMemo(
    () =>
      createStoredCell(
        () => (linkedPr ? peekSessionPr(prCwd, linkedPr).detail : null),
        () => {},
        (listener) => (linkedPr ? subscribeSessionPr(prCwd, linkedPr, listener) : () => {}),
      ),
    [prCwd, linkedPr?.url, linkedPr?.number],
  )
  const stripStatsCell = useDerivedCell(
    [prDetailCell],
    () => {
      const prDetail = prDetailCell.get()
      return [...(linkedPr && prDetail ? [stripPrEntry(prDetail)] : []), ...stripStatEntries(sessionStats)]
    },
    [linkedPr?.url, sessionStats],
  )
  // One-line chip summarising the active model, explicit effort, and any
  // provider-specific send knobs.
  const baseComposerKnobSegmentsCell = useDerivedCell(
    [
      composerPlanLimitsCell,
      composerModelLookupSettledCell,
      stripStatsCell,
      composerPermissionModeCell,
      composerCurrentModelCell,
      composerContextUsageCell,
      sessionCostUsdCell,
      tuiEffortCell,
      tuiOpenCodeAgentCell,
      composerCodexModeCell,
      composerCodexApprovalCell,
      tuiCopilotModeCell,
      composerCopilotPermissionModeCell,
      composerCopilotContextTierCell,
      composerEnableWorkflowCell,
      composerFastModeCell,
    ],
    () =>
      runComposerKnobSegments({
        composerTargetSession,
        composerPermissionMode: composerPermissionModeCell.get(),
        theme,
        composerCurrentModel: composerCurrentModelCell.get(),
        composerAccentColor,
        composerModelLookupSettled: composerModelLookupSettledCell.get(),
        composerContextUsage: composerContextUsageCell.get(),
        composerPlanLimits: composerPlanLimitsCell.get(),
        sessionCostUsd: sessionCostUsdCell.get(),
        stripStats: stripStatsCell.get(),
        tuiEffort: tuiEffortCell.get(),
        tuiOpenCodeAgent: tuiOpenCodeAgentCell.get(),
        composerCodexMode: composerCodexModeCell.get(),
        composerCodexApproval: composerCodexApprovalCell.get(),
        tuiCopilotMode: tuiCopilotModeCell.get(),
        composerCopilotPermissionMode: composerCopilotPermissionModeCell.get(),
        composerCopilotContextTier: composerCopilotContextTierCell.get(),
        composerEnableWorkflow: composerEnableWorkflowCell.get(),
        composerFastMode: composerFastModeCell.get(),
        permissionGlyphs: viewSpec.permissionGlyphs,
        iconSet: viewSpec.composerIconSet ?? viewSpec.iconSet,
      }),
    [
      viewSpec.permissionGlyphs,
      viewSpec.composerIconSet,
      viewSpec.iconSet,
      composerAccentColor,
      theme,
      composerTargetSession?.provider,
      theme.amber,
      theme.cyan,
      theme.dim,
      theme.green,
      theme.red,
      theme.violet,
    ],
  )
  const composerWorkingDirectory = composerTargetSessionInfo?.cwd ?? composerTargetSession?.cwd ?? null
  const composerGitBranch = composerTargetSessionInfo?.gitBranch ?? null
  const composerGitSummaryCell = useSteadyCell<GitSummary | null>(null),
    setComposerGitSummary = composerGitSummaryCell.set

  return {
    setComposerPlanLimits,
    baseComposerKnobSegmentsCell,
    composerContextUsageCell,
    composerPlanLimitsCell,
    sessionCostUsdCell,
    composerWorkingDirectory,
    composerGitBranch,
    composerGitSummaryCell,
    setComposerGitSummary,
  }
}

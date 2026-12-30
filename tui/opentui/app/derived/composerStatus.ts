/** @jsxImportSource @opentui/react */
import type { ThreadedMessage } from '../../../../lib/threading'
import { liveMessageSessionKey } from '../../liveTranscriptState'
import type { TuiThemePalette } from '../../../theme'
import { type ClaudePlanLimits } from '../../../../lib/claudePlanLimits'
import { type ContextUsage, type Session } from '../../../../lib/types'
import { type TuiEffort, type TuiCodexApproval, type TuiCopilotPermissionMode, type TuiCopilotContextTier } from '../types'
import { type InlineTextSegment } from '../inlineText'
import { fmtCost } from '../../../../lib/analytics'
import { contextBarColor, formatContextUsageChip, planLimitSegments, stripEntrySegment } from '../contextMeter'
import type { StripStatEntry } from '../../../../lib/sessionStripStats'
import { PERMISSION_MODE_GLYPH, PERMISSION_MODE_LABEL } from '../pickers'
import { type PendingPermission } from '../../../../lib/permissions'
import { tuiGlyph } from '../../icons'
import type { ViewIconSet } from '../../../viewSpec'
import { type TuiSessionDetail } from '../../../../lib/tui/service'
import { type SendState } from '../../../../lib/types'
import { type TuiLiveToolActivity } from '../types'
import { LIVE_PREVIEW_HEIGHT } from '../inlineText'
import { liveTurnStatusText, type LiveTurnStatus } from '../../../../lib/liveTurnStatus'
import { providerHasFastMode } from '../../../../lib/fastMode'

export function liveHookStatus(messages: readonly ThreadedMessage[], targetKey: string | null): string | null {
  if (!targetKey) return null
  const seen = new Set<string>()
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (liveMessageSessionKey(message) !== targetKey) continue
    if (message.role === 'user' && message.blocks.some((block) => block.type === 'text')) break
    for (const block of message.blocks) {
      if (block.type !== 'claude_system' || !['hook_started', 'hook_progress', 'hook_response'].includes(block.subtype)) continue
      const { hook_id, hook_name, hook_event } = block.payload
      if (hook_event === 'SessionStart') continue
      const id = typeof hook_id === 'string' ? hook_id : String(hook_name ?? hook_event ?? 'hook')
      if (seen.has(id)) continue
      seen.add(id)
      if (block.subtype === 'hook_response') continue
      const rawLabel = typeof hook_event === 'string' ? hook_event : typeof hook_name === 'string' ? hook_name : ''
      const label = rawLabel
        .replace(/[^\p{L}\p{N}_ .-]/gu, '')
        .trim()
        .slice(0, 60)
      return label ? `Running ${label} hook` : 'Running hook'
    }
  }
  return null
}

export type ComposerKnobSegmentsContext = {
  composerTargetSession: Session | null
  composerPermissionMode: 'default' | 'acceptEdits' | 'auto' | 'plan' | 'bypassPermissions' | 'dontAsk'
  theme: TuiThemePalette
  composerCurrentModel: string | null
  composerAccentColor: string
  composerModelLookupSettled: boolean
  composerContextUsage: ContextUsage | null
  composerPlanLimits: ClaudePlanLimits | null
  /** List-price estimate for the session on screen; null when its provider reports no usage. */
  sessionCostUsd: number | null
  /** The pull request and transcript readings the view asked for. */
  stripStats: StripStatEntry[]
  tuiEffort: TuiEffort
  tuiOpenCodeAgent: string
  composerCodexMode: 'default' | 'plan'
  composerCodexApproval: TuiCodexApproval
  tuiCopilotMode: 'plan' | 'interactive' | 'autopilot' | 'shell'
  composerCopilotPermissionMode: TuiCopilotPermissionMode
  composerCopilotContextTier: TuiCopilotContextTier
  composerEnableWorkflow: boolean
  composerFastMode: boolean
  permissionGlyphs?: 'default' | 'arrows' | 'none'
  iconSet?: ViewIconSet
}

export function runComposerKnobSegments(ctx: ComposerKnobSegmentsContext) {
  const {
    composerTargetSession,
    composerPermissionMode,
    theme,
    composerCurrentModel,
    composerAccentColor,
    composerModelLookupSettled,
    composerContextUsage,
    composerPlanLimits,
    sessionCostUsd,
    stripStats,
    tuiEffort,
    tuiOpenCodeAgent,
    composerCodexMode,
    composerCodexApproval,
    tuiCopilotMode,
    composerCopilotPermissionMode,
    composerCopilotContextTier,
    composerEnableWorkflow,
    composerFastMode,
    permissionGlyphs = 'default',
    iconSet,
  } = ctx
  const parts: InlineTextSegment[] = []
  // The mode lives here rather than on a row of its own above the dock, and
  // first: the border fits one or two settings at common widths, and a
  // hidden bypass is the one that matters. Its colour still warns.
  if (composerTargetSession?.provider === 'claude' && composerPermissionMode !== 'default') {
    parts.push({
      text: `${permissionGlyphs === 'none' ? '' : permissionGlyphs === 'arrows' && composerPermissionMode !== 'plan' ? tuiGlyph(iconSet, '»') : (PERMISSION_MODE_GLYPH[composerPermissionMode] ?? '')} ${PERMISSION_MODE_LABEL[composerPermissionMode] ?? composerPermissionMode}`.trim(),
      fg: composerPermissionMode === 'bypassPermissions' ? theme.red : composerPermissionMode === 'plan' ? theme.dim : theme.amber,
    })
  }
  // Billed, so it goes where a narrow border does not cut it off.
  if (providerHasFastMode(composerTargetSession?.provider) && composerFastMode) {
    parts.push({ text: 'fast:on', fg: theme.amber })
  }
  const afterMode = parts.length
  if (composerCurrentModel) {
    parts.push({ text: `model:${composerCurrentModel}`, fg: composerAccentColor, action: 'model', part: 'model' })
  } else if (
    composerTargetSession?.provider &&
    composerTargetSession.provider !== 'claude-acp' &&
    composerTargetSession.provider !== 'codex-acp' &&
    composerTargetSession.provider !== 'acp'
  ) {
    // Custom-model providers (LM Studio, opencode/copilot custom endpoints,
    // Claude on a non-default deployment) can take a moment to report their
    // current model on a cold session. Show the in-flight state, then settle
    // on "auto" when the provider intentionally reports no concrete model.
    parts.push({ text: composerModelLookupSettled ? 'model:auto' : 'model:loading…', fg: theme.dim, action: 'model', part: 'model' })
  }
  // Context and plan limit are meters: quiet while there is room, and moved
  // ahead of the model once either needs attention, since the border cuts
  // off whatever does not fit.
  const meters: InlineTextSegment[] = []
  let metersUrgent = false
  if (composerContextUsage) {
    const pct = Number.isFinite(composerContextUsage.percentage) ? composerContextUsage.percentage : 0
    metersUrgent ||= pct >= 60
    meters.push({
      text: `ctx:${formatContextUsageChip(composerContextUsage)}`,
      fg: contextBarColor(pct, theme),
      action: 'analytics',
      part: 'context',
      urgent: pct >= 60,
      percent: pct,
    })
  }
  // Spend is an estimate at list price, so it is marked `~` and stays quiet (dim).
  if (sessionCostUsd != null && sessionCostUsd >= 0.005)
    meters.push({ text: `cost:~${fmtCost(sessionCostUsd)}`, fg: theme.dim, action: 'analytics', part: 'cost' })
  for (const limit of planLimitSegments(composerPlanLimits, theme)) {
    metersUrgent ||= limit.urgent === true
    meters.push({ ...limit, action: 'analytics' })
  }
  if (metersUrgent) parts.splice(afterMode, 0, ...meters)
  else parts.push(...meters)
  parts.push({ text: `effort:${tuiEffort}`, fg: theme.dim, action: 'model', part: 'effort' })
  if (composerTargetSession?.provider === 'opencode' && tuiOpenCodeAgent) {
    parts.push({ text: `agent:${tuiOpenCodeAgent}`, fg: theme.cyan })
  }
  if (composerTargetSession?.provider === 'codex' && composerCodexMode === 'plan') {
    parts.push({ text: 'mode:plan', fg: theme.cyan })
  }
  if (composerTargetSession?.provider === 'codex' && composerCodexApproval !== 'auto') {
    parts.push({ text: `approvals:${composerCodexApproval}`, fg: theme.violet })
  }
  if (composerTargetSession?.provider === 'copilot' && tuiCopilotMode !== 'interactive') {
    parts.push({ text: `mode:${tuiCopilotMode}`, fg: theme.cyan })
  }
  if (composerTargetSession?.provider === 'copilot' && composerCopilotPermissionMode !== 'off') {
    parts.push({ text: `permissions:${composerCopilotPermissionMode}`, fg: composerCopilotPermissionMode === 'on' ? theme.red : theme.amber })
  }
  if (composerTargetSession?.provider === 'copilot' && composerCopilotContextTier === 'long_context') {
    parts.push({ text: 'context:long', fg: theme.cyan })
  }
  if (composerTargetSession?.provider === 'claude' && composerEnableWorkflow) {
    parts.push({ text: 'workflow:on', fg: theme.cyan })
  }
  parts.push(...stripStats.map((entry) => stripEntrySegment(entry, theme)))
  return parts
}

export type ComposerStatusBlockHeightContext = {
  presentationHidesComposer: boolean
  visibleComposerSending: boolean
  embeddedComposer: boolean
  composerTurnStatusInBorder: boolean
  composerActivityVisible: boolean
  hasSubagentTail: boolean
  visibleLiveToolActivities: TuiLiveToolActivity[]
  visibleRunningToolCount: number
  livePromptSuggestion: string | null
  composerSendState: SendState
  hasComposerStatusMessage: boolean
  visibleLiveText: boolean
  visibleComposerError: string | null
  hideLiveText: boolean
  liveAssistantTextCardVisible: boolean
  visibleAwaitingPersistedTurn: boolean
  liveStatus: LiveTurnStatus
  hasLiveReasoning: boolean
  hideLiveReasoning: boolean
  reattachedRunning: boolean
  composerTargetSession: Session | null
  sessionDetail: TuiSessionDetail | null
  pendingPermissions: PendingPermission[]
  questionPickerRows: number
  width: number
}

export function runComposerStatusBlockHeight(ctx: ComposerStatusBlockHeightContext) {
  const {
    presentationHidesComposer,
    visibleComposerSending,
    embeddedComposer,
    composerTurnStatusInBorder,
    composerActivityVisible,
    hasSubagentTail,
    visibleLiveToolActivities,
    visibleRunningToolCount,
    livePromptSuggestion,
    composerSendState,
    hasComposerStatusMessage,
    visibleLiveText,
    visibleComposerError,
    hideLiveText,
    liveAssistantTextCardVisible,
    visibleAwaitingPersistedTurn,
    liveStatus,
    hasLiveReasoning,
    hideLiveReasoning,
    reattachedRunning,
    composerTargetSession,
    sessionDetail,
    pendingPermissions,
    questionPickerRows,
    width,
  } = ctx
  return (() => {
    if (presentationHidesComposer) return 0
    let rows = 0
    // Keep in sync with the pinned turn-status row below (rendered for the
    // entire turn, not just the pre-output window).
    // Embedded composers own a compact status row in the reader, so it comes
    // out of transcriptViewportRows rather than this sibling-status budget.
    if (visibleComposerSending && !embeddedComposer && !composerTurnStatusInBorder) rows += 1
    if (composerActivityVisible && hasSubagentTail) rows += 2
    if (visibleLiveToolActivities.length > 0 && visibleRunningToolCount > 0) rows += 2
    if (livePromptSuggestion && composerSendState !== 'sending') rows += 2
    if (hasComposerStatusMessage) {
      const streamingResponse = visibleComposerSending && visibleLiveText && !visibleComposerError
      rows += streamingResponse ? (hideLiveText || liveAssistantTextCardVisible ? 0 : LIVE_PREVIEW_HEIGHT) : 2
    }
    if (visibleAwaitingPersistedTurn && !embeddedComposer) rows += 2
    if (liveTurnStatusText(liveStatus) !== null && visibleComposerSending) rows += 2
    if (visibleComposerSending && hasLiveReasoning && !hideLiveReasoning) rows += composerTargetSession?.provider === 'codex' ? 3 : LIVE_PREVIEW_HEIGHT
    // Reattached-turn banner (rendered when a turn runs without an owned stream).
    if (!visibleComposerSending && reattachedRunning && !visibleAwaitingPersistedTurn && !embeddedComposer) rows += 2
    // Codex external-writer banner — another Codex client owns the rollout,
    // so this transcript is a stale cached snapshot until it finishes.
    if (composerTargetSession?.provider === 'codex' && sessionDetail?.externalWriter) rows += 2
    if (pendingPermissions.length > 0) {
      const permission = pendingPermissions[0]!
      const questions = permission.questions ?? []
      if (questions.length > 0) {
        // Measured by questionPickerPlan (its rows), which the render reads too — a flat
        // budget leaves the card too few rows and the option lines composite
        // on top of the question line.
        rows += questionPickerRows
      } else {
        const permInnerWidth = Math.max(width - 8, 20)
        // border(2) + outer padding(1) + title(1) + options marginTop(1)
        // + options(1) + hint(1)
        let permRows = 7
        if (permission.toolName === 'ExitPlanMode') {
          const planLines = permission.plan ? permission.plan.split('\n') : []
          permRows += Math.min(planLines.length, 16)
          if (planLines.length > 16) permRows += 1
          if (permission.allowedPrompts && permission.allowedPrompts.length > 0) permRows += 1
        } else {
          // The reason renders with word wrap, so it can take several rows.
          if (permission.mcpServer) permRows += 1
          if (permission.reason) permRows += Math.max(Math.ceil(permission.reason.length / permInnerWidth), 1)
          if (permission.command) permRows += Math.min(permission.command.split('\n').length, 12)
          if (permission.url) permRows += 1
          if (permission.paths && permission.paths.length > 0) permRows += 1
          if (permission.diff) permRows += Math.min(permission.diff.split('\n').length, 12)
        }
        rows += permRows
      }
    }
    return rows
  })()
}

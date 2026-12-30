import { useComposerTurnContext } from '../../lib/plugins/useComposerTurnContext'
import type { SessionStripStats } from '@/lib/sessionStripStats'
import { stripSeparatorText } from '@/lib/composerStrip'
import { SubagentRoster } from './SubagentRoster'
import { ComposerStrip, useComposerStripSpec } from './ComposerStrip'
import { mergeComposerRewrite } from '../../lib/plugins/composer'
import type { AgentProvider } from '../../lib/types'
import { Fragment, useMemo } from 'react'
import type { QuestionResponseOptions } from '../../lib/claudeQuestionOutcomes'
import { useState, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { DragEvent } from 'react'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { Session } from '../../lib/types'
import type { MutableRefObject } from 'react'
import type { SessionComposerAgentOption } from '../../lib/types'
import type { SessionComposerModeOption } from '../../lib/types'
import type { SessionCapabilities } from '../../lib/types'
import type { ProviderComposerConfig } from '../../lib/providerComposer'
import type { RefObject } from 'react'
import type { KeyboardEvent } from 'react'
import type { ClipboardEvent } from 'react'
import type { ChannelBridge } from '../useChannelBridge'
import type { IdeBridge } from '../useIdeBridge'
import { useWebViewStyle } from './webViewStyle'
import { webSchedules } from '../shell/schedulesService'
import { UsageLimitBanner } from './UsageLimitBanner'
import type { LiveTurnStatus } from '@/lib/liveTurnStatus'
import type { ComposerRuntimeState } from '../../lib/composerRuntimeState'
import { VoiceInput } from '../VoiceInput'
import ContextComposer, { type ContextComposerHandle } from '../ContextComposer'
import { contextReferences } from '@/lib/composerContext'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { type SendState, type ContextUsage, type SessionModelInfo, type SendAttachment, type ReasoningEffortLevel } from '@/lib/types'
import { type SlashCommandSuggestion } from '@/lib/slashCommands'
import { permissionMcpServerLabel, type PendingPermission, type PendingQuestionAnswers } from '@/lib/permissions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import {
  ArrowUp,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Clock3,
  GitBranch,
  LoaderCircle,
  Minimize2,
  MonitorUp,
  Paperclip,
  Plug,
  Radio,
  RotateCcw,
  Square,
  TriangleAlert,
} from 'lucide-react'
import { type WebViewMode } from '../MessageItem'
import ProviderIcon from '../ProviderIcon'
import BranchSwitcher from '../BranchSwitcher'
import { type WebComposerQueueDurability } from '@/lib/webComposerQueue'
import { type GitSummary } from '@/lib/gitProvider'
import { mergeComposerAttachments } from '@/lib/composerAttachments'
import { type ColorTreatment } from '@/lib/colorTreatment'
import { type QueuedWebSend, type CopilotContextTier, type FailedSend, type RewindPreview, type RollbackPreview, type MentionResult } from './types'
import { PlanApprovalCard } from './PlanApprovalCard'
import { AskUserQuestionPicker } from './AskUserQuestionPicker'
import { ComposerStatusBanner, effortLabel, composerPopoverStyle, composerPopoverHintStyle, composerPopoverItemStyle } from './composerUi'
import { attachmentImagePreviewSrc, attachmentDisplayName } from './composerStorage'
import type { SessionMessage } from '@/lib/types'
import { ComposerRewindPreview, ComposerRollbackPreview } from './ComposerHistoryPreview'
import { ComposerContextButton } from './ComposerContextButton'
import { ComposerAddMenu } from './ComposerAddMenu'
import { ComposerMoreOptions } from './ComposerMoreOptions'
import { compactNativeSelectClassName, PierrePatchDiffView, PluginSurfaceHost, WEB_COMPOSER_PLUGIN_COMMANDS } from './lazyPanels'
import { dispatchPluginCommand } from '@/lib/plugins/commandBus'
import { useDisabledPlugins } from '@/lib/plugins/useDisabledPlugins'
import type { WebPluginServices } from '../shell/pluginTypes'
import { canOfferWebPluginCommand } from '../shell/commandAvailability'
import { setComposerStatusSlot, setCornerSlot } from '../shell/headerSlot'
import { ComposerAccessoryHost } from '../shell/ComposerAccessoryHost'
import type { ComposerAccessoryBinding } from '../../lib/plugins/useComposerAccessories'
import { ReasoningStatus } from './ThinkingSummary'

type ComposerShellProps = {
  pluginServices: WebPluginServices
  composerAccessories: ComposerAccessoryBinding
  isProject: boolean
  composerCollapsed: boolean
  handleComposerDragEnter: (event: React.DragEvent<HTMLDivElement>) => void
  handleComposerDragOver: (event: React.DragEvent<HTMLDivElement>) => void
  handleComposerDragLeave: () => void
  handleComposerDrop: (event: React.DragEvent<HTMLDivElement>) => Promise<void>
  timelineWidth: 'centered' | 'full'
  viewMode: WebViewMode
  composerDropActive: boolean
  setComposerCollapsed: Dispatch<SetStateAction<boolean>>
  modelsPending: boolean
  sendError: string | null
  sessionActionError: string | null
  sessionActionNotice: string | null
  session: Session | null
  codexExternalWriter: boolean | undefined
  failedSend: FailedSend | null
  restoreFailedSend: () => void
  sendBusy: boolean
  livePromptSuggestion: string | null
  sendState: SendState
  setInputText: Dispatch<SetStateAction<string>>
  inputTextRef: MutableRefObject<string>
  setLivePromptSuggestion: Dispatch<SetStateAction<string | null>>
  textareaRef: MutableRefObject<ContextComposerHandle | null>
  colorTreatment: ColorTreatment
  teammatesTab: boolean
  composerTab: string
  setComposerDock: Dispatch<SetStateAction<{ sessionId: string; tab: string }>>
  hasTeam: boolean
  teamAttention: { sessionId: string; count: number }
  activeProvider: AgentProvider | undefined
  selectedModelValue: string | null
  commitClaudeModelSelection: (nextModel: string) => void
  modelOptions: SessionModelInfo[]
  effortOptions: ReasoningEffortLevel[]
  selectedEffort: ReasoningEffortLevel | 'auto'
  setSelectedEffort: Dispatch<SetStateAction<ReasoningEffortLevel | 'auto'>>
  selectedCopilotContextTier: CopilotContextTier | null
  setSelectedCopilotContextTier: Dispatch<SetStateAction<CopilotContextTier | null>>
  selectedModelInfo: SessionModelInfo | null
  composerAgentOptions: SessionComposerAgentOption[]
  selectedAgent: string
  setSelectedAgent: Dispatch<SetStateAction<string>>
  composerModeOptions: SessionComposerModeOption[]
  selectedCopilotMode: string
  commitCopilotModeSelection: (nextMode: string) => void
  selectedPermissionMode: 'auto' | 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions' | 'dontAsk'
  commitClaudePermissionSelection: (nextMode: 'auto' | 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions' | 'dontAsk') => void
  selectedCodexApproval: 'auto' | 'untrusted' | 'on-request' | 'never'
  setSelectedCodexApproval: Dispatch<SetStateAction<'auto' | 'untrusted' | 'on-request' | 'never'>>
  taskBudgetTokens: number | null
  setTaskBudgetTokens: Dispatch<SetStateAction<number | null>>
  enableWorkflow: boolean
  setEnableWorkflow: Dispatch<SetStateAction<boolean>>
  fastMode: boolean
  setFastMode: Dispatch<SetStateAction<boolean>>
  fastAvailable: boolean | null | undefined
  sessionCapabilities: SessionCapabilities | undefined
  previewingRewind: boolean
  applyingRewind: boolean
  rollbackCandidates: { turnId: string; preview: string }[]
  rollbackTurns: number
  setRollbackTurns: Dispatch<SetStateAction<number>>
  handleRollbackPreview: () => Promise<void>
  resumeFromMessageId: string | null
  setResumeFromMessageId: Dispatch<SetStateAction<string | null>>
  pendingPermissions: PendingPermission[]
  sessionActionLoading: string | null
  respondToQuestion: (permission: PendingPermission, answers: PendingQuestionAnswers, options?: QuestionResponseOptions) => Promise<void>
  respondToPermission: (permission: PendingPermission, response: 'once' | 'always' | 'reject', permissionMode?: 'acceptEdits' | 'default') => Promise<void>
  respondToPlan: (permission: PendingPermission, decision: 'acceptEdits' | 'default' | 'reject') => Promise<void>
  attachmentPanelOpen: boolean
  attachments: SendAttachment[]
  attachmentType: 'file' | 'directory' | 'selection' | 'image' | 'mention' | 'skill' | 'blob' | 'agent' | 'extension_context'
  setAttachmentType: Dispatch<SetStateAction<'file' | 'directory' | 'selection' | 'image' | 'mention' | 'skill' | 'blob' | 'agent' | 'extension_context'>>
  attachmentPath: string
  setAttachmentPath: Dispatch<SetStateAction<string>>
  addAttachment: () => void
  inputText: string
  removeAttachment: (id: string | undefined, index: number) => void
  activeQueuedSends: QueuedWebSend[]
  composerQueueDurability: WebComposerQueueDurability
  editQueuedSend: (id: string) => void
  removeQueuedSend: (id: string) => void
  mentionQuery: { start: number; query: string } | null
  mentionResults: MentionResult[]
  composerConfig: ProviderComposerConfig
  mentionActiveIndex: number
  mentionItemRefs: RefObject<(HTMLButtonElement | null)[]>
  insertMention: (entry: MentionResult) => void
  setMentionActiveIndex: Dispatch<SetStateAction<number>>
  slashOpen: boolean
  slashCommands: SlashCommandSuggestion[]
  slashActiveIndex: number
  slashItemRefs: RefObject<(HTMLButtonElement | null)[]>
  insertSlashCommand: (command: string) => void
  setSlashActiveIndex: Dispatch<SetStateAction<number>>
  composerDraftKey: string | null
  loadedComposerDraftKey: string | null
  setAttachments: Dispatch<SetStateAction<SendAttachment[]>>
  prewarmComposer: () => void
  historyIndex: number
  sentHistory: string[]
  setHistoryIndex: Dispatch<SetStateAction<number>>
  draftBeforeHistoryRef: RefObject<{ text: string; cursorPos: number }>
  setSendError: Dispatch<SetStateAction<string | null>>
  setSendState: Dispatch<SetStateAction<SendState>>
  updateComposerHints: (text: string, cursor: number) => void
  setMentionQuery: Dispatch<SetStateAction<{ start: number; query: string } | null>>
  setSlashOpen: Dispatch<SetStateAction<boolean>>
  isComposingRef: RefObject<boolean>
  handleKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void
  handleComposerPaste: (event: React.ClipboardEvent<HTMLDivElement>) => Promise<void>
  composerPlaceholder: string
  canUseChannelBridge: boolean
  channelBridge: ChannelBridge
  composerQueueTargetKey: string | null
  setAttachmentPanelOpen: Dispatch<SetStateAction<boolean>>
  canUseIdeBridge: boolean
  ideBridge: IdeBridge
  contextUsage: ContextUsage | null
  reattachedRunning: boolean
  sendMessage: (retryOverride?: { text: string; attachments: SendAttachment[]; turnRequestId?: string }) => Promise<void>
  canSubmitMessage: boolean
  activeToolCount: number
  backgroundClaudeTasks: () => Promise<void>
  backgroundingTasks: boolean
  cancelSend: () => void
  awaitingPersistedTurn: boolean
  composerStatusColor: string
  /** List-price estimate for the transcript; null when its provider reports no usage. */
  sessionCostUsd: number | null
  /** The loaded transcript, read only while the context popover is open. */
  liveStatus?: LiveTurnStatus
  usageMessages: SessionMessage[]
  stripSessionStats: SessionStripStats | null
  composerRuntime: ComposerRuntimeState
  composerStatusDetail: string
  composerStatus: string
  codexThinking?: import('../../lib/types').ThinkingBlock
  composerGitBranch: string | null
  setBranchSwitcherOpen: Dispatch<SetStateAction<boolean>>
  composerWorkingDirectory: string | null
  branchSwitcherOpen: boolean
  onOpenGit: (() => void) | undefined
  composerGitTitle: string | null
  composerGitSummary: GitSummary | null
  composerGitHasDetails: boolean
  handleComposerBranchSwitched: (summary: GitSummary) => void
  teammatesServices: WebPluginServices
  returnToChat: () => void
  rewindPreview: RewindPreview | null
  handleApplyRewind: () => Promise<void>
  setRewindPreview: Dispatch<SetStateAction<RewindPreview | null>>
  rollbackPreview: RollbackPreview | null
  handleApplyRollback: () => Promise<void>
  setRollbackPreview: Dispatch<SetStateAction<RollbackPreview | null>>
}

/** A longer draft gets the whole width, with the controls under it. */
const ONE_ROW_DRAFT = 60

export function ComposerShell(props: ComposerShellProps) {
  const disabledPlugins = useDisabledPlugins()
  const style = useWebViewStyle()
  const compact = style.compactComposer ?? false
  const showLimits = style.usageBanner ?? false
  const { composerAccessories } = props
  const viewStrip = useComposerStripSpec()
  const {
    isProject,
    composerCollapsed,
    handleComposerDragEnter,
    handleComposerDragOver,
    handleComposerDragLeave,
    handleComposerDrop,
    timelineWidth,
    viewMode,
    composerDropActive,
    setComposerCollapsed,
    modelsPending,
    sendError,
    sessionActionError,
    sessionActionNotice,
    session,
    codexExternalWriter,
    failedSend,
    restoreFailedSend,
    sendBusy,
    livePromptSuggestion,
    sendState,
    setInputText,
    inputTextRef,
    setLivePromptSuggestion,
    textareaRef,
    colorTreatment,
    teammatesTab,
    composerTab,
    setComposerDock,
    teamAttention,
    hasTeam,
    activeProvider,
    selectedModelValue,
    commitClaudeModelSelection,
    modelOptions,
    effortOptions,
    selectedEffort,
    setSelectedEffort,
    selectedCopilotContextTier,
    setSelectedCopilotContextTier,
    selectedModelInfo,
    composerAgentOptions,
    selectedAgent,
    setSelectedAgent,
    composerModeOptions,
    selectedCopilotMode,
    commitCopilotModeSelection,
    selectedPermissionMode,
    commitClaudePermissionSelection,
    selectedCodexApproval,
    setSelectedCodexApproval,
    taskBudgetTokens,
    setTaskBudgetTokens,
    enableWorkflow,
    setEnableWorkflow,
    fastMode,
    setFastMode,
    fastAvailable,
    sessionCapabilities,
    previewingRewind,
    applyingRewind,
    rollbackCandidates,
    rollbackTurns,
    setRollbackTurns,
    handleRollbackPreview,
    resumeFromMessageId,
    setResumeFromMessageId,
    pendingPermissions,
    sessionActionLoading,
    respondToQuestion,
    respondToPermission,
    respondToPlan,
    attachmentPanelOpen,
    attachments,
    attachmentType,
    setAttachmentType,
    attachmentPath,
    setAttachmentPath,
    addAttachment,
    inputText,
    removeAttachment,
    activeQueuedSends,
    composerQueueDurability,
    editQueuedSend,
    removeQueuedSend,
    mentionQuery,
    mentionResults,
    composerConfig,
    mentionActiveIndex,
    mentionItemRefs,
    insertMention,
    setMentionActiveIndex,
    slashOpen,
    slashCommands,
    slashActiveIndex,
    slashItemRefs,
    insertSlashCommand,
    setSlashActiveIndex,
    composerDraftKey,
    loadedComposerDraftKey,
    setAttachments,
    prewarmComposer,
    historyIndex,
    sentHistory,
    setHistoryIndex,
    draftBeforeHistoryRef,
    setSendError,
    setSendState,
    updateComposerHints,
    setMentionQuery,
    setSlashOpen,
    isComposingRef,
    handleKeyDown,
    handleComposerPaste,
    composerPlaceholder,
    canUseChannelBridge,
    channelBridge,
    composerQueueTargetKey,
    setAttachmentPanelOpen,
    canUseIdeBridge,
    ideBridge,
    pluginServices,
    contextUsage,
    reattachedRunning,
    sendMessage,
    canSubmitMessage,
    activeToolCount,
    backgroundClaudeTasks,
    backgroundingTasks,
    cancelSend,
    awaitingPersistedTurn,
    composerStatusColor,
    sessionCostUsd,
    usageMessages,
    stripSessionStats,
    composerRuntime,
    composerStatusDetail,
    composerStatus,
    codexThinking,
    composerGitBranch,
    setBranchSwitcherOpen,
    composerWorkingDirectory,
    branchSwitcherOpen,
    onOpenGit,
    composerGitTitle,
    composerGitSummary,
    composerGitHasDetails,
    handleComposerBranchSwitched,
    teammatesServices,
    returnToChat,
    rewindPreview,
    handleApplyRewind,
    setRewindPreview,
    rollbackPreview,
    handleApplyRollback,
    setRollbackPreview,
  } = props
  // The SDK's live prompt suggestion wins; otherwise the idle recap's suggested
  // next message, offered only into an empty draft and until it is dismissed.
  const [dismissedRecapAt, setDismissedRecapAt] = useState<string | null>(null)
  const recap = session?.recap
  const recapSuggestion = recap?.suggestion && recap.at !== dismissedRecapAt && !inputText.trim() ? recap.suggestion : null
  const shownSuggestion = livePromptSuggestion ?? recapSuggestion
  const dismissSuggestion = () => {
    if (livePromptSuggestion) {
      setLivePromptSuggestion(null)
      return
    }
    if (!session || !recap) return
    setDismissedRecapAt(recap.at)
    const params = new URLSearchParams({ provider: session.provider ?? 'claude' })
    if (session.providerInstanceId) params.set('providerInstanceId', session.providerInstanceId)
    void fetch(`/api/sessions/${encodeURIComponent(session.sessionId)}/recap?${params}`, { method: 'DELETE' }).catch(() => undefined)
  }
  const accessoryServices = useMemo(
    () => ({
      commands: {
        run: (commandId: string) => {
          dispatchPluginCommand(commandId)
        },
      },
      composer: {
        sendDraft: (text: string) => {
          const capturedAttachments = attachments
          setInputText('')
          inputTextRef.current = ''
          setAttachments([])
          return sendMessage({ text, attachments: capturedAttachments })
        },
        stageDraft: (text: string, original: string) => {
          const current = inputTextRef.current
          const next = mergeComposerRewrite(current, original, text)
          setInputText(next)
          inputTextRef.current = next
          textareaRef.current?.focus()
        },
      },
    }),
    [attachments, setInputText, inputTextRef, setAttachments, sendMessage, textareaRef],
  )
  const providerControls = (
    <>
      {activeProvider === 'copilot' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 148px', minWidth: 128 }}>
          <Label className="brumby-web-composer-setting-name">Context</Label>
          <NativeSelect
            value={selectedCopilotContextTier ?? 'default'}
            onChange={(event) => setSelectedCopilotContextTier(event.target.value as CopilotContextTier)}
            className={cn(compactNativeSelectClassName, 'flex-1')}
            title="GitHub Copilot context tier"
          >
            <NativeSelectOption value="default">Default</NativeSelectOption>
            <NativeSelectOption value="long_context" disabled={!selectedModelInfo?.supportsLongContext}>
              Long context
            </NativeSelectOption>
          </NativeSelect>
        </label>
      )}
      {activeProvider === 'opencode' && composerAgentOptions.length > 0 && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 160px', minWidth: 136 }}>
          <Label className="brumby-web-composer-setting-name">Agent</Label>
          <NativeSelect
            value={selectedAgent}
            onChange={(event) => setSelectedAgent(event.target.value)}
            className={cn(compactNativeSelectClassName, 'flex-1')}
            title="OpenCode primary agent — mirrors the native agent selector"
          >
            {composerAgentOptions.map((agent) => (
              <NativeSelectOption key={agent.value} value={agent.value}>
                {agent.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
      {activeProvider === 'copilot' && composerModeOptions.length > 0 && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 160px', minWidth: 138 }}>
          <Label className="brumby-web-composer-setting-name">Mode</Label>
          <NativeSelect
            value={selectedCopilotMode}
            onChange={(event) => commitCopilotModeSelection(event.target.value)}
            className={cn(compactNativeSelectClassName, 'flex-1')}
            title="GitHub Copilot interaction mode"
            data-risk={selectedCopilotMode.toLowerCase().includes('autopilot') || undefined}
          >
            {composerModeOptions.map((mode) => (
              <NativeSelectOption key={mode.value} value={mode.value}>
                {mode.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
      {session?.provider === 'claude' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 160px', minWidth: 140 }}>
          <Label className="brumby-web-composer-setting-name">Mode</Label>
          <NativeSelect
            value={selectedPermissionMode}
            onChange={(event) => commitClaudePermissionSelection(event.target.value as typeof selectedPermissionMode)}
            className={cn(compactNativeSelectClassName, 'flex-1')}
            title="Claude permission mode — mirrors the CLI's /permissions"
            data-risk={selectedPermissionMode === 'bypassPermissions' || selectedPermissionMode === 'acceptEdits' || undefined}
          >
            <NativeSelectOption value="default">Default</NativeSelectOption>
            <NativeSelectOption value="acceptEdits">Accept edits</NativeSelectOption>
            <NativeSelectOption value="auto">Auto</NativeSelectOption>
            <NativeSelectOption value="plan">Plan</NativeSelectOption>
            {selectedPermissionMode === 'dontAsk' ? <NativeSelectOption value="dontAsk">Don't ask</NativeSelectOption> : null}
            <NativeSelectOption value="bypassPermissions">Bypass permissions</NativeSelectOption>
          </NativeSelect>
        </label>
      )}
      {session?.provider === 'codex' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 180px', minWidth: 150 }}>
          <Label className="brumby-web-composer-setting-name">Approvals</Label>
          <NativeSelect
            value={selectedCodexApproval}
            onChange={(event) => setSelectedCodexApproval(event.target.value as typeof selectedCodexApproval)}
            className={cn(compactNativeSelectClassName, 'flex-1')}
            title="Codex approval policy — mirrors the CLI's /approvals (AskForApproval)"
            data-risk={selectedCodexApproval === 'never' || undefined}
          >
            <NativeSelectOption value="auto">From config</NativeSelectOption>
            <NativeSelectOption value="untrusted">Untrusted</NativeSelectOption>
            <NativeSelectOption value="on-request">On request</NativeSelectOption>
            <NativeSelectOption value="never">Never</NativeSelectOption>
          </NativeSelect>
        </label>
      )}
    </>
  )
  const accessoryTurn = useComposerTurnContext(
    session,
    sendState === 'sending',
    pendingPermissions.length > 0 ||
      Boolean(sendError) ||
      Boolean(sessionActionError) ||
      ['blocked', 'offline', 'error', 'interrupting'].includes(composerRuntime.phase),
  )
  return (
    !isProject &&
    !composerCollapsed && (
      <div
        data-compact-composer={compact}
        data-one-row={(compact && style.singleRowComposer && inputText.length <= ONE_ROW_DRAFT && !inputText.includes('\n')) || undefined}
        className="brumby-web-composer-shell"
        onDragEnter={handleComposerDragEnter}
        onDragOver={handleComposerDragOver}
        onDragLeave={handleComposerDragLeave}
        onDrop={handleComposerDrop}
        style={{
          // The composer is part of the same column as the transcript, so it
          // tracks the width mode: a readable measure when centered, the whole
          // window when full.
          ['--brumby-composer-measure' as string]:
            timelineWidth === 'centered'
              ? style.centeredWidth && style.centeredWidth !== 'auto'
                ? style.centeredWidth + 'px'
                : viewMode === 'stream'
                  ? '900px'
                  : '1040px'
              : '100%',
          padding: '12px clamp(16px, 4vw, 48px) 14px',
          borderTop: '1px solid color-mix(in srgb, var(--border) 72%, transparent)',
          background: composerDropActive ? 'rgba(56,217,245,0.06)' : 'color-mix(in srgb, var(--bg) 78%, var(--surface))',
          flexShrink: 0,
          position: 'relative',
          transition: 'background 120ms ease',
          outline: composerDropActive ? '1px dashed rgba(56,217,245,0.45)' : 'none',
          outlineOffset: composerDropActive ? -4 : 0,
        }}
      >
        {(modelsPending ||
          previewingRewind ||
          sendError ||
          sessionActionError ||
          sessionActionNotice ||
          (session?.provider === 'codex' && codexExternalWriter)) && (
          <div className="brumby-web-composer-banner-stack">
            {modelsPending && !sendError ? (
              <ComposerStatusBanner tone="info" icon={<LoaderCircle className="brumby-spin" size={14} />}>
                Loading available models…
              </ComposerStatusBanner>
            ) : null}
            {previewingRewind ? (
              <ComposerStatusBanner tone="info" icon={<LoaderCircle className="brumby-spin" size={14} />}>
                Preparing preview…
              </ComposerStatusBanner>
            ) : null}
            {sendError ? (
              <ComposerStatusBanner
                tone="error"
                icon={<CircleAlert size={14} />}
                action={
                  failedSend ? (
                    <Button
                      type="button"
                      onClick={restoreFailedSend}
                      disabled={sendBusy}
                      variant="outline"
                      size="sm"
                      className="brumby-web-composer-banner-retry"
                    >
                      <RotateCcw data-icon="inline-start" />
                      Retry
                    </Button>
                  ) : undefined
                }
              >
                {sendError}
              </ComposerStatusBanner>
            ) : null}
            {sessionActionError || sessionActionNotice ? (
              <ComposerStatusBanner
                tone={sessionActionError ? 'error' : sessionActionNotice?.toLowerCase().includes('queued') ? 'info' : 'success'}
                icon={
                  sessionActionError ? (
                    <TriangleAlert size={14} />
                  ) : sessionActionNotice?.toLowerCase().includes('queued') ? (
                    <Clock3 size={14} />
                  ) : (
                    <CircleCheck size={14} />
                  )
                }
              >
                {sessionActionError ?? sessionActionNotice}
              </ComposerStatusBanner>
            ) : null}
            {session?.provider === 'codex' && codexExternalWriter ? (
              <ComposerStatusBanner tone="warning" icon={<MonitorUp size={14} />}>
                <strong>Another Codex client owns this session.</strong> Prompts queue there; the transcript updates when its turn finishes.
              </ComposerStatusBanner>
            ) : null}
          </div>
        )}
        {shownSuggestion && sendState !== 'sending' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 8,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                fontSize: 10,
                color: 'var(--text-3)',
              }}
            >
              SUGGESTED
            </span>
            <button
              type="button"
              className="brumby-hover-control"
              onClick={() => {
                setInputText(shownSuggestion)
                inputTextRef.current = shownSuggestion
                dismissSuggestion()
                window.requestAnimationFrame(() => {
                  textareaRef.current?.focus()
                })
              }}
              title={shownSuggestion}
              style={{
                fontFamily: "'IBM Plex Sans', sans-serif",
                fontSize: 12,
                color: 'var(--text)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 999,
                padding: '3px 10px',
                cursor: 'pointer',
                textAlign: 'left',
                maxWidth: '60ch',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {shownSuggestion}
            </button>
            <button
              type="button"
              className="brumby-hover-control"
              onClick={dismissSuggestion}
              title="Dismiss suggestion"
              style={{
                fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                fontSize: 10,
                color: 'var(--text-3)',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: '0 4px',
              }}
            >
              ✕
            </button>
          </div>
        )}
        {rewindPreview && (
          <ComposerRewindPreview preview={rewindPreview} applying={applyingRewind} onApply={handleApplyRewind} onCancel={() => setRewindPreview(null)} />
        )}
        {rollbackPreview && (
          <ComposerRollbackPreview
            preview={rollbackPreview}
            applying={applyingRewind}
            onApply={handleApplyRollback}
            onCancel={() => setRollbackPreview(null)}
          />
        )}
        <div ref={setCornerSlot} className="brumby-corner-slot" />
        {showLimits && session && !isProject && (
          <UsageLimitBanner
            key={JSON.stringify([session.provider, session.providerInstanceId, session.sessionId])}
            session={session}
            messages={usageMessages}
            liveStatus={props.liveStatus}
            busy={sendBusy || reattachedRunning || sendState === 'sending'}
            error={sendError}
            schedules={disabledPlugins.has('schedules') ? undefined : (pluginServices.schedules ?? webSchedules)}
          />
        )}
        <Card
          className="brumby-web-composer-card"
          style={{
            borderRadius: 10,
            border: '1px solid var(--border)',
            background: 'var(--surface)',
            boxShadow: 'none',
          }}
        >
          <button
            type="button"
            className="brumby-web-composer-collapse brumby-hover-control"
            onClick={() => setComposerCollapsed(true)}
            title="Collapse composer"
            aria-label="Collapse composer"
          >
            ▼
          </button>
          <CardHeader className="sr-only">
            <CardTitle>Message composer</CardTitle>
          </CardHeader>
          <Tabs
            value={teammatesTab ? composerTab : 'chat'}
            onValueChange={(tab) => setComposerDock({ sessionId: session?.sessionId ?? '', tab })}
            className="brumby-composer-dock"
          >
            {session && teammatesTab && (hasTeam || composerTab === 'teammates') ? (
              <TabsList variant="line" aria-label="Composer" className="brumby-composer-dock-tabs">
                <TabsTrigger value="chat">Chat</TabsTrigger>
                <TabsTrigger value="teammates">
                  Teammates
                  {teamAttention.sessionId === session.sessionId && teamAttention.count > 0 ? (
                    <span aria-label={`${teamAttention.count} need attention`} style={{ color: 'var(--amber)' }}>
                      {' '}
                      · {teamAttention.count}
                    </span>
                  ) : null}
                </TabsTrigger>
              </TabsList>
            ) : null}
            <TabsContent value="chat" forceMount className="brumby-composer-dock-pane">
              <CardContent className="brumby-web-composer-content" style={{ padding: '14px 16px 10px' }}>
                {sessionCapabilities?.resumeAtMessage && resumeFromMessageId && (
                  <div
                    style={{
                      marginBottom: 8,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                      fontSize: 10,
                      color: 'var(--cyan)',
                    }}
                  >
                    <span>Safe resume armed — next send forks at the selected timeline point and guards the discarded turn.</span>
                    <Button
                      onClick={() => setResumeFromMessageId(null)}
                      variant="outline"
                      size="sm"
                      style={{
                        height: 22,
                        padding: '0 8px',
                        borderRadius: 4,
                        border: '1px solid rgba(56,217,245,0.22)',
                        background: 'rgba(56,217,245,0.08)',
                        color: 'var(--cyan)',
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 11,

                        cursor: 'pointer',
                      }}
                    >
                      Clear
                    </Button>
                  </div>
                )}
                {pendingPermissions.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                    {pendingPermissions.map((permission) =>
                      permission.questions && permission.questions.length > 0 ? (
                        <AskUserQuestionPicker
                          key={permission.id}
                          permission={permission}
                          busy={sessionActionLoading === `permission:${permission.id}`}
                          onSubmit={(answers, options) => respondToQuestion(permission, answers, options)}
                          onCancel={() => respondToPermission(permission, 'reject')}
                        />
                      ) : permission.toolName === 'ExitPlanMode' ? (
                        <PlanApprovalCard
                          key={permission.id}
                          permission={permission}
                          busy={sessionActionLoading === `permission:${permission.id}`}
                          onApprove={(mode) => respondToPlan(permission, mode)}
                          onReject={() => respondToPlan(permission, 'reject')}
                        />
                      ) : (
                        <div
                          key={permission.id}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                            padding: '8px 9px',
                            borderRadius: 6,
                            border: '1px solid rgba(234,170,64,0.24)',
                            background: 'rgba(234,170,64,0.07)',
                          }}
                        >
                          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                  fontSize: 10,
                                  color: 'var(--yellow, #fbbf24)',
                                  letterSpacing: '0.06em',
                                }}
                              >
                                {permission.title}
                              </div>
                              {permissionMcpServerLabel(permission) ? (
                                <div
                                  style={{
                                    marginTop: 2,
                                    fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                    fontSize: 10,
                                    color: permission.mcpServer?.source === 'sdk' ? 'var(--text-3)' : 'var(--cyan)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {permissionMcpServerLabel(permission)}
                                </div>
                              ) : null}
                              {permission.reason ? (
                                <div
                                  style={{
                                    marginTop: 2,
                                    fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                    fontSize: 10,
                                    color: 'var(--text-3)',
                                    whiteSpace: 'pre-wrap',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  {permission.reason}
                                </div>
                              ) : permission.detail ? (
                                <div
                                  style={{
                                    marginTop: 2,
                                    fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                    fontSize: 10,
                                    color: 'var(--text-3)',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {permission.detail}
                                </div>
                              ) : null}
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                              {/* `defaultToDeny` asks must not put approve where a
                            reflex click lands, so Reject leads the row instead
                            of trailing it. Every option is still offered — the
                            constraint is on emphasis, not on the decision. */}
                              {(permission.defaultToDeny ? (['reject', 'once', 'always'] as const) : (['once', 'always', 'reject'] as const))
                                .filter((response) => response !== 'always' || permission.canApproveAlways !== false)
                                .map((response) => (
                                  <Button
                                    key={response}
                                    onClick={() => respondToPermission(permission, response)}
                                    disabled={sessionActionLoading === `permission:${permission.id}`}
                                    variant="outline"
                                    size="sm"
                                    style={{
                                      height: 24,
                                      padding: '0 8px',
                                      borderRadius: 4,
                                      border: response === 'reject' ? '1px solid rgba(248,113,113,0.24)' : '1px solid rgba(45,212,160,0.24)',
                                      background: response === 'reject' ? 'rgba(248,113,113,0.08)' : 'rgba(45,212,160,0.08)',
                                      color: response === 'reject' ? 'var(--red, #f87171)' : 'var(--green)',
                                      fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                      fontSize: 11,

                                      cursor: sessionActionLoading === `permission:${permission.id}` ? 'not-allowed' : 'pointer',
                                      opacity: sessionActionLoading === `permission:${permission.id}` ? 0.55 : 1,
                                    }}
                                  >
                                    {response === 'once' && permission.elicitation?.mode === 'url'
                                      ? 'Open & continue'
                                      : response === 'once'
                                        ? 'Allow'
                                        : response === 'always'
                                          ? 'Always'
                                          : 'Reject'}
                                  </Button>
                                ))}
                            </div>
                          </div>
                          {permission.command && (
                            <pre
                              style={{
                                margin: 0,
                                fontFamily: "'IBM Plex Mono', monospace",
                                fontSize: 10,
                                color: 'var(--text-2)',
                                background: 'rgba(0,0,0,0.18)',
                                padding: '5px 7px',
                                borderRadius: 4,
                                maxHeight: 120,
                                overflow: 'auto',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                              }}
                            >
                              {`$ ${permission.command}`}
                            </pre>
                          )}
                          {permission.url && (
                            <a
                              href={permission.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 10, color: 'var(--cyan)', wordBreak: 'break-all' }}
                            >
                              {permission.url}
                            </a>
                          )}
                          {permission.paths && permission.paths.length > 0 && (
                            <div style={{ fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 10, color: 'var(--text-3)', wordBreak: 'break-all' }}>
                              {permission.paths.join(', ')}
                            </div>
                          )}
                          {permission.diff && <PierrePatchDiffView patch={permission.diff} maxHeight={180} />}
                        </div>
                      ),
                    )}
                  </div>
                )}
                {(attachmentPanelOpen || attachments.length > 0) && (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                    <NativeSelect
                      value={attachmentType}
                      onChange={(event) => setAttachmentType(event.target.value as SendAttachment['type'])}
                      className={cn(compactNativeSelectClassName, 'w-[112px]')}
                    >
                      <NativeSelectOption value="file">FILE</NativeSelectOption>
                      <NativeSelectOption value="directory">DIR</NativeSelectOption>
                      <NativeSelectOption value="image">IMAGE</NativeSelectOption>
                      <NativeSelectOption value="mention">MENTION</NativeSelectOption>
                      <NativeSelectOption value="skill">SKILL</NativeSelectOption>
                      {activeProvider === 'opencode' && <NativeSelectOption value="agent">AGENT</NativeSelectOption>}
                    </NativeSelect>
                    <Input
                      value={attachmentPath}
                      onChange={(event) => setAttachmentPath(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          addAttachment()
                        }
                      }}
                      disabled={sendBusy}
                      placeholder={attachmentType === 'agent' ? 'Agent name' : 'Attach path or URL'}
                      style={{
                        flex: '1 1 220px',
                        minWidth: 180,
                        height: 26,
                        background: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 5,
                        color: 'var(--text)',
                        padding: '0 8px',
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 10,
                      }}
                    />
                    <Button
                      onClick={addAttachment}
                      disabled={!attachmentPath.trim() || sendBusy}
                      variant="outline"
                      size="sm"
                      style={{
                        height: 26,
                        padding: '0 8px',
                        borderRadius: 5,
                        border: '1px solid rgba(56,217,245,0.22)',
                        background: 'rgba(56,217,245,0.07)',
                        color: 'var(--cyan)',
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 10,

                        cursor: !attachmentPath.trim() || sendBusy ? 'not-allowed' : 'pointer',
                        opacity: !attachmentPath.trim() || sendBusy ? 0.5 : 1,
                      }}
                    >
                      ADD
                    </Button>
                    {attachments.map((attachment, index) => {
                      if (attachment.contextKind && !contextReferences(inputText).some((ref) => ref.id === attachment.id)) return null
                      const previewSrc = attachmentImagePreviewSrc(attachment)
                      const isImage = previewSrc !== null
                      return (
                        <button
                          key={attachment.id ?? `${attachment.type}-${index}`}
                          type="button"
                          className="brumby-hover-control"
                          onClick={() => removeAttachment(attachment.id, index)}
                          disabled={sendBusy}
                          title={`Click to remove · ${attachment.path ?? attachment.filePath ?? attachmentDisplayName(attachment)}`}
                          style={
                            isImage
                              ? {
                                  height: 46,
                                  maxWidth: 220,
                                  borderRadius: 6,
                                  border: '1px solid rgba(139,128,240,0.32)',
                                  background: 'rgba(139,128,240,0.10)',
                                  color: 'var(--violet)',
                                  fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                  fontSize: 10,
                                  padding: '3px 8px 3px 3px',
                                  cursor: sendBusy ? 'not-allowed' : 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 8,
                                }
                              : {
                                  height: 24,
                                  maxWidth: 180,
                                  borderRadius: 5,
                                  border: '1px solid rgba(139,128,240,0.22)',
                                  background: 'rgba(139,128,240,0.08)',
                                  color: 'var(--violet)',
                                  fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                  fontSize: 10,
                                  padding: '0 7px',
                                  cursor: sendBusy ? 'not-allowed' : 'pointer',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }
                          }
                        >
                          {isImage && previewSrc ? (
                            <>
                              <img
                                src={previewSrc}
                                alt={attachmentDisplayName(attachment)}
                                style={{ height: 40, width: 40, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }}
                              />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                                {attachmentDisplayName(attachment)}
                              </span>
                            </>
                          ) : (
                            `${attachment.type} ${attachmentDisplayName(attachment)}`
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
                {activeQueuedSends.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                    <span
                      style={{
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 11,

                        textTransform: 'capitalize',
                        color: 'var(--amber, #eaaa40)',
                        opacity: 0.85,
                      }}
                    >
                      Queued ({activeQueuedSends.length})
                    </span>
                    <span
                      role="status"
                      style={{
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 11,
                        color:
                          composerQueueDurability === 'memory-only'
                            ? 'var(--red, #f87171)'
                            : composerQueueDurability === 'saving'
                              ? 'var(--cyan)'
                              : 'var(--text-3)',
                      }}
                      title={
                        composerQueueDurability === 'memory-only'
                          ? 'Browser storage is unavailable. Keep this tab open or edit the queued message back into the composer.'
                          : composerQueueDurability === 'saving'
                            ? 'Saving queued messages to browser storage…'
                            : 'Queued messages are saved in browser storage.'
                      }
                    >
                      {composerQueueDurability === 'memory-only' ? 'Memory only' : composerQueueDurability === 'saving' ? 'Saving…' : 'Saved'}
                    </span>
                    {activeQueuedSends.map((entry, index) => {
                      const preview = entry.text.replace(/\s+/g, ' ').trim()
                      const short = preview.length > 48 ? `${preview.slice(0, 48)}…` : preview
                      const attachmentSuffix = entry.attachments.length > 0 ? ` +${entry.attachments.length}` : ''
                      return (
                        <span
                          key={entry.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            maxWidth: 280,
                            height: 22,
                            borderRadius: 5,
                            border: '1px solid rgba(234,170,64,0.30)',
                            background: 'rgba(234,170,64,0.08)',
                            padding: '0 4px 0 8px',
                            fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                            fontSize: 10,
                            color: 'var(--amber, #eaaa40)',
                          }}
                        >
                          <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{index + 1}.</span>
                          <button
                            type="button"
                            className="brumby-hover-control"
                            onClick={() => editQueuedSend(entry.id)}
                            title="Click to edit this queued message"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'inherit',
                              cursor: 'pointer',
                              padding: 0,
                              maxWidth: 220,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontFamily: 'inherit',
                              fontSize: 'inherit',
                            }}
                          >
                            {short || '(empty)'}
                            {attachmentSuffix}
                          </button>
                          <button
                            type="button"
                            className="brumby-hover-control"
                            onClick={() => removeQueuedSend(entry.id)}
                            title="Remove from queue"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-3)',
                              cursor: 'pointer',
                              padding: '0 2px',
                              fontSize: 12,
                              lineHeight: 1,
                            }}
                          >
                            ×
                          </button>
                        </span>
                      )
                    })}
                  </div>
                )}
                <div className="brumby-web-composer-input-row" style={{ position: 'relative' }}>
                  {style.terminalComposer && (
                    <span aria-hidden="true" className="brumby-terminal-prompt">
                      {style.composerPrompt && style.composerPrompt !== 'auto' ? style.composerPrompt : '›'}
                    </span>
                  )}
                  {mentionQuery && mentionResults.length > 0 && (
                    <div style={composerPopoverStyle}>
                      <div style={{ ...composerPopoverHintStyle, color: `var(${composerConfig.cssAccentVar})` }}>
                        {composerConfig.label} {activeProvider === 'opencode' ? 'files/agents' : 'files'} · ↑↓ select · ⏎ insert · esc cancel
                      </div>
                      {mentionResults.map((entry, index) => {
                        const active = index === mentionActiveIndex
                        const label = entry.kind === 'agent' ? `@${entry.name}` : entry.basename
                        const detail = entry.kind === 'agent' ? [entry.mode, entry.description].filter(Boolean).join(' · ') : entry.path
                        return (
                          <button
                            key={entry.kind === 'agent' ? `agent:${entry.name}` : `file:${entry.path}`}
                            type="button"
                            className="brumby-hover-control"
                            ref={(node) => {
                              mentionItemRefs.current[index] = node
                            }}
                            onMouseDown={(event) => {
                              event.preventDefault()
                              insertMention(entry)
                            }}
                            onMouseEnter={() => setMentionActiveIndex(index)}
                            style={{
                              ...composerPopoverItemStyle,
                              background: active ? `rgba(${composerConfig.cssAccentRgb},0.18)` : 'transparent',
                              color: active ? `var(${composerConfig.cssAccentVar})` : 'var(--text-2, var(--text))',
                            }}
                          >
                            <span style={{ fontWeight: active ? 600 : 400 }}>{label}</span>
                            <span style={{ marginLeft: 8, color: 'var(--text-3)', fontSize: 10 }}>{detail}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {slashOpen && slashCommands.length > 0 && !mentionQuery && (
                    <div style={composerPopoverStyle}>
                      <div style={{ ...composerPopoverHintStyle, color: `var(${composerConfig.cssAccentVar})` }}>
                        {composerConfig.label} commands · ↑↓ select · tab insert · esc cancel
                      </div>
                      {slashCommands.map((entry, index) => {
                        const active = index === slashActiveIndex
                        const startsSkills = entry.section === 'skills' && slashCommands[index - 1]?.section !== 'skills'
                        return (
                          <Fragment key={entry.command}>
                            {startsSkills && <div style={{ ...composerPopoverHintStyle, marginTop: 4 }}>✦ Skills</div>}
                            <button
                              type="button"
                              className="brumby-hover-control"
                              ref={(node) => {
                                slashItemRefs.current[index] = node
                              }}
                              onMouseDown={(event) => {
                                event.preventDefault()
                                insertSlashCommand(entry.command)
                              }}
                              onMouseEnter={() => setSlashActiveIndex(index)}
                              style={{
                                ...composerPopoverItemStyle,
                                background: active ? `rgba(${composerConfig.cssAccentRgb},0.18)` : 'transparent',
                                color: active ? `var(${composerConfig.cssAccentVar})` : 'var(--text-2, var(--text))',
                              }}
                            >
                              <span style={{ fontWeight: active ? 600 : 400 }}>{entry.command}</span>
                              {entry.argumentHint && (
                                <span style={{ marginLeft: 6, color: 'var(--text-3)', fontSize: 10, fontStyle: 'italic', opacity: 0.85 }}>
                                  {entry.argumentHint}
                                </span>
                              )}
                              <span style={{ marginLeft: 8, color: 'var(--text-3)', fontSize: 10 }}>{entry.description}</span>
                            </button>
                          </Fragment>
                        )
                      })}
                    </div>
                  )}
                  <ComposerAccessoryHost
                    key={`accessories:${composerDraftKey}`}
                    turn={accessoryTurn}
                    session={session}
                    draft={inputText}
                    disabled={sendBusy || !canSubmitMessage}
                    controller={composerAccessories.controller}
                    isCurrent={composerAccessories.isCurrent}
                    services={accessoryServices}
                  />
                  <ContextComposer
                    key={composerDraftKey}
                    attachments={loadedComposerDraftKey === composerDraftKey ? attachments : []}
                    onAttachments={(incoming) => setAttachments((prev) => mergeComposerAttachments(prev, incoming))}
                    className="brumby-web-composer-textarea"
                    ref={textareaRef}
                    value={loadedComposerDraftKey === composerDraftKey ? inputText : ''}
                    onFocus={prewarmComposer}
                    onValueChange={(next, cursor) => {
                      setInputText(next)
                      inputTextRef.current = next
                      if (historyIndex !== -1 && next !== sentHistory[historyIndex]) {
                        setHistoryIndex(-1)
                        draftBeforeHistoryRef.current = { text: '', cursorPos: 0 }
                      }
                      if (sendError && !failedSend) {
                        setSendError(null)
                        setSendState('idle')
                      }
                      updateComposerHints(next, cursor)
                    }}
                    onCaretChange={updateComposerHints}
                    onBlur={() => {
                      setMentionQuery(null)
                      setSlashOpen(false)
                    }}
                    onCompositionStart={() => {
                      isComposingRef.current = true
                    }}
                    onCompositionEnd={() => {
                      isComposingRef.current = false
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && !mentionQuery && !slashOpen) {
                        const handled = composerAccessories.controller.handleKey({
                          name: 'escape',
                          ctrl: event.ctrlKey,
                          shift: event.shiftKey,
                          meta: event.metaKey,
                          sequence: event.key,
                        })
                        if (handled === true) {
                          event.preventDefault()
                          event.stopPropagation()
                          return
                        }
                      }
                      handleKeyDown(event)
                    }}
                    onPaste={handleComposerPaste}
                    placeholder={
                      sendBusy || (canUseChannelBridge && channelBridge.routeComposer)
                        ? composerPlaceholder
                        : style.composerPlaceholder === 'none'
                          ? ''
                          : style.composerPlaceholder === 'minimal'
                            ? 'Message…'
                            : composerPlaceholder
                    }
                    style={{
                      width: '100%',
                      minHeight: 44,
                      maxHeight: 260,
                      background: 'transparent',
                      border: `1px solid ${
                        sendState === 'error'
                          ? 'rgba(248,113,113,0.4)'
                          : canUseChannelBridge && channelBridge.routeComposer
                            ? `rgba(${composerConfig.cssAccentRgb},0.45)`
                            : 'transparent'
                      }`,
                      borderRadius: 10,
                      padding: '2px 3px 8px',
                      fontFamily: "'IBM Plex Sans', sans-serif",
                      fontSize: 15,
                      color: 'var(--text)',
                      lineHeight: 1.55,
                      outline: 'none',
                      overflowX: 'hidden',
                      overflowY: 'auto',
                      transition: 'border-color 0.15s, opacity 0.15s',
                    }}
                  />
                </div>
                <div className="brumby-web-composer-toolbar">
                  <ComposerAddMenu
                    compact={compact}
                    attachmentPanelOpen={attachmentPanelOpen}
                    onToggleAttachments={() => setAttachmentPanelOpen((open) => !open)}
                    commands={WEB_COMPOSER_PLUGIN_COMMANDS.filter(
                      (command) =>
                        !disabledPlugins.has(command.pluginId) &&
                        (command.requires !== 'session' || Boolean(session && !isProject)) &&
                        canOfferWebPluginCommand(command, session, pluginServices),
                    )}
                    onAddTeammates={session && teammatesTab && !hasTeam ? () => setComposerDock({ sessionId: session.sessionId, tab: 'teammates' }) : undefined}
                  />
                  <div className="brumby-web-composer-controls" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {compact ? (
                      <CompactModelPicker {...props}>{providerControls}</CompactModelPicker>
                    ) : (
                      <>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 220px', minWidth: 0 }}>
                          <Label className="sr-only">Model</Label>
                          <ProviderIcon provider={activeProvider} size={18} className="brumby-web-composer-provider-icon" />
                          <NativeSelect
                            value={selectedModelValue ?? ''}
                            onChange={(event) => commitClaudeModelSelection(event.target.value)}
                            className={cn(compactNativeSelectClassName, 'flex-1')}
                          >
                            {modelOptions.length === 0 ? (
                              <NativeSelectOption value="" disabled>
                                No models
                              </NativeSelectOption>
                            ) : (
                              modelOptions.map((model) => (
                                <NativeSelectOption key={model.value} value={model.value}>
                                  {model.displayName}
                                </NativeSelectOption>
                              ))
                            )}
                          </NativeSelect>
                        </label>
                        {effortOptions.length > 0 && (
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 1 150px', minWidth: 128 }}>
                            <Label className="brumby-web-composer-setting-name">Effort</Label>
                            <NativeSelect
                              value={selectedEffort}
                              onChange={(event) => setSelectedEffort(event.target.value as 'auto' | ReasoningEffortLevel)}
                              className={cn(compactNativeSelectClassName, 'flex-1')}
                            >
                              <NativeSelectOption value="auto">Auto</NativeSelectOption>
                              {effortOptions.map((level) => (
                                <NativeSelectOption key={level} value={level}>
                                  {effortLabel(level)}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          </label>
                        )}
                      </>
                    )}
                    {!compact && providerControls}
                    <ComposerMoreOptions
                      claude={session?.provider === 'claude'}
                      taskBudgetTokens={taskBudgetTokens}
                      setTaskBudgetTokens={setTaskBudgetTokens}
                      enableWorkflow={enableWorkflow}
                      setEnableWorkflow={setEnableWorkflow}
                      fastMode={fastMode}
                      setFastMode={setFastMode}
                      fastAvailable={fastAvailable}
                      rollbackCount={sessionCapabilities?.rollback ? rollbackCandidates.length : 0}
                      rollbackTurns={rollbackTurns}
                      setRollbackTurns={setRollbackTurns}
                      onRollbackPreview={handleRollbackPreview}
                      rollbackBusy={previewingRewind || applyingRewind}
                      previewing={previewingRewind}
                    />
                  </div>
                  <div className="brumby-web-composer-actions">
                    <VoiceInput key={composerQueueTargetKey} onTranscript={(text) => setInputText((current) => (current ? `${current} ${text}` : text))} />
                    <ComposerContextButton usage={contextUsage} session={session} messages={usageMessages} costUsd={sessionCostUsd} />
                    {sendState === 'sending' || reattachedRunning ? (
                      <div style={{ flexShrink: 0, display: 'flex', gap: 6, alignItems: 'center' }}>
                        <Button
                          className="brumby-web-composer-send"
                          type="button"
                          onClick={() => {
                            void sendMessage()
                          }}
                          disabled={!canSubmitMessage}
                          variant="outline"
                          aria-label="Queue message after current turn"
                          title="Queue message after current turn"
                          style={{
                            width: 34,
                            height: 34,
                            padding: 0,
                            background: canSubmitMessage ? `var(${composerConfig.cssAccentVar})` : `rgba(${composerConfig.cssAccentRgb},0.18)`,
                            border: '1px solid transparent',
                            borderRadius: 999,
                            color: `var(${composerConfig.cssAccentVar})`,
                            fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                            fontSize: 10,
                            fontWeight: 600,

                            cursor: !canSubmitMessage ? 'not-allowed' : 'pointer',
                            transition: 'background 0.15s, color 0.15s',
                            whiteSpace: 'nowrap',
                            opacity: !canSubmitMessage ? 0.55 : 1,
                          }}
                        >
                          <ArrowUp data-icon="inline-start" />
                        </Button>
                        {session?.provider === 'claude' && activeToolCount > 0 ? (
                          <Button
                            type="button"
                            onClick={() => {
                              void backgroundClaudeTasks()
                            }}
                            disabled={backgroundingTasks}
                            variant="outline"
                            aria-label="Move Claude task to background"
                            title="Move Claude task to background (Ctrl+B)"
                            style={{
                              width: 34,
                              height: 34,
                              padding: 0,
                              background: 'rgba(56,189,248,0.1)',
                              border: '1px solid rgba(56,189,248,0.3)',
                              borderRadius: 6,
                              color: 'var(--cyan)',
                              fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                              fontSize: 10,
                              fontWeight: 600,

                              cursor: backgroundingTasks ? 'not-allowed' : 'pointer',
                              transition: 'background 0.15s',
                              whiteSpace: 'nowrap',
                              opacity: backgroundingTasks ? 0.55 : 1,
                            }}
                          >
                            <Minimize2 data-icon="inline-start" />
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          onClick={cancelSend}
                          variant="outline"
                          aria-label="Cancel send"
                          title="Cancel send"
                          style={{
                            width: 34,
                            height: 34,
                            padding: 0,
                            background: 'rgba(248,113,113,0.1)',
                            border: '1px solid rgba(248,113,113,0.3)',
                            borderRadius: 6,
                            color: 'var(--red, #f87171)',
                            fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                            fontSize: 10,
                            fontWeight: 600,

                            cursor: 'pointer',
                            transition: 'background 0.15s',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Square data-icon="inline-start" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        className="brumby-web-composer-send"
                        type="button"
                        onClick={() => {
                          void sendMessage()
                        }}
                        disabled={!canSubmitMessage}
                        aria-label={awaitingPersistedTurn ? 'Queue message after current turn' : `${composerConfig.sendVerb} to ${composerConfig.label}`}
                        title={awaitingPersistedTurn ? 'Queue message after current turn' : `${composerConfig.sendVerb} to ${composerConfig.label}`}
                        style={{
                          flexShrink: 0,
                          width: 34,
                          height: 34,
                          padding: 0,
                          background: canSubmitMessage ? `var(${composerConfig.cssAccentVar})` : `rgba(${composerConfig.cssAccentRgb},0.18)`,
                          border: '1px solid transparent',
                          borderRadius: 999,
                          color: canSubmitMessage ? 'var(--surface)' : `var(${composerConfig.cssAccentVar})`,
                          fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                          fontSize: 10,
                          fontWeight: 600,

                          cursor: !canSubmitMessage ? 'not-allowed' : 'pointer',
                          transition: 'background 0.15s, color 0.15s',
                          whiteSpace: 'nowrap',
                          opacity: !canSubmitMessage ? 0.55 : 1,
                        }}
                      >
                        <ArrowUp data-icon="inline-start" />
                      </Button>
                    )}
                  </div>
                </div>
                <div
                  className="brumby-web-composer-status"
                  data-phase={composerRuntime.phase}
                  aria-live="polite"
                  style={{
                    marginTop: 6,
                    fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                    fontSize: 10,
                    color: composerStatusColor,

                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                  }}
                >
                  {style.terminalComposer && !style.detailedStrip && (
                    <div
                      className="brumby-terminal-strip"
                      style={{ '--terminal-separator': JSON.stringify(stripSeparatorText(style.stripSeparator ?? '·')) } as React.CSSProperties}
                    >
                      {(style.stripModel !== false || (style.stripEffort !== false && selectedEffort)) && (
                        <span>
                          {[
                            style.stripModel !== false &&
                              (modelOptions.find((m) => m.value === selectedModelValue)?.displayName || selectedModelValue || 'auto'),
                            style.stripEffort !== false && selectedEffort,
                          ]
                            .filter(Boolean)
                            .join(style.stripLayout === 'hints-left' ? stripSeparatorText(style.stripSeparator ?? '·') : ' ')}
                        </span>
                      )}
                      {style.stripFolder !== false && composerWorkingDirectory && (
                        <span className="brumby-terminal-folder">{composerWorkingDirectory.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~')}</span>
                      )}
                      {style.terminalSessionTitle && session && (
                        <span className="brumby-terminal-title">{session.customTitle || session.summary || session.firstPrompt}</span>
                      )}
                    </div>
                  )}
                  <span
                    role="status"
                    data-composer-runtime-phase={composerRuntime.phase}
                    data-composer-transport-state={composerRuntime.transport}
                    data-composer-transcript-state={composerRuntime.transcript}
                    data-composer-queue-state={composerRuntime.queue}
                    title={composerStatusDetail}
                    aria-label={codexThinking && sendState === 'sending' ? 'Thinking' : `${composerStatus}. ${composerStatusDetail}`}
                  >
                    <span style={{ color: `var(${composerConfig.cssAccentVar})`, marginRight: 6, fontWeight: 600 }}>{composerConfig.glyph}</span>
                    {codexThinking && sendState === 'sending' ? <ReasoningStatus block={codexThinking} /> : composerStatus}
                  </span>
                  <span className="brumby-web-composer-hint" data-busy={sendBusy || undefined} data-empty={!inputText || undefined}>
                    {sendBusy ? composerConfig.footerHintSending : composerConfig.footerHintIdle}
                    {!sendBusy && sentHistory.length > 0 ? ` (${sentHistory.length})` : ''}
                  </span>
                  <ComposerStrip
                    label={composerConfig.label}
                    accent={`var(${composerConfig.cssAccentVar})`}
                    contextUsage={contextUsage}
                    costUsd={sessionCostUsd}
                    cwd={style.terminalComposer && !style.detailedStrip ? null : composerWorkingDirectory}
                    model={
                      style.terminalComposer && style.detailedStrip
                        ? modelOptions.find((m) => m.value === selectedModelValue)?.displayName || selectedModelValue || 'auto'
                        : undefined
                    }
                    effort={style.terminalComposer && style.detailedStrip ? selectedEffort : undefined}
                    sessionName={
                      style.terminalComposer && style.detailedStrip && style.terminalSessionTitle
                        ? session?.customTitle || session?.summary || session?.firstPrompt
                        : undefined
                    }
                    session={session}
                    stats={stripSessionStats}
                  />
                  <span className="brumby-web-composer-meta">
                    {composerGitBranch && viewStrip.stripGit !== 'off' ? (
                      <span className="brumby-web-composer-git-cluster" data-strip-color={viewStrip.stripColor}>
                        <button
                          type="button"
                          className="brumby-web-composer-git-branch"
                          data-branch-switcher-trigger="true"
                          onClick={() => setBranchSwitcherOpen((current) => !current)}
                          disabled={!composerWorkingDirectory}
                          aria-haspopup="listbox"
                          aria-expanded={branchSwitcherOpen}
                          title={`Switch branch from ${composerGitBranch}`}
                        >
                          <GitBranch aria-hidden size={13} />
                          <span>{composerGitBranch}</span>
                          <ChevronDown aria-hidden size={11} />
                        </button>
                        {viewStrip.stripGit !== 'full' ? null : (
                          <button
                            type="button"
                            className="brumby-web-composer-git-counts"
                            onClick={onOpenGit}
                            disabled={!onOpenGit}
                            title={composerGitTitle ? `${composerGitTitle} · Open Git status` : 'Open Git status'}
                            aria-label={composerGitTitle ? `Open Git status. ${composerGitTitle}` : 'Open Git status'}
                          >
                            {composerGitSummary?.modified ? <span className="brumby-web-composer-git-dirty">~{composerGitSummary.modified}</span> : null}
                            {composerGitSummary?.untracked ? <span>?{composerGitSummary.untracked}</span> : null}
                            {composerGitSummary?.stashes ? <span className="brumby-web-composer-git-dirty">*{composerGitSummary.stashes}</span> : null}
                            {!composerGitHasDetails ? <span>{composerGitSummary ? 'clean' : 'status'}</span> : null}
                          </button>
                        )}
                        {composerWorkingDirectory ? (
                          <BranchSwitcher
                            cwd={composerWorkingDirectory}
                            currentBranch={composerGitBranch}
                            open={branchSwitcherOpen}
                            onOpenChange={setBranchSwitcherOpen}
                            onSwitched={handleComposerBranchSwitched}
                          />
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  {(!teammatesTab || composerTab === 'chat') && <div ref={setComposerStatusSlot} className="brumby-web-composer-widget-slot" />}
                </div>
                <SubagentRoster session={session} />
                <ComposerAccessoryHost
                  key={`footer:${composerDraftKey}`}
                  placement="footer"
                  visible={!teammatesTab || composerTab === 'chat'}
                  turn={accessoryTurn}
                  session={session}
                  draft={inputText}
                  disabled={sendBusy || !canSubmitMessage}
                  controller={composerAccessories.controller}
                  isCurrent={composerAccessories.isCurrent}
                  services={accessoryServices}
                />
              </CardContent>
            </TabsContent>
            {session && teammatesTab ? (
              <TabsContent value="teammates" forceMount className="brumby-composer-dock-pane">
                <PluginSurfaceHost
                  surfaceId="teammates"
                  placement="panel"
                  sessionKey={sessionIdentityKey(session)}
                  services={teammatesServices}
                  onClose={returnToChat}
                />
              </TabsContent>
            ) : null}
          </Tabs>
        </Card>
      </div>
    )
  )
}

function CompactModelPicker({
  activeProvider,
  selectedPermissionMode,
  selectedCodexApproval,
  selectedCopilotMode,
  modelOptions,
  selectedModelValue,
  commitClaudeModelSelection,
  effortOptions,
  selectedEffort,
  setSelectedEffort,
  children,
}: Pick<
  ComposerShellProps,
  | 'selectedPermissionMode'
  | 'selectedCodexApproval'
  | 'selectedCopilotMode'
  | 'activeProvider'
  | 'modelOptions'
  | 'selectedModelValue'
  | 'commitClaudeModelSelection'
  | 'effortOptions'
  | 'selectedEffort'
  | 'setSelectedEffort'
> & { children: ReactNode }) {
  const [query, setQuery] = useState('')
  const selected = modelOptions.find((model) => model.value === selectedModelValue)
  const risk =
    activeProvider === 'claude' && selectedPermissionMode === 'bypassPermissions'
      ? 'Bypass permissions'
      : activeProvider === 'claude' && selectedPermissionMode === 'acceptEdits'
        ? 'Accept edits'
        : activeProvider === 'codex' && selectedCodexApproval === 'never'
          ? 'No approvals'
          : activeProvider === 'copilot' && selectedCopilotMode.toLowerCase().includes('autopilot')
            ? 'Autopilot'
            : null
  const matches = modelOptions.filter((model) => (model.displayName + ' ' + model.value).toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Popover onOpenChange={() => setQuery('')}>
      <PopoverTrigger asChild>
        <button type="button" className="brumby-compact-model brumby-hover-control" aria-label="Model and reasoning">
          <ProviderIcon provider={activeProvider} size={16} />
          {risk && <small style={{ color: 'var(--amber)' }}>{risk}</small>}
          <span>{selected?.displayName || selectedModelValue || 'Model'}</span>
          {effortOptions.length > 0 && <small>{selectedEffort === 'auto' ? 'Auto' : effortLabel(selectedEffort)}</small>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="brumby-compact-model-menu" aria-label="Model and reasoning">
        <div className="brumby-compact-model-list">
          <input type="search" placeholder="Search models" aria-label="Search models" value={query} onChange={(event) => setQuery(event.target.value)} />
          {matches.map((model) => (
            <button
              type="button"
              key={model.value}
              aria-pressed={model.value === selectedModelValue}
              title={model.description}
              onClick={() => commitClaudeModelSelection(model.value)}
            >
              <ProviderIcon provider={activeProvider} size={15} />
              {model.displayName}
            </button>
          ))}
          {!matches.length && <p>{modelOptions.length ? 'No matching models' : 'No models available'}</p>}
        </div>
        {effortOptions.length > 0 && (
          <div className="brumby-compact-effort">
            <p>Reasoning</p>
            {(['auto', ...effortOptions] as const).map((level) => (
              <button type="button" key={level} aria-pressed={level === selectedEffort} onClick={() => setSelectedEffort(level)}>
                {level === 'auto' ? 'Auto' : effortLabel(level)}
              </button>
            ))}
          </div>
        )}
        <div className="brumby-compact-model-settings">{children}</div>
      </PopoverContent>
    </Popover>
  )
}

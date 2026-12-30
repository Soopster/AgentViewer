'use client'

import { computeSessionStripStats } from '@/lib/sessionStripStats'
import { useWebViewStyle } from './message-view/webViewStyle'
import { PageMark } from './message-view/PageMark'
import { estimateSessionCostUsd } from '@/lib/analytics'
import { shellUsageStore, shellStopStore } from '@/lib/plugins/shellUsage'
import { runHandleDeleteSession } from './message-view/actions/deleteSession'

import { beginProviderLoading } from '@/lib/providerLoading'
import { visibleTranscriptMessages } from '@/lib/transcriptVisibility'
import { hasReasoningContent } from '@/lib/reasoningDisplay'

import { VoiceInput } from './VoiceInput'

import ContextComposer, { type ContextComposerHandle } from './ContextComposer'
import {
  contextReference,
  contextReferences,
  createContextAttachment,
  projectComposerContext,
  readComposerContext,
  restoreContextAttachments,
  referencedComposerAttachments,
  removeContextReference,
} from '@/lib/composerContext'

import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { readWebReaderSection } from '@/lib/web/readerBootstrap'
import type { ProtocolAgent } from '@/lib/agentProtocol'
import Link from 'next/link'
import { isClaudeComposerPermissionMode } from '@/lib/claudePermissionMode'
import { memo, useState, useRef, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useDeferredValue, useSyncExternalStore } from 'react'
import type {
  ApiMessage,
  SendState,
  ContextUsage,
  SessionInfo,
  SessionModelInfo,
  SessionComposerOptions,
  SendAttachment,
  ReasoningEffortLevel,
} from '@/lib/types'
import { readJsonResponse, readOptionalJsonResponse } from '@/lib/httpResponse'
import {
  buildThreadedMessages,
  buildThreadedMessagesIncremental,
  computeTurnDurationsMs,
  stripToolCallBlocks,
  type IncrementalThreadingCache,
  type ThreadedMessage,
} from '@/lib/threading'
import { measureSync, recordClientPerf } from '@/lib/clientPerf'
import { downloadHtml } from '@/lib/downloadHtml'
import { pathBasename } from '@/lib/projectPaths'
import { getPrimarySessionTag } from '@/lib/sessionTags'
import {
  applyClaudeLiveToolResults,
  extractClaudeStreamToolResults,
  extractClaudeStreamToolInputDelta,
  normalizeClaudeStreamThreadedMessage,
  parseClaudeStreamToolInput,
} from '@/lib/claudeMapper'
import { getSlashCommandSuggestions, filterSlashCommands, normalizeSlashCommandSuggestions, type SlashCommandSuggestion } from '@/lib/slashCommands'
import { getProviderComposer } from '@/lib/providerComposer'
import { isPendingRequestGone, PENDING_REQUEST_GONE_NOTICE } from '@/lib/pendingRequestGone'
import {
  extractCopilotPushedAttachments,
  extractPendingPermission,
  extractPendingPermissions,
  extractPermissionReply,
  permissionMcpServerLabel,
  type PendingPermission,
  type PendingQuestionAnswers,
} from '@/lib/permissions'
import { parseClaudeCommandLifecycle } from '@/lib/claudeCommandLifecycle'
import {
  isResumeDropsTurnRefusal,
  isTransientSendError,
  MAX_TRANSIENT_SEND_RETRIES,
  transientRetryBackoffMs,
  TransientAwareSendError,
  type UsageLimitKind,
} from '@/lib/transientError'
import { respondToChannelPermission, readBridgeConfigFromEnv, type ChannelPermissionRequestEvent } from '@/lib/channelBridge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import dynamic from 'next/dynamic'
import { getPluginCommand, getPluginSurface, isPluginSurfaceId, type PluginSurfaceId } from '@/lib/plugins/catalog'
import { usePublishObservedTranscript } from '@/lib/plugins/observedTranscripts'
import { dispatchPluginCommand, subscribePluginCommands } from '@/lib/plugins/commandBus'
import { usePluginCommands } from '@/lib/plugins/usePluginCommands'
import { useReaderPlugins } from '@/lib/plugins/useReaderPlugins'
import { ReaderPluginHost } from './shell/ReaderPluginHost'
import { ReaderPluginMenu } from './shell/ReaderPluginMenu'
import { createWebTaskControls } from './shell/taskControls'
import type { WebPluginServices } from './shell/pluginTypes'
import { useComposerAccessories } from '@/lib/plugins/useComposerAccessories'
import { webPluginCommands } from './shell/pluginCommands'
import { isPluginEnabled } from '@/lib/plugins/enablement'
import { useDisabledPlugins } from '@/lib/plugins/useDisabledPlugins'
import { codexPromptId, sameUserMessage } from '@/lib/composerTranscript'
import { createComposerSessions, useComposerSessionSelect, useComposerSessionState } from '@/lib/composerSessions'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import {
  ArrowUp,
  ChartNetwork,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Clock3,
  FileCode2,
  Filter,
  Fullscreen,
  GitBranch,
  LoaderCircle,
  Maximize2,
  Minimize2,
  MonitorUp,
  PanelLeft,
  PanelRight,
  Paperclip,
  Plug,
  Radio,
  RotateCcw,
  Search,
  Square,
  Terminal,
  TriangleAlert,
  X,
} from 'lucide-react'
import MessageItem, {
  MessageDensityProvider,
  ViewModeProvider,
  DiffStyleProvider,
  DiffOptionsProvider,
  type MessageDensity,
  type WebViewMode,
} from './MessageItem'
import { useChannelBridge } from './useChannelBridge'
import { useIdeBridge } from './useIdeBridge'
import type { PierreDiffStyle } from './PierreDiffView'
import {
  DEFAULT_DIFF_OPTIONS,
  QuestionAnswerComposerContext,
  DiffCommentComposerContext,
  TaskActiveFormsContext,
  buildTaskActiveFormsForWeb,
  streamMessageHasContent,
  type DiffOptions,
} from './messageItemShared'
import ProviderIcon from './ProviderIcon'
import BranchSwitcher from './BranchSwitcher'
import { buildTaskRegistry, buildTaskRegistryFromCodexPlan, buildTaskRegistryFromTodos } from '@/lib/taskRegistry'
import type { MessageVisualizerRow } from './MessageSessionVisualizer'
import { getContinueInCliCommand } from '@/lib/cliContinue'
import { commandResultExpectsTranscript, isNativeComposerCommandText } from '@/lib/composerCommands'
import { deliverComposerSteer } from '@/lib/composerSteering'
import { type WebComposerQueueDurability } from '@/lib/webComposerQueue'
import { deriveComposerRuntimeState } from '@/lib/composerRuntimeState'
import type { GitSummary } from '@/lib/gitProvider'
import {
  clearComposerQueueTarget,
  createComposerQueueItemId,
  mergeComposerAttachments,
  removeComposerQueueItem,
  restoreComposerDraftPayload,
  selectComposerQueueTarget,
} from '@/lib/composerAttachments'
import CodeThemeToggle from './CodeThemeToggle'
import RenderFontToggle from './RenderFontToggle'
import { applyColorTreatment, DEFAULT_COLOR_TREATMENT, getCurrentColorTreatment, subscribeColorTreatment, type ColorTreatment } from '@/lib/colorTreatment'
import TabBar from './TabBar'
import {
  appendTimelineRowLayout,
  indexTimelineRows,
  buildTimelineRowLayout,
  computeTimelineScrollCompensation,
  edgeRowScrollShift,
  findTimelineScrollAnchor,
  heldTimelineScrollAnchor,
  scrollTopBeforeClamp,
  type TimelineMeasurementChange,
  type TimelineRowLayout,
  type TimelineScrollAnchor,
} from '@/lib/timelineVirtualizer'
import type {
  ComposerDraft,
  QueuedWebSend,
  PendingMessageBaseline,
  TimelineRow,
  TimelineEstimateBucket,
  TimelineEstimateCalibration,
  ActiveTranscriptFilter,
  Props,
  CopilotContextTier,
  FailedSend,
  RewindPreview,
  RollbackPreview,
  SteeredSendEntry,
  LiveToolActivity,
  MentionResult,
  TimelineEstimateSample,
} from './message-view/types'
import {
  writeLocalStorageValue,
  readLocalStorageValue,
  readPersistedSentHistory,
  COMPOSER_DRAFT_SAVE_DEBOUNCE_MS,
  SCROLL_IDLE_MS,
  WHEEL_SCROLL_COMPENSATION_MS,
  PROGRAMMATIC_SCROLL_SUPPRESSION_MS,
  TIMELINE_TARGET_TOP_GUTTER_PX,
  AWAITING_PERSISTED_TURN_TIMEOUT_MS,
  SENT_HISTORY_MAX,
  writePersistedSentHistory,
  STREAM_STALL_MS,
  TRANSCRIPT_FILTERS,
  TRANSCRIPT_FILTER_LABELS,
} from './message-view/constants'
import { extractTextContent } from './message-view/liveStream'
import { LIVE_THINKING_UUID_PREFIX } from '@/lib/liveTurnFeed'
import { revealedMessage } from '@/lib/liveReveal'
import {
  withProviderQuery,
  isDurableSessionMessage,
  sessionMessageFingerprint,
  messagesChangedSinceBaseline,
  buildJoinedTurnBaseline,
  buildPendingMessageBaseline,
  retargetPendingMessageBaseline,
  threadedMessageKey,
  threadedMessageEqual,
} from './message-view/threadedCompare'
import { estimateTimelineRowHeight, timelineEstimateBucket, calibratedTimelineRowHeight } from './message-view/heightEstimate'
import {
  timelineRowMatchesTranscriptFilters,
  timelineRowSearchText,
  groupAgentsToolRows,
  decorateStreamTurnLandmarks,
  resolveTimelineTargetMessageId,
  rowContainsMessage,
} from './message-view/timelineRows'
import { OpenCodeTodosBanner } from './message-view/OpenCodeTodosBanner'
import { VirtualTimelineRow } from './message-view/VirtualTimelineRow'
import { PlanApprovalCard } from './message-view/PlanApprovalCard'
import { AskUserQuestionPicker } from './message-view/AskUserQuestionPicker'
import {
  normalizeSelectValue,
  gitSummariesMatch,
  detectMentionAtCursor,
  LiveSpinner,
  ComposerStatusBanner,
  effortLabel,
  composerPopoverStyle,
  composerPopoverHintStyle,
  composerPopoverItemStyle,
  ComposerContextUsageRing,
} from './message-view/composerUi'
import {
  getWebComposerQueueStore,
  composerDraftStorageKey,
  readComposerDraft,
  writeComposerDraft,
  permissionDenialReason,
  attachmentImagePreviewSrc,
  attachmentDisplayName,
} from './message-view/composerStorage'
import { WEB_TOOLBAR_PLUGIN_COMMANDS, DiffReviewMode, compactNativeSelectClassName, PierrePatchDiffView, PluginSurfaceHost } from './message-view/lazyPanels'
import { webSchedules } from './shell/schedulesService'
import { ComposerShell } from './message-view/ComposerShell'
import { CollapsedComposerBar } from './message-view/CollapsedComposerBar'
import { HistoryContext } from './message-view/HistoryGap'
import { TimelineBody } from './message-view/TimelineBody'
import { TranscriptFilterToggle } from './message-view/TranscriptFilterToggle'
import { SessionPrBar } from './github/SessionPrBar'
import { MessageViewTopBar } from './message-view/MessageViewTopBar'
import { followWhileRunning, leaveWhenUnseen } from './message-view/effects/joinTurn'
import { runSendMessage, runJoinTurn, type SendMessageContext } from './message-view/actions/sendMessage'
import {
  runHandleKeyDown,
  runCancelSend,
  runIngestFileAttachments,
  runPrewarmComposer,
  runInsertMention,
  runInsertPromptText,
} from './message-view/actions/composer'
import { runRespondToPermission, runRespondToQuestion } from './message-view/actions/permissions'
import {
  runHandleExport,
  runHandleRewind,
  runHandleRollbackPreview,
  runHandleApplyRewind,
  runHandleApplyRollback,
  runHandleForkFromMessage,
  runRunSessionAction,
  runToggleBookmark,
  runHandleJumpToMessage,
  runHandleVisualizerSelectMessage,
} from './message-view/actions/sessionActions'
import { runBackgroundClaudeTasks } from './message-view/actions/claude'
import { runBridgePersistEffect, runBridgeLoadEffect, runBridgePermissionsEffect, runBridgeEntriesEffect } from './message-view/effects/bridge'
import { useLiveSlashCommands } from './message-view/useLiveSlashCommands'
import {
  runMentionSearchEffect,
  runQueuedSendsEffect,
  runDraftFlushEffect,
  runComposerOptionsEffect,
  runQueueHydrateEffect,
} from './message-view/effects/composer'
import {
  runReattachRunningEffect,
  runOptimisticTextTimeoutEffect,
  runOptimisticTextEffect,
  runSessionResetEffect,
  runGitSummaryEffect,
  runPanelPreferencesEffect,
} from './message-view/effects/session'
import { useTimelineRowsGroup } from './message-view/slices/timelineRows'
import { useActiveToolCountGroup } from './message-view/slices/activeToolCount'
import { useIngestFileAttachmentsGroup } from './message-view/slices/ingestFileAttachments'
import { useRemoveQueuedSendGroup } from './message-view/slices/removeQueuedSend'
import { useMarkProgrammaticTimelineScrollGroup } from './message-view/slices/markProgrammaticTimelineScroll'
import { useBuildBookmarkMetaGroup } from './message-view/slices/buildBookmarkMeta'
import { useFlushLiveAssistantTextGroup } from './message-view/slices/flushLiveAssistantText'
import { useAutoFollowRefGroup } from './message-view/slices/autoFollowRef'
import { useScrollRafRefGroup } from './message-view/slices/scrollRafRef'
import { useTurnProducedOutputRefGroup } from './message-view/slices/turnProducedOutputRef'
import { useBridgeTranscriptEntriesGroup } from './message-view/slices/bridgeTranscriptEntries'
import { useIdeBridgeOpenGroup } from './message-view/slices/ideBridgeOpen'
import { useHistoryIndexGroup } from './message-view/slices/historyIndex'
import { useLiveAssistantTextGroup } from './message-view/slices/liveAssistantText'
import { usePluginOverlayGroup } from './message-view/slices/pluginOverlay'
import { useComposerAttachments } from './message-view/slices/useComposerAttachments'
import { useSessionHistoryActions } from './message-view/slices/useSessionHistoryActions'
import { useMessageViewPanels } from './message-view/slices/useMessageViewPanels'
import { useActiveQueuedSendsGroup } from './message-view/slices/activeQueuedSends'
import { useInputTextGroup } from './message-view/slices/inputText'
import { useTeamAttentionGroup } from './message-view/slices/teamAttention'
import { useLazyRef } from './message-view/liveHelpers'
import { LIVE_STATUS_UUID, liveAssistantBlocks, type LiveRowSource } from './message-view/liveContent'

function MessageViewInner({
  hideCoordinator = false,
  onInspectTeammate,
  messages,
  loading,
  transcriptError,
  onRetryTranscript,
  earlierHistory,
  session,
  targetMessageId,
  targetMessageRequestId = 0,
  projectView,
  onFork,
  onDelete,
  openTabs,
  pinnedTabKeys,
  selectedTabId,
  onSelectTab,
  onCloseTab,
  onOpenSession,
  onNavigateSession,
  composerInsertRequest,
  onComposerInsertConsumed,
  openCodeTodos,
  codexPlan,
  codexExternalWriter,
  onOpenGit,
  maximized = false,
  onToggleMaximized,
  onEnterFullscreen,
  rightPanelOpen,
  onToggleRightPanel,
}: Props) {
  const {
    teamAttention,
    updateTeamAttention,
    hasTeam,
    updateHasTeam,
    setComposerDock,
    composerTab,
    returnToChat,
    composerSessions,
    composerOwnerKey,
    activeWebComposerOwnerRef,
  } = useTeamAttentionGroup({
    session,
  })
  useLayoutEffect(() => {
    activeWebComposerOwnerRef.current = composerOwnerKey
  }, [composerOwnerKey])
  const composerAccessories = useComposerAccessories('web', composerOwnerKey)
  const readerOwner = projectView ? `project:${projectView.key}` : session ? sessionIdentityKey(session) : null
  const readerPlugins = useReaderPlugins(readerOwner, !!session && !projectView)
  const {
    inputText,
    setInputText,
    sendState,
    setSendState,
    sendError,
    setSendError,
    livePromptSuggestion,
    setLivePromptSuggestion,
    liveStatus,
    setLiveStatus,
    taskBudgetTokens,
    setTaskBudgetTokens,
    enableWorkflow,
    setEnableWorkflow,
    fastMode,
    setFastMode,
    setLiveSubagentText,
    contextUsage,
    setContextUsage,
    sessionInfo,
    setSessionInfo,
    composerGitSummary,
    setComposerGitSummary,
    branchSwitcherOpen,
    setBranchSwitcherOpen,
    availableModels,
    setAvailableModels,
    modelsLoading,
    setModelsLoading,
    selectedModel,
    setSelectedModel,
    selectedEffort,
    setSelectedEffort,
    selectedCopilotContextTier,
    setSelectedCopilotContextTier,
    composerOptions,
    setComposerOptions,
    selectedAgent,
    setSelectedAgent,
    selectedCopilotMode,
    setSelectedCopilotMode,
    selectedPermissionMode,
    setSelectedPermissionMode,
    selectedCodexApproval,
    setSelectedCodexApproval,
    queuedSends,
    setQueuedSends,
    queuedSendsRef,
    composerQueueStorageReady,
    setComposerQueueStorageReady,
    composerQueueDurability,
    setComposerQueueDurability,
    composerQueueCommitCounterRef,
    composerQueueClaimInFlightRef,
    composerQueueMountedRef,
    commitQueuedSends,
  } = useInputTextGroup({
    composerSessions,
    composerOwnerKey,
  })
  useEffect(
    () =>
      runQueueHydrateEffect({
        composerQueueMountedRef,
        queuedSendsRef,
        setQueuedSends,
        setComposerQueueDurability,
        setComposerQueueStorageReady,
      }),
    [],
  )
  const composerQueueTargetKey = session ? sessionIdentityKey(session) : null
  const composerQueueTargetKeyRef = useRef(composerQueueTargetKey)
  useLayoutEffect(() => {
    composerQueueTargetKeyRef.current = composerQueueTargetKey
  }, [composerQueueTargetKey])
  const { activeQueuedSends, steeredNotice, setSteeredNotice, failedSend, setFailedSend } = useActiveQueuedSendsGroup({
    queuedSends,
    composerQueueTargetKey,
    composerSessions,
    composerOwnerKey,
  })
  const { attachments, setAttachments, attachmentType, setAttachmentType, attachmentPath, setAttachmentPath, attachmentPanelOpen, setAttachmentPanelOpen } =
    useComposerAttachments(composerSessions, composerOwnerKey)
  const {
    rewindTargetId,
    setRewindTargetId,
    rollbackTurns,
    setRollbackTurns,
    resumeFromMessageId,
    setResumeFromMessageId,
    previewingRewind,
    setPreviewingRewind,
    applyingRewind,
    setApplyingRewind,
    rewindPreview,
    setRewindPreview,
    rollbackPreview,
    setRollbackPreview,
    forking,
    setForking,
    forkingMessageId,
    setForkingMessageId,
  } = useSessionHistoryActions()
  const { preferencesHydrated, setPreferencesHydrated, showVisualizer, setShowVisualizer } = useMessageViewPanels()
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:messageVisualizer', showVisualizer ? 'true' : 'false')
  }, [preferencesHydrated, showVisualizer])
  const [showReviewMode, setShowReviewMode] = useState(false)
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:diffReviewMode', showReviewMode ? 'true' : 'false')
  }, [preferencesHydrated, showReviewMode])
  const [transcriptFilters, setTranscriptFilters] = useState<ActiveTranscriptFilter[]>([])
  const [transcriptSearch, setTranscriptSearch] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const deferredTranscriptSearch = useDeferredValue(transcriptSearch)
  // Bookmarked message uuids for the active session (local-only, mirrored via
  // /api/sessions/[id]/bookmarks). bookmarkIdsRef keeps the toggle callback
  // stable without re-creating it on every bookmark change.
  const [bookmarkIds, setBookmarkIds] = useState<Set<string>>(() => new Set())
  const bookmarkIdsRef = useRef<Set<string>>(bookmarkIds)
  useLayoutEffect(() => {
    bookmarkIdsRef.current = bookmarkIds
  }, [bookmarkIds])
  const [bookmarksOnly, setBookmarksOnly] = useState(false)
  const [tabTools, setTabTools] = useState<HTMLDivElement | null>(null)
  const [mobileSidebar, setMobileSidebar] = useState(false)
  const viewStyle = useWebViewStyle()
  const [viewMode, setViewMode] = useState<WebViewMode>('conversation')
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:viewMode', viewMode)
    rowHeightsRef.current.clear()
    timelineEstimateCalibrationRef.current.clear()
    timelineEstimateSamplesRef.current.clear()
    timelineEstimateCalibrationFrozenRef.current = false
    setRowMeasurementVersion((version) => version + 1)
    setPersistedMeasurementVersion((version) => version + 1)
  }, [preferencesHydrated, viewMode])
  const cardFilter = viewStyle.cardFilter ?? (viewMode === 'stream' ? 'no-system' : viewMode === 'continue' ? 'prose' : 'all')
  const showTools = cardFilter !== 'prose' && cardFilter !== 'prompts' && viewStyle.showToolCalls !== false
  const [density, setDensity] = useState<MessageDensity>('balanced')
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:density', density)
    rowHeightsRef.current.clear()
    timelineEstimateCalibrationRef.current.clear()
    timelineEstimateSamplesRef.current.clear()
    timelineEstimateCalibrationFrozenRef.current = false
    setRowMeasurementVersion((version) => version + 1)
    setPersistedMeasurementVersion((version) => version + 1)
  }, [density, preferencesHydrated])
  // Document-level preference (applies via [data-color-treatment] CSS in
  // globals.css, not component state) — same external-store pattern as
  // RenderFontToggle, just read inline here instead of a separate popover.
  const colorTreatment = useSyncExternalStore<ColorTreatment>(subscribeColorTreatment, getCurrentColorTreatment, () => DEFAULT_COLOR_TREATMENT)
  const [timelineWidth, setTimelineWidth] = useState<'centered' | 'full'>('centered')
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:timelineWidth', timelineWidth)
    // Width changes rewrap every row: measured heights are stale.
    rowHeightsRef.current.clear()
    timelineEstimateCalibrationRef.current.clear()
    timelineEstimateSamplesRef.current.clear()
    timelineEstimateCalibrationFrozenRef.current = false
    setRowMeasurementVersion((version) => version + 1)
    setPersistedMeasurementVersion((version) => version + 1)
  }, [preferencesHydrated, timelineWidth])
  const [stickyHeaders, setStickyHeaders] = useState(false)
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:stickyHeaders', stickyHeaders ? 'true' : 'false')
  }, [preferencesHydrated, stickyHeaders])
  const [diffStyle, setDiffStyle] = useState<PierreDiffStyle>('stacked')
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:diffStyle', diffStyle)
  }, [diffStyle, preferencesHydrated])
  const [diffOptions, setDiffOptions] = useState<DiffOptions>(DEFAULT_DIFF_OPTIONS)
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:diffChangeStyle', diffOptions.changeStyle)
    writeLocalStorageValue('brumby:diffInlineStyle', diffOptions.inlineDiffStyle)
    writeLocalStorageValue('brumby:diffShowBackgrounds', String(diffOptions.showBackgrounds))
    writeLocalStorageValue('brumby:diffWrap', String(diffOptions.wrap))
    writeLocalStorageValue('brumby:diffShowLineNumbers', String(diffOptions.showLineNumbers))
    writeLocalStorageValue('brumby:diffShowHunkHeaders', String(diffOptions.showHunkHeaders))
  }, [diffOptions, preferencesHydrated])
  const [composerCollapsed, setComposerCollapsed] = useState(false)
  useEffect(
    () =>
      runPanelPreferencesEffect({
        setShowVisualizer,
        setShowReviewMode,
        setViewMode,
        setDensity,
        setTimelineWidth,
        setStickyHeaders,
        setDiffStyle,
        setDiffOptions,
        setComposerCollapsed,
        setPreferencesHydrated,
      }),
    [],
  )
  useEffect(() => {
    if (!preferencesHydrated) return
    writeLocalStorageValue('brumby:composerCollapsed', composerCollapsed ? 'true' : 'false')
  }, [composerCollapsed, preferencesHydrated])
  const {
    pluginOverlay,
    setPluginOverlay,
    disabledPlugins,
    teammatesTab,
    teammatesServices,
    exporting,
    setExporting,
    deleting,
    setDeleting,
    cliPopoverOpen,
    setCliPopoverOpen,
    cliPopoverRef,
    viewDropdownOpen,
    setViewDropdownOpen,
    viewDropdownRef,
    actionsDropdownOpen,
    setActionsDropdownOpen,
    actionsDropdownRef,
    sessionActionLoading,
    setSessionActionLoading,
    sessionActionError,
    setSessionActionError,
    sessionActionNotice,
    setSessionActionNotice,
    optimisticContextText,
    setOptimisticContextText,
    optimisticUserText,
    setOptimisticUserText,
    steeredUserTexts,
    setSteeredUserTexts,
    steeredUserTextsRef,
  } = usePluginOverlayGroup({
    session,
    hideCoordinator,
    onOpenSession,
    onInspectTeammate,
    returnToChat,
    updateTeamAttention,
    updateHasTeam,
    composerSessions,
    composerOwnerKey,
  })
  useEffect(() => {
    steeredUserTextsRef.current = steeredUserTexts
  }, [steeredUserTexts])
  const [backgroundingTasks, setBackgroundingTasks] = useState(false)
  // True from when the user hits stop until the interrupted turn's partial
  // output reconciles (or the awaitingPersistedTurn escape hatch fires). Lets
  // the composer show a definite "Interrupting…" instead of snapping to idle
  // while the agent is still wrapping up server-side.
  const [interrupting, setInterrupting] = useComposerSessionState(composerSessions, composerOwnerKey, 'interrupting', false)
  // Reattach: a turn is running server-side that this client does NOT own (it
  // was started before a navigation/reload — turns keep running via
  // detachOnClientAbort). Detected by polling /running while we're otherwise
  // idle. When set, the composer reflects the live turn (stop button, steer on
  // send) and the persisted poll surfaces output until the turn finishes.
  const [reattachedRunning, setReattachedRunning] = useComposerSessionState(composerSessions, composerOwnerKey, 'reattachedRunning', false)
  const [runningProbeReadyKey, setRunningProbeReadyKey] = useState<string | null>(null)
  const reattachedRunningRef = composerSessions.ref(composerOwnerKey, 'reattachedRunningRef', false)
  useEffect(() => {
    reattachedRunningRef.current = reattachedRunning
  }, [reattachedRunning])
  const {
    setLiveReply,
    liveReasoningText,
    setLiveReasoningText,
    hasLiveText,
    hasLiveReasoning,
    setLiveThinkingTokens,
    liveToolActivities,
    setLiveToolActivities,
    liveThreadedMessages,
    setLiveThreadedMessages,
    pendingPermissions,
    setPendingPermissions,
    awaitingPersistedTurn,
    setAwaitingPersistedTurn,
    autoFollow,
    setAutoFollow,
    scrollPosition,
    commitTimelineScrollTop,
    commitTimelineScrollTopIfDrifted,
    timelineViewportHeight,
    setTimelineViewportHeight,
    timelineHeightOverride,
    setTimelineHeightOverride,
    rowMeasurementVersion,
    setRowMeasurementVersion,
    persistedMeasurementVersion,
    setPersistedMeasurementVersion,
    highlightedMessageId,
    setHighlightedMessageId,
    sentHistory,
    setSentHistory,
    sentHistoryRef,
  } = useLiveAssistantTextGroup({
    composerSessions,
    composerOwnerKey,
  })
  useLayoutEffect(() => {
    sentHistoryRef.current = sentHistory
  }, [sentHistory])
  const {
    historyIndex,
    setHistoryIndex,
    draftBeforeHistoryRef,
    mentionQuery,
    setMentionQuery,
    mentionResults,
    setMentionResults,
    mentionActiveIndex,
    setMentionActiveIndex,
    mentionAbortRef,
    mentionItemRefs,
    canUseChannelBridge,
    channelBridge,
    channelBridgeRef,
    acquireChannelBridgeView,
  } = useHistoryIndexGroup({
    projectView,
    session,
  })
  useLayoutEffect(() => {
    channelBridgeRef.current = channelBridge
  }, [channelBridge])
  const { canUseIdeBridge, ideBridge, ideBridgeRef, acquireIdeBridgeView } = useIdeBridgeOpenGroup({
    projectView,
    session,
  })
  useLayoutEffect(() => {
    ideBridgeRef.current = ideBridge
  }, [ideBridge])
  const {
    bridgeTranscriptEntries,
    setBridgeTranscriptEntries,
    persistedBridgeCountRef,
    slashOpen,
    setSlashOpen,
    slashActiveIndex,
    setSlashActiveIndex,
    slashItemRefs,
    liveSlashCommands,
    setLiveSlashCommands,
    textareaRef,
    composerPrewarmInFlightRef,
    isComposingRef,
    timelineRef,
    timelineContentRef,
    abortControllerRef,
    activeTurnRequestIdRef,
    inputTextRef,
    suppressDraftSaveRef,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    pushedCopilotAttachmentsRef,
  } = useBridgeTranscriptEntriesGroup({
    composerSessions,
    composerOwnerKey,
    inputText,
  })
  const {
    turnProducedOutputRef,
    transientRetryCountRef,
    transientRetryTimerRef,
    pendingSendOnModelsReadyRef,
    pendingMessageBaselineRef,
    liveTurnSessionHandoffRef,
    pendingLiveReplyRef,
    liveAssistantFlushFrameRef,
  } = useTurnProducedOutputRefGroup({
    composerSessions,
    composerOwnerKey,
  })
  // Reasoning shares the assistant flush frame (one RAF flushes both buffers).
  const pendingLiveReasoningTextRef = composerSessions.ref<string | null>(composerOwnerKey, 'pendingLiveReasoningTextRef', null)
  // Ref-backed source of truth for per-subagent streamed text. Deltas mutate
  // this ref and a single RAF flushes a fresh snapshot into state, so a burst
  // of subagent tokens collapses to one render of the card that shows them.
  const liveSubagentTextRef = composerSessions.ref<Record<string, string>>(composerOwnerKey, 'liveSubagentTextRef', {})
  const liveSubagentFlushFrameRef = composerSessions.ref<number | null>(composerOwnerKey, 'liveSubagentFlushFrameRef', null)
  const rowHeightsRef = useLazyRef(() => new Map<string, number>())
  const timelineEstimateCalibrationRef = useLazyRef(() => new Map<TimelineEstimateBucket | 'all', TimelineEstimateCalibration>())
  const timelineEstimateSamplesRef = useLazyRef(() => new Map<string, TimelineEstimateSample>())
  // Recalibrate during initial settling, then keep estimates stable once the
  // user starts manipulating the scrollbar.
  const timelineEstimateCalibrationFrozenRef = useRef(false)
  const rowLayoutRef = useLazyRef<TimelineRowLayout>(() => buildTimelineRowLayout([], new Map(), estimateTimelineRowHeight))
  const threadedCacheRef = useLazyRef(() => new Map<string, ThreadedMessage>())
  const prevThreadingRef = useRef<IncrementalThreadingCache | null>(null)
  // Last taskActiveForms Map, reused when contents are unchanged so the context
  // value identity stays stable across idle polls.
  const taskActiveFormsRef = useLazyRef(() => new Map<string, string>())
  const pendingRowMeasurementsRef = useLazyRef(() => new Map<string, number>())
  const measurementFrameRef = useRef<number | null>(null)
  const scheduleTimelineMeasurementFlushRef = useRef<() => void>(() => {})
  const pendingTimelineScrollCompensationRef = useRef(0)
  const {
    scrollRafRef,
    programmaticScrollUntilRef,
    wheelScrollCompensationUntilRef,
    timelineHeightOverrideRef,
    activeTimelineScrollAnchorRef,
    pendingTimelineAnchorRestoreRef,
    userScrollingRef,
    userScrollingTimerRef,
    suppressFollowEvalUntilRef,
    followBaselineRef,
  } = useScrollRafRefGroup()
  const {
    autoFollowRef,
    timelineRowsRef,
    handledTargetMessageRequestRef,
    initialScrollDoneRef,
    sessionCapabilities,
    activeProvider,
    cliCommand,
    modelOptions,
    fastAvailable,
    selectedModelValue,
    selectedModelInfo,
    composerAgentOptions,
    composerMentionAgentOptions,
    composerModeOptions,
    effortOptions,
    loadedComposerDraftKey,
    setLoadedComposerDraftKey,
    attachmentReadsRef,
    composerDraftKey,
  } = useAutoFollowRefGroup({
    sessionInfo,
    session,
    availableModels,
    selectedModel,
    composerOptions,
    composerSessions,
    composerOwnerKey,
  })

  useEffect(() => {
    inputTextRef.current = inputText
  }, [inputText])

  useEffect(() => {
    awaitingPersistedTurnRef.current = awaitingPersistedTurn
  }, [awaitingPersistedTurn])
  const {
    flushLiveAssistantTextNow,
    clearLiveAssistantText,
    queueLiveReply,
    queueLiveReasoningText,
    queueLiveSubagentDelta,
    removeLiveSubagentEntry,
    clearLiveSubagentText,
  } = useFlushLiveAssistantTextGroup({
    liveAssistantFlushFrameRef,
    pendingLiveReplyRef,
    setLiveReply,
    pendingLiveReasoningTextRef,
    setLiveReasoningText,
    setLiveThinkingTokens,
    liveSubagentFlushFrameRef,
    setLiveSubagentText,
    liveSubagentTextRef,
  })

  useEffect(() => {
    if (!cliPopoverOpen) return
    function onDown(e: MouseEvent) {
      if (cliPopoverRef.current && !cliPopoverRef.current.contains(e.target as Node)) setCliPopoverOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [cliPopoverOpen])

  useEffect(() => {
    if (!viewDropdownOpen) return
    function onDown(e: MouseEvent) {
      if (viewDropdownRef.current && !viewDropdownRef.current.contains(e.target as Node)) setViewDropdownOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [viewDropdownOpen])

  useEffect(() => {
    if (!actionsDropdownOpen) return
    function onDown(e: MouseEvent) {
      if (actionsDropdownRef.current && !actionsDropdownRef.current.contains(e.target as Node)) setActionsDropdownOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [actionsDropdownOpen])

  // Fire-and-forget push of model/permission changes through the actions
  // route. For warm Claude sessions the server's claudePool applies these
  // live via setModel/setPermissionMode on the persistent Query; for cold
  // sessions it's a no-op and the change still rides on body.{model,
  // permissionMode} of the next /messages/events POST. Either way the next
  // send is correct — this just makes the change visible immediately on
  // warm sessions instead of waiting for the next turn to start.
  const commitClaudeModelSelection = useCallback(
    (nextModel: string) => {
      setSelectedModel(nextModel)
      if (!session || session.provider !== 'claude' || session.isPending) return
      if (!nextModel || nextModel === selectedModel) return
      void fetch(`/api/sessions/${encodeURIComponent(session.sessionId)}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'claude', action: 'setModel', model: nextModel }),
      }).catch(() => {
        /* swallow; next send carries body.model */
      })
    },
    [session, selectedModel, setSelectedModel],
  )

  const claudePermissionRequest = composerSessions.ref<symbol | null>(composerOwnerKey, 'claudePermissionRequest', null)
  const commitClaudePermissionSelection = useCallback(
    (nextMode: typeof selectedPermissionMode) => {
      setSelectedPermissionMode(nextMode)
      if (!session || session.provider !== 'claude' || session.isPending || nextMode === selectedPermissionMode) return
      const token = Symbol()
      claudePermissionRequest.current = token
      void fetch(`/api/sessions/${encodeURIComponent(session.sessionId)}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'claude', providerInstanceId: session.providerInstanceId, action: 'setPermissionMode', permissionMode: nextMode }),
      })
        .then(async (response) => {
          if (!response.ok) return
          const { result } = await response.json()
          const mode = result?.permissionMode
          if (claudePermissionRequest.current !== token || !isClaudeComposerPermissionMode(mode)) return
          setSelectedPermissionMode((current) => (current === nextMode ? mode : current))
        })
        .catch(() => {
          /* next send carries body.permissionMode */
        })
    },
    [session, selectedPermissionMode, setSelectedPermissionMode, claudePermissionRequest],
  )

  const commitCopilotModeSelection = useCallback(
    (nextMode: string) => {
      setSelectedCopilotMode(nextMode)
      if (!session || session.provider !== 'copilot' || session.isPending) return
      if (nextMode === selectedCopilotMode) return
      void fetch(`/api/sessions/${encodeURIComponent(session.sessionId)}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'copilot', action: 'setMode', mode: nextMode }),
      }).catch(() => {
        /* swallow; next send carries body.mode */
      })
    },
    [session, selectedCopilotMode, setSelectedCopilotMode],
  )

  // Load session info (git branch, summary, etc.) when session changes
  useEffect(() => {
    if (!session) {
      setSessionInfo(null)
      return
    }
    let cancelled = false
    void readWebReaderSection(session, 'info')
      .then((response) => {
        const data = response.body as { info?: SessionInfo } | null
        if (!cancelled && response.ok && data?.info) setSessionInfo(data.info)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session?.provider, session?.providerInstanceId, session?.sessionId, session?.isPending])

  const composerWorkingDirectory = sessionInfo?.cwd ?? session?.cwd ?? null
  useEffect(() => {
    setBranchSwitcherOpen(false)
  }, [composerWorkingDirectory])

  const handleComposerBranchSwitched = useCallback(
    (summary: GitSummary) => {
      setComposerGitSummary(summary)
      setSessionInfo((current) => (current ? { ...current, gitBranch: summary.branch } : current))
    },
    [setSessionInfo],
  )

  useEffect(
    () =>
      runGitSummaryEffect({
        composerWorkingDirectory,
        setComposerGitSummary,
      }),
    [composerWorkingDirectory],
  )

  const loadSlashCommands = useLiveSlashCommands(session, setLiveSlashCommands)
  // A warm session answers for its commands itself, so they are asked for after it.
  const prewarmComposer = useCallback(
    () =>
      loadSlashCommands(
        runPrewarmComposer({
          session,
          selectedEffort,
          selectedModel,
          composerPrewarmInFlightRef,
        }),
      ),
    [loadSlashCommands, selectedEffort, selectedModel, session?.cwd, session?.isPending, session?.provider, session?.sessionId],
  )

  // A session switched to from the keyboard keeps the focus, so nothing was focused to ask for them.
  useEffect(() => {
    if (slashOpen) loadSlashCommands()
  }, [slashOpen, loadSlashCommands, session?.sessionId])

  useEffect(() => {
    // Resuming an existing provider session can advance its activity timestamp
    // without a turn. Browsing must stay read-only; warm existing sessions only
    // when the user engages the composer. New sessions have no activity to move.
    if (session?.isPending) prewarmComposer()
  }, [prewarmComposer, session?.isPending])

  // Load message bookmarks for the active session. Reset the "bookmarks only"
  // filter on every session switch so a stale focus doesn't carry over.
  useEffect(() => {
    setBookmarksOnly(false)
    if (!session || session.isPending) {
      setBookmarkIds(new Set())
      return
    }
    let cancelled = false
    void readWebReaderSection(session, 'bookmarks')
      .then((response) => {
        const data = response.body as { ids?: string[] } | null
        if (cancelled || !response.ok || !Array.isArray(data?.ids)) return
        setBookmarkIds(new Set(data.ids))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session?.provider, session?.providerInstanceId, session?.sessionId, session?.isPending])
  const { toggleBookmark, refreshSessionModels } = useBuildBookmarkMetaGroup({
    timelineRowsRef,
    sessionInfo,
    session,
    bookmarkIdsRef,
    setBookmarkIds,
    setModelsLoading,
    setAvailableModels,
    setSelectedCopilotContextTier,
    setSelectedModel,
  })

  useEffect(() => {
    if (!session) {
      setAvailableModels([])
      setModelsLoading(false)
      setSelectedModel('')
      setSelectedEffort('auto')
      setSelectedCopilotContextTier(null)
      return
    }
    refreshSessionModels({ preserveSelection: false })
  }, [session?.provider, session?.sessionId, refreshSessionModels])

  // Claude's /models endpoint no longer resolves currentModel (that required
  // a ~1.4s getContextUsage() control RPC on every session switch — see the
  // comment on readViewSessionModels). Once the transcript we already fetch
  // for display finishes loading, pull the model straight off the last
  // assistant message instead — free, and it's the same data the backend
  // would have derived from a live RPC anyway. Applied once per session
  // switch (not on every later message-array update) so it can't stomp a
  // model the user just picked in the dropdown but hasn't sent yet.
  const appliedModelSessionKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (session?.provider !== 'claude' || !session.sessionId || messages.length === 0) return
    if (appliedModelSessionKeyRef.current === session.sessionId) return
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i]
      if (msg.type !== 'assistant') continue
      const model = (msg.message as Partial<ApiMessage> & { model?: unknown }).model
      if (typeof model === 'string' && model) {
        appliedModelSessionKeyRef.current = session.sessionId
        setSelectedModel(model)
      }
      break
    }
  }, [session?.provider, session?.sessionId, messages])

  useEffect(
    () =>
      runComposerOptionsEffect({
        session,
        setComposerOptions,
        setSelectedAgent,
        setSelectedCopilotMode,
      }),
    [session?.provider, session?.providerInstanceId, session?.sessionId, session?.isPending],
  )

  useEffect(() => {
    if (selectedEffort === 'auto') return
    if (!effortOptions.includes(selectedEffort)) {
      setSelectedEffort('auto')
    }
  }, [effortOptions, selectedEffort])

  useEffect(() => {
    if (activeProvider !== 'copilot') {
      if (selectedCopilotContextTier !== null) setSelectedCopilotContextTier(null)
      return
    }
    if (selectedCopilotContextTier === 'long_context' && !selectedModelInfo?.supportsLongContext) {
      setSelectedCopilotContextTier('default')
    }
  }, [activeProvider, selectedCopilotContextTier, selectedModelInfo])

  useEffect(() => {
    if (activeProvider !== 'opencode' && attachmentType === 'agent') {
      setAttachmentType('file')
    }
  }, [activeProvider, attachmentType])

  // Reset what belongs to the session left. In the layout phase, and declared
  // before the first-scroll effect: a session shown from memory places itself at
  // its end in the same commit, and a later reset would undo that.
  useLayoutEffect(
    () =>
      runSessionResetEffect({
        liveTurnSessionHandoffRef,
        session,
        sendInFlightRef,
        awaitingPersistedTurnRef,
        setContextUsage,
        setSessionActionError,
        setSessionActionNotice,
        setResumeFromMessageId,
        setRewindPreview,
        setRollbackPreview,
        setAttachments,
        setAttachmentPath,
        setSelectedEffort,
        setSelectedAgent,
        setSelectedCopilotMode,
        setComposerOptions,
        setPendingPermissions,
        setOptimisticUserText,
        setSteeredUserTexts,
        clearLiveAssistantText,
        setLiveToolActivities,
        setLiveThreadedMessages,
        clearLiveSubagentText,
        setAwaitingPersistedTurn,
        setSendState,
        setSendError,
        setFailedSend,
        setAutoFollow,
        commitTimelineScrollTop,
        setTimelineViewportHeight,
        rowHeightsRef,
        timelineEstimateCalibrationRef,
        timelineEstimateSamplesRef,
        timelineEstimateCalibrationFrozenRef,
        threadedCacheRef,
        prevThreadingRef,
        pendingRowMeasurementsRef,
        pendingTimelineScrollCompensationRef,
        measurementFrameRef,
        timelineHeightOverrideRef,
        wheelScrollCompensationUntilRef,
        activeTimelineScrollAnchorRef,
        pendingTimelineAnchorRestoreRef,
        setTimelineHeightOverride,
        setRowMeasurementVersion,
        setPersistedMeasurementVersion,
        pendingMessageBaselineRef,
        initialScrollDoneRef,
        followBaselineRef,
      }),
    [clearLiveAssistantText, commitTimelineScrollTop, composerOwnerKey],
  )

  useEffect(() => {
    suppressDraftSaveRef.current = true
    const draft = loadedComposerDraftKey === composerDraftKey ? { text: inputTextRef.current, attachments } : readComposerDraft(composerDraftKey)
    setInputText(draft.text)
    inputTextRef.current = draft.text
    setAttachments(draft.attachments)
    setLoadedComposerDraftKey(composerDraftKey)

    window.requestAnimationFrame(() => {
      suppressDraftSaveRef.current = false
    })
  }, [composerDraftKey])

  const autoFocusedSessionsRef = useLazyRef(() => new Set<string>())

  // Draft saves are debounced: a synchronous localStorage write (plus
  // JSON.stringify) on every keystroke is measurable main-thread jank, and the
  // draft only needs to survive tab/session switches. The latest value sits in
  // pendingComposerDraftRef (with the key it belongs to, so a session switch
  // flushes under the OLD key); flushes happen at the trailing edge, on
  // draft-key change, on unmount, and on pagehide.
  const pendingComposerDraftRef = useRef<{ key: string | null; draft: ComposerDraft } | null>(null)
  const composerDraftTimerRef = useRef<number | null>(null)
  const flushComposerDraft = useCallback(() => {
    if (composerDraftTimerRef.current != null) {
      window.clearTimeout(composerDraftTimerRef.current)
      composerDraftTimerRef.current = null
    }
    const pending = pendingComposerDraftRef.current
    pendingComposerDraftRef.current = null
    if (pending) writeComposerDraft(pending.key, pending.draft)
  }, [])

  useEffect(() => {
    if (suppressDraftSaveRef.current) return
    pendingComposerDraftRef.current = { key: composerDraftKey, draft: { text: inputText, attachments } }
    // Trailing debounce: reset the timer on every change so the write lands
    // once typing pauses. Staleness is bounded by the flush-on-unmount /
    // key-change / pagehide paths below.
    if (composerDraftTimerRef.current != null) window.clearTimeout(composerDraftTimerRef.current)
    composerDraftTimerRef.current = window.setTimeout(() => {
      composerDraftTimerRef.current = null
      flushComposerDraft()
    }, COMPOSER_DRAFT_SAVE_DEBOUNCE_MS)
  }, [attachments, composerDraftKey, flushComposerDraft, inputText])

  useEffect(() => {
    // visibilitychange covers mobile tabs backgrounded then killed, which
    // never fire pagehide.
    const flushIfHidden = () => {
      if (document.visibilityState === 'hidden') flushComposerDraft()
    }
    window.addEventListener('pagehide', flushComposerDraft)
    document.addEventListener('visibilitychange', flushIfHidden)
    return () => {
      window.removeEventListener('pagehide', flushComposerDraft)
      document.removeEventListener('visibilitychange', flushIfHidden)
      flushComposerDraft()
    }
  }, [composerDraftKey, flushComposerDraft])

  useEffect(
    () =>
      runDraftFlushEffect({
        composerSessions,
        measurementFrameRef,
        scrollRafRef,
        liveAssistantFlushFrameRef,
        liveSubagentFlushFrameRef,
        userScrollingTimerRef,
        pendingTimelineScrollCompensationRef,
        timelineHeightOverrideRef,
        wheelScrollCompensationUntilRef,
        activeTimelineScrollAnchorRef,
        pendingTimelineAnchorRestoreRef,
      }),
    [],
  )

  const captureTimelineScrollAnchor = useCallback((): TimelineScrollAnchor | null => {
    const node = timelineRef.current
    const rows = timelineRowsRef.current
    const layout = rowLayoutRef.current
    if (!node) return findTimelineScrollAnchor(rows, layout, 0)

    const viewportTop = node.getBoundingClientRect().top
    let nearest: TimelineScrollAnchor | null = null
    let nearestDistance = Number.POSITIVE_INFINITY

    for (const candidate of Array.from(node.querySelectorAll<HTMLElement>('.timeline-row[data-timeline-key]'))) {
      const key = candidate.dataset.timelineKey
      if (!key) continue
      const index = layout.indexByKey.get(key)
      if (index == null) continue

      const rect = candidate.getBoundingClientRect()
      if (rect.bottom <= viewportTop) continue
      const distance = Math.max(rect.top - viewportTop, 0)
      if (distance >= nearestDistance) continue

      nearestDistance = distance
      nearest = {
        index,
        key,
        offset: node.scrollTop - layout.tops[index],
      }
      if (distance === 0) break
    }

    return nearest ?? findTimelineScrollAnchor(rows, layout, node.scrollTop)
  }, [])

  const markTimelineUserScrolling = useCallback(() => {
    timelineEstimateCalibrationFrozenRef.current = true
    if (timelineHeightOverrideRef.current == null) {
      const stableHeight = rowLayoutRef.current.totalHeight
      timelineHeightOverrideRef.current = stableHeight
      setTimelineHeightOverride(stableHeight)
    }

    userScrollingRef.current = true
    timelineRef.current?.setAttribute('data-scrolling', '')
    if (userScrollingTimerRef.current != null) {
      window.clearTimeout(userScrollingTimerRef.current)
    }
    userScrollingTimerRef.current = window.setTimeout(() => {
      userScrollingRef.current = false
      userScrollingTimerRef.current = null
      // Capture the exact resting anchor before releasing the height override.
      activeTimelineScrollAnchorRef.current = captureTimelineScrollAnchor()
      timelineHeightOverrideRef.current = null
      pendingTimelineAnchorRestoreRef.current = true
      setTimelineHeightOverride(null)
      const node = timelineRef.current
      if (node) commitTimelineScrollTop(node.scrollTop)
      node?.removeAttribute('data-scrolling')
      scheduleTimelineMeasurementFlushRef.current()
    }, SCROLL_IDLE_MS)
  }, [captureTimelineScrollAnchor, commitTimelineScrollTop])

  // The timeline can mount well after the session is known, so what listens to it
  // follows the node. Keyed on the session, the wheel listener was never added.
  const [timelineNode, setTimelineNode] = useState<HTMLDivElement | null>(null)
  const attachTimeline = useCallback(
    (node: HTMLDivElement | null) => {
      timelineRef.current = node
      setTimelineNode(node)
    },
    [timelineRef],
  )

  useEffect(() => {
    const node = timelineNode
    if (!node) return

    const updateMetrics = () => {
      setTimelineViewportHeight(node.clientHeight)
      commitTimelineScrollTop(node.scrollTop)
    }

    updateMetrics()
    const observer = new ResizeObserver(() => updateMetrics())
    observer.observe(node)
    const handleWheel = (event: WheelEvent) => {
      // Real input takes ownership from programmatic alignment immediately.
      // Otherwise resize-driven tail alignment can keep extending scroll-event
      // suppression while an upward gesture is trying to leave the tail.
      programmaticScrollUntilRef.current = 0
      suppressFollowEvalUntilRef.current = 0
      if (event.deltaY < 0 && node.scrollTop > 0) {
        // A look already waiting for its frame would take the end it was last
        // pinned to for the reader coming back to it.
        followBaselineRef.current = { top: node.scrollTop, height: node.scrollHeight }
        autoFollowRef.current = false
        setAutoFollow(false)
      }
      wheelScrollCompensationUntilRef.current = performance.now() + WHEEL_SCROLL_COMPENSATION_MS
      // Track the input event itself. Anchor compensation also writes
      // scrollTop and temporarily marks resulting scroll events programmatic;
      // relying only on those scroll events allowed the idle timer to expire
      // in the middle of a continuous wheel/trackpad gesture.
      markTimelineUserScrolling()
    }
    node.addEventListener('wheel', handleWheel, { passive: true })
    return () => {
      observer.disconnect()
      node.removeEventListener('wheel', handleWheel)
    }
  }, [commitTimelineScrollTop, markTimelineUserScrolling, timelineNode, session?.sessionId])

  useEffect(() => {
    if (!rewindPreview || rewindPreview.userMessageId === rewindTargetId) return
    setRewindPreview(null)
  }, [rewindPreview, rewindTargetId])
  const {
    markProgrammaticTimelineScroll,
    restoreTimelineScrollAnchor,
    scrollTimelineToBottom,
    toggleLiveFollow,
    handleTimelineScroll,
    scrollMountedTimelineRowIntoView,
  } = useMarkProgrammaticTimelineScrollGroup({
    programmaticScrollUntilRef,
    timelineRef,
    activeTimelineScrollAnchorRef,
    rowLayoutRef,
    suppressFollowEvalUntilRef,
    followBaselineRef,
    commitTimelineScrollTop,
    autoFollow,
    setAutoFollow,
    markTimelineUserScrolling,
    scrollRafRef,
    scheduleTimelineMeasurementFlushRef,
    commitTimelineScrollTopIfDrifted,
    autoFollowRef,
  })

  useLayoutEffect(
    () =>
      runOptimisticTextEffect({
        awaitingPersistedTurn,
        session,
        pendingMessageBaselineRef,
        messages,
        interrupting,
        liveThreadedMessages,
        sendInFlightRef,
        setOptimisticUserText,
        setSteeredUserTexts,
        clearLiveAssistantText,
        setLiveToolActivities,
        setLiveThreadedMessages,
        clearLiveSubagentText,
        awaitingPersistedTurnRef,
        setAwaitingPersistedTurn,
        autoFollow,
        scrollTimelineToBottom,
      }),
    [autoFollow, awaitingPersistedTurn, clearLiveAssistantText, liveThreadedMessages, interrupting, messages, scrollTimelineToBottom, session],
  )

  // Escape hatch for a persisted row that never lands. Without this, a lost or
  // badly delayed write leaves the composer stuck on "Syncing transcript…"
  // indefinitely (the reconcile effect above only resolves on arrival). After a
  // bounded wait we tear down the live overlay and reveal whatever the poll has.
  const replyUnsaved = useEffectEvent(() => {
    const baseline = pendingMessageBaselineRef.current
    return Boolean(
      baseline &&
      !interrupting &&
      liveThreadedMessages.some((message) => message.role === 'assistant') &&
      !messagesChangedSinceBaseline(messages.filter(isDurableSessionMessage), baseline).some((message) => message.type === 'assistant'),
    )
  })
  useEffect(
    () =>
      runOptimisticTextTimeoutEffect({
        replyUnsaved,
        awaitingPersistedTurn,
        setOptimisticUserText,
        setSteeredUserTexts,
        clearLiveAssistantText,
        setLiveToolActivities,
        setLiveThreadedMessages,
        clearLiveSubagentText,
        awaitingPersistedTurnRef,
        setAwaitingPersistedTurn,
        pendingMessageBaselineRef,
      }),
    [awaitingPersistedTurn, clearLiveAssistantText, clearLiveSubagentText],
  )

  // 'Interrupting…' is only meaningful while we're waiting for the interrupted
  // turn to reconcile. Once awaitingPersistedTurn clears (the partial turn
  // landed, or the escape-hatch timeout fired), drop the interrupting flag.
  useEffect(() => {
    if (!awaitingPersistedTurn && interrupting) {
      setInterrupting(false)
    }
  }, [awaitingPersistedTurn, interrupting])

  // Poll for a server-side turn we don't own so we can reattach to it. Runs
  // only while this client is idle (no owned stream); pauses the moment we
  // start/own a turn, and clears as soon as the server reports the turn done.
  useEffect(
    () =>
      runReattachRunningEffect({
        session,
        projectView,
        setReattachedRunning,
        setRunningProbeReadyKey,
        sendInFlightRef,
        awaitingPersistedTurnRef,
        reattachedRunningRef,
        setPendingPermissions,
        pendingMessageBaselineRef,
      }),
    [projectView, session?.provider, session?.providerInstanceId, session?.sessionId],
  )

  const cancelSend = useCallback(
    () =>
      runCancelSend({
        session,
        activeTurnRequestIdRef,
        steeredUserTextsRef,
        setSteeredUserTexts,
        inputTextRef,
        textareaRef,
        setInputText,
        setSessionActionNotice,
        transientRetryTimerRef,
        transientRetryCountRef,
        abortControllerRef,
        sendInFlightRef,
        setSendError,
        setSendState,
        queuedSendsRef,
        composerQueueTargetKey,
        commitQueuedSends,
        setAttachments,
        pendingMessageBaselineRef,
        setInterrupting,
        awaitingPersistedTurnRef,
        setAwaitingPersistedTurn,
        setReattachedRunning,
        optimisticUserText,
        setOptimisticUserText,
        clearLiveAssistantText,
        setLiveToolActivities,
        setLiveThreadedMessages,
        clearLiveSubagentText,
      }),
    [
      clearLiveAssistantText,
      clearLiveSubagentText,
      commitQueuedSends,
      composerQueueTargetKey,
      optimisticUserText,
      session,
      abortControllerRef,
      activeTurnRequestIdRef,
      inputTextRef,
      sendInFlightRef,
      awaitingPersistedTurnRef,
      transientRetryCountRef,
      transientRetryTimerRef,
      pendingMessageBaselineRef,
      steeredUserTextsRef,
      textareaRef,
      setInputText,
      setSendState,
      setSendError,
      setAttachments,
      setOptimisticUserText,
      setSteeredUserTexts,
      setReattachedRunning,
      setLiveThreadedMessages,
      setLiveToolActivities,
      setAwaitingPersistedTurn,
    ],
  )

  const backgroundClaudeTasks = useCallback(
    async () =>
      runBackgroundClaudeTasks({
        session,
        backgroundingTasks,
        setBackgroundingTasks,
        setSessionActionError,
        setSessionActionNotice,
        textareaRef,
      }),
    [backgroundingTasks, session, textareaRef],
  )

  const sendContext = (): SendMessageContext => ({
    session,
    setSendError,
    modelsLoading,
    selectedModel,
    pendingSendOnModelsReadyRef,
    textareaRef,
    inputTextRef,
    attachments,
    attachmentReadsRef,
    channelBridgeRef,
    canUseChannelBridge,
    setInputText,
    setAttachments,
    ideBridgeRef,
    canUseIdeBridge,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    reattachedRunningRef,
    activeTurnRequestIdRef,
    setSteeredNotice,
    steeredUserTextsRef,
    setSteeredUserTexts,
    commitQueuedSends,
    queuedSendsRef,
    transientRetryCountRef,
    turnProducedOutputRef,
    setReattachedRunning,
    pushedCopilotAttachmentsRef,
    selectedEffort,
    sentHistoryRef,
    setSentHistory,
    setHistoryIndex,
    draftBeforeHistoryRef,
    setSendState,
    setFailedSend,
    setInterrupting,
    setOptimisticUserText,
    setOptimisticContextText,
    clearLiveAssistantText,
    setLiveToolActivities,
    setLiveThreadedMessages,
    setLivePromptSuggestion,
    setLiveStatus,
    clearLiveSubagentText,
    setAwaitingPersistedTurn,
    setAutoFollow,
    pendingMessageBaselineRef,
    messages,
    abortControllerRef,
    resumeFromMessageId,
    selectedAgent,
    selectedCopilotMode,
    selectedCopilotContextTier,
    selectedPermissionMode,
    setSelectedPermissionMode,
    taskBudgetTokens,
    enableWorkflow,
    fastMode,
    setFastMode,
    fastAvailable,
    selectedCodexApproval,
    setContextUsage,
    liveTurnSessionHandoffRef,
    composerSessions,
    composerOwnerKey,
    onFork,
    setSessionActionNotice,
    setSelectedCopilotMode,
    setLiveSlashCommands,
    setSessionInfo,
    queueLiveSubagentDelta,
    removeLiveSubagentEntry,
    setPendingPermissions,
    composerQueueTargetKey,
    queueLiveReply,
    queueLiveReasoningText,
    setLiveThinkingTokens,
    flushLiveAssistantTextNow,
    refreshSessionModels,
    setResumeFromMessageId,
    transientRetryTimerRef,
    activeWebComposerOwnerRef,
    composerQueueClaimInFlightRef,
    setQueuedSends,
  })
  const sendMessage = useCallback(
    async (retryOverride?: { text: string; attachments: SendAttachment[]; turnRequestId?: string }) => runSendMessage(sendContext(), retryOverride),
    [
      attachments,
      canUseChannelBridge,
      canUseIdeBridge,
      clearLiveAssistantText,
      clearLiveSubagentText,
      commitQueuedSends,
      composerQueueTargetKey,
      enableWorkflow,
      fastMode,
      fastAvailable,
      flushLiveAssistantTextNow,
      messages,
      modelsLoading,
      onFork,
      queueLiveReply,
      queueLiveReasoningText,
      refreshSessionModels,
      resumeFromMessageId,
      selectedAgent,
      selectedCopilotContextTier,
      selectedCopilotMode,
      selectedCodexApproval,
      selectedEffort,
      selectedModel,
      selectedPermissionMode,
      setSelectedPermissionMode,
      session,
      taskBudgetTokens,
      abortControllerRef,
      activeTurnRequestIdRef,
      inputTextRef,
      sendInFlightRef,
      awaitingPersistedTurnRef,
      pushedCopilotAttachmentsRef,
      turnProducedOutputRef,
      transientRetryCountRef,
      transientRetryTimerRef,
      pendingSendOnModelsReadyRef,
      pendingMessageBaselineRef,
      liveTurnSessionHandoffRef,
      steeredUserTextsRef,
      textareaRef,
      setInputText,
      setSendState,
      setSendError,
      setLivePromptSuggestion,
      setLiveStatus,
      setContextUsage,
      setSessionInfo,
      setSelectedCopilotMode,
      setSteeredNotice,
      setAttachments,
      setFailedSend,
      setOptimisticContextText,
      setOptimisticUserText,
      setSteeredUserTexts,
      setReattachedRunning,
      setLiveThinkingTokens,
      setLiveThreadedMessages,
      setLiveToolActivities,
      setAwaitingPersistedTurn,
    ],
  )

  // A turn this window did not send, or sent before it was reloaded, is followed as it is written.
  const joinTurn = useEffectEvent((controller: AbortController) => runJoinTurn(sendContext(), controller, () => messagesRef.current))
  const messagesRef = useRef(messages)
  useLayoutEffect(() => {
    messagesRef.current = messages
  }, [messages])
  const canJoinTurn = reattachedRunning && !loading && !projectView && Boolean(session) && !session?.isPending
  const joinControllerRef = useRef<AbortController | null>(null)
  useEffect(() => (canJoinTurn ? followWhileRunning(joinTurn, joinControllerRef) : undefined), [canJoinTurn, composerOwnerKey])
  useEffect(() => leaveWhenUnseen(joinControllerRef), [composerOwnerKey])

  // Flush queued sends once the active turn finishes. Restores the queued
  // text into the composer so sendMessage picks it up and fires naturally.
  useEffect(
    () =>
      runQueuedSendsEffect({
        activeQueuedSends,
        composerQueueStorageReady,
        runningProbeReadyKey,
        composerQueueTargetKey,
        sendInFlightRef,
        awaitingPersistedTurnRef,
        reattachedRunning,
        sendState,
        awaitingPersistedTurn,
        composerQueueClaimInFlightRef,
        composerQueueCommitCounterRef,
        queuedSendsRef,
        composerQueueMountedRef,
        setQueuedSends,
        setComposerQueueDurability,
        composerQueueTargetKeyRef,
        commitQueuedSends,
        setInputText,
        inputTextRef,
        setAttachments,
        textareaRef,
        sendMessage,
      }),
    [
      activeQueuedSends,
      awaitingPersistedTurn,
      commitQueuedSends,
      composerQueueStorageReady,
      composerQueueTargetKey,
      reattachedRunning,
      runningProbeReadyKey,
      sendMessage,
      sendState,
    ],
  )

  // A send blocked on the model list (cold LM Studio / custom-endpoint
  // connection) re-fires automatically once the fetch settles, rather than
  // leaving the user staring at "Waiting for model list to load…" and having
  // to hit enter a second time themselves.
  useEffect(() => {
    if (modelsLoading) return
    if (!pendingSendOnModelsReadyRef.current || pendingSendOnModelsReadyRef.current !== session?.sessionId) return
    pendingSendOnModelsReadyRef.current = null
    setSendError(null)
    void sendMessage()
  }, [modelsLoading, sendMessage, session?.sessionId])
  const { removeQueuedSend, editQueuedSend, updateComposerHints, slashCommands } = useRemoveQueuedSendGroup({
    commitQueuedSends,
    queuedSendsRef,
    setInputText,
    inputTextRef,
    setAttachments,
    textareaRef,
    mentionQuery,
    setMentionActiveIndex,
    setMentionQuery,
    slashOpen,
    setSlashActiveIndex,
    setSlashOpen,
    session,
    liveSlashCommands,
    inputText,
  })

  useEffect(
    () =>
      runMentionSearchEffect({
        mentionQuery,
        mentionAbortRef,
        setMentionResults,
        activeProvider,
        composerMentionAgentOptions,
        session,
        setMentionActiveIndex,
      }),
    [activeProvider, composerMentionAgentOptions, mentionQuery, session?.cwd],
  )

  useLayoutEffect(() => {
    const node = mentionItemRefs.current[mentionActiveIndex]
    node?.scrollIntoView({ block: 'nearest' })
  }, [mentionActiveIndex, mentionResults])

  useLayoutEffect(() => {
    const node = slashItemRefs.current[slashActiveIndex]
    node?.scrollIntoView({ block: 'nearest' })
  }, [slashActiveIndex, slashOpen])

  const insertContextAttachments = useCallback(
    (incoming: SendAttachment[]) => {
      if (!incoming.length) return
      const editor = textareaRef.current
      const value = editor?.value ?? inputTextRef.current
      const start = editor?.selectionStart ?? value.length
      const end = editor?.selectionEnd ?? value.length
      const insertion = incoming.map(contextReference).join(' ') + ' '
      const next = value.slice(0, start) + insertion + value.slice(end)
      setAttachments((prev) => mergeComposerAttachments(prev, incoming))
      setInputText(next)
      inputTextRef.current = next
      if (editor) editor.value = next
      setComposerCollapsed(false)
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus()
        textareaRef.current?.setSelectionRange(start + insertion.length, start + insertion.length)
      })
    },
    [inputTextRef, textareaRef, setInputText, setAttachments],
  )

  useEffect(() => {
    const receive = (event: Event) => {
      const attachment = (event as CustomEvent<SendAttachment>).detail
      if (!session || projectView || !attachment?.contextKind) return
      if (event.cancelable) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      insertContextAttachments([attachment])
    }
    window.addEventListener('brumby:insert-context', receive)
    return () => window.removeEventListener('brumby:insert-context', receive)
  }, [insertContextAttachments, session, projectView])

  const insertMention = useCallback(
    (entry: MentionResult) =>
      runInsertMention(
        {
          mentionQuery,
          textareaRef,
          inputTextRef,
          insertContextAttachments,
          setMentionQuery,
          setMentionResults,
          setInputText,
          setAttachments,
        },
        entry,
      ),
    [mentionQuery, insertContextAttachments, inputTextRef, textareaRef, setInputText, setAttachments],
  )

  const insertPromptText = useCallback(
    (text: string) =>
      runInsertPromptText(
        {
          textareaRef,
          inputTextRef,
          setInputText,
        },
        text,
      ),
    [inputTextRef, textareaRef, setInputText],
  )

  const handledComposerInsertRequestRef = useRef(0)
  useEffect(() => {
    if (!composerInsertRequest || composerInsertRequest.requestId <= handledComposerInsertRequestRef.current) return
    handledComposerInsertRequestRef.current = composerInsertRequest.requestId
    const text = composerInsertRequest.text
    if (text.startsWith('Please follow up on this diff comment.')) {
      insertContextAttachments([createContextAttachment('diff', /File: (.*)/.exec(text)?.[1] || 'Diff comment', text)])
    } else if (text.startsWith('@') && !text.trim().includes('\n')) {
      const path = text.trim().slice(1)
      insertContextAttachments([createContextAttachment('file', path.split('/').pop() || path, undefined, path)])
    } else insertPromptText(text)
    onComposerInsertConsumed?.(composerInsertRequest.requestId)
  }, [composerInsertRequest, insertPromptText, insertContextAttachments, onComposerInsertConsumed])

  const insertSlashCommand = useCallback(
    (command: string) => {
      const remainder = inputText.split('\n').slice(1).join('\n')
      const next = remainder ? `${command} ${remainder}` : `${command} `
      setInputText(next)
      inputTextRef.current = next
      setSlashOpen(false)
      window.requestAnimationFrame(() => {
        const ta = textareaRef.current
        if (!ta) return
        const caret = command.length + 1
        ta.setSelectionRange(caret, caret)
        ta.focus()
      })
    },
    [inputText, inputTextRef, textareaRef, setInputText],
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) =>
      runHandleKeyDown(
        {
          isComposingRef,
          session,
          sendState,
          reattachedRunning,
          backgroundClaudeTasks,
          mentionQuery,
          mentionResults,
          setMentionActiveIndex,
          mentionActiveIndex,
          insertMention,
          setMentionQuery,
          slashOpen,
          slashCommands,
          setSlashActiveIndex,
          slashActiveIndex,
          insertSlashCommand,
          setSlashOpen,
          sendMessage,
          sentHistory,
          textareaRef,
          inputTextRef,
          historyIndex,
          draftBeforeHistoryRef,
          setHistoryIndex,
          setAttachments,
          setInputText,
        },
        e,
      ),
    [
      backgroundClaudeTasks,
      session?.provider,
      sendState,
      reattachedRunning,
      sendMessage,
      sentHistory,
      historyIndex,
      mentionQuery,
      mentionResults,
      mentionActiveIndex,
      insertMention,
      slashOpen,
      slashCommands,
      slashActiveIndex,
      insertSlashCommand,
      inputTextRef,
      textareaRef,
      setInputText,
      setAttachments,
    ],
  )

  const handleExport = useCallback(
    async () =>
      runHandleExport({
        session,
        setExporting,
        messages,
        setSessionActionError,
      }),
    [session, messages],
  )

  const addAttachment = useCallback(() => {
    const path = attachmentPath.trim()
    if (!path) return
    if (attachmentType === 'agent' || attachmentType === 'extension_context') {
      setAttachments((prev) => [...prev, { id: crypto.randomUUID(), type: attachmentType, path, displayName: path, text: `@${path}` }])
    } else {
      insertContextAttachments([
        { ...createContextAttachment(attachmentType === 'image' ? 'image' : 'file', path.split('/').pop() || path, undefined, path), type: attachmentType },
      ])
    }
    setAttachmentPath('')
  }, [attachmentPath, attachmentType, insertContextAttachments, setAttachments])

  const activeComposerDraftKeyRef = useRef(composerDraftKey)
  useLayoutEffect(() => {
    activeComposerDraftKeyRef.current = composerDraftKey
  }, [composerDraftKey])
  const {
    handleComposerPaste,
    composerDropActive,
    handleComposerDragEnter,
    handleComposerDragOver,
    handleComposerDragLeave,
    handleComposerDrop,
    removeAttachment,
    restoreFailedSend,
    handleDeleteSession,
    runSessionAction,
    respondToPermission,
    respondToQuestion,
    respondToPlan,
    handleFork,
    handleForkFromMessage,
    toggleResumeFromMessage,
    handleReusePrompt,
    handleQuoteMessage,
    handleQuestionAnswerToComposer,
    handleDiffCommentToComposer,
    handleEditFromMessage,
    threadedFull,
    threaded,
    turnDurations,
    threadedWithBridge,
    taskActiveForms,
    isProject,
    dirName,
  } = useIngestFileAttachmentsGroup({
    activeComposerDraftKeyRef,
    attachmentReadsRef,
    setSendError,
    insertContextAttachments,
    inputTextRef,
    setInputText,
    setAttachments,
    failedSend,
    sendInFlightRef,
    awaitingPersistedTurnRef,
    setFailedSend,
    textareaRef,
    session,
    deleting,
    sessionCapabilities,
    setDeleting,
    setSessionActionError,
    setSessionActionNotice,
    onDelete,
    sessionActionLoading,
    setSessionActionLoading,
    setPendingPermissions,
    commitClaudePermissionSelection,
    forking,
    setForking,
    onFork,
    forkingMessageId,
    setForkingMessageId,
    setResumeFromMessageId,
    setComposerCollapsed,
    setHistoryIndex,
    draftBeforeHistoryRef,
    prevThreadingRef,
    messages,
    threadedCacheRef,
    showTools,
    cardFilter,
    bridgeTranscriptEntries,
    taskActiveFormsRef,
    projectView,
  })

  useEffect(() => {
    if (canUseChannelBridge) return
    setBridgeTranscriptEntries([])
    setPendingPermissions((prev) => prev.filter((permission) => permission.sessionId || permission.provider))
    persistedBridgeCountRef.current = 0
  }, [canUseChannelBridge])

  // Listen for new bridge sent/reply entries from the hook
  useEffect(
    () =>
      runBridgeEntriesEffect({
        channelBridge,
        setBridgeTranscriptEntries,
      }),
    [channelBridge.entries.length],
  )

  // Sync bridge permission requests into the permission composer
  useEffect(
    () =>
      runBridgePermissionsEffect({
        channelBridge,
        setPendingPermissions,
      }),
    [channelBridge.entries.length],
  )

  // Load persisted bridge messages when session changes
  useEffect(
    () =>
      runBridgeLoadEffect({
        canUseChannelBridge,
        session,
        setBridgeTranscriptEntries,
        persistedBridgeCountRef,
      }),
    [canUseChannelBridge, session?.provider, session?.providerInstanceId, session?.sessionId],
  )

  // Persist new bridge messages to disk when they arrive
  useEffect(
    () =>
      runBridgePersistEffect({
        canUseChannelBridge,
        session,
        bridgeTranscriptEntries,
        persistedBridgeCountRef,
      }),
    [canUseChannelBridge, session?.provider, session?.providerInstanceId, session?.sessionId, bridgeTranscriptEntries.length],
  )

  // Auto-focus the composer for a brand-new pending session — same as opening
  // a CLI and landing at the prompt. Gated on `isPending` to avoid stealing
  // focus on every navigation back to an existing session.
  useEffect(() => {
    if (!session || session.isPending !== true) return
    if (isProject) return
    const key = sessionIdentityKey(session)
    if (autoFocusedSessionsRef.current.has(key)) return
    autoFocusedSessionsRef.current.add(key)
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current
      if (!ta) return
      ta.focus()
      ta.setSelectionRange(ta.value.length, ta.value.length)
    })
  }, [isProject, session])
  const executePluginAction = usePluginCommands('web', webPluginCommands, session ? sessionIdentityKey(session) : null)
  // Plugin commands from the palette, the toolbar or a shortcut target the
  // session this view shows; a project feed has no session to give them.
  useEffect(
    () =>
      subscribePluginCommands((commandId, input, target) => {
        if (target && (!session || sessionIdentityKey(target) !== sessionIdentityKey(session))) return false
        const command = getPluginCommand(commandId)
        if (!command || !command.renderers.includes('web') || !isPluginEnabled(command.pluginId)) return false
        if (command.webDashboard || command.webReader || command.placement === 'panel') return false
        if (command.providers && !command.providers.includes(session?.provider ?? 'claude')) {
          setSessionActionNotice('This command requires a supported provider session.')
          return true
        }
        if (command.handler) {
          if (command.scope !== 'session' || isProject || !session) return false
          void executePluginAction(
            command.id,
            { session, cwd: session.cwd ?? null },
            {
              ...(canUseChannelBridge || canUseIdeBridge
                ? {
                    'bridge-routing': {
                      ...(canUseChannelBridge
                        ? {
                            channel: {
                              toggle: () => {
                                const bridge = channelBridgeRef.current
                                bridge.setRouteComposer(!bridge.routeComposer)
                              },
                            },
                          }
                        : {}),
                      ...(canUseIdeBridge
                        ? {
                            ide: {
                              toggle: () => {
                                const bridge = ideBridgeRef.current
                                bridge.setRouteComposer(!bridge.routeComposer)
                              },
                            },
                          }
                        : {}),
                    },
                  }
                : {}),
              'composer-accessories': {
                open: (id, request) => {
                  if (!composerAccessories.controller.open(id, request)) throw new Error(`Composer accessory unavailable: ${id}`)
                  setComposerCollapsed(false)
                },
              },
              transcript: { read: async () => threadedFull },
              composer: {
                insertText: insertPromptText,
                replaceText: (text) => {
                  setInputText(text)
                  inputTextRef.current = text
                  setAttachments([])
                  setComposerCollapsed(false)
                  textareaRef.current?.focus()
                },
              },
              schedules: webSchedules,
              commands: {
                run: (commandId) => {
                  dispatchPluginCommand(commandId)
                },
              },
              notices: { show: (_kind, text) => setSessionActionNotice(text) },
            },
            input,
          ).catch((error) => {
            if (!(error instanceof Error && error.name === 'AbortError'))
              setSessionActionError(error instanceof Error ? error.message : 'Plugin command failed')
          })
          return true
        }
        if (!isPluginSurfaceId(command.opens)) return false
        const surface = getPluginSurface(command.opens)
        const ownsSession = command.scope === 'session' || command.requires === 'session'
        if ((surface.pin !== 'session' && !ownsSession) || !isPluginEnabled(command.pluginId)) return false
        if (command.requires === 'session' && (isProject || !session)) return false
        setPluginOverlay(command.opens)
        return true
      }),
    [
      isProject,
      session,
      canUseChannelBridge,
      canUseIdeBridge,
      channelBridgeRef,
      ideBridgeRef,
      executePluginAction,
      composerAccessories.controller,
      threadedFull,
      insertPromptText,
      setInputText,
      inputTextRef,
      setAttachments,
      textareaRef,
      setSessionActionNotice,
      setSessionActionError,
    ],
  )
  // Each read can hold more from before a joined turn, or its prompt. The turn's own rows stay live.
  const joinedBaseline = useMemo(() => {
    const baseline = pendingMessageBaselineRef.current
    if (!baseline?.joined) return null
    return (pendingMessageBaselineRef.current = buildJoinedTurnBaseline(messages, baseline.sessionId, baseline.joined))
  }, [messages, sendState, pendingMessageBaselineRef])
  const {
    activeToolCount,
    modelsPending,
    sendBusy,
    canSubmitMessage,
    composerConfig,
    composerPlaceholder,
    composerRuntime,
    composerStatus,
    composerStatusDetail,
    composerStatusColor,
    composerGitBranch,
    composerGitTitle,
    composerGitHasDetails,
    liveTurnTone,
    liveTurnBadge,
    liveTurnActivityDetail,
    showLiveTimelineOverlay,
    visiblePersistedMessageKeys,
  } = useActiveToolCountGroup({
    compactComposer: viewStyle.compactComposer ?? false,
    liveToolActivities,
    modelsLoading,
    selectedModel,
    sendState,
    awaitingPersistedTurn,
    reattachedRunning,
    session,
    inputText,
    attachments,
    canUseChannelBridge,
    channelBridge,
    interrupting,
    liveStatus,
    hasLiveText,
    liveThreadedMessages,
    activeQueuedSends,
    composerQueueDurability,
    steeredNotice,
    sendError,
    composerGitSummary,
    sessionInfo,
    isProject,
    pendingMessageBaselineRef,
    messages,
  })
  const visibleThreaded = useMemo(() => {
    if (!visiblePersistedMessageKeys) return threadedWithBridge
    return threadedWithBridge.filter(
      (msg) =>
        // Always include bridge messages (ephemeral, not in persisted set)
        msg.origin?.kind === 'bridge' || visiblePersistedMessageKeys.has(threadedMessageKey(msg)),
    )
  }, [threadedWithBridge, visiblePersistedMessageKeys])
  const liveUserMessage = useMemo<ThreadedMessage | null>(
    () =>
      showLiveTimelineOverlay && optimisticUserText && !joinedBaseline?.joined?.promptSaved
        ? {
            role: 'user',
            uuid: 'live-user',
            sessionId: session?.sessionId,
            provider: session?.provider,
            providerInstanceId: session?.providerInstanceId,
            blocks: [{ type: 'text', text: optimisticContextText || optimisticUserText }],
          }
        : null,
    [optimisticUserText, optimisticContextText, session?.provider, session?.providerInstanceId, session?.sessionId, showLiveTimelineOverlay, joinedBaseline],
  )
  const sessionCostUsd = useMemo(() => estimateSessionCostUsd(messages, selectedModel), [messages, selectedModel])
  // The open session's usage, for the Omni bar. The project feed is not one session's.
  const usageKey = !isProject && session ? sessionIdentityKey(session) : null
  const usageContextPercent = contextUsage && contextUsage.maxTokens > 0 ? contextUsage.percentage : undefined
  useEffect(() => {
    if (usageKey) shellUsageStore.publish({ sessionKey: usageKey, contextPercent: usageContextPercent, costUsd: sessionCostUsd ?? undefined })
  }, [usageKey, usageContextPercent, sessionCostUsd])
  useEffect(() => (usageKey ? () => shellUsageStore.clear(usageKey) : undefined), [usageKey])
  // The Omni bar's Stop goes through the same cancel as the composer's.
  const cancelSendRef = useRef(cancelSend)
  cancelSendRef.current = cancelSend
  useEffect(() => (usageKey ? shellStopStore.register(usageKey, () => cancelSendRef.current()) : undefined), [usageKey])
  const showLiveReasoning = viewStyle.liveReasoning !== false
  const wantsStripStats = Boolean(viewStyle.stripTokens || viewStyle.stripCache || viewStyle.stripLines || viewStyle.stripDuration)
  const stripSessionStats = useMemo(() => (wantsStripStats ? computeSessionStripStats(messages) : null), [messages, wantsStripStats])
  const codexThinking = useMemo(() => {
    if (session?.provider !== 'codex') return undefined
    for (let index = liveThreadedMessages.length - 1; index >= 0; index--) {
      const block = liveThreadedMessages[index].blocks.find(
        (block) => block.type === 'thinking' && block.reasoning && !block.reasoning.completed && block.reasoning.completedAt === undefined,
      )
      if (block?.type === 'thinking') return block
    }
  }, [liveThreadedMessages, session?.provider])
  const liveSending = sendState === 'sending'
  const liveRowSource = useMemo<LiveRowSource>(
    () => ({
      sessions: composerSessions,
      ownerKey: composerOwnerKey,
      activeToolCount,
      showTools,
      sending: liveSending,
      reveal: liveSending ? (viewStyle.streamReveal ?? 'live') : 'live',
      showReasoning: session?.provider !== 'codex' && showLiveReasoning,
    }),
    [composerSessions, composerOwnerKey, activeToolCount, showTools, liveSending, session?.provider, showLiveReasoning, viewStyle.streamReveal],
  )
  const rewindCandidates = useMemo(() => {
    const candidates = []
    if (sessionCapabilities?.fileRewind) {
      for (const msg of messages) {
        if (msg.type !== 'user') continue
        const content = extractTextContent(msg.message.content)
        const trimmed = content.trimStart()
        if (!trimmed || trimmed.startsWith('<task-notification>')) continue
        candidates.push({ uuid: msg.uuid, content, timestamp: msg.timestamp })
      }
    }
    return candidates
  }, [messages, sessionCapabilities?.fileRewind])
  const rollbackCandidates = useMemo(() => {
    if (!sessionCapabilities?.rollback) return []
    const turns = new Map<string, { turnId: string; preview: string }>()
    for (const msg of messages) {
      if (!msg.turnId || turns.has(msg.turnId)) continue
      const preview =
        typeof msg.message.content === 'string'
          ? msg.message.content.replace(/\s+/g, ' ').trim().slice(0, 120)
          : msg.type === 'assistant'
            ? 'Assistant output'
            : 'Turn'
      turns.set(msg.turnId, { turnId: msg.turnId, preview: preview || msg.turnId })
    }
    return Array.from(turns.values())
  }, [messages, sessionCapabilities?.rollback])
  const lastUserMessageUuid = useMemo(() => {
    for (let i = visibleThreaded.length - 1; i >= 0; i -= 1) {
      const msg = visibleThreaded[i]
      if (msg && msg.role === 'user') return msg.uuid
    }
    return null
  }, [visibleThreaded])

  const persistedTimelineRows = useMemo<TimelineRow[]>(
    () =>
      visibleThreaded.map((msg) => ({
        key: `persisted:${threadedMessageKey(msg)}`,
        message: msg,
        showSession: isProject,
        showForkControls: !isProject && (sessionCapabilities?.messageFork || (msg.role === 'assistant' && sessionCapabilities?.resumeAtMessage)),
        allowFork: !!sessionCapabilities?.messageFork,
        allowResume: msg.role === 'assistant' && !!sessionCapabilities?.resumeAtMessage,
        allowEdit: !isProject && msg.role === 'user' && msg.uuid === lastUserMessageUuid && !!sessionCapabilities?.resumeAtMessage,
      })),
    // highlightedMessageId / forkingMessageId / resumeFromMessageId are
    // intentionally NOT deps: they are delivered to rows as per-row booleans at
    // render time so an interaction doesn't rebuild this whole array (and the
    // timelineRows / transcriptTimelineRows / virtualTimeline cascade below it).
    [isProject, lastUserMessageUuid, sessionCapabilities?.messageFork, sessionCapabilities?.resumeAtMessage, visibleThreaded],
  )

  const cancelSteeredQueued = useCallback(
    (messageUuid: string) => {
      if (!session) return
      void (async () => {
        const response = await fetch(`/api/sessions/${session.sessionId}/actions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: session.provider, providerInstanceId: session.providerInstanceId, action: 'cancelSteered', messageUuid }),
        })
        const data = (await response.json().catch(() => ({}))) as { error?: string; result?: { cancelled?: boolean } }
        if (!response.ok || data.error) throw new Error(data.error ?? `Cancel failed (${response.status})`)
        if (data.result?.cancelled !== true) {
          setSessionActionNotice('That message had already started, so it was not cancelled')
          return
        }
        setSteeredUserTexts((entries) => entries.filter((entry) => entry.messageUuid !== messageUuid))
      })().catch((error: unknown) => setSessionActionError(error instanceof Error ? error.message : 'Could not cancel the queued message'))
    },
    [session, setSteeredUserTexts, setSessionActionNotice, setSessionActionError],
  )
  const liveThreadedVisible = useMemo(
    () =>
      visibleTranscriptMessages(showTools ? liveThreadedMessages : stripToolCallBlocks(liveThreadedMessages), { ...viewStyle, cardFilter }).filter(
        (message) =>
          (showLiveReasoning || !message.uuid.startsWith(LIVE_THINKING_UUID_PREFIX)) &&
          message.blocks.some((block) => block.type !== 'thinking' || hasReasoningContent(block)),
      ),
    [liveThreadedMessages, showLiveReasoning, showTools, viewStyle, cardFilter],
  )
  const lastLiveRow = liveThreadedVisible.at(-1)
  const writingReply = lastLiveRow?.role === 'assistant' && lastLiveRow.blocks.at(-1)?.type === 'text'
  // A view can hold a reply back until it has a whole line, paragraph or all of it (Reply reveal).
  const showsText = (message: ThreadedMessage) => revealedMessage(message, liveRowSource.reveal).blocks.at(-1)?.type === 'text'
  const [arrivedTextShows] = useComposerSessionSelect<ThreadedMessage | null, boolean>(composerSessions, composerOwnerKey, 'liveReply', null, (reply) =>
    Boolean(writingReply && reply && reply.uuid === lastLiveRow.uuid && showsText(reply)),
  )
  const replyHeld = Boolean(writingReply && !arrivedTextShows && !showsText(lastLiveRow))
  // What the turn is doing, below its rows, while it is not writing. Drawn from its own store (useLiveRow).
  const liveAssistantMessage = useMemo<ThreadedMessage | null>(
    () =>
      showLiveTimelineOverlay &&
      !codexThinking &&
      (liveSending ? !writingReply || replyHeld || hasLiveReasoning : awaitingPersistedTurn && liveThreadedVisible.length === 0)
        ? {
            role: 'assistant',
            uuid: LIVE_STATUS_UUID,
            sessionId: session?.sessionId,
            provider: session?.provider,
            blocks: liveAssistantBlocks({ reasoning: liveReasoningText, tokens: 0 }, liveRowSource),
          }
        : null,
    [
      awaitingPersistedTurn,
      codexThinking,
      hasLiveReasoning,
      liveReasoningText,
      liveRowSource,
      liveSending,
      liveThreadedVisible.length,
      replyHeld,
      session?.provider,
      session?.sessionId,
      showLiveTimelineOverlay,
      writingReply,
    ],
  )
  const liveTimelineRows = useMemo<TimelineRow[]>(() => {
    if (!showLiveTimelineOverlay) return []
    const rows: TimelineRow[] = []
    // Codex sends the prompt back as the turn's first row, with whatever context was added to it, so the
    // two texts can differ. Any user row there means the prompt has a row already.
    const promptShown = liveThreadedMessages.some(
      (message) =>
        message.role === 'user' &&
        (message.provider === 'codex' || message.blocks[0]?.type === 'bash_input' || (liveUserMessage && sameUserMessage(message, liveUserMessage))),
    )
    if (liveUserMessage && !promptShown) {
      rows.push({
        key: 'live:user',
        message: liveUserMessage,
        showSession: false,
        dimmed: true,
      })
    }

    const steered = steeredUserTexts.flatMap((entry, index) => {
      const message: ThreadedMessage = {
        role: 'user',
        uuid: `live-user-steer-${index}`,
        sessionId: session?.sessionId,
        provider: session?.provider,
        providerInstanceId: session?.providerInstanceId,
        blocks: [{ type: 'text', text: entry.text }],
      }
      // Codex sends the message back as a row of its own, in its place.
      if (liveThreadedMessages.some((row) => (entry.messageUuid && codexPromptId(row) === entry.messageUuid) || sameUserMessage(row, message))) return []
      // Claude can withdraw one that has not started; other providers have no such control.
      const queuedUuid = session?.provider === 'claude' && entry.state !== 'started' && entry.state !== 'completed' ? entry.messageUuid : undefined
      const row: TimelineRow = {
        ...(queuedUuid ? { onCancelQueued: () => cancelSteeredQueued(queuedUuid) } : {}),
        key: `live:steered:${index}`,
        message,
        showSession: false,
        dimmed: true,
        previewBadge:
          entry.state === 'queued'
            ? 'steered · queued'
            : entry.state === 'started'
              ? 'steered · running'
              : entry.state === 'completed'
                ? 'steered · done'
                : undefined,
      }
      return [{ row, after: entry.afterRows ?? Infinity }]
    })
    // Rows are only ever added at the end, so a row's place names it even when its id becomes the saved one.
    const places = new Map(liveThreadedMessages.map((message, index) => [message.uuid, index]))
    const placeSteered = (before: number) => {
      while (steered.length && steered[0]!.after <= before) rows.push(steered.shift()!.row)
    }
    liveThreadedVisible.forEach((msg, index) => {
      const place = places.get(msg.uuid) ?? index
      placeSteered(place)
      if (replyHeld && msg === lastLiveRow && msg.blocks.length === 1) return
      rows.push({
        key: `live:threaded:${place}`,
        message: msg,
        live: index === liveThreadedVisible.length - 1 && writingReply ? liveRowSource : undefined,
        showSession: false,
        dimmed: true,
      })
    })
    placeSteered(liveThreadedMessages.length)

    if (liveAssistantMessage) {
      rows.push({
        key: 'live:assistant',
        message: liveAssistantMessage,
        live: liveRowSource,
        showSession: false,
        dimmed: true,
        previewBadge: liveTurnBadge,
        activityDetail: liveTurnActivityDetail,
        activityTone: liveTurnTone,
      })
    }
    // Messages the turn has not reached yet: newest input, shown last.
    rows.push(...steered.map((entry) => entry.row))

    return rows
  }, [
    liveAssistantMessage,
    liveRowSource,
    liveThreadedMessages,
    liveThreadedVisible,
    lastLiveRow,
    replyHeld,
    writingReply,
    liveTurnActivityDetail,
    liveTurnBadge,
    liveTurnTone,
    liveUserMessage,
    session?.provider,
    session?.providerInstanceId,
    session?.sessionId,
    showLiveTimelineOverlay,
    steeredUserTexts,
    cancelSteeredQueued,
  ])
  const { timelineRows, renderedTimelineRows, hasTranscriptFocus, visualizerRows, timelineTargetMessageId, hasLiveTimeline, hasTranscriptTimeline } =
    useTimelineRowsGroup({
      groupActivity: viewStyle.groupActivity ?? false,
      persistedTimelineRows,
      liveTimelineRows,
      deferredTranscriptSearch,
      maximized,
      transcriptFilters,
      bookmarksOnly,
      bookmarkIds,
      viewMode,
      showLiveTimelineOverlay,
      transcriptSearch,
      showVisualizer,
      targetMessageId,
      messages,
    })
  useLayoutEffect(() => {
    timelineRowsRef.current = renderedTimelineRows
  }, [renderedTimelineRows])

  // On the first completed load for a session, wait for rows to exist and then force the
  // viewport to the live edge so initial virtualization and measurement do not leave us at the top.
  useLayoutEffect(() => {
    if (loading || !session) return
    if (initialScrollDoneRef.current) return

    if (!hasLiveTimeline) {
      if (messages.length === 0) {
        initialScrollDoneRef.current = true
        setAutoFollow(true)
      }
      return
    }

    if (targetMessageId) {
      initialScrollDoneRef.current = true
      autoFollowRef.current = false
      setAutoFollow(false)
      return
    }

    initialScrollDoneRef.current = true
    setAutoFollow(true)

    const node = timelineRef.current
    if (node) {
      const targetTop = Math.max(node.scrollHeight - node.clientHeight, 0)
      suppressFollowEvalUntilRef.current = performance.now() + 200
      markProgrammaticTimelineScroll()
      node.scrollTop = targetTop
      commitTimelineScrollTop(targetTop)
    }

    let cancelled = false
    let frameId: number | null = null
    // Two passes cover the initial paint and the first ResizeObserver delivery.
    // The content observer below continues pinning while late rows settle, so
    // six forced layout reads here only delayed first interaction.
    const runInitialScrollPass = (pass: number) => {
      if (cancelled) return
      scrollTimelineToBottom()
      if (pass >= 2) return
      frameId = window.requestAnimationFrame(() => runInitialScrollPass(pass + 1))
    }

    frameId = window.requestAnimationFrame(() => runInitialScrollPass(1))

    return () => {
      cancelled = true
      if (frameId != null) window.cancelAnimationFrame(frameId)
    }
  }, [
    commitTimelineScrollTop,
    hasLiveTimeline,
    loading,
    markProgrammaticTimelineScroll,
    messages.length,
    scrollTimelineToBottom,
    session?.sessionId,
    targetMessageId,
  ])

  // A row across the top edge that a transcript change is resizing, which can take several measurements.
  const resizingAboveRef = useRef<{ key: string | undefined; until: number } | null>(null)
  const compensatedFromRef = useRef(0)
  const flushTimelineRowMeasurements = useCallback(() => {
    measurementFrameRef.current = window.requestAnimationFrame(() => {
      measurementFrameRef.current = null
      const pending = pendingRowMeasurementsRef.current
      if (pending.size === 0) return

      const node = timelineRef.current
      const layout = rowLayoutRef.current
      const rows = timelineRowsRef.current
      const isFollowing = autoFollowRef.current
      // Wheel/trackpad input is delta-based, so measurements can settle while
      // scrolling as long as their anchor compensation lands with the layout
      // commit. Direct scrollbar/touch scrubbing controls an absolute
      // scrollTop, so hold measurements above the viewport until the gesture
      // ends instead of moving every visible row underneath the pointer.
      const allowScrollAdjust = !userScrollingRef.current || performance.now() < wheelScrollCompensationUntilRef.current
      const anchor = node ? findTimelineScrollAnchor(rows, layout, node.scrollTop) : null
      const measurementChanges: TimelineMeasurementChange[] = []
      let changed = false
      let persistedChanged = false
      let calibrationChanged = false

      for (const [key, nextMeasuredHeight] of pending) {
        const index = layout.indexByKey.get(key)
        if (index == null) {
          pending.delete(key)
          continue
        }
        const row = rows[index]
        if (!row) {
          pending.delete(key)
          continue
        }
        if (!allowScrollAdjust && anchor && index < anchor.index) continue

        if (!key.startsWith('live:') && !timelineEstimateCalibrationFrozenRef.current) {
          const rawEstimate = estimateTimelineRowHeight(row, density, viewMode)
          const bucket = timelineEstimateBucket(row, viewMode)
          const previousSample = timelineEstimateSamplesRef.current.get(key)
          const sampleChanged =
            !previousSample ||
            previousSample.bucket !== bucket ||
            previousSample.estimatedHeight !== rawEstimate ||
            previousSample.measuredHeight !== nextMeasuredHeight
          if (sampleChanged) {
            if (previousSample) {
              for (const calibrationKey of ['all', previousSample.bucket] as const) {
                const current = timelineEstimateCalibrationRef.current.get(calibrationKey)
                if (!current) continue
                current.estimatedTotal -= previousSample.estimatedHeight
                current.measuredTotal -= previousSample.measuredHeight
                current.sampleCount -= 1
                if (current.sampleCount <= 0) timelineEstimateCalibrationRef.current.delete(calibrationKey)
              }
            }
            for (const calibrationKey of ['all', bucket] as const) {
              const current = timelineEstimateCalibrationRef.current.get(calibrationKey) ?? { estimatedTotal: 0, measuredTotal: 0, sampleCount: 0 }
              current.estimatedTotal += rawEstimate
              current.measuredTotal += nextMeasuredHeight
              current.sampleCount += 1
              timelineEstimateCalibrationRef.current.set(calibrationKey, current)
            }
            timelineEstimateSamplesRef.current.set(key, {
              bucket,
              estimatedHeight: rawEstimate,
              measuredHeight: nextMeasuredHeight,
            })
            calibrationChanged = true
          }
        }

        const previousHeight = rowHeightsRef.current.get(key) ?? layout.heights[index]
        pending.delete(key)
        if (nextMeasuredHeight === previousHeight) continue

        rowHeightsRef.current.set(key, nextMeasuredHeight)
        changed = true
        if (!key.startsWith('live:')) persistedChanged = true
        measurementChanges.push({ index, previousHeight, nextHeight: nextMeasuredHeight })
      }

      const own = anchor && measurementChanges.find((change) => change.index === anchor.index)
      const resizing = resizingAboveRef.current
      const scrollDelta =
        allowScrollAdjust && !isFollowing
          ? computeTimelineScrollCompensation(measurementChanges, anchor) +
            (own && node ? edgeRowScrollShift(own, anchor!.offset, node.clientHeight, resizing?.key === anchor!.key && performance.now() < resizing!.until) : 0)
          : 0
      if (node && scrollDelta !== 0) {
        compensatedFromRef.current = node.scrollTop
        pendingTimelineScrollCompensationRef.current += scrollDelta
      }

      if (changed || calibrationChanged) {
        setRowMeasurementVersion((version) => version + 1)
      }
      if (persistedChanged || calibrationChanged) {
        setPersistedMeasurementVersion((version) => version + 1)
      }
    })
  }, [density, viewMode])

  const scheduleTimelineMeasurementFlush = useCallback(() => {
    if (pendingRowMeasurementsRef.current.size === 0 || measurementFrameRef.current != null) return
    flushTimelineRowMeasurements()
  }, [flushTimelineRowMeasurements])
  useLayoutEffect(() => {
    scheduleTimelineMeasurementFlushRef.current = scheduleTimelineMeasurementFlush
  }, [scheduleTimelineMeasurementFlush])

  const handleTimelineRowMeasure = useCallback(
    (key: string, height: number) => {
      const next = Math.max(1, Math.ceil(height))
      const pending = pendingRowMeasurementsRef.current
      if (timelineEstimateCalibrationFrozenRef.current && rowHeightsRef.current.get(key) === next) {
        pending.delete(key)
        return
      }
      pending.set(key, next)
      scheduleTimelineMeasurementFlush()
    },
    [scheduleTimelineMeasurementFlush],
  )

  useLayoutEffect(() => {
    if (!autoFollow || !hasTranscriptTimeline || loading) return
    scrollTimelineToBottom()
  }, [autoFollow, hasTranscriptTimeline, loading, renderedTimelineRows.length, rowMeasurementVersion, scrollTimelineToBottom])

  // ResizeObserver changes the calibration as measurements arrive. The raw
  // estimate for an immutable row only depends on density and view.
  const estimateTimelineRowHeightForLayout = useMemo(() => {
    const estimates = new WeakMap<TimelineRow, number>()
    return (row: TimelineRow) => {
      let raw = estimates.get(row)
      if (raw === undefined) {
        raw = estimateTimelineRowHeight(row, density, viewMode)
        estimates.set(row, raw)
      }
      return calibratedTimelineRowHeight(row, raw, viewMode, timelineEstimateCalibrationRef.current)
    }
  }, [density, viewMode])

  // Layout for the persisted prefix only. Keyed on persistedMeasurementVersion
  // (not rowMeasurementVersion) so a streaming turn — which bumps the live
  // row's measured height every few frames — does NOT re-run the O(n) height
  // accumulation over the entire transcript. Rebuilds only on a real poll
  // delta (persistedTimelineRows identity) or a persisted-row resize.
  // A live reasoning or tool update can replace a persisted row in place.
  // Only a pure append can reuse the persisted layout.
  const appendOnly = renderedTimelineRows === timelineRows && timelineRows.length === persistedTimelineRows.length + liveTimelineRows.length
  const indexedRows = appendOnly ? persistedTimelineRows : renderedTimelineRows
  const layoutIndex = useMemo(() => indexTimelineRows(indexedRows), [indexedRows])
  const baseLayout = useMemo(() => {
    if (!appendOnly) return null
    return measureSync('timeline.baseLayout', () =>
      buildTimelineRowLayout(persistedTimelineRows, rowHeightsRef.current, estimateTimelineRowHeightForLayout, layoutIndex),
    )
  }, [appendOnly, layoutIndex, estimateTimelineRowHeightForLayout, persistedMeasurementVersion, persistedTimelineRows])

  // Separate the expensive O(n) height accumulation from the scroll-reactive
  // visibility window. rowLayout only recomputes when rows or measurements
  // change; virtualTimeline re-runs on every scroll but only does a scan of
  // the visible window — no new objects for off-screen rows.
  const rowLayout = useMemo(() => {
    if (!baseLayout) {
      return measureSync('timeline.fullLayout', () =>
        buildTimelineRowLayout(renderedTimelineRows, rowHeightsRef.current, estimateTimelineRowHeightForLayout, layoutIndex),
      )
    }
    // Otherwise reuse baseLayout for the persisted prefix and append only the
    // live suffix.
    return measureSync('timeline.appendLayout', () =>
      appendTimelineRowLayout(baseLayout, liveTimelineRows, rowHeightsRef.current, estimateTimelineRowHeightForLayout),
    )
  }, [baseLayout, layoutIndex, estimateTimelineRowHeightForLayout, liveTimelineRows, renderedTimelineRows, rowMeasurementVersion])
  rowLayoutRef.current = rowLayout

  // A changed transcript (the diffs of a long session arriving after its text, a tool's result) can
  // change the height of rows far above the reader, which no measurement of a mounted row accounts for.
  const shownTranscriptRef = useRef({ messages, rows: renderedTimelineRows, layout: rowLayout })
  const scrollTopAtRender = timelineRef.current?.scrollTop ?? 0
  useLayoutEffect(() => {
    const before = shownTranscriptRef.current
    shownTranscriptRef.current = { messages, rows: renderedTimelineRows, layout: rowLayout }
    const node = timelineRef.current
    if (!node || before.messages === messages || before.rows === renderedTimelineRows) return
    if (autoFollowRef.current) {
      scrollTimelineToBottom()
      return
    }
    const top = scrollTopBeforeClamp(node, scrollTopAtRender)
    const anchor = heldTimelineScrollAnchor(
      before,
      rowLayout,
      { top, height: node.clientHeight },
      (row, index) => row.message !== renderedTimelineRows[index]?.message,
      (index) => renderedTimelineRows[index]!.key,
    )
    if (!anchor) return
    // The row across the top edge is measured after this, and then moves what is above it.
    resizingAboveRef.current = anchor.offset < 0 ? { key: renderedTimelineRows[anchor.index - 1]?.key, until: performance.now() + 1000 } : null
    // The two layouts already hold whatever was measured in between.
    pendingTimelineScrollCompensationRef.current = 0
    if (Math.abs(rowLayout.tops[anchor.index]! + anchor.offset - node.scrollTop) < 1) return
    activeTimelineScrollAnchorRef.current = anchor
    if (timelineHeightOverrideRef.current === null) {
      restoreTimelineScrollAnchor()
      return
    }
    // The height held still for a scroll gesture has no room for what was added.
    timelineHeightOverrideRef.current = null
    pendingTimelineAnchorRestoreRef.current = true
    setTimelineHeightOverride(null)
    // Only a new layout can move a row.
  }, [rowLayout])

  useEffect(() => {
    const activeKeys = rowLayoutRef.current.indexByKey
    let changed = false
    let persistedChanged = false
    for (const key of rowHeightsRef.current.keys()) {
      if (activeKeys.get(key) !== undefined) continue
      rowHeightsRef.current.delete(key)
      changed = true
      if (!key.startsWith('live:')) persistedChanged = true
    }
    if (changed) setRowMeasurementVersion((version) => version + 1)
    if (persistedChanged) setPersistedMeasurementVersion((version) => version + 1)
  }, [renderedTimelineRows, rowLayoutRef])

  useLayoutEffect(() => {
    const scrollDelta = pendingTimelineScrollCompensationRef.current
    pendingTimelineScrollCompensationRef.current = 0
    if (scrollDelta === 0 || autoFollowRef.current) return

    const node = timelineRef.current
    if (!node) return

    const maxScrollTop = Math.max(node.scrollHeight - node.clientHeight, 0)
    const targetTop = Math.max(0, Math.min(scrollTopBeforeClamp(node, compensatedFromRef.current) + scrollDelta, maxScrollTop))
    if (Math.abs(node.scrollTop - targetTop) < 1) return

    suppressFollowEvalUntilRef.current = performance.now() + 200
    markProgrammaticTimelineScroll()
    node.scrollTop = targetTop
    commitTimelineScrollTop(node.scrollTop)
  }, [commitTimelineScrollTop, markProgrammaticTimelineScroll, rowLayout])

  useLayoutEffect(() => {
    if (timelineHeightOverride !== null || !pendingTimelineAnchorRestoreRef.current) return
    pendingTimelineAnchorRestoreRef.current = false
    restoreTimelineScrollAnchor()
  }, [restoreTimelineScrollAnchor, rowLayout, timelineHeightOverride])

  const handleVisualizerSelectMessage = useCallback(
    (messageId: string) =>
      runHandleVisualizerSelectMessage(
        {
          setShowVisualizer,
          setTranscriptFilters,
          setTranscriptSearch,
          setHighlightedMessageId,
          autoFollowRef,
          setAutoFollow,
          timelineRef,
          timelineRowsRef,
          rowLayoutRef,
          suppressFollowEvalUntilRef,
          markProgrammaticTimelineScroll,
          commitTimelineScrollTop,
          scrollMountedTimelineRowIntoView,
        },
        messageId,
      ),
    [commitTimelineScrollTop, markProgrammaticTimelineScroll, scrollMountedTimelineRowIntoView],
  )

  // Used by TaskRail to scroll the transcript to a task's most recent event.
  // Same scroll/highlight behavior as the visualizer-select path but without
  // touching filters/search or the visualizer toggle.
  const handleJumpToMessage = useCallback(
    (messageId: string) =>
      runHandleJumpToMessage(
        {
          setHighlightedMessageId,
          autoFollowRef,
          setAutoFollow,
          timelineRef,
          timelineRowsRef,
          rowLayoutRef,
          suppressFollowEvalUntilRef,
          markProgrammaticTimelineScroll,
          commitTimelineScrollTop,
          scrollMountedTimelineRowIntoView,
        },
        messageId,
      ),
    [commitTimelineScrollTop, markProgrammaticTimelineScroll, scrollMountedTimelineRowIntoView],
  )

  usePublishObservedTranscript(
    'web',
    session ? { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId } : null,
    threadedFull,
    { messages: liveThreadedMessages, todos: openCodeTodos, plan: codexPlan?.plan },
  )

  const sessionPluginServices = useMemo<WebPluginServices>(
    () => ({
      session: { session },
      ...(onNavigateSession ? { 'session-navigation': { open: onNavigateSession } } : {}),
      composer: {
        insertText: insertPromptText,
        readDraft: () => inputTextRef.current,
        liveCommands: () => {
          loadSlashCommands()
          return liveSlashCommands
        },
        attachContext: (attachment) => insertContextAttachments([attachment]),
      },
      ...(canUseChannelBridge
        ? {
            'channel-bridge': {
              ...channelBridge,
              acquireView: acquireChannelBridgeView,
              accent: { cssVar: composerConfig.cssAccentVar, cssRgb: composerConfig.cssAccentRgb, label: composerConfig.label },
            },
          }
        : {}),
      ...(canUseIdeBridge
        ? {
            'ide-bridge': {
              ...ideBridge,
              acquireView: acquireIdeBridgeView,
              accent: { cssVar: composerConfig.cssAccentVar, cssRgb: composerConfig.cssAccentRgb, label: composerConfig.label },
            },
          }
        : {}),
      'session-transcript': { info: sessionInfo, threadedMessages: threadedFull, rawMessages: messages },
      'live-transcript': { messages: liveThreadedMessages, todos: openCodeTodos, plan: codexPlan?.plan },
      'task-control':
        session && !session.isPending ? createWebTaskControls(session, readerPlugins.isCurrent, handleJumpToMessage) : { jumpTo: handleJumpToMessage },
    }),
    [
      session,
      onNavigateSession,
      sessionInfo,
      threadedFull,
      messages,
      liveThreadedMessages,
      openCodeTodos,
      codexPlan,
      readerPlugins.isCurrent,
      handleJumpToMessage,
      insertPromptText,
      insertContextAttachments,
      canUseChannelBridge,
      canUseIdeBridge,
      channelBridge,
      ideBridge,
      acquireChannelBridgeView,
      acquireIdeBridgeView,
      composerConfig,
      liveSlashCommands,
      loadSlashCommands,
    ],
  )

  const handleReviewJumpToMessage = useCallback(
    (messageId: string) => {
      setShowReviewMode(false)
      setShowVisualizer(false)
      setTranscriptFilters([])
      setTranscriptSearch('')
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => handleJumpToMessage(messageId))
      })
    },
    [handleJumpToMessage],
  )

  useLayoutEffect(() => {
    if (!timelineTargetMessageId || loading) return
    if (targetMessageRequestId && handledTargetMessageRequestRef.current === targetMessageRequestId) return
    const node = timelineRef.current
    if (!node) return

    const rowIndex = renderedTimelineRows.findIndex((row) => rowContainsMessage(row, timelineTargetMessageId))
    if (rowIndex < 0) return

    handledTargetMessageRequestRef.current = targetMessageRequestId
    const targetTop = Math.max(rowLayout.tops[rowIndex] - TIMELINE_TARGET_TOP_GUTTER_PX, 0)
    suppressFollowEvalUntilRef.current = performance.now() + 300
    autoFollowRef.current = false
    setAutoFollow(false)
    commitTimelineScrollTop(targetTop)
    markProgrammaticTimelineScroll()
    node.scrollTop = targetTop
    setHighlightedMessageId(timelineTargetMessageId)
  }, [commitTimelineScrollTop, loading, markProgrammaticTimelineScroll, renderedTimelineRows, rowLayout, targetMessageRequestId, timelineTargetMessageId])

  useEffect(() => {
    if (!highlightedMessageId) return
    const timeout = window.setTimeout(() => {
      setHighlightedMessageId((current) => (current === highlightedMessageId ? null : current))
    }, 3500)
    return () => window.clearTimeout(timeout)
  }, [highlightedMessageId])

  // Held in a ref so the callback every memoized row receives never changes.
  const rewindFilesRef = useRef<(messageId: string) => void>(() => {})
  rewindFilesRef.current = (messageId) => {
    setRewindTargetId(messageId)
    setComposerCollapsed(false)
    void runHandleRewind({
      session,
      selectedRewindTarget: rewindCandidates.find((candidate) => candidate.uuid === messageId) ?? null,
      previewingRewind,
      applyingRewind,
      setPreviewingRewind,
      setSessionActionError,
      setSessionActionNotice,
      selectedModel,
      setRewindPreview,
    })
  }
  const handleRewindFiles = useCallback((messageId: string) => rewindFilesRef.current(messageId), [])
  const onRewindFiles = sessionCapabilities?.fileRewind && !isProject ? handleRewindFiles : undefined

  const renderTimelineRows = useCallback(
    (startIndex: number, endIndex: number) => {
      const streamMode = viewMode === 'stream' || viewMode === 'agents'
      const elements = []
      for (let index = startIndex; index < endIndex; index += 1) {
        const row = renderedTimelineRows[index]
        const top = rowLayout.tops[index]
        elements.push(
          <VirtualTimelineRow
            key={row.key}
            row={row}
            top={top}
            highlighted={rowContainsMessage(row, highlightedMessageId)}
            forking={forkingMessageId === row.message.uuid}
            resumeTarget={resumeFromMessageId === row.message.uuid}
            bookmarked={bookmarkIds.has(row.message.uuid) || row.groupedMessageIds?.some((id) => bookmarkIds.has(id)) === true}
            streamMode={streamMode}
            onMeasure={handleTimelineRowMeasure}
            onForkFromMessage={handleForkFromMessage}
            onRewindFiles={onRewindFiles}
            onToggleResume={toggleResumeFromMessage}
            onToggleBookmark={toggleBookmark}
            onReusePrompt={handleReusePrompt}
            onQuoteMessage={handleQuoteMessage}
            onReplyMessage={handleQuoteMessage}
            onEditFromMessage={handleEditFromMessage}
          />,
        )
      }
      return elements
    },
    [
      bookmarkIds,
      forkingMessageId,
      handleEditFromMessage,
      handleForkFromMessage,
      onRewindFiles,
      handleQuoteMessage,
      handleReusePrompt,
      handleTimelineRowMeasure,
      highlightedMessageId,
      resumeFromMessageId,
      toggleBookmark,
      toggleResumeFromMessage,
      renderedTimelineRows,
      rowLayout,
      viewMode,
    ],
  )

  const alignTimelineTarget = useCallback(() => {
    if (!timelineTargetMessageId || highlightedMessageId !== timelineTargetMessageId || loading) return
    scrollMountedTimelineRowIntoView(timelineTargetMessageId)
  }, [highlightedMessageId, loading, rowMeasurementVersion, scrollMountedTimelineRowIntoView, timelineTargetMessageId])

  useEffect(() => {
    autoFollowRef.current = autoFollow
  }, [autoFollow])

  // Pin to bottom synchronously via ResizeObserver — fires after layout but
  // before paint, so new content simply appears at the bottom of the viewport
  // without any visible scroll or shift.
  useEffect(() => {
    if (showVisualizer) return
    const node = timelineNode
    const content = timelineContentRef.current
    if (!node || !content) return
    const pin = () => {
      if (!autoFollowRef.current) return
      const target = Math.max(node.scrollHeight - node.clientHeight, 0)
      if (Math.abs(node.scrollTop - target) < 1) return
      suppressFollowEvalUntilRef.current = performance.now() + 200
      markProgrammaticTimelineScroll()
      node.scrollTop = target
      // Quantized: the DOM stays pinned every resize, but the state commit —
      // which re-renders the whole view — only needs to track growth at
      // window granularity. Streaming re-renders still happen through row
      // measurements; this avoids doubling them.
      commitTimelineScrollTopIfDrifted(target)
    }
    const observer = new ResizeObserver(() => pin())
    observer.observe(content)
    observer.observe(node)
    return () => observer.disconnect()
  }, [commitTimelineScrollTopIfDrifted, hasLiveTimeline, markProgrammaticTimelineScroll, session?.sessionId, showVisualizer, timelineNode])

  // When autoFollow is first enabled, pin once.
  useEffect(() => {
    if (!autoFollow) return
    const frame = window.requestAnimationFrame(() => {
      if (autoFollowRef.current) scrollTimelineToBottom()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [autoFollow, loading, scrollTimelineToBottom])

  useEffect(() => {
    const fallbackId = rewindCandidates.at(-1)?.uuid ?? ''
    setRewindTargetId((prev) => (rewindCandidates.some((candidate) => candidate.uuid === prev) ? prev : fallbackId))
  }, [messages, session?.sessionId])

  const handleApplyRewind = useCallback(
    async () =>
      runHandleApplyRewind({
        session,
        rewindPreview,
        applyingRewind,
        setApplyingRewind,
        setSessionActionError,
        setSessionActionNotice,
        selectedModel,
        setRewindPreview,
      }),
    [applyingRewind, rewindPreview, selectedModel, session],
  )

  const handleRollbackPreview = useCallback(
    async () =>
      runHandleRollbackPreview({
        session,
        previewingRewind,
        applyingRewind,
        rollbackTurns,
        setPreviewingRewind,
        setSessionActionError,
        setSessionActionNotice,
        setRollbackPreview,
      }),
    [applyingRewind, previewingRewind, rollbackTurns, session],
  )

  const handleApplyRollback = useCallback(
    async () =>
      runHandleApplyRollback({
        session,
        rollbackPreview,
        applyingRewind,
        setApplyingRewind,
        setSessionActionError,
        setSessionActionNotice,
        setRollbackPreview,
      }),
    [applyingRewind, rollbackPreview, session],
  )

  if (!session && !projectView) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column',
          gap: 22,
        }}
      >
        {/* Decorative orbital ring */}
        <div style={{ position: 'relative', width: 72, height: 72 }}>
          {/* Outer dashed orbit */}
          <div
            style={{
              position: 'absolute',
              inset: -10,
              borderRadius: '50%',
              border: '1px dashed var(--border)',
              animation: 'orbit-spin 18s linear infinite',
            }}
          >
            {/* Orbiting dot */}
            <div
              style={{
                position: 'absolute',
                top: -3,
                left: '50%',
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: 'var(--violet)',
                transform: 'translateX(-50%)',
                boxShadow: '0 0 6px 2px var(--violet-glow)',
              }}
            />
          </div>
          {/* Inner circle */}
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: '50%',
              border: '1px solid var(--border-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: colorTreatment === 'flat' ? 'var(--surface)' : 'linear-gradient(135deg, var(--surface-2), var(--surface))',
              boxShadow: colorTreatment === 'flat' ? 'none' : '0 0 40px 8px rgba(139,128,240,0.04) inset',
            }}
          >
            <div
              style={{
                width: 18,
                height: 18,
                borderRadius: '50%',
                background: 'var(--surface-3)',
                border: '1px solid var(--border-2)',
                boxShadow: colorTreatment === 'flat' ? 'none' : '0 0 8px 2px rgba(139,128,240,0.06)',
              }}
            />
          </div>
        </div>

        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--text-2)',
              marginBottom: 8,
            }}
          >
            No session selected
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-3)',
            }}
          >
            Choose a session from the sidebar to get started
          </div>
        </div>
      </div>
    )
  }

  const centeredStart =
    viewStyle.centerWelcome &&
    session &&
    !isProject &&
    !loading &&
    !transcriptError &&
    !hasLiveTimeline &&
    !liveSending &&
    !composerCollapsed &&
    !showReviewMode &&
    !showVisualizer &&
    !filtersOpen

  // The composer sits below the transcript and its side rails; a centred one keeps to the transcript's part.
  const railWidth =
    timelineWidth !== 'centered' || maximized
      ? 0
      : readerPlugins.controller.specs.reduce((width, spec) => width + (readerPlugins.controller.presentation(spec.id)?.visible ? spec.width : 0), 0)

  return (
    <div
      data-reader-mode={viewMode}
      data-compact-header={viewStyle.compactHeader}
      data-bubble-layout={viewStyle.messageLayout === 'bubbles'}
      data-review-tabs={viewStyle.reviewTabs ?? false}
      data-session-cards={viewStyle.sessionCards ?? false}
      data-system-typography={viewStyle.systemTypography ?? false}
      data-timeline-width={timelineWidth}
      data-centered-start={centeredStart || undefined}
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        ['--brumby-rail-width' as string]: `${railWidth}px`,
      }}
    >
      {viewStyle.compactHeader && <PageMark name="compact-header" />}
      {viewStyle.reviewTabs && <PageMark name="review-tabs" />}
      {viewStyle.sessionCards && <PageMark name="session-cards" />}
      {viewStyle.systemTypography && <PageMark name="system-typography" />}
      {/* ── Top bar ──────────────────────────────────── */}
      <MessageViewTopBar
        tabTools={tabTools}
        maximized={maximized}
        setTranscriptFilters={setTranscriptFilters}
        colorTreatment={colorTreatment}
        isProject={isProject}
        dirName={dirName}
        projectView={projectView!}
        session={session}
        sessionInfo={sessionInfo}
        contextUsage={contextUsage}
        disabledPlugins={disabledPlugins}
        loading={loading}
        threaded={threaded}
        messages={messages}
        viewDropdownRef={viewDropdownRef}
        setViewDropdownOpen={setViewDropdownOpen}
        setActionsDropdownOpen={setActionsDropdownOpen}
        viewDropdownOpen={viewDropdownOpen}
        setShowVisualizer={setShowVisualizer}
        setShowReviewMode={setShowReviewMode}
        showVisualizer={showVisualizer}
        showReviewMode={showReviewMode}
        readerMenu={!isProject && session ? <ReaderPluginMenu binding={readerPlugins} onRun={() => setViewDropdownOpen(false)} /> : null}
        setViewMode={setViewMode}
        viewMode={viewMode}
        setDensity={setDensity}
        density={density}
        setTimelineWidth={setTimelineWidth}
        timelineWidth={timelineWidth}
        setStickyHeaders={setStickyHeaders}
        stickyHeaders={stickyHeaders}
        setDiffStyle={setDiffStyle}
        diffStyle={diffStyle}
        setDiffOptions={setDiffOptions}
        diffOptions={diffOptions}
        onToggleMaximized={onToggleMaximized}
        onToggleRightPanel={onToggleRightPanel}
        rightPanelOpen={rightPanelOpen}
        onEnterFullscreen={onEnterFullscreen}
        actionsDropdownRef={actionsDropdownRef}
        actionsDropdownOpen={actionsDropdownOpen}
        handleFork={handleFork}
        forking={forking}
        cliCommand={cliCommand}
        cliPopoverRef={cliPopoverRef}
        setCliPopoverOpen={setCliPopoverOpen}
        cliPopoverOpen={cliPopoverOpen}
        handleExport={handleExport}
        exporting={exporting}
        activeProvider={activeProvider}
        sessionCapabilities={sessionCapabilities}
        runSessionAction={runSessionAction}
        sessionActionLoading={sessionActionLoading}
        handleDeleteSession={handleDeleteSession}
        deleting={deleting}
        toggleLiveFollow={toggleLiveFollow}
        autoFollow={autoFollow}
      />

      {/* ── Tab bar, with the transcript filters' button at its end ── */}
      {!maximized && (
        <div className="brumby-tab-row">
          {viewStyle.compactHeader && (
            <button
              type="button"
              className="brumby-compact-sidebar"
              aria-expanded={mobileSidebar}
              aria-label={mobileSidebar ? 'Dismiss sessions' : 'Show sessions'}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setMobileSidebar(false)
              }}
              onClick={() => setMobileSidebar((open) => !open)}
            >
              <PanelLeft size={16} />
              {mobileSidebar && <PageMark name="compact-sidebar-open" />}
            </button>
          )}
          {viewStyle.compactHeader && session?.cwd && (
            <span className="brumby-compact-project" title={session.cwd}>
              {dirName}
            </span>
          )}
          <div className="brumby-tab-row-tabs">
            {openTabs && openTabs.length > 0 && (
              <TabBar
                tabs={openTabs}
                activeId={selectedTabId ?? null}
                onSelect={onSelectTab ?? (() => {})}
                onClose={onCloseTab ?? (() => {})}
                pinned={pinnedTabKeys}
              />
            )}
          </div>
          <TranscriptFilterToggle
            open={filtersOpen}
            active={transcriptFilters.length > 0 || Boolean(transcriptSearch.trim()) || bookmarksOnly}
            onToggle={() => setFiltersOpen((open) => !open)}
          />
          {viewStyle.compactHeader && <div className="brumby-web-header-tools brumby-compact-tools" ref={setTabTools} />}
        </div>
      )}

      {/* ── OpenCode todos (mirrors opencode-web's pinned task list) ──── */}
      {!maximized && !isProject && session?.provider === 'opencode' && openCodeTodos && openCodeTodos.length > 0 && (
        <OpenCodeTodosBanner todos={openCodeTodos} />
      )}

      {/* ── Timeline feed + optional right-rail task panel ── */}
      <HistoryContext.Provider value={earlierHistory}>
        <TimelineBody
          filtersOpen={filtersOpen}
          setFiltersOpen={setFiltersOpen}
          maximized={maximized}
          onToggleMaximized={onToggleMaximized}
          showReviewMode={showReviewMode}
          session={session}
          isProject={isProject}
          threadedFull={threadedFull}
          diffStyle={diffStyle}
          diffOptions={diffOptions}
          handleReviewJumpToMessage={handleReviewJumpToMessage}
          setShowReviewMode={setShowReviewMode}
          showVisualizer={showVisualizer}
          visualizerRows={visualizerRows}
          messages={messages}
          loading={loading}
          transcriptError={transcriptError}
          onRetryTranscript={onRetryTranscript}
          earlierHistory={earlierHistory}
          handleVisualizerSelectMessage={handleVisualizerSelectMessage}
          hasLiveTimeline={hasLiveTimeline}
          transcriptSearch={transcriptSearch}
          setTranscriptSearch={setTranscriptSearch}
          transcriptFilters={transcriptFilters}
          setTranscriptFilters={setTranscriptFilters}
          bookmarksOnly={bookmarksOnly}
          bookmarkIds={bookmarkIds}
          setBookmarksOnly={setBookmarksOnly}
          renderedTimelineRows={renderedTimelineRows}
          hasTranscriptFocus={hasTranscriptFocus}
          timelineRows={timelineRows}
          viewMode={viewMode}
          timelineRef={timelineRef}
          attachTimeline={attachTimeline}
          timelineContentRef={timelineContentRef}
          handleJumpToMessage={handleJumpToMessage}
          stickyHeaders={stickyHeaders}
          rowLayout={rowLayout}
          scrollPosition={scrollPosition}
          timelineViewportHeight={timelineViewportHeight}
          alignTimelineTarget={alignTimelineTarget}
          handleTimelineScroll={handleTimelineScroll}
          composerConfig={composerConfig}
          colorTreatment={colorTreatment}
          handleReusePrompt={handleReusePrompt}
          hasTranscriptTimeline={hasTranscriptTimeline}
          timelineHeightOverride={timelineHeightOverride}
          timelineWidth={timelineWidth}
          density={density}
          onOpenSession={onOpenSession}
          turnDurations={turnDurations}
          handleQuestionAnswerToComposer={handleQuestionAnswerToComposer}
          handleDiffCommentToComposer={handleDiffCommentToComposer}
          liveSubagentSource={liveRowSource}
          taskActiveForms={taskActiveForms}
          renderTimelineRows={renderTimelineRows}
          runningTurnLabel={
            session &&
            !isProject &&
            !interrupting &&
            !awaitingPersistedTurn &&
            pendingPermissions.length === 0 &&
            (sendState === 'sending' || reattachedRunning)
              ? composerRuntime.label
              : null
          }
          autoFollow={autoFollow}
          setAutoFollow={setAutoFollow}
          scrollTimelineToBottom={scrollTimelineToBottom}
          readerAccessories={
            <ReaderPluginHost key={readerOwner} binding={readerPlugins} sessionKey={readerOwner} services={sessionPluginServices} visible={!maximized} />
          }
        />
      </HistoryContext.Provider>

      {!maximized && !isProject && session && (
        <SessionPrBar
          session={session}
          messages={threadedFull}
          onAskAgent={insertPromptText}
          onOpenReview={() => {
            dispatchPluginCommand('pull-requests')
          }}
        />
      )}

      {/* ── Message input (single session only) ──────── */}
      <CollapsedComposerBar isProject={isProject} composerCollapsed={composerCollapsed} setComposerCollapsed={setComposerCollapsed} />
      {centeredStart && (
        <h2 className="brumby-compact-welcome">
          What should we build
          {session.cwd ? (
            <>
              {' '}
              in <strong>{dirName}</strong>
            </>
          ) : null}
          ?
        </h2>
      )}
      <ComposerShell
        pluginServices={sessionPluginServices}
        composerAccessories={composerAccessories}
        isProject={isProject}
        composerCollapsed={composerCollapsed}
        handleComposerDragEnter={handleComposerDragEnter}
        handleComposerDragOver={handleComposerDragOver}
        handleComposerDragLeave={handleComposerDragLeave}
        handleComposerDrop={handleComposerDrop}
        timelineWidth={timelineWidth}
        viewMode={viewMode}
        composerDropActive={composerDropActive}
        setComposerCollapsed={setComposerCollapsed}
        modelsPending={modelsPending}
        sendError={sendError}
        sessionActionError={sessionActionError}
        sessionActionNotice={sessionActionNotice}
        session={session}
        codexExternalWriter={codexExternalWriter}
        failedSend={failedSend}
        restoreFailedSend={restoreFailedSend}
        sendBusy={sendBusy}
        livePromptSuggestion={livePromptSuggestion}
        sendState={sendState}
        setInputText={setInputText}
        inputTextRef={inputTextRef}
        setLivePromptSuggestion={setLivePromptSuggestion}
        textareaRef={textareaRef}
        colorTreatment={colorTreatment}
        teammatesTab={teammatesTab}
        composerTab={composerTab}
        setComposerDock={setComposerDock}
        teamAttention={teamAttention}
        hasTeam={hasTeam}
        activeProvider={activeProvider}
        selectedModelValue={selectedModelValue}
        commitClaudeModelSelection={commitClaudeModelSelection}
        modelOptions={modelOptions}
        effortOptions={effortOptions}
        selectedEffort={selectedEffort}
        setSelectedEffort={setSelectedEffort}
        selectedCopilotContextTier={selectedCopilotContextTier}
        setSelectedCopilotContextTier={setSelectedCopilotContextTier}
        selectedModelInfo={selectedModelInfo}
        composerAgentOptions={composerAgentOptions}
        selectedAgent={selectedAgent}
        setSelectedAgent={setSelectedAgent}
        composerModeOptions={composerModeOptions}
        selectedCopilotMode={selectedCopilotMode}
        commitCopilotModeSelection={commitCopilotModeSelection}
        selectedPermissionMode={selectedPermissionMode}
        commitClaudePermissionSelection={commitClaudePermissionSelection}
        selectedCodexApproval={selectedCodexApproval}
        setSelectedCodexApproval={setSelectedCodexApproval}
        taskBudgetTokens={taskBudgetTokens}
        setTaskBudgetTokens={setTaskBudgetTokens}
        enableWorkflow={enableWorkflow}
        setEnableWorkflow={setEnableWorkflow}
        fastMode={fastMode}
        setFastMode={setFastMode}
        fastAvailable={fastAvailable}
        sessionCapabilities={sessionCapabilities}
        previewingRewind={previewingRewind}
        applyingRewind={applyingRewind}
        rollbackCandidates={rollbackCandidates}
        rollbackTurns={rollbackTurns}
        setRollbackTurns={setRollbackTurns}
        handleRollbackPreview={handleRollbackPreview}
        resumeFromMessageId={resumeFromMessageId}
        setResumeFromMessageId={setResumeFromMessageId}
        pendingPermissions={pendingPermissions}
        sessionActionLoading={sessionActionLoading}
        respondToQuestion={respondToQuestion}
        respondToPermission={respondToPermission}
        respondToPlan={respondToPlan}
        attachmentPanelOpen={attachmentPanelOpen}
        attachments={attachments}
        attachmentType={attachmentType}
        setAttachmentType={setAttachmentType}
        attachmentPath={attachmentPath}
        setAttachmentPath={setAttachmentPath}
        addAttachment={addAttachment}
        inputText={inputText}
        removeAttachment={removeAttachment}
        activeQueuedSends={activeQueuedSends}
        composerQueueDurability={composerQueueDurability}
        editQueuedSend={editQueuedSend}
        removeQueuedSend={removeQueuedSend}
        mentionQuery={mentionQuery}
        mentionResults={mentionResults}
        composerConfig={composerConfig}
        mentionActiveIndex={mentionActiveIndex}
        mentionItemRefs={mentionItemRefs}
        insertMention={insertMention}
        setMentionActiveIndex={setMentionActiveIndex}
        slashOpen={slashOpen}
        slashCommands={slashCommands}
        slashActiveIndex={slashActiveIndex}
        slashItemRefs={slashItemRefs}
        insertSlashCommand={insertSlashCommand}
        setSlashActiveIndex={setSlashActiveIndex}
        composerDraftKey={composerDraftKey}
        loadedComposerDraftKey={loadedComposerDraftKey}
        setAttachments={setAttachments}
        prewarmComposer={prewarmComposer}
        historyIndex={historyIndex}
        sentHistory={sentHistory}
        setHistoryIndex={setHistoryIndex}
        draftBeforeHistoryRef={draftBeforeHistoryRef}
        setSendError={setSendError}
        setSendState={setSendState}
        updateComposerHints={updateComposerHints}
        setMentionQuery={setMentionQuery}
        setSlashOpen={setSlashOpen}
        isComposingRef={isComposingRef}
        handleKeyDown={handleKeyDown}
        handleComposerPaste={handleComposerPaste}
        composerPlaceholder={composerPlaceholder}
        canUseChannelBridge={canUseChannelBridge}
        channelBridge={channelBridge}
        composerQueueTargetKey={composerQueueTargetKey}
        setAttachmentPanelOpen={setAttachmentPanelOpen}
        canUseIdeBridge={canUseIdeBridge}
        ideBridge={ideBridge}
        contextUsage={contextUsage}
        reattachedRunning={reattachedRunning}
        sendMessage={sendMessage}
        canSubmitMessage={canSubmitMessage}
        activeToolCount={activeToolCount}
        backgroundClaudeTasks={backgroundClaudeTasks}
        backgroundingTasks={backgroundingTasks}
        cancelSend={cancelSend}
        awaitingPersistedTurn={awaitingPersistedTurn}
        composerStatusColor={composerStatusColor}
        sessionCostUsd={sessionCostUsd}
        liveStatus={liveStatus}
        usageMessages={messages}
        stripSessionStats={stripSessionStats}
        composerRuntime={composerRuntime}
        composerStatusDetail={composerStatusDetail}
        composerStatus={composerStatus}
        codexThinking={codexThinking}
        composerGitBranch={composerGitBranch}
        setBranchSwitcherOpen={setBranchSwitcherOpen}
        composerWorkingDirectory={composerWorkingDirectory}
        branchSwitcherOpen={branchSwitcherOpen}
        onOpenGit={onOpenGit}
        composerGitTitle={composerGitTitle}
        composerGitSummary={composerGitSummary}
        composerGitHasDetails={composerGitHasDetails}
        handleComposerBranchSwitched={handleComposerBranchSwitched}
        teammatesServices={teammatesServices}
        returnToChat={returnToChat}
        rewindPreview={rewindPreview}
        handleApplyRewind={handleApplyRewind}
        setRewindPreview={setRewindPreview}
        rollbackPreview={rollbackPreview}
        handleApplyRollback={handleApplyRollback}
        setRollbackPreview={setRollbackPreview}
      />
      {pluginOverlay && session ? (
        <PluginSurfaceHost
          surfaceId={pluginOverlay}
          placement="overlay"
          sessionKey={sessionIdentityKey(session)}
          services={sessionPluginServices}
          onClose={() => setPluginOverlay(null)}
        />
      ) : null}
    </div>
  )
}

// Default comparison keeps parent (page) re-renders that don't touch any
// transcript-related prop from re-executing this ~10k-line tree. The page
// re-renders every 5s session list poll (openTabSessions map + selectedProject
// rebind) and on unrelated dashboard state; without memo that re-executed the
// entire component (threading, row layout, all hooks, the whole JSX tree) for
// nothing. Props are referentially stable across idle polls (see
// mergeMessages' identity bail-out in page.tsx and the threaded cache below),
// so a stable-compare memo succeeds on every idle tick.
const MemoMessageViewInner = memo(MessageViewInner)
const CoordinatorInspector = dynamic(() => import('./CoordinatorInspector'))

function MessageViewShell(props: Props) {
  const owner = props.session ? sessionIdentityKey(props.session) : 'unselected'
  const [inspection, setInspection] = useState<{ owner: string; agent: ProtocolAgent } | null>(null)
  const inspect = useCallback((agent: ProtocolAgent) => setInspection({ owner, agent }), [owner])
  const close = useCallback(() => setInspection(null), [])
  const agent = inspection?.owner === owner ? inspection.agent : null
  if (props.hideCoordinator) return <MemoMessageViewInner {...props} />
  return (
    <div className="brumby-coord-reader-layout" data-teammate={agent ? true : undefined}>
      <div className="brumby-coord-lead-reader">
        <MemoMessageViewInner {...props} onInspectTeammate={inspect} />
      </div>
      {agent ? (
        <div className="brumby-coord-teammate-reader">
          <CoordinatorInspector key={agent.sessionId} agent={agent} onClose={close} />
        </div>
      ) : null}
    </div>
  )
}
const MessageView = memo(MessageViewShell)
export default MessageView

/** @jsxImportSource @opentui/react */
import { modelHasFastMode, providerHasFastMode } from '../../lib/fastMode'
import { Drawn, createStoredCell, useCell, useCellEffect, useDerived, markRootRender, drawn, type ReadableCell, useDerivedCell, useSteadyDerivedCell, useDerivedData } from './cell'
import { SpanText } from './SpanText'
import { useDistinctState } from './useDistinctState'
import { rawDocument } from './rawTranscript'
import { VirtualSidebarRows } from './app/VirtualSidebarRows'
import type { RevealRow } from './VirtualTranscriptRows'
import { createCachedLookup } from './app/cachedLookup'
import { markStartupReady } from './shell/startupReady'
import { pluginWaiting } from '../../lib/plugins/runtimeActivity'
import { isClaudeComposerPermissionMode } from '../../lib/claudePermissionMode'
import { isStripStat, joinStripSegments, shapeStripSegments } from './composerStrip'
import { useSessionPrActions, useSessionPrAutoLink } from './app/slices/sessionPr'
import { useComposerTurnContext } from '../../lib/plugins/useComposerTurnContext'
import { matchPluginComposerSlashCommand, pluginComposerSlashInput } from '../../lib/plugins/composerSlash'
import { mergeComposerRewrite } from '../../lib/plugins/composer'
import { ModAppPublisher } from './app/overlays/ModAppPublisher'
import type { QuestionResponseOptions } from '../../lib/claudeQuestionOutcomes'
import { presentationIndex, type WindowPresentation } from './windowPresentation'
import { registerWindowBridge } from './windowControlBridge'
import { VerticalTabs, verticalTabRailWidth } from './VerticalTabs'
import { useMouseHover } from './mouseHover'
import { tabStripName, tabStripActivity, tabStripWidth, horizontalTabBarHeight, tabPaintWidth } from './tabStrip'
import { panelSurfaceAvailability, RIGHT_PANEL_SURFACE_KINDS, surfaceKindLabel } from '../../lib/rightPanel'
import { getComposerHistoryIndex } from './composerHistoryIndex'
import { indexComposerMessages, visibleComposerMessages } from '../../lib/composerTranscript'
import { createComposerSessions, useComposerSessionState } from '../../lib/composerSessions'
import { SessionTabConnection, tabIndexAt } from './SessionTabConnection'
import { liveMessageSessionKey, upsertThreadedMessage } from './liveTranscriptState'
import { formatAsyncQuestionAnswers } from '../../lib/asyncQuestions'
import { createSidebarSessionSearch } from './sidebarSessionSearch'
import { hideScratchSessions } from './scratchSessions'

import { composerProjectLabel, cycleTranscriptWidth } from './engineeringLayout'

import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, startTransition, useState, useSyncExternalStore } from 'react'
import { recordVoice } from './voiceRecorder'
import { lazyComponent } from './lazyComponent'
import { PluginSurfaceHost } from './shell/PluginSurfaceHost'
import { tuiFocus } from './shell/focusService'
import { tuiIde } from './shell/ideService'
import type { TuiPluginCapture, TuiPluginServices, TuiProvidedPluginServices } from './shell/pluginTypes'
import { freezeActivitySessions } from '../../lib/plugins/applicationHost'
import { useApplicationPlugins } from '../../lib/plugins/useApplicationPlugins'
import { usePluginCommands } from '../../lib/plugins/usePluginCommands'
import { tuiPluginCommands } from './shell/pluginCommands'
import { tuiApplicationPlugins } from './shell/applicationPlugins'
import type { PluginApplicationServices } from '../../lib/plugins/application'
import { readPinnedTabs, readPinnedTabsRow, togglePinnedTab, togglePinnedTabsRow, usePinnedTabs, usePinnedTabsRow } from './tabPinsStore'
import { moveTabKey, moveTabKeyTo } from './tabOrder'
import { applyPluginSettings, isPluginEnabled } from '../../lib/plugins/enablement'
import { useDisabledPlugins } from '../../lib/plugins/useDisabledPlugins'
import { isProviderEnabled } from '../../lib/plugins/providerPlugins'
import { readPluginSettingsFile } from '../../lib/plugins/settingsFile'
import { getPluginCommand, getPluginSurface, isPluginPanelSurfaceId, isPluginSurfaceId, listPluginCommands, type PluginSurfaceId, type ResolvedPluginCommand } from '../../lib/plugins/catalog'
import type { PluginKeyChord, PluginServiceId } from '../../lib/plugins/types'
import { NewSessionModal, enabledNewSessionProviders } from './NewSessionModal'
import { readBridgeConfigFromEnv, subscribeToChannelEvents, type ChannelEvent } from '../../lib/channelBridge'
import {
  createChannelBridgeMessageId,
  flushChannelBridgeOutbox,
  sendDurableChannelMessage,
} from '../../lib/channelBridgeOutbox'
import { readIdeBridgeConfigFromEnv, sendIdeAtMention } from '../../lib/ideBridge'
import { toastExtraRows, toastStackTop } from './ToastOverlay'
import { usePublishObservedTranscript } from '../../lib/plugins/observedTranscripts'
import { tuiNotifications } from '../../lib/plugins/notifications'
import { tuiActivityFeed } from '../../lib/plugins/activityFeed'
import { useActivityControl } from './app/slices/activityControl'
import { PluginWidgetHost, TopBarWidgetHost } from './shell/PluginWidgetHost'
import { usePluginWidgets } from '../../lib/plugins/usePluginWidgets'
import { tuiPluginWidgets } from './shell/widgetPlugins'
import type { PluginShellOverview, ShellOverviewAction, ShellOverviewPr, ShellOverviewSession } from '../../lib/plugins/shellOverview'
import { useBarItems } from '../../lib/plugins/useBarItems'
import type { StripItemEntry } from '../../lib/plugins/stripItems'
import { StripItemsFeed } from './app/overlays/StripItemsFeed'
import { tightestPlanLimit } from '../../lib/sessionStripStats'
import { peekSessionPr, subscribeSessionPr } from './sessionPrStore'
import { toast } from './toastStore'
import { toBmpSafe } from './bmp'
import { useTerminalTitle } from './terminalTitle'
import { railActivityGlyph, railGlyphsOf, railSettledGlyph } from './app/railGlyphs'
import { setChromeRail, setChromeText, setPlaceholderMode, setWording } from './app/chromeText'
import { revealedText, setStreamReveal, setStreamRefresh } from './app/timing'
import { setBehavior } from './app/behavior'
import { setMarkdownGlyphs } from './markdownGlyphs'
import { loadBridgeMessagesForSession, addBridgeMessage, channelBridgeFileOutboxStorage } from '../../lib/bridgeMessages'
import { isAgentProvider, getProviderCapabilities } from '../../lib/provider'
import { TaskSidePanel } from './TaskSidePanel'
import { openExternalUrl } from './terminalBrowser'
import { parseTuiLinkTarget } from '../../lib/tuiLinkTargets'
import { SurfacePanel } from './SurfacePanel'
import { WindowButton } from './WindowButton'
import { FULLSCREEN_EXIT_LABEL } from './app/PromptNavigation'
import { useTranscriptWindowPositions } from './transcriptWindowState'
import { swapPaneSlots, placePaneSlot, adoptPrimaryWindow, arrangePaneTree, movePaneToEdge, replacePrimaryWindow, removePrimaryWindow, placeWindowSplit, validWindowSplitTree, reconcileWindowSplitTree, computeWindowSplitTree, splitTreeFromRects, splitWindowLeaf, splitPath, updateSplitRatio, evenWindowSplitTree, rotateWindowSplitTree, type WindowSplitTree, type WindowSplitNode } from './windowSplitTree'
import { WINDOW_SURFACE_TITLES, surfaceKindOf, surfaceTitle, type WindowSurfaceKind } from './windowSurfaceNames'
import { copySurfaceViewState, migratePanelViewState, surfaceViewNamespace } from './windowViewState'
import { WorkspaceOverview } from './WorkspaceOverview'
import { moveWorkspaceWindow } from './workspaceWindowMove'
import { applyWorkspaceWindowAction, restoreShelvedWorkspaceWindow, shelveWorkspaceWindow } from './workspaceWindowShelf'
import { reassignShell } from './shellStore'
import { reassignProcess } from './processStore'
import type { OverviewNode, OverviewWindow } from './workspaceOverviewData'
import { WindowControlOverlay } from './WindowControlOverlay'
import { focusAfterWindowClose, WINDOW_CONTROL_ACTIONS, WINDOW_MENU_ACTIONS, WINDOW_RESIZE_ACTIONS, windowManagementKey, type WindowControlAction, type WindowControlContext, type ControlWindow } from './windowControls'
import { findPopoverWindow, isPopoverWindowKind, nextSurfaceId, pinFor, POPOVER_WINDOWS, readSurfaceMeta, type PopoverWindowKind, type SurfaceMeta } from './popoverWindows'
import { addToStack, clampFloatingRect, defaultFloatingRect, liveStacks, removeFromStack, replaceWindowKey, stackNeighbour, stackOf, stackSuccessor, type FloatingRect, type WindowStack } from './windowTabs'

import { fitWindows, isSurfaceWindowKey, moveWindowBeside, orderWindows, surfaceIdOfKey, surfaceWindowKey, swapWindowSlots } from './windowOrder'
import { computeResponsiveWindowLayout, type WindowGroupKey, type WindowWeights, windowLayoutRects, windowPreviewLines, readerShareAt, windowDropZone, windowDropZoneRect, windowInDirection, type WindowArrangement, type WindowDirection, type WindowDropZone } from './windowLayout'
import type { WindowLayoutAction } from './WindowLayoutPicker'
import type { ContextMenuItem } from './ContextMenu'
import { startSpacesBackground } from './spacesBackground'
import { SpacesController, canonicalSpacePath } from './spacesStore'
import { WorkspaceViewContext, useWorkspaceContext, useWorkspaceState, useQuietWorkspaceState, useWorkspaceRef, workspaceStorageKey, useWorkspaceCell } from './workspaceContext'
import { WorkspaceTabs, WorkspaceLauncher, SpacesManager, NEW_SPACE_ID } from './SpacesNavigation'
import { SidebarFilters } from './app/SidebarFilters'
import { SidebarStatus } from './app/SidebarChrome'
import { useSessionSidebarState } from './app/state/sessionSidebarState'
import { LIGHT_THEME } from '../theme'
import { WindowHistory } from './windowHistory'
import { windowSessionTarget, type WindowTarget } from './windowTargets'
import type { BroadcastDelivery } from './windowBroadcast'
import { waitingPreview } from './previewWindow'
import { nextWindowNeedingAttention, observeWindowAttention, windowBadgeSnapshot, windowAttentionBadge, type WindowBadges, type WindowAttention } from './windowAttention'
import { planWindowSessionDrop, type WindowSessionDrop } from './windowOperations'
import { coordinatorWindowBadges, planCoordinatorWorkspace } from './coordinatorWorkspace'
import { useCoordinatorWorkspace } from './useCoordinatorWorkspace'
import { deleteWindowLayout, describeSavedLayout, listSavedWindowLayouts, saveWindowLayout, updateWindowLayout, type SavedWindowLayout } from './windowLayoutStore'
import {
  EMPTY_SURFACE_PANEL,
  activeSurface,
  closeSurface as closeSurfaceIn,
  cycleSurface as cycleSurfaceIn,
  openSurface as openSurfaceIn,
  type TuiSurface,
} from './surfacePanelState'
import type { RightPanelSurfaceKind } from '../../lib/rightPanel'
import {
  appendComposerSentHistory,
  flushComposerStashWrites,
  readComposerDraft,
  readComposerDraftParts,
  readComposerQueue,
  readComposerSentHistory,
  readComposerStash,
  readComposerHistoryScope,
  scheduleWriteComposerStash,
  writeComposerHistoryScope,
  type ComposerHistoryScope,
} from '../../lib/tuiComposerState'
import { frecencyKey, frecencyPrefix, readFrecencyScores, recordFrecencyUse } from '../../lib/tuiFrecency'
import { registerExtraTreeSitterParsers } from './treeSitterParsers'
import { startTuiMetricsLogger, noteRenderFrame, noteTuiComposerLatency, noteTuiNavLatency, registerTuiMetricsGauge, logCardRecompute } from './metricsLogger'


import type { SelectedLineRange } from '@pierre/diffs'
import { LayoutEvents, RGBA, TextAttributes } from '@opentui/core'
import { rectsAround, sameRect, type Rect } from './app/backdropHole'
import type { BoxRenderable, MouseEvent, ScrollBoxRenderable, SelectOption, TabSelectOption, TabSelectRenderable, TextareaRenderable } from '@opentui/core'


import { TranscriptDetailCache } from './transcriptDetailCache'
import { mainTranscriptBudget } from './sessionCacheBudget'


import { setBorderTheme } from './borderThemes'
import { registerRootKeyDispatch } from './mouseKeys'
import { flushSync, useKeyboard, usePaste, useRenderer, useSelectionHandler, useTerminalDimensions } from '@opentui/react'
import {
  formatProviderLabel,
  formatSessionProject,
  formatSessionTitle,
  buildTaskActiveForms,
  formatTranscriptCard,
  type TuiTranscriptCard,
} from '../format'
import { transcriptText } from './transcriptTextWorkerClient'
import { editTextInEditor, openTranscriptInPager } from './transcriptPager'
import { computeTurnDurationsMs, stripToolCallBlocks, type ThreadedMessage } from '../../lib/threading'
import { buildTaskRegistry } from '../../lib/taskRegistry'
import { buildDiffCommentComposerPrompt } from '../../lib/diffCommentComposer'
import {
  clearComposerQueueTarget,
  createComposerQueueItemId,
  mergeComposerAttachments,
  rekeyComposerQueueTarget,
  removeComposerQueueItem,
  restoreComposerDraftPayload,
  selectComposerQueueTarget,
} from '../../lib/composerAttachments'
import { getProviderAccent, getThemePalette, setTerminalPaletteTheme, terminalPaletteTheme, type TerminalReportedColors, setActiveTheme, type TuiDensity, type TuiThemeMode, type TuiTranscriptView } from '../theme'
import { patchTuiSession, readTuiDensity, readTuiDiffLayout, readTuiFocusMode, readTuiStickyHeaders, readTuiLightweightWindows, readTuiProvider, readTuiProviderInstances, readTuiRailVisible, readTuiSessionDiagnostics, readTuiSessionReaderState, readTuiSessionMetadata, readTuiSidebarSort, readTuiHideScratchSessions, readTuiShowSettledSessions, writeTuiShowSettledSessions, updateTuiSessionInbox, readTuiSidebarWidth, readTuiShowToolCalls, readTuiTabsEnabled, readTuiTabOrientation, readTuiSplitPanes, readTuiSplitOrientation, readTuiSplitReaderShare, readTuiDaemonWarning, readTuiTheme, readTuiThemeFollow, readTuiBorders, readTuiTranscriptView, readTuiWorktreePaths, readTuiCustomViews, writeTuiCustomViews, readTuiTranscriptWidth, readTuiVelocityScroll, readTuiSurfacePanelPlacement, readTuiWindowArrangement, readTuiSessionBookmarkIds, readTuiAllBookmarks, toggleTuiSessionBookmark, runTuiSessionAction, streamTuiSessionTurn, sendTuiCrossSessionMessage, interruptTuiSessionTurn, searchTuiSessionIndex, listTuiRunningSessions, listTuiAddressableSessions, readTuiRuntimeActivity, dismissTuiViewerAttention, createTuiSession, forkTuiSession, rewindTuiSession, listTuiCheckpoints, restoreTuiCheckpoint, readTuiComposerOptions, listTuiProtocolRuns, readTuiProtocolRun, startTuiProtocolRun, stopTuiProtocolRun, cleanupTuiProtocolRunWorktrees, createTuiWorktreeTask, findTuiWorktreeTask, mergeTuiWorktreeTask, removeTuiWorktreeTask, type WorktreeTask, prewarmTuiSession, writeTuiDensity, writeTuiDiffLayout, writeTuiFocusMode, writeTuiStickyHeaders, writeTuiLightweightWindows, writeTuiProvider, writeTuiRailVisible, writeTuiSessionReaderState, writeTuiShowToolCalls, writeTuiSidebarSort, writeTuiHideScratchSessions, writeTuiSidebarWidth, writeTuiTabsEnabled, writeTuiTabOrientation, writeTuiSplitPanes, writeTuiSplitOrientation, writeTuiSplitReaderShare, writeTuiTheme, writeTuiThemeFollow, writeTuiBorders, writeTuiThemeSync, writeTuiTranscriptView, writeTuiTranscriptWidth, writeTuiVelocityScroll, writeTuiSurfacePanelPlacement, writeTuiWindowArrangement, type TuiSessionDetail, type TuiProviderInstanceChoice, type TuiDiffLayout, type TuiSidebarSort, type TuiTranscriptWidth } from '../../lib/tui/service'
import { peekTuiClaudePlanLimits, peekTuiWorktreePaths, readTuiClaudePlanLimits, readTuiLineHistory, readTuiDailySummary, readTuiWhatsNew } from '../../lib/tui/service'
import type { DailySummaryRange } from '../../lib/dailySummary'
import { buildSelectionAskPrompt, type SelectionAskInput } from '../../lib/selectionAsk'
import { type ClaudePlanLimits } from '../../lib/claudePlanLimits'
import type { MessageBookmark } from '../../lib/messageBookmarks'
import type { PlaybookSummary, ProtocolAgent, ProtocolAutonomy, ProtocolRunSnapshot } from '../../lib/agentProtocol'
import {
  extractClaudeStreamToolInputDelta,
  extractClaudeStreamToolResults,
  extractClaudeStreamToolUse,
  normalizeClaudeStreamThreadedMessage,
  parseClaudeStreamToolInput,
} from '../../lib/claudeMapper'
import { normalizeCodexStreamThreadedMessage } from '../../lib/codexMapper'
import { readTuiSessionMetadataAsync } from './metadataWorkerClient'
import { useComposerEngagement } from './sessionPrewarm'
import { useTranscriptSessionLoader } from './useTranscriptSessionLoader'
import { RetainedWindow } from './windowActivity'

import { useStableEvent } from './useStableEvent'
import { EMPTY_COMMAND_PALETTE } from './app/commandPaletteState'
import { useSteadyValue } from '../../lib/plugins/steady'
import { useTranscriptWindowChromeHost, type WindowChrome } from './windowChrome'
import { transcriptWindowCommand } from './transcriptWindowInput'




import { sessionTranscriptUpdatedAt } from './sessionRefreshPolicy'
import { filterComposerMentionFilesAsync } from './composerMentionWorkerClient'
import {
  attachedTranscriptCardsForVariant,
  readTuiSessionsAsync,
  readTuiSessionDetailAsync,
  readTuiSubagentSummariesAsync,
  readTuiSubagentTranscriptAsync,
  formatTranscriptCardsAsync,
  readTuiComposerAffordancesAsync,
  getTranscriptCardsSync,
  warmTranscriptAsync,
} from './sessionDetailWorkerClient'
import type { TuiSessionReaderState } from '../../lib/tuiState'
import type { AgentProvider, ContextUsage, ProviderSelection, RunningSessionRef, SendAttachment, SendState, Session, SessionComposerAgentOption, SubagentSummary } from '../../lib/types'
import { fitText, joinMeta } from './textLayout'
import { Slot } from './slots'
import { tuiIslandDismissals } from '../../lib/tui/islandDismissals'
import { peekGitSummaryCached, readGitSummaryCached } from './gitSummaryCache'
import './slotRegistrations'
import { coordinatorSidebarHeaderText, CoordinatorFilters } from './CoordinatorSidebar'
import {
  getCoordinatorState,
  navigateCoordinatorTree,
  setCoordinatorSelectedKey,
  subscribeCoordinator,
  cycleCoordinatorFilter,
} from './coordinatorStore'
import { getCoordinatorRunGoals, requestCoordinatorRunGoals, subscribeCoordinatorRunGoals } from './coordinatorRunGoalStore'
import { parseCoordinatorSessionTitle } from '../../lib/coordinatorSessionTitle'
import { getTeamAttention, startTeamAttentionFeed, subscribeTeamAttention } from './teamAttentionStore'
import { getBeadMarks, startBeadMarkFeed, subscribeBeadMarks } from './beadMarkStore'
import type { CoordinatorPickerFilter } from '../../lib/coordinatorSignals'
import { AttentionInboxPopover, attentionItemNeedsInput, type AttentionItem } from './AttentionInboxPopover'
import type { RemoteCoordinatorTarget } from '../../lib/tui/remoteCoordinator'
import { MODAL_CONTENT_Z_INDEX, MODAL_SCRIM_Z_INDEX, TOP_CENTER_WIDGET_Z_INDEX, paintModalScrim } from './layers'
import { TeammatesAttention } from './TeammatesAttention'
import { coordinatorAlertDelivery } from '../../lib/coordinatorSignals'
import {
  closeInteractiveCoordinator,
  isInteractiveCoordinatorOpen,
  openInteractiveCoordinator,
  subscribeInteractiveCoordinator,
  subscribeInteractiveCoordinatorNotifications,
  getInteractiveCoordinatorNotifications,
} from './interactiveCoordinatorStore'
import { getContinueInCliCommand } from '../../lib/cliContinue'
import { commandResultExpectsTranscript, isNativeComposerCommandText } from '../../lib/composerCommands'
import { deliverComposerSteer } from '../../lib/composerSteering'
import { checkpointForPrompt } from '../../lib/rewindCheckpoint'
import { buildContextHandoffPrompt } from '../../lib/contextHandoff'
import { buildHandoffBriefMarkdown } from '../../lib/handoffBrief'
import { recordContextTransfer } from '../../lib/contextTransfers'
import { forkPointBefore, rewindCandidates, type RewindCandidate } from './rewindTargets'
import { parseClaudeCommandLifecycle } from '../../lib/claudeCommandLifecycle'
import { isTransientSendError, MAX_TRANSIENT_SEND_RETRIES, transientRetryBackoffMs, TransientAwareSendError, type UsageLimitKind } from '../../lib/transientError'
import { listProjectFiles } from '../../lib/projectFiles'
import type { GitSummary } from '../../lib/gitProvider'
import { runGitCommand } from '../../lib/gitNodeProvider'
import { getSlashCommandSuggestions, filterSlashCommands, normalizeSlashCommandSuggestions, type SlashCommandSuggestion } from '../../lib/slashCommands'
import { parseCrossSessionComposerCommand } from '../../lib/crossSessionCommands'
import { getProviderComposer, pickProviderExample } from '../../lib/providerComposer'
import { isPendingRequestGone, PENDING_REQUEST_GONE_NOTICE } from '../../lib/pendingRequestGone'
import { initialQuestionState, defaultPermissionOptionIndex, extractPendingPermission, permissionMcpServerLabel, extractPendingPermissions, extractPermissionReply, permissionOptionsFor, type PendingPermission, type PendingQuestionAnswers, type PendingQuestionOption, type PermissionOption, type PermissionResponse } from '../../lib/permissions'
import type { readViewSessionComposerOptions } from '../../lib/sessionBackend'
import {
  sessionMessageFingerprint,
  sessionMessageSequenceFingerprint,
  summarizeDurableSessionMessages,
} from './messageFingerprint'
import { mkdirSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { adjustSplitReaderShare, calculateSplitPaneLayout, evenSplitReaderShare, groupItemsBySplitPaneKey, isComposerTargetReady, removeSplitPaneKey, resolveComposerTargetSession, resolveCoordinationTranscriptTarget, resolveSelectedSession, resolveSelectedSessionIndex, runComposerSessionPreparation, SPLIT_SHARE_EVEN, SPLIT_SHARE_MAX, SPLIT_SHARE_MIN, SPLIT_SHARE_STEP, type SplitPaneOrientation, planTeammateWatch } from './splitPaneState'
import {
  CHORD_HELP_REVEAL_MS,
  CHORD_PENDING_TIMEOUT_MS,
  chordKeyEvent,
  type ChordKeyEvent,
  type ChordHelpRow,
  chordHelpKeyWidth,
  chordHelpRows,
  chordHintText,
  chordUnknownKeyNotice,
  COMMAND_CHORD_MAP,
  SPLIT_CHORD_MAP,
  type ChordMap,
} from './chordHelp'
import { userKeyProblems } from './userKeys'
import { isAltKey, isCtrlKey, isCtrlShiftKey, isShiftedKey, PORTABLE_COMMAND_CHORDS, portableCommandChord } from './shortcutKeys'
import { type RunningRegistryEntry, type MenuPoint, type WindowItem, type ComposerPromptPart, type QueuedComposerSend, type ComposerDraftSnapshot, type ClipboardImage, type SseFrame, type TuiLiveToolActivity, type PendingInboxEdit, type SidebarEntry, type SidebarSubagentEntry, type ModelPickerOption, type TuiEffort, type PaneFocus, type TuiMentionResult, type SteeredComposerSend, type TuiPermissionMode, type TuiCodexApproval, type TuiCopilotPermissionMode, type TuiCopilotContextTier, type ModelPickerFocus, type ComposerPromptPartRange, type ComposerSubmission, CLAUDE_PERMISSION_MODE_ORDER, type PaletteRow, type PaletteCommand, type NoticeTone } from './app/types'
import { NATIVE_OSC_ENABLED, RECENT_WRITE_ACTIVE_MS, SYNC_FORMAT_CARD_LIMIT, AWAITING_PERSISTED_TURN_TIMEOUT_MS, COMPOSER_GIT_SUMMARY_POLL_MS, COMPOSER_GIT_SUMMARY_IDLE_POLL_MS, COMPOSER_AFFORDANCES_CACHE_MAX, COMPOSER_AFFORDANCES_TTL_MS, DETAIL_OPEN_DELAY_MS, CLAUDE_METADATA_REFRESH_MS, DEFAULT_METADATA_REFRESH_MS, CLAUDE_BACKGROUND_METADATA_REFRESH_MS, DEFAULT_BACKGROUND_METADATA_REFRESH_MS, METADATA_REQUEST_TIMEOUT_MS, ATTACHED_DAEMON_HOST, EXIT_CLEANUP_TIMEOUT_MS, ATTENTION_DONE_LIMIT, LIVE_TEXT_FLUSH_MS, STREAM_STALL_SENTINEL, CLAUDE_STREAM_STALL_MS, NOTIFY_AFTER_MS, NOTIFY_PREVIEW_CHARS, REATTACH_POLL_MS, DETAIL_OPEN_CACHED_DELAY_MS, NEIGHBOR_PREFETCH_RADIUS, NEIGHBOR_PREFETCH_DELAY_MS, SESSION_REFRESH_MS, DETAIL_REFRESH_MS, IS_WINDOWS, SEARCH_MAX_CHARS } from './app/timing'
import { FLOATING_PANE_INDEX, READER_CARD_WINDOW, DEFAULT_SIDEBAR_WIDTH, TASK_PANEL_DEFAULT_WIDTH, SURFACE_PANEL_DEFAULT_WIDTH, SURFACE_PANEL_DEFAULT_ROWS, SUBAGENT_SUMMARY_CACHE_LIMIT, COMPOSER_DOCK_CHROME_HEIGHT, CHAT_COMPOSER_MIN_HEIGHT, CHAT_COMPOSER_CHROME_HEIGHT, COMPOSER_MAX_HEIGHT, COMPOSER_MIN_HEIGHT, SURFACE_PANEL_MIN_ROWS, SURFACE_PANEL_READER_MIN_ROWS, TASK_PANEL_MIN_WIDTH, MIN_READER_WIDTH, SURFACE_PANEL_MIN_WIDTH, MIN_SIDEBAR_WIDTH, SPLIT_TREE_LIMITS, ZOOM_TREE_LIMITS, SPLIT_PANE_MAX, SPLIT_PANE_ARRANGED_MAX, SPLIT_PANE_MIN_WIDTH, SPLIT_PANE_MIN_ROWS, MIN_READER_ROWS, FULLSCREEN_PANE_INDEX, COMPOSER_WINDOW_MAX_WIDTH, COMPOSER_WINDOW_MAX_HEIGHT, VELOCITY_SCROLL_RESET_MS, VELOCITY_SCROLL_RAMP_MS, VELOCITY_SCROLL_MAX_STEP, WORKTREE_TASK_CWD_SEGMENT, TASK_PANEL_RESIZE_STEP, TERMINAL_SELECTION_COPY_WINDOW_MS, MULTI_INSTANCE_SURFACES, SURFACE_POPOVER_KINDS, SIDEBAR_RESIZE_STEP, SURFACE_PANEL_ROW_STEP, SURFACE_PANEL_RESIZE_STEP, SURFACE_PANEL_MAX_WIDTH, COMPOSER_SHELL_CURSOR, COMPOSER_PROMPT_CURSOR } from './app/layoutConstants'
import { clamp } from './app/util'
import { PERF_LOG, PERF_LOG_PATH, CARD_PROFILE, noteRootRender, FRAME_TIMING_NEEDED, recordFramePerf, sameJson } from './app/perf'
import { subscribePluginThemes, type ThemeMenuGroup, THEMES, isLightThemeMode, OMZ_MODES, TERMINAL_PALETTE_MODE, THEME_GROUPS, filterThemeModes, themeGroupModes, THEME_LABELS, THEME_DESCRIPTIONS } from './app/themes'
import { pastedImageDisplayName, isComposerDraftSnapshot, isQueuedComposerSend, type ComposerDraftShape, composerDraftLineCount, activeMentionAttachments, composerSnapshotText, attachmentCountLabel, computeComposerDraftShape, sameComposerDraftShape, detectMentionAtCursor, imageAttachmentCount, pasteImageMimeType, inferPastedImageMimeType, composerKeyBindings, compactComposerEntryText, composerEntryLineCount } from './app/composerInput'
import { cardClipboardText, writeClipboard, normalizePastedFilePath, pastedFileMimeTypeForPath, readClipboardImage, readClipboardText, isWslRuntime } from './app/clipboard'
import { type InlineTextSegment, renderInlineTextSegments, renderInlineMarkdownSpans, LIVE_PREVIEW_HEIGHT, wrapLivePreviewTail, LIVE_PREVIEW_BODY_LINES, inlineSegmentIndexAt, inlineSegmentActionAt, inlineSegmentPressProps, composerSendingHintSegments, DraftLengthSpans, LivePreviewCard } from './app/inlineText'
import { contextBarColor, formatContextUsageChip, formatLiveOutputTokens, fmtTokens, footerDockStatsReserve, formatTuiComposerIdleHint, fitHintText, contextBarSegments } from './app/contextMeter'
import { formatModelChipValue, timeAgo } from './app/format'
import { Spinner, TAB_SPINNER_FRAMES, ComposerWaitingStatus, IdleTicker, setSpinnerFramesStyle } from './app/chrome'
import { isLiveAssistantTextMessage, hasLiveAssistantMessage, persistedTurnSettled, hasPersistedAssistantAfterBaseline, hasPersistedUserAfterBaseline, completeCodexQuestionLiveMessage, makeLiveUserMessage, codexQuestionLiveMessage, streamEventIndex, updateLiveToolThreadInput, applyLiveToolResult, extractOpenCodeLiveToolThread, extractOpenCodeLiveSubagent, extractCodexLiveToolActivity, applyLiveToolActivity, appendCodexLiveToolOutput, extractCopilotFinalAssistantMessage, extractStreamingAssistantText, extractStreamingReasoningText, shouldReplaceLiveAssistantText, makeLiveAssistantTextMessage, extractCodexVisibleAssistantText, shouldReplaceCodexVisibleAssistantText, liveAssistantTextKey, extractSseFrames } from './app/liveStream'
import { mergeCoordinatorGroups, liftNeedsInput, liftSidebarGroup, PINNED_SESSIONS_KEY, RUNNING_SESSIONS_KEY, isCollapsedByDefaultProject, sessionKey, sessionActivityMs, groupSidebarDates, buildSidebarEntries, sidebarEntrySession, withPendingInboxEdits, sessionsShallowEqual, sessionDetailOwnerKeys, isSessionRecentlyTouched, PENDING_INBOX_EDIT_MS } from './app/sessionList'
import { registerSubagentRowOpener } from './app/windowCardActions'
import { handleTurnOutlineKey } from './app/turnOutline'
import { subagentName } from '../../lib/subagentActivity'
import type { SubagentActivity } from '../../lib/types'
import { mixHexColor, buildComposerSyntaxStyle, densityConfig, buildSyntaxStyle, registerTurnSummaryOpener, setToolColorMode } from './app/transcriptStyle'


import { cardDiffText, filePathFromDiffText, agentToolCardsFor, agentToolCardIsExpanded, nestedAgentToolDisplay, visibleCardsForTranscriptView, resolveExpandedCardKeys } from './app/transcriptRows'

import { type TranscriptDiffNoteDraft, type TranscriptDiffNote, transcriptDiffCardNamespace, transcriptDiffSelectionKey, transcriptDiffSelectionLineLabel, transcriptDiffSelectionSpanFromRowRange, nextTranscriptDiffRowIndex } from './app/transcriptDiffSelection'
import { sessionProviderLabel, effortPickerOptions, PERMISSION_MODE_GLYPH, PERMISSION_MODE_LABEL, QUESTION_PREVIEW_MAX_LINES, QUESTION_PICKER_MIN_TRANSCRIPT_ROWS, QUESTION_PICKER_MIN_ROWS, QUESTION_PREVIEW_MIN_ROWS, providerOptionIndex, providerSelectOptions, TUI_PROVIDER_TAG } from './app/pickers'
import { FLEET_PAGE_SIZE, TRANSCRIPT_VIEWS, COMMANDS, tuiCommandEquivalent, RUNNING_INSIDE_TMUX, TRANSCRIPT_VIEW_LABELS, TRANSCRIPT_VIEW_DESCRIPTIONS } from './app/commands'
import { createLazyTranscriptIndexLookup } from './app/transcriptIndex'
import { type TranscriptCardSelectionVariants, selectTranscriptCardVariants } from './app/TranscriptCard'

import { type WindowSurfaceId, isDoubleClick, SPLIT_PANE_EMPTY_LIVE, PinnedSessionDetail, type SplitPaneHandle, SplitTranscriptPane } from './app/SplitTranscriptPane'
import { terminalSelectionCopyDestination } from './app/terminalSelection'
import { keepEmpty, keepFiltered, sameKeys, touchMapEntry, pruneSessionCaches } from './app/collections'
import { ExitConfirmOverlay } from './app/overlays/ExitConfirmOverlay'
import { QuestionPickerOverlay } from './app/overlays/QuestionPickerOverlay'
import { useComposerAccessoryController } from '../../lib/plugins/useComposerAccessories'
import { ComposerAccessoryHost } from './shell/ComposerAccessoryHost'
import { TranscriptSearchBar } from './app/overlays/TranscriptSearchBar'
import { SessionSearchBar } from './app/overlays/SessionSearchBar'
import { SurfacePanelResizeLayer } from './app/overlays/SurfacePanelResizeLayer'
import { tuiPlaybooks } from './shell/playbooksService'
import { createTuiRunLaunchService } from './shell/runLaunchService'
import { tuiHandoff } from './shell/handoffService'
import { tuiBookmarks } from './shell/bookmarksService'
import { tuiSchedules } from './shell/schedulesService'
import { tuiBeads } from './shell/beadsService'
import { tuiProjects } from './shell/projectsService'
import { tuiChiefOfStaff } from './shell/chiefOfStaffService'
import { tuiPstack } from './shell/pstackService'
import { tuiMattSkills } from './shell/mattSkillsService'
import { tuiSpecKit } from './shell/specKitService'
import { tuiCompound } from './shell/compoundService'
import { tuiProvenance } from './shell/provenanceService'
import { tuiLineCost } from './shell/lineCostService'
import { tuiArchive, tuiSessionExport } from './shell/archiveService'
import { tuiPanels } from './shell/panelService'
import { tuiComprehension } from './shell/comprehensionService'
import { tuiMultiplayer } from './shell/multiplayerService'
import { tuiCheckpoints } from './shell/checkpointsService'
import { tuiSessionInsights } from './shell/sessionInsightsService'
import { tuiRemoteAccess } from './shell/remoteAccessService'
import type { StartProtocolRunResult } from '../../lib/agentProtocol'
import { SessionDragOverlay } from './app/overlays/SessionDragOverlay'
import { SplitDividerLabel } from './app/overlays/SplitDividerLabel'
import { ComposerStatusMessage } from './app/overlays/ComposerStatusMessage'
import { FloatingWindowLayer } from './app/overlays/FloatingWindowLayer'
import { BordersContext, SectionFrame } from './app/borders'
import { CommandPaletteOverlay } from './app/overlays/CommandPaletteOverlay'
import { ChordHelpOverlay } from './app/overlays/ChordHelpOverlay'
import { TranscriptViewMenuOverlay } from './app/overlays/TranscriptViewMenuOverlay'
import { SessionRail } from './app/overlays/SessionRail'
import { ExplorerOpenSessions, hasMixedProviders } from './app/ExplorerRail'
import { RailActivityBar, RailSectionHeading, availableRailSections, railSectionTitle, type RailBadges, type RailSection } from './app/RailSections'
import { TaskSidePanelFrame } from './app/overlays/TaskSidePanelFrame'
import { cycleDensityValue, currentProjectName } from './app/viewHelpers'
import { TUI_HANDOFF_COMMAND, CODEX_LIVE_ASSISTANT_UUID, CLAUDE_LIVE_ASSISTANT_UUID_PREFIX, TUI_SLASH_HINTS } from './app/composerConstants'
import { pluginSurfaceWants, TUI_KEYED_PLUGIN_COMMANDS } from './app/pluginCommands'
import { PluginManagerPopover, ContextMenu, WindowBroadcastPopover, WindowLayoutPicker, RemoteCoordinatorPopover } from './app/lazyOverlays'
import { handleLetterShortcutKeys } from './app/keys/letterShortcuts'
import { handleReaderKeys } from './app/keys/readerKeys'
import { handleWindowAndTabKeys } from './app/keys/windowTabKeys'
import { handleSidebarKeys } from './app/keys/sidebarKeys'
import { handleGlobalChordKeys } from './app/keys/globalChordKeys'
import { handleComposerKeys } from './app/keys/composerKeys'
import { handleAskAndShortcutKeys } from './app/keys/askKeys'
import { handleOverlayAndMenuKeys } from './app/keys/overlayKeys'
import { SIDEBAR_ACTIVITY_OPTIONS, filterSessionsByActivity, isDateBucketCollapsedByDefault, popularSessionTags } from '../../lib/sessionSidebarModel'
import { parseSessionTagInput, parseStoredSessionTags, serializeSessionTags } from '../../lib/sessionTags'
// Inactive surfaces should not receive the transcript. Development React
// inspects enumerable props, including getters for cold message bodies.
const NO_PANEL_CARDS: TuiTranscriptCard[] = []
const NO_PANEL_MESSAGES: ThreadedMessage[] = []
const EMPTY_COMPOSER_INDEX = indexComposerMessages([])
const NO_WORKTREES: readonly string[] = []
const NO_PROVIDERS: ProviderSelection[] = []
const NO_SESSIONS: Session[] = []
const NO_TOOL_ACTIVITIES: TuiLiveToolActivity[] = []
import { viewMenuItems as buildViewMenuItems, viewMenuItemKey, type ViewMenuItem } from './app/overlays/TranscriptViewMenuOverlay'
import { VIEW_STUDIO_WIDTH } from './app/viewStudioLayout'
import { CUSTOM_VIEW_NAME_MAX, VIEW_SPEC_BASES, builtinDraftId, isPluginViewId, newCustomViewId, registerViewSidePanelSurfaces, viewTabDisplay, type CustomView } from '../viewSpec'
import { handleModalDialogKeys } from './app/keys/dialogKeys'
import { handleWindowControlKeys } from './app/keys/windowControlKeys'
import { loadEarlierHistory } from './app/actions/earlierHistory'
import { openModelPicker as openModelPickerAction } from './app/actions/modelPicker'
import { cancelComposerSend as cancelComposerSendAction, runPasteFilePathToComposer, runInsertMentionAtCursor, composerAttachmentsForDisplay, runPrepareComposerSubmission, runActiveComposerPromptPartRanges, runMoveComposerHistory, runRestoreComposerPromptPartExtmarks, runInsertComposerPasteMarker, runBuildComposerStatsSegments, runFetchComposerAffordances } from './app/actions/composer'
import { runSendComposerMessage } from './app/actions/sendComposerMessage'
import { sendTerminalPrompt, listComposerTerminals, readTerminalAgentState, terminalAnswerBytes, sendTerminalAnswer, queueTerminalPrompt, cancelQueuedTerminalPrompts, queuedTerminalPromptCount, releaseQueuedTerminalPrompts, parseTerminalAddressing, terminalHandle } from './terminalPrompt'
import { runExecuteCommandPalette, runRunTuiLocalCommand, runRunPluginCommand } from './app/actions/commandPalette'
import { runRefreshSelectedSessionDetail, runRefreshSessionMetadata, runRefreshSessions, runReconcileSelectedRunningRegistry, runPersistReaderState, runStartFreshSession, runChooseProvider, runPrepareCreatedSessionForComposer, runForkIntoNewSession, runToggleSelectedSessionSettled } from './app/actions/sessionData'
import { runPickWindowTarget, runApplySavedWindowLayout, runRunWindowControlAction, runOpenWindowControlMenu, runRestoreWindowSnapshot, runApplySplitPaneCount, runOpenSurfaceWindow, runCloseWindowSessionTab, runSplitFocusedWindow, runTabWindowOnto, runReopenClosedWindow, runDropSessionOnSurfaceWindow, runDragSplitDivider, runResizeSplitReader, runCancelPointerGesture, runNestedDropPlan, runMoveFloatGesture, runCycleSplitPaneSession, runOpenPopoverWindow, runResizeFocusedWindow, runCloseSplitPane, runBreakOutWindowTab, runRequestWindowPanes, runSwapWindowInDirection, runEndFloatGesture } from './app/actions/windows'
import { runWatchCoordinationAgentSessions, runWatchCoordinatorRun, runOpenTeammatesPanel } from './app/actions/coordination'
import { runSubmitTuiQuestion, runRespondToTuiPermission, runToggleExpansion, runCommitRename, runConfirmExit, runRewindConversationToPrompt, runHandoffToProvider, runToggleBookmarkForCursor, runCopySelectedMessage, runSubmitWorktreeTask, runSelectSidebarSession, runReplySelectedMessage, runMoveAgentToolCursor, runToggleVoice, runRespondToAttentionItem } from './app/actions/interaction'
import { runBuildSidebarRow } from './app/actions/sidebarRow'
import { runRenderSurfaceBodyInner, runRenderSplitPane, runRenderSurfaceWindow, runRenderSurfaceLayer, runRenderWindowTabs } from './app/actions/windowRender'
import { runRenderComposerSlashPanel, runRenderComposerHistoryPanel, runRenderComposerStashPanel, runRenderComposerMentionPanel, runRenderComposerQueuePanel, runRenderComposerRewindPanel, runRenderComposerTextarea } from './app/actions/composerPanels'
import { runWindowSurfaceFocusEffect, runOpenTabsOrderEffect, runSplitPinnedFillEffect, runWindowAttentionEffect } from './app/effects/windows'
import { runSurfacePlacementEffect, runThemeFollowEffect, runRendererListenersEffect, runWorktreeTaskSelectionEffect, runExitConfirmOpenEffect, runExitDelayEffect, runMetricsGaugeEffect } from './app/effects/app'
import { runOptionsEffect, runTranscriptScrollSyncEffect, runExpansionResetEffect, runTranscriptCursorEffect, runDetailRefreshIntervalEffect, runOverlaySettleEffect, runSessionDetailLoadEffect, runRunningRegistryEffect, runProviderSubagentSummariesEffect } from './app/effects/session'
import { runComposerPreferredTargetEffect, runDraftRestoreEffect, runQueuedSendDrainEffect, runComposerDraftPersistEffect, runPlanLimitsEffect, runComposerMentionSearchEffect, runComposerPrewarmEffect, runComposerAffordancesClearEffect, runComposerGitSummaryEffect } from './app/effects/composer'
import { runCoordWatchEffect } from './app/effects/coordination'
import { runTranscriptCardsSyncEffect, runLiveOverlayTimeoutEffect, runLiveTranscriptOverlayEffect } from './app/effects/liveTranscript'
import { runPersistBridgeMessagesEffect, runLoadBridgeMessagesEffect, runBridgeSubscribeEffect } from './app/effects/bridge'
import { runFooterSegments } from './app/derived/footer'
import { runAttentionItems } from './app/derived/attention'
import { runQuestionPickerPlan } from './app/derived/questionPicker'
import { runFleetEntries } from './app/derived/fleet'
import { liveHookStatus, runComposerKnobSegments, runComposerStatusBlockHeight } from './app/derived/composerStatus'
import { runTranscriptCards, runBaseTranscriptCards } from './app/derived/transcriptCards'
import { railThemeFor, runTabOptions } from './app/derived/tabs'
import { runSidebarSessionActivity } from './app/derived/sidebar'
import { useNavigationRefs } from './app/state/navigationRefs'
import { useSessionCaches } from './app/state/sessionCaches'
import { useSelectionRefs } from './app/state/selectionRefs'
import { useModelState } from './app/state/modelState'
import { useLiveTurnState } from './app/state/liveTurnState'
import { useQuestionPickerState } from './app/state/questionPickerState'
import { useComposerListState } from './app/state/composerListState'
import { useComposerInputState } from './app/state/composerInputState'
import { useBookmarkScrollState } from './app/state/bookmarkScrollState'
import { useSessionRecapSuggestion } from './app/state/sessionRecapState'
import { useBridgeAttentionState } from './app/state/bridgeAttentionState'
import { useMenuState } from './app/state/menuState'
import { useSidebarPreferenceState } from './app/state/sidebarPreferenceState'
import { useWindowGestureState } from './app/state/windowGestureState'
import { useWindowLayoutState } from './app/state/windowLayoutState'
import { useWindowOverlayState } from './app/state/windowOverlayState'
import { useWindowPanesState } from './app/state/windowPanesState'
import { useProviderThemeState } from './app/state/providerThemeState'
import { WindowGroupDividers } from './app/overlays/WindowGroupDividers'
import { GridSecondDivider } from './app/overlays/GridSecondDivider'
import { ComposerWindow } from './app/overlays/ComposerWindow'
import { PluginOverlayHost } from './app/overlays/PluginOverlayHost'
import { ComposerDock } from './app/overlays/ComposerDock'
import { tuiGlyph, tuiIcon } from './icons'
import { TuiIconSetContext, TuiPopupIconSetContext } from './iconContext'
import { TerminalTargetStrip } from './app/overlays/TerminalTargetStrip'
import { ComposerStatusStack } from './app/overlays/ComposerStatusStack'
import { runReaderHeaderChrome, runEmbeddedComposerChrome, runReaderFooterChrome, runSurfacePanelElement } from './app/derived/readerChrome'
import { runProjectedWindowGeometry } from './app/derived/windowGeometry'
import { WorkspaceBody } from './app/overlays/WorkspaceBody'
import { useRenderSurfaceLayerGroup } from './app/slices/renderSurfaceLayer'
import { useSubmitComposerFromDockGroup } from './app/slices/submitComposerFromDock'
import { useComposerDockStatsForGroup } from './app/slices/composerDockStatsFor'
import { useStatusLabelGroup } from './app/slices/statusLabel'
import { useControlWindowIndexGroup } from './app/slices/controlWindowIndex'
import { useOpenMoveWorkspaceMenuGroup } from './app/slices/openMoveWorkspaceMenu'
import { useDragSplitDividerGroup } from './app/slices/dragSplitDivider'
import { useDropTargetAtGroup } from './app/slices/dropTargetAt'
import { useRegisterTeammatesKeysGroup } from './app/slices/registerTeammatesKeys'
import { usePluginSessionForGroup } from './app/slices/pluginSessionFor'
import { useCopySelectedMessageGroup } from './app/slices/copySelectedMessage'
import { useToggleVoiceGroup } from './app/slices/toggleVoice'
import { useInsertComposerPasteMarkerGroup } from './app/slices/insertComposerPasteMarker'
import { useFooterSegmentsGroup } from './app/slices/footerSegments'
import { useRefreshSelectedSessionDetailGroup } from './app/slices/refreshSelectedSessionDetail'
import { useActiveStripIndexGroup } from './app/slices/activeStripIndex'
import { useTranscriptViewportRowsGroup } from './app/slices/transcriptViewportRows'
import { useVisibleTabsGroup } from './app/slices/visibleTabs'
import { LiveTurnProvider } from './liveTurn'
import { isRailStep, useRailBrowse } from './app/railBrowse'
import { openReasoning } from './app/overlays/LiveTurnPreviews'
import { liveService } from './shell/liveServices'
import { useSplitPaneRunningKeysGroup } from './app/slices/splitPaneRunningKeys'
import { useFloatingItemGroup } from './app/slices/floatingItem'
import { useStackedPanesVisibleGroup } from './app/slices/stackedPanesVisible'
import { usePopoverTakesWindowGroup } from './app/slices/popoverTakesWindow'
import { useComposerKeysTargetTurnGroup } from './app/slices/composerKeysTargetTurn'
import { useComposerMentionVisibleCountGroup } from './app/slices/composerMentionVisibleCount'
import { useComposerWaitingStatusSeedGroup } from './app/slices/composerWaitingStatusSeed'
import { useComposerReadouts } from './app/slices/composerReadouts'
import { modelPickerChoices } from './app/modelPickerState'
import { ProviderMenuOverlay } from './app/overlays/ProviderMenuOverlay'
import { ModelPickerOverlay } from './app/overlays/ModelPickerOverlay'
import { useComposerHeightGroup } from './app/slices/composerHeight'
import { useToggleSidebarSortGroup } from './app/slices/toggleSidebarSort'
import { useTaskPanelMessagesGroup } from './app/slices/taskPanelMessages'
import { useComposerProviderGroup } from './app/slices/composerProvider'
import { useRecentlyWrittenKeysGroup } from './app/slices/recentlyWrittenKeys'
import { useTranscriptDiffHoverScrollTopRefGroup } from './app/slices/transcriptDiffHoverScrollTopRef'
import { useThemeGroup } from './app/slices/theme'
import { useComposerInterruptPendingRefGroup } from './app/slices/composerInterruptPendingRef'
import { useTuiCodexModeByKeyGroup } from './app/slices/tuiCodexModeByKey'
import { useReattachedRunningKeyRefGroup } from './app/slices/reattachedRunningKeyRef'
import { useComposerStashGroup } from './app/slices/composerStash'
import { useLastBridgeChatIdRefGroup } from './app/slices/lastBridgeChatIdRef'
import { useLoadingSessionsGroup } from './app/slices/loadingSessions'
import { usePopoverTabHostKeyGroup } from './app/slices/popoverTabHostKey'
import { useProviderGroup } from './app/slices/provider'
import { useWorkspaceContextGroup } from './app/slices/workspaceContext'
import { EngineeringFrame, type EngineeringKeyHandler } from './engineering/EngineeringFrame'
import { EngineeringInspectorWindow } from './engineering/EngineeringInspectorWindow'
import { useEngineeringLayout, useEngineeringWorkspaceState } from './engineering/state'
import { KeptWorkspaces } from './KeptWorkspaces'
import { PaneResizeProvider, usePaneResize } from './paneResize'
import { ResizeReadout } from './ResizeReadout'

/** What a plugin's strip item may read, shared with the Omni bar's items. */
const STRIP_ITEM_SERVICES = { beads: tuiBeads, schedules: tuiSchedules, 'focus-mode': tuiFocus, projects: tuiProjects } as const

const HOST_PALETTE_COMMAND_IDS: ReadonlySet<string> = new Set(COMMANDS.map((command) => command.id))
// The View Studio's side-panel choices: every surface the panel can open, plugins' included.
registerViewSidePanelSurfaces(RIGHT_PANEL_SURFACE_KINDS.map((kind) => ({ kind, label: surfaceKindLabel(kind) })))
export { readRootRenderCount } from './app/perf'
export { TAB_SPINNER_FRAMES, IDLE_TICKER_PHRASES } from './app/chrome'
export { buildSyntaxStyle } from './app/transcriptStyle'
export { terminalSelectionCopyDestination, type TerminalSelectionCopyDestination } from './app/terminalSelection'
export { isPlainMarkdownParagraph, selectTranscriptCardVariants, type TranscriptCardSelectionVariants } from './app/TranscriptCard'
export { inlineSegmentActionAt, inlineSegmentIndexAt, renderInlineMarkdownSpans } from './app/inlineText'

// Plugin commands with a TUI binding, matched by the global key router.
// The plugin choice of this workspace, before the first frame offers any command.
applyPluginSettings(readPluginSettingsFile())

registerExtraTreeSitterParsers()
startTuiMetricsLogger()

if (PERF_LOG) {
  try { mkdirSync(dirname(PERF_LOG_PATH), { recursive: true }) } catch { /* logging is best-effort */ }
}

/** A session the Omni bar is reopening in the workspace it was seen in; that workspace takes it once shown. */
let pendingOverviewOpen: { workspaceId: string; session: Session } | null = null

/** What a workspace has open: its tabs and the transcript it shows. A visited one's runtime is newer than what was saved of it. */
function workspaceOpenSessions(runtime: ReturnType<SpacesController['runtime']>): Session[] {
  const tabs = runtime.get<Session[]>('openTabSessions', [], true)
  const shown = runtime.values.get('readerSession') as Session | null | undefined
  return (shown && sessionKey(shown) === runtime.values.get('selectedSessionKey') ? [...tabs, shown] : tabs).filter(session => !session.isPending)
}

export default function OpenTuiApp({ startupCommand }: { startupCommand?: string } = {}) {
  const pendingStartupCommand = useRef(startupCommand)
  const [controller] = useDistinctState(() => new SpacesController())
  useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  useEffect(() => startSpacesBackground(controller), [controller])
  const space = controller.activeSpace()
  const workspace = controller.activeWorkspace()
  useEffect(() => {
    const save = () => { try { controller.flush() } catch { /* leave previous generation intact */ } }
    process.on('exit', save)
    return () => { process.off('exit', save); save() }
  }, [controller])
  const { width, height } = useTerminalDimensions()
  const welcomeKey = useRef<((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => boolean) | null>(null)
  useKeyboard(key => { if (!workspace) { if (welcomeKey.current?.(key)) key.preventDefault(); key.stopPropagation() } })
  const [view] = useState(() => <WorkspaceSelection pendingStartupCommand={pendingStartupCommand} />)
  const contextValue = useMemo(() => space && workspace ? { controller, runtime: controller.runtime(workspace), space } : null, [controller, workspace, space])
  if (!space || !workspace || !contextValue) return <box width={width} height={height}><WelcomeMouseHover /><SpacesManager controller={controller} theme={LIGHT_THEME} width={width} height={height} onClose={() => {}} onKeyHandlerReady={handler => { welcomeKey.current = handler }} /></box>
  return <KeptWorkspaces id={workspace.id} value={contextValue}>{view}</KeptWorkspaces>
}

function WelcomeMouseHover() {
  useEffect(markStartupReady, [])
  useMouseHover(LIGHT_THEME.text)
  return null
}

// Named here, not read from the lazily loaded picker, so applying a layout can say what it did.
const WINDOW_LAYOUT_NOTICE_LABELS: Record<WindowLayoutAction, string> = {
  'reader-left': 'Focused pane on the left', 'reader-right': 'Focused pane on the right', 'reader-top': 'Focused pane on top', 'reader-bottom': 'Focused pane below',
  fill: 'Zoom focused pane', two: 'Two panes', 'main-stack': 'Focused pane and a stack', grid: 'Grid of four', 'grid-six': 'Grid of six', fullscreen: 'Fullscreen',
}

// Keep navigation writes and version-only attention updates in a small
// subscriber. Selection and composer target still reach the view together.
function WorkspaceSelection({ pendingStartupCommand }: { pendingStartupCommand: React.RefObject<string | undefined> }) {
  const [selectedSessionKey, setSelectedSessionKeyState] = useWorkspaceState<string | null>('selectedSessionKey', null)
  // The focused pane can target a different session from the rail selection.
  const [composerPaneTargetKey, setComposerPaneTargetKey] = useWorkspaceState<string | null>('composerPaneTargetKey', null)
  const [attention, setWindowAttention] = useEngineeringWorkspaceState<Map<string, WindowAttention>>('windowAttention', () => new Map())
  const committed = useRef<WindowBadges>(new Map())
  const badges = windowBadgeSnapshot(attention, committed.current)
  useLayoutEffect(() => { committed.current = badges }, [badges])
  return <WorkspaceView pendingStartupCommand={pendingStartupCommand}
    selectedSessionKey={selectedSessionKey} setSelectedSessionKeyState={setSelectedSessionKeyState}
    composerPaneTargetKey={composerPaneTargetKey} setComposerPaneTargetKey={setComposerPaneTargetKey}
    windowAttention={badges} setWindowAttention={setWindowAttention} />
}

const WorkspaceView = React.memo(OpenTuiWorkspace)
function OpenTuiWorkspace({
  pendingStartupCommand, selectedSessionKey, setSelectedSessionKeyState,
  composerPaneTargetKey, setComposerPaneTargetKey, windowAttention, setWindowAttention,
}: {
  pendingStartupCommand: React.RefObject<string | undefined>
  selectedSessionKey: string | null
  setSelectedSessionKeyState: React.Dispatch<React.SetStateAction<string | null>>
  composerPaneTargetKey: string | null
  setComposerPaneTargetKey: React.Dispatch<React.SetStateAction<string | null>>
  windowAttention: WindowBadges
  setWindowAttention: React.Dispatch<React.SetStateAction<Map<string, WindowAttention>>>
}) {
  const scopedRepositoryOverlayCell = useCell<{ surface: PluginSurfaceId; cwd: string; launch?: import('../../lib/plugins/runLaunch').PluginRunLaunchService } | null>(null), setScopedRepositoryOverlay = scopedRepositoryOverlayCell.set
  const {
    workspaceContext, workspaceId, workspaceCwd, spacesState, workspacesEnabled, toggleWorkspaces,
    workspaceLaunched, setWorkspaceLaunched, workspaceHasSession, setWorkspaceHasSession,
    spacesMenuOpenCell, setSpacesMenuOpen, spacesMenuSelectionCell, spacesCloseIdCell, spacesQuickSwitchCell, spacesKeyRef,
    openSpaces, allProjects, setAllProjects, readWorkspaceDraft, writeWorkspaceDraft, includeWorktrees, setIncludeWorktrees, sidebarTag, setSidebarTag,
    liftAcrossSpaces, setLiftAcrossSpaces,
    readWorkspaceDraftParts, writeWorkspaceDraftParts,
  } = useWorkspaceContextGroup()

  noteRootRender()
  markRootRender(true)
  const renderer = useRenderer()
  const { width: terminalWidth, height: terminalHeight } = useTerminalDimensions()
  const topBarWidgets = usePluginWidgets('tui', tuiPluginWidgets, 'top-bar')

  // Frame-timing canary (no-op unless AGENT_VIEWER_PERF=1). Stamp at the top of
  // every render; the effect below reads it after commit.
  const renderStartedAt = FRAME_TIMING_NEEDED ? performance.now() : 0
  useEffect(() => {
    if (!FRAME_TIMING_NEEDED) return
    const durationMs = performance.now() - renderStartedAt
    if (PERF_LOG) recordFramePerf(durationMs)
    noteRenderFrame(durationMs)
  })
  useEffect(() => {
    const clearTranscriptDiffHover = () => setHoveredTranscriptDiffAnchor(null)
    renderer.on('blur', clearTranscriptDiffHover)
    return () => {
      renderer.off('blur', clearTranscriptDiffHover)
    }
  }, [renderer])
  const {
    provider, setProvider, providerInstanceId, setProviderInstanceId, providerInstanceIdRef,
    providerInstances, setProviderInstances, themeMode, setThemeMode, themeFollowsTerminal,
    setThemeFollowsTerminal, showBorders, setShowBorders, terminalPaletteEpoch, setTerminalPaletteEpoch,
    themeFollowsTerminalRef, themeSlotsRef, density, setDensity, diffLayout, setDiffLayout,
    transcriptDiffNotesCell, setTranscriptDiffNotes, transcriptDiffDraftCell, setTranscriptDiffDraft,
    pendingTranscriptDiffPrompt, setPendingTranscriptDiffPrompt, hoveredTranscriptDiffAnchorCell,
    setHoveredTranscriptDiffAnchor, transcriptDiffPlainCardKeysCell, setTranscriptDiffPlainCardKeys,
    transcriptDiffHiddenLineNumberCardKeysCell, setTranscriptDiffHiddenLineNumberCardKeys,
    transcriptDiffHiddenHunkHeaderCardKeysCell, setTranscriptDiffHiddenHunkHeaderCardKeys,
    transcriptDiffRowCursorByCardKeyCell, setTranscriptDiffRowCursorByCardKey,
    transcriptDiffSelectionAnchorByCardKeyCell, setTranscriptDiffSelectionAnchorByCardKey,
    agentToolCursorByGroupKeyCell, setAgentToolCursorByGroupKey, transcriptView, setTranscriptView,
    viewAppTabs, viewContextSidebar, isChatLikeView, isScrollbackView, isStreamView,
    customViews, allCustomViews, setCustomViews, customViewId, setCustomViewId, viewDraft, setViewDraft, activeCustomView,
    builtinViewEdits, setBuiltinViewEdits,
    viewSpec, viewStyle, globalLightweightWindows, globalDensity,
    scrollbackExpandedCell, setScrollbackExpanded, embeddedComposer, transcriptWidth,
    setTranscriptWidth, focusMode, setFocusMode, stickyHeaders, setStickyHeaders,
    lightweightWindows, setLightweightWindows, windowPresentation, setWindowPresentation,
    fullscreenMode, presentationResolverRef, setFullscreenMode, railVisible, setRailVisible,
    tabsEnabled, setTabsEnabled, tabOrientation, setTabOrientation, splitPaneCount,
    setSplitPaneCount, splitPinnedKeys, setSplitPinnedKeys, splitOrientation, setSplitOrientation,
    splitReaderShare, setSplitReaderShare, splitArrangement, setSplitArrangement, splitReaderLast,
    setSplitReaderLast, windowSplitTree, setWindowSplitTree, shelvedWindowKeys, setShelvedWindowKeys, treeDividerDragCell, setTreeDividerDrag,
    treeDividerCheckpointedRef, treeDividerActivePathRef, coordinatorWorkspace,
    setCoordinatorWorkspace, coordinatorWorkspaceRunId, setCoordinatorWorkspaceRunId,
    watchedRosterRef, watchedCoordinator, coordinatorBadges, windowPickerOpen, setWindowPickerOpen,
    windowSwitcherOpenCell, setWindowSwitcherOpen, overviewPendingTarget, setOverviewPendingTarget,
    windowBroadcastOpenCell, setWindowBroadcastOpen, windowSurfacePeek, setWindowSurfacePeek,
    windowSwitcherKeyRef, windowBroadcastKeyRef, windowLayoutRestoreRequestRef,
    windowLayoutPreviewCell, setWindowLayoutPreview,
    windowObservedFocusRef, savedWindowLayoutsCell, setSavedWindowLayouts, windowSurfaces,
    setWindowSurfaces, windowSurfaceMeta, setWindowSurfaceMeta, popoverTabs, setPopoverTabs,
    popoverTabFrameRef, activePopoverTab, setActivePopoverTab, shownPopoverTab,
  } = useProviderGroup()
  // Measured sizes are kept by the workspace, so a switch back lays out once at the size it had.
  const [topBarHeight, setTopBarHeight] = useWorkspaceState('topBarHeight', 1, false)
  const topBarLimit = Math.max(1, terminalHeight - 9)
  const topBarRows = !fullscreenMode && topBarWidgets.length > 0 && terminalHeight > 1 ? Math.min(topBarHeight, topBarLimit) : 0
  const workspaceSwitcherVisible = workspacesEnabled && viewSpec.workspaceSwitcher && !fullscreenMode
  const [topCenterRows, setTopCenterRows] = useWorkspaceState('topCenterRows', 0, false)
  // Local widget cards can reserve rows. The compact top-center widgets float above them.
  const reserveTopCenter = terminalHeight > 10 && (topBarRows > 0 || workspaceSwitcherVisible)
  const headerRows = topBarRows + (reserveTopCenter ? Math.min(topCenterRows, terminalHeight - topBarRows - 8) : 0)
  const shellHeight = terminalHeight - headerRows
  // The workspace body sits under the header rows (the Omni bar), and an absolute
  // child is placed relative to its parent. Renderable geometry and pointer events
  // are in screen cells, so overlays drawn in the body convert with bodyOrigin, or
  // every one of them lands a row low whenever the Omni bar is on.
  const workspaceBodyRef = useRef<BoxRenderable | null>(null)
  const bodyOrigin = { x: workspaceBodyRef.current?.x ?? 0, y: workspaceBodyRef.current?.y ?? headerRows }
  const engineeringLayout = useEngineeringLayout(terminalWidth, shellHeight)
  const { activity: sidebarActivity, setActivity: setSidebarActivity, pinnedKeys: legacySidebarPinnedKeys, dropLegacyPin } = useSessionSidebarState()
  const { width, height } = engineeringLayout
  const [composerHeightPreference, setComposerHeightPreference] = useWorkspaceState<number | undefined>('composerHeightPreference', undefined)
  const manualComposerHeight = engineeringLayout.active ? engineeringLayout.preferences.composerRows : composerHeightPreference
  const setManualComposerHeight = (rows: number | undefined) => {
    if (engineeringLayout.active) engineeringLayout.setPreferences(previous => ({ ...previous, composerRows: rows }))
    else setComposerHeightPreference(rows)
  }
  const engineeringKeyRef = useRef<EngineeringKeyHandler | null>(null)

  const {
    popoverTabHostKey, setPopoverTabHostKey, pendingSurfaceFocusRef, surfaceTitleClicksRef,
    windowOrder, setWindowOrder, windowStacks, setWindowStacks, floatingWindow, setFloatingWindow,
    floatGestureRef, floatGesturingCell, setFloatGesturing, parkedWindowKeysRef, windowSurfaceKeysRef,
    windowSurfaceCaptureRef, windowShellSelectionRef, windowControlMode, setWindowControlMode,
    windowResizeGroupRef, windowResizeCheckpointRef, contextMenuCell, setContextMenu,
    contextMenuKeyHandlerRef, presentationIndexRef, setWindowZoom, windowPickerKeyHandlerRef,
    windowAreaRef, windowOverflowRef, sessionDragCell, setSessionDrag, sessionPressRef,
    sessionPressingCell, setSessionPressing, splitDividerDraggingCell, setSplitDividerDragging,
    splitSecondaryShare, setSplitSecondaryShare, splitBottomShare, setSplitBottomShare,
    splitWeights, setSplitWeights, hoveredWindowBorderCell, setHoveredWindowBorder,
    secondaryDividerHoveredCell, setSecondaryDividerHovered, splitDividerPointCell, setSplitDividerPoint,
    readerTitleClickRef, sessionDragImplRef, splitPaneActionsRef, splitPaneActions,
    floatGestureImplRef, floatGestureHandlers, sessionDragHandlers, splitChordPendingCell,
    setSplitChordPending, chordHelpCell, setChordHelp, commandChordPendingCell, setCommandChordPending,
    splitFocusIndex, setSplitFocusIndex,
  } = usePopoverTabHostKeyGroup({
    presentationResolverRef, setWindowPresentation, setWindowPickerOpen,
  })
  // Retain the explicit creation target while its session is being prepared.
  const [composerPreferredTargetKey, setComposerPreferredTargetKey] = useWorkspaceState<string | null>('composerPreferredTargetKey', null)
  const [composerPreparingTargetKey, setComposerPreparingTargetKey] = useDistinctState<string | null>(null)
  const composerPreparingTargetKeyRef = useRef<string | null>(null)
  // Stable predicate the panes poll through, so none of them re-subscribes
  // when the reader's load state flips.
  const splitPaneShouldYield = useCallback(
    () => foregroundLoadInFlightRef.current || pendingForegroundLoadRef.current !== null,
    [],
  )
  const splitPaneHandlesRef = useRef(new Map<number, SplitPaneHandle>())
  const registerSplitPaneHandle = useStableEvent((paneIndex: number, handle: SplitPaneHandle | null, expected?: SplitPaneHandle) => {
    if (handle) splitPaneHandlesRef.current.set(paneIndex, handle)
    else if (!expected || splitPaneHandlesRef.current.get(paneIndex) === expected) splitPaneHandlesRef.current.delete(paneIndex)
  })
  const {
    showToolCalls: globalShowToolCalls, setShowToolCalls, velocityScrollEnabled, setVelocityScrollEnabled, sidebarSort,
    setSidebarSort, hideScratch, setHideScratch, showSettled, setShowSettled, pendingInboxEditsRef,
    sidebarView, setSidebarView, sidebarWidthPreference, setSidebarWidthPreference, taskPanelWidth,
    setTaskPanelWidth, taskPanelExpanded, setTaskPanelExpanded, surfacePanelOpen,
    setSurfacePanelOpen, surfacePanelFocused, setSurfacePanelFocused, surfacePanelWidth,
    setSurfacePanelWidth, surfacePanelPlacement: globalSurfacePanelPlacement, setSurfacePanelPlacement, surfacePanelRows,
    setSurfacePanelRows, surfacePanelResizingCell, setSurfacePanelResizing, surfacePanelResizeFromRef,
    surfacePanelExpanded, setSurfacePanelExpanded, surfacePanel, setSurfacePanel,
    surfaceBrowserRecentCell, setSurfaceBrowserRecent, surfacePanelKeyHandlerRef, surfacePluginKeyRef,
    surfacePluginKeyCaptureRef, sessions, setSessions, sessionsRef, runningSessionsCell,
    setRunningSessions, waitingSessionsCell, setWaitingSessions, viewerAttentionNotesCell,
    setViewerAttentionNotes,
  } = useSidebarPreferenceState()
  // A custom view may pin tool calls shown or hidden; X still toggles the global setting.
  const showToolCalls = viewSpec.showToolCalls ?? globalShowToolCalls
  const tabDisplay = viewTabDisplay(viewSpec)
  const TAB_BAR_HEIGHT = horizontalTabBarHeight(tabDisplay.tabStyle, tabDisplay.tabHover)
  // The rail's tag chips: the most used tags across the provider's sessions.
  const sidebarTags = useMemo(() => popularSessionTags(sessions), [sessions])
  // The project's worktrees, read only while the rail is scoped to the project and includes them.
  // Seeded from the last read, so a workspace switch draws the rail's scope at once instead of after a spawn.
  const worktreePathsCell = useCell<readonly string[]>(() => (workspaceCwd && peekTuiWorktreePaths(workspaceCwd)) || NO_WORKTREES), setWorktreePaths = worktreePathsCell.set
  useEffect(() => {
    if (allProjects || !includeWorktrees || !workspaceCwd) return
    let cancelled = false
    void readTuiWorktreePaths(workspaceCwd).then(paths => { if (!cancelled) setWorktreePaths(current => sameJson(current, paths) ? current : paths) }).catch(() => {})
    return () => { cancelled = true }
  }, [allProjects, includeWorktrees, workspaceCwd])
  // Pins are the session inbox's (`inbox.pinnedAt`), the same pins the web's ★
  // sets, so pinning in either UI shows in both. Workspace pins kept from before
  // still count until unpinned, which moves them out of the workspace for good.
  // Every switch makes a new `spaces`; the rail rebuilds its rows only when what it takes from it differs.
  const pinnedKeyList = useSteadyValue(useMemo(() => {
    const keys = new Set(legacySidebarPinnedKeys)
    for (const session of sessions) if (session.inbox?.pinnedAt !== undefined) keys.add(sessionKey(session))
    // Other Spaces' older workspace pins count too when their pinned sessions are lifted here.
    if (liftAcrossSpaces && workspacesEnabled) {
      for (const space of spacesState.spaces) for (const workspace of space.workspaces) {
        const pinned = (workspace.values['sidebar:preferences'] as { pinned?: unknown } | undefined)?.pinned
        if (Array.isArray(pinned)) for (const key of pinned) if (typeof key === 'string') keys.add(key)
      }
    }
    return [...keys]
  }, [legacySidebarPinnedKeys, sessions, liftAcrossSpaces, workspacesEnabled, spacesState.spaces]))
  const sidebarPinnedKeys = useMemo(() => new Set(pinnedKeyList), [pinnedKeyList])
  // What the other Spaces (and workspaces) have open: their tabs and the transcript each shows.
  const otherWorkspaceOpenSessions = useSteadyValue(useMemo(() => {
    const controller = workspaceContext?.controller
    if (!workspacesEnabled || !controller) return NO_SESSIONS
    const found = new Map<string, Session>()
    for (const space of spacesState.spaces) for (const workspace of space.workspaces) {
      if (workspace.id === workspaceId) continue
      for (const session of workspaceOpenSessions(controller.runtime(workspace))) found.set(sessionKey(session), session)
    }
    return found.size ? [...found.values()] : NO_SESSIONS
  }, [workspacesEnabled, spacesState.spaces, workspaceId, workspaceContext?.controller]))
  const otherSpaceOpenSessions = liftAcrossSpaces ? otherWorkspaceOpenSessions : NO_SESSIONS
  // Each Space has its own provider; lifting another Space's pinned and running sessions means reading its provider too.
  const otherSpaceProviders = useMemo(() => {
    if (!liftAcrossSpaces || !workspacesEnabled) return NO_PROVIDERS
    const found = new Set<ProviderSelection>()
    for (const space of spacesState.spaces) for (const workspace of space.workspaces) {
      const value = workspace.values.provider
      if (typeof value === 'string' && value !== provider && value !== 'all') found.add(value as ProviderSelection)
    }
    return [...found].sort()
  }, [liftAcrossSpaces, workspacesEnabled, spacesState.spaces, provider])
  const otherSpaceProvidersRef = useRef<ProviderSelection[]>(otherSpaceProviders)
  otherSpaceProvidersRef.current = otherSpaceProviders
  // Snooze and the linked pull request, optimistic like a pin: the row changes now, the inbox file after.
  const changeSessionInbox = useStableEvent((session: Session, action: 'snooze' | 'unsnooze' | 'unlink-pr') => {
    const key = sessionKey(session)
    const before = session.inbox
    const after = action === 'snooze' ? { ...before, snoozedUntil: Date.now() + 60 * 60 * 1000, settledAt: undefined }
      : action === 'unsnooze' ? { ...before, snoozedUntil: undefined }
      : { ...before, linkedPr: undefined, declinedPrUrls: before?.linkedPr?.url ? [...(before.declinedPrUrls ?? []), before.linkedPr.url] : before?.declinedPrUrls }
    const patch = (inbox: Session['inbox']) => setSessions((current) => current.map((entry) => sessionKey(entry) === key ? { ...entry, inbox } : entry))
    patch(after)
    showNotice('info', action === 'snooze' ? 'Snoozed for an hour' : action === 'unsnooze' ? 'Unsnoozed' : 'Pull request unlinked')
    void updateTuiSessionInbox(session, action).catch((err) => {
      patch(before)
      showNotice('error', err instanceof Error ? err.message : 'Failed to update the session')
    })
  })
  const toggleSidebarPin = useStableEvent((session: Session) => {
    const key = sessionKey(session)
    const pinned = sidebarPinnedKeys.has(key)
    const patch = (pinnedAt: number | undefined) => setSessions((current) => current.map((entry) => {
      if (sessionKey(entry) !== key) return entry
      const inbox = { ...entry.inbox, pinnedAt }
      if (pinnedAt === undefined) delete inbox.pinnedAt
      return { ...entry, inbox }
    }))
    if (pinned) dropLegacyPin(key)
    patch(pinned ? undefined : Date.now())
    void updateTuiSessionInbox(session, pinned ? 'unpin' : 'pin').catch((err) => {
      patch(session.inbox?.pinnedAt)
      showNotice('error', err instanceof Error ? err.message : 'Failed to update the pin')
    })
  })
  const surfacePanelPlacement = viewSpec.sidePanelPlacement ?? globalSurfacePanelPlacement
  // Whatever selects a session by name ends the browsing that was under way.
  const setSelectedSessionKey: typeof setSelectedSessionKeyState = useStableEvent((action) => { railBrowse.cancel(); setSelectedSessionKeyState(action) })
  const browsedSessionOpenedRef = useRef<string | null>(null)
  const railBrowse = useRailBrowse({
    selectedKey: selectedSessionKey,
    select: (key) => { setSelectedSessionKeyState(key); setComposerPaneTargetKey(key) },
    open: (session) => openBrowsedSession(session),
    read: (session, since) => readBrowsedSession(session, since),
  })
  const { browsedKeyCell } = railBrowse
  // Only the mounted reader owns a strong reference. A remount (a workspace switch) starts from
  // the loader's entry, so the transcript is in its first render rather than a second one after
  // it; the selection effect still checks it and reloads an evicted or stale one.
  const detailLoader = useTranscriptSessionLoader()
  const [sessionDetail, setSessionDetail] = useDistinctState<TuiSessionDetail | null>(() => {
    const shown = selectedSessionKey ? sessions.find(session => sessionKey(session) === selectedSessionKey) : undefined
    const detail = shown && !shown.isPending ? detailLoader.peek(shown, density, showToolCalls)?.detail : undefined
    if (detail) sessionDetailOwnerKeys.set(detail, selectedSessionKey!)
    return detail ?? null
  })
  const sessionDetailRef = useRef<TuiSessionDetail | null>(sessionDetail)
  useLayoutEffect(() => {
    sessionDetailRef.current = sessionDetail
  }, [sessionDetail])
  const {
    loadingSessions, setLoadingSessions, loadingDetailCell,
    setLoadingDetail, errorCell, setError, toasts, focusedPane, setFocusedPane, providerMenuOpenCell,
    setProviderMenuOpen, providerMenuIndex, setProviderMenuIndex, themeMenuOpen, setThemeMenuOpen,
    transcriptViewMenuOpenCell, setTranscriptViewMenuOpen, transcriptViewMenuIndexCell,
    setTranscriptViewMenuIndex, commandPaletteOpenCell, setCommandPaletteOpen, commandPalette,
    exitConfirmOpenCell,
    setExitConfirmOpen, exitCleanupInProgressCell, setExitCleanupInProgress, folderPickerKeyHandlerRef,
    editorInitialPathCell, setEditorInitialPath, editorInitialLineCell, setEditorInitialLine,
    newSessionModalOpen, setNewSessionModalOpen, newSessionProviderCell, setNewSessionProvider,
    newSessionCwdCell, setNewSessionCwd, newSessionBusyCell, setNewSessionBusy, folderPickerForNewSession,
    setFolderPickerForNewSession, newSessionKeyHandlerRef, pluginOverlay, setPluginOverlay,
    pluginOpenRequestsCell, setPluginOpenRequests, pluginManagerOpenCell, setPluginManagerOpen,
    pluginManagerKeyHandlerRef, disabledPlugins, pluginOverlayKeyHandlerRef,
    channelBridgeOpen, routeComposerToBridge, setRouteComposerToBridge,
    routeComposerToBridgeRef, routeComposerToIde, setRouteComposerToIde, routeComposerToIdeRef,
  } = useLoadingSessionsGroup({
    workspaceCwd, hasSessionList: workspaceContext.runtime.hasSessionList,
  })
  useLayoutEffect(() => {
    routeComposerToBridgeRef.current = routeComposerToBridge
    routeComposerToIdeRef.current = routeComposerToIde
  }, [routeComposerToBridge, routeComposerToIde])
  const {
    lastBridgeChatIdRef, bridgeTranscriptEntries, setBridgeTranscriptEntries,
    persistedBridgeCountRef, attentionOpen, setAttentionOpen, attentionKeyHandlerRef,
    backgroundPromptsCell, setBackgroundPrompts, attentionDoneCell, setAttentionDone,
    attentionRespondingIdCell, setAttentionRespondingId, attentionNotifiedRef, worktreeModalOpen,
    setWorktreeModalOpen, worktreeDraftCell, setWorktreeDraft, worktreeBusyCell, setWorktreeBusy,
    selectedWorktreeTaskCell, setSelectedWorktreeTask, selectedWorktreeTaskCacheRef, worktreeConfirm,
    setWorktreeConfirm, worktreeSubmitInFlightRef, coordWatchIdsCell, setCoordWatchIds, coordWatchStateRef, coordinationActionBusyCell, setCoordinationActionBusy, coordBoardRunIdCell,
    setCoordBoardRunId, fleetStripEnabled: globalFleetStripEnabled,
    setFleetStripEnabled, fleetPageCell, setFleetPage, checkpointFocusPromptCell, setCheckpointFocusPrompt,
    fileHistoryPath, setFileHistoryPath, fileHistoryKeyHandlerRef, taskPanelOpen, setTaskPanelOpen,
    taskPanelTabCell, setTaskPanelTab, composerSessions, composerOwnerKey, ownsComposerStream,
    awaitingPersistedTurn, setAwaitingPersistedTurn, searchMode, setSearchMode, searchQueryCell,
    setSearchQuery, searchMatchIndexCell, setSearchMatchIndex, sessionSearchMode, setSessionSearchMode,
    sessionSearchQueryCell, setSessionSearchQuery, cursorRuntime, readTranscriptCursorKey,
    setTranscriptCursorKey, expandedCardKeys, setExpandedCardKeys, collapsedCardKeys,
    setCollapsedCardKeys, bookmarkKeysCell, setBookmarkKeys,
  } = useLastBridgeChatIdRefGroup({
    composerPaneTargetKey, selectedSessionKey, sessions, workspaceContext,
  })
  const fleetStripEnabled = viewSpec.fleetStrip ?? globalFleetStripEnabled
  const {
    pendingBookmarkCursorRef, followTail,
    setFollowTail, pendingNewCountCell, setPendingNewCount, unreadBoundaryKey, setUnreadBoundaryKey,
    resumeMarkerKeyCell, setResumeMarkerKey, bootstrapped, setBootstrapped, restoredReaderStateRef,
    contextUsageCell, setContextUsage, contextUsageStatusCell,
    setContextUsageStatus, renameSessionKeyCell, setRenameSessionKey, renameDraftCell, setRenameDraft,
    composerActive, setComposerActive, composerWindowOpen, setComposerWindowOpen,
    composerHidden, setComposerHidden, composerDraftState,
  } = useBookmarkScrollState()
  const composerDraft = composerDraftState.read()
  const composerDraftCell = useMemo<ReadableCell<string>>(() => ({ get: composerDraftState.read, subscribe: composerDraftState.subscribe }), [composerDraftState.read, composerDraftState.subscribe])
  const setComposerDraft = useStableEvent((action: React.SetStateAction<string>) => {
    const next = typeof action === 'function' ? action(composerDraftState.read()) : action
    composerDraftRef.current = next
    composerDraftState.write(next, true)
  })
  const {
    composerDraftStorageKeyRef, composerLiveTodosCell, setComposerLiveTodos, composerMentionCell,
    setComposerMention, composerMentionResultsCell, setComposerMentionResults, composerAgentOptionsCell,
    setComposerAgentOptions, composerMentionAgentsCell, setComposerMentionAgents, composerMentionIndex,
    setComposerMentionIndex, composerMentionDismissedStartCell, setComposerMentionDismissedStart,
    composerMentionAttachments, setComposerMentionAttachments, composerPromptParts,
    setComposerPromptParts, composerMentionAttachmentsRef, composerPromptPartsRef,
  } = useComposerInputState({
    composerSessions, composerOwnerKey,
  })
  useEffect(() => { composerMentionAttachmentsRef.current = composerMentionAttachments }, [composerMentionAttachments])
  useEffect(() => { composerPromptPartsRef.current = composerPromptParts }, [composerPromptParts])
  const {
    composerStashCell, setComposerStash, composerStashOpenCell, setComposerStashOpen, composerRewindItemsCell,
    setComposerRewindItems, composerRewindIndex, setComposerRewindIndex, composerStashIndex,
    setComposerStashIndex, composerSlashIndex, setComposerSlashIndex, composerSlashDismissedCell,
    setComposerSlashDismissed, composerHistoryOpenCell, setComposerHistoryOpen, composerHistoryIndex,
    setComposerHistoryIndex, composerLiveSlashCommandsCell, setComposerLiveSlashCommands,
    composerSendState, setComposerSendState, composerActivitySessionKey,
    setComposerActivitySessionKey, composerSendStartedAt, setComposerSendStartedAt,
    interruptPressActiveCell, setInterruptPressActive, backgroundingTasksCell, setBackgroundingTasks,
    interruptPressTimeoutRef, setPendingPermissions, setAsyncQuestionPrompt, pendingPermissions,
    permissionActionLoadingCell, setPermissionActionLoading, permissionOptionIndexCell,
    setPermissionOptionIndex, resolvePermissionOptionIndex, movePermissionOptionIndex,
    reattachedRunning, setReattachedRunning, reattachedRunningRef,
  } = useComposerStashGroup({
    composerSessions, composerOwnerKey,
  })
  useEffect(() => { reattachedRunningRef.current = reattachedRunning }, [reattachedRunning])
  const {
    reattachedRunningKeyRef, reattachMarksRef, ownedTurnKeyRef, questionFocusIndexCell,
    setQuestionFocusIndex, questionOptionIndexCell, setQuestionOptionIndex, questionSelectionsCell,
    setQuestionSelections, questionFreeformAnswersCell, setQuestionFreeformAnswers,
    questionFreeformEditingCell, setQuestionFreeformEditing, questionPermissionIdRef,
    composerWaitingSeedCell, setComposerWaitingSeed, composerErrorCell, setComposerError, hasLiveText,
    setComposerLiveText, hasLiveReasoning, setComposerLiveReasoning,
    setComposerThinkingTokens, liveTranscriptMessages, setLiveTranscriptMessages, liveTranscriptStore,
    localCommandOutputs, setLocalCommandOutputs, queuedComposerSends, setQueuedComposerSends,
    queuedComposerSendsRef, composerQueueDurableCell, runningRegistryReady, setRunningRegistryReady,
    commitQueuedComposerSends, activeComposerTurnRequestIdRef, steeredSendNoticeCell,
    setSteeredSendNotice, steeredEchoCounterRef, steeredComposerSendsRef, livePromptSuggestionCell,
    setLivePromptSuggestion, liveStatusCell, setLiveStatus, speakingSubagentIds, setLiveSubagentText,
    liveOutputTokensCell, setLiveOutputTokens, liveToolActivitiesCell, setLiveToolActivities,
    taskBudgetTokensCell, composerEnableWorkflowCell, setComposerEnableWorkflow, composerFastModeCell, tuiEffortCell, setTuiEffort,
    tuiPermissionModeByKeyCell, setTuiPermissionModeByKey, tuiPermissionModeByKeyRef,
    tuiCodexApprovalByKeyCell, setTuiCodexApprovalByKey, tuiAddedDirsByKeyCell, setTuiAddedDirsByKey,
  } = useReattachedRunningKeyRefGroup({
    composerSessions, composerOwnerKey, workspaceContext,
  })
  const {
    tuiCodexModeByKeyCell, setCodexCollaborationMode,
    tuiCopilotPermissionModeByKeyCell, setTuiCopilotPermissionModeByKey, tuiCopilotContextTierByKeyCell,
    setTuiCopilotContextTierByKey, tuiCopilotModeCell, setTuiCopilotMode, tuiOpenCodeAgentCell,
    setTuiOpenCodeAgent, tuiModelOverrideCell, setTuiModelOverride, tuiReportedModelByKeyCell,
    setTuiReportedModelByKey, modelPickerOpenCell, setModelPickerOpen, modelPicker, sentHistoryCell: allSentHistoryCell, setSentHistory, historyIndexCell, setHistoryIndex,
    draftBeforeHistoryCell, setDraftBeforeHistory, thinkingModeCell, setThinkingMode, openTabSessions,
    setOpenTabSessions, sidebarScrollRef, measuredWindowAreaHeight, setMeasuredWindowAreaHeight,
    scrollbackSyncedCursorKeyRef, tabReaderPositionsRef, velocityScrollStateRef, tabSelectRef,
    syncingTabSelectionRef, sessionRequestRef, detailRequestRef, backgroundMetadataCursorRef,
    providerSwitchRef, readerStateWriteTimeoutRef, readerStatePersistSignatureRef,
    expandedKeysRevisionRef, collapsedKeysRevisionRef, previousTranscriptRef, loader,
    sessionDetailCacheRef, sessionContextUsageCacheRef, sessionMetadataFetchedAtRef,
    sessionMetadataInFlightRef, composerAbortRef, activeComposerSendCleanupRef,
    composerTurnProducedOutputRef, composerRetryCountRef, composerRetryTimerRef,
  } = useTuiCodexModeByKeyGroup({
    composerSessions, composerOwnerKey,
  })
  useEffect(() => () => {
    for (const key of composerSessions.keys()) {
      composerSessions.peekRef<AbortController | null>(key, 'composerAbortRef')?.current?.abort()
      for (const name of ['composerRetryTimerRef', 'liveTextFlushTimerRef', 'interruptPressTimeoutRef']) {
        const timer = composerSessions.peekRef<ReturnType<typeof setTimeout> | null>(key, name)
        if (timer?.current) { clearTimeout(timer.current); timer.current = null }
      }
    }
  }, [composerSessions])
  const composerAccessories = useComposerAccessoryController('tui', composerOwnerKey)
  const accessorySnapshotCell = useMemo(() => createStoredCell(composerAccessories.controller.getSnapshot, () => {}, composerAccessories.controller.subscribe), [composerAccessories.controller])
  const accessoryModal = useDerived([accessorySnapshotCell], () => accessorySnapshotCell.get().modal)
  const accessoryRows = useDerived([accessorySnapshotCell], () => accessorySnapshotCell.get().rows)
  const accessorySummary = useDerived([accessorySnapshotCell], () => accessorySnapshotCell.get().summary)
  const {
    composerInterruptPendingRef, composerTextareaRef, composerPastePartTypeIdRef,
    composerCursorOffsetRef, terminalSelectionRef, liveToolIndexesRef, liveToolInputJsonRef,
    liveTranscriptBaselineRef, awaitingPersistedTurnRef,
    liveTextFlushTimerRef, pendingLiveTextRef, pendingLiveReasoningRef, liveTextTargetSessionRef,
    loadingDetailRef, foregroundLoadInFlightRef, pendingForegroundLoadRef, navSelectStartRef,
    navPaintedKeyRef, navDetailSetAtRef, backgroundRefreshInFlightRef, sessionDetailMtimeRef,
    selectedSessionKeyRef, openTabSessionsRef, runningSessionsRef, tabsEnabledRef,
    themeMenuOriginRef, themeMenuKeyHandlerRef, worktreeKeyHandlerRef, transcriptViewMenuOriginRef, currentThemeRef, exitConfirmOpenRef,
    exitInProgressRef, densityRef, showToolCallsRef,
    composerActiveRef, composerDraftRef, searchModeRef, sessionSearchModeRef, teammatesOpen,
    teammatesKeyHandlerRef, windowedPopoverKinds, teammatesModalOpen, remoteCoordinatorTargetCell,
    setRemoteCoordinatorTarget, remoteCoordinatorKeyHandlerRef, composerFocusBlocked,
  } = useComposerInterruptPendingRefGroup({
    composerAccessoryModal: accessoryModal,
    composerSessions, composerOwnerKey, windowSurfaces, popoverTabs, windowStacks, floatingWindow,
    spacesMenuOpenCell, exitConfirmOpenCell, searchMode, sessionSearchMode, pluginOverlay,
    pluginManagerOpenCell, windowSwitcherOpenCell, windowBroadcastOpenCell,
    renameSessionKeyCell, surfacePanelFocused,
    newSessionModalOpen, providerMenuOpenCell, modelPickerOpenCell, themeMenuOpen, transcriptViewMenuOpenCell,
    commandPaletteOpenCell, transcriptDiffDraftCell,
  })
  useEffect(() => { densityRef.current = density }, [density])
  useEffect(() => { showToolCallsRef.current = showToolCalls }, [showToolCalls])
  useEffect(() => { composerActiveRef.current = composerActive }, [composerActive])
  useEffect(() => { composerDraftRef.current = composerDraft })
  useCellEffect([tuiPermissionModeByKeyCell], () => { const tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get(); tuiPermissionModeByKeyRef.current = tuiPermissionModeByKey })
  useEffect(() => { searchModeRef.current = searchMode }, [searchMode])
  useEffect(() => { sessionSearchModeRef.current = sessionSearchMode }, [sessionSearchMode])
  useCellEffect([exitConfirmOpenCell], () => { const exitConfirmOpen = exitConfirmOpenCell.get(); exitConfirmOpenRef.current = exitConfirmOpen })
  // No-op unless AGENT_VIEWER_TUI_METRICS=1: reports the sizes of the
  // session-keyed maps/sets most likely to grow unbounded, alongside the
  // process-level memory/GC/loop-delay samples in metricsLogger.ts.
  useEffect(() => runMetricsGaugeEffect({
    sessions, runningSessionsRef, sessionDetail, sessionDetailCacheRef, loader,
    sessionContextUsageCacheRef, sessionMetadataFetchedAtRef, sessionMetadataInFlightRef,
    liveToolIndexesRef, liveToolInputJsonRef, liveTranscriptBaselineRef,
    backgroundRefreshInFlightRef, sessionDetailMtimeRef,
  }), [sessions.length, sessionDetail])
  useEffect(() => {
    if (!composerActive && composerWindowOpen) setComposerWindowOpen(false)
  }, [composerActive, composerWindowOpen])
  useLayoutEffect(() => {
    if (!composerActive || composerFocusBlocked) return
    const renderable = composerTextareaRef.current
    if (!renderable) return
    const offset = composerCursorOffsetRef.current
    if (offset != null) {
      renderable.cursorOffset = Math.min(offset, renderable.plainText.length)
      composerCursorOffsetRef.current = null
    }
    if (renderer.currentFocusedRenderable !== renderable) renderable.focus()
  }, [composerActive, composerFocusBlocked, composerWindowOpen, renderer])
  // Overlay pickers (theme menu, transcript-view menu, etc.) own a search
  // <input> that unmounts when the overlay closes, and the renderer hands
  // focus to whatever else declares `focused` (the transcript scrollbox) as
  // part of that same unmount — after the layout effect above already ran,
  // so its focus() call loses the race. Defer one tick past that fallback
  // and reclaim focus for the composer whenever the last blocking overlay
  // closes.
  useEffect(() => {
    if (!composerActive || composerFocusBlocked) return
    const renderable = composerTextareaRef.current
    if (!renderable) return
    const timer = setTimeout(() => {
      if (renderer.currentFocusedRenderable !== renderable) renderable.focus()
    }, 0)
    return () => clearTimeout(timer)
  }, [composerActive, composerFocusBlocked, renderer])
  useEffect(() => { awaitingPersistedTurnRef.current = awaitingPersistedTurn }, [awaitingPersistedTurn])
  // A plugin turned on or off changes which palettes exist, and a stored theme may be waiting for its plugin.
  useEffect(() => subscribePluginThemes(() => setTerminalPaletteEpoch((epoch) => epoch + 1)), [setTerminalPaletteEpoch])
  useEffect(() => {
    setActiveTheme(themeMode)
  }, [themeMode, terminalPaletteEpoch])

  useCellEffect([loadingDetailCell], () => {
    const loadingDetail = loadingDetailCell.get()
    loadingDetailRef.current = loadingDetail
  })

  useEffect(() => {
    selectedSessionKeyRef.current = selectedSessionKey
  }, [selectedSessionKey])

  useEffect(() => {
    openTabSessionsRef.current = openTabSessions
  }, [openTabSessions])

  useCellEffect([runningSessionsCell], () => {
    const runningSessions = runningSessionsCell.get()
    runningSessionsRef.current = runningSessions
  })

  useEffect(() => {
    tabsEnabledRef.current = tabsEnabled
  }, [tabsEnabled])

  useEffect(() => {
    expandedKeysRevisionRef.current += 1
  }, [expandedCardKeys])

  useEffect(() => {
    collapsedKeysRevisionRef.current += 1
  }, [collapsedCardKeys])

  useEffect(() => {
    if (!composerActive) return
    setFocusedPane('messages')
    // A focused panel owns keys ahead of the composer and its inputs would
    // take the one focus slot, so engaging the composer (e.g. by mouse) blurs it.
    setSurfacePanelFocused(false)
  }, [composerActive])

  useEffect(() => {
    if (!selectedSessionKey) {
      setContextUsage(null)
      setContextUsageStatus('idle')
    } else {
      const cachedUsage = sessionContextUsageCacheRef.current.get(selectedSessionKey) ?? null
      setContextUsage(cachedUsage)
      setContextUsageStatus(cachedUsage ? 'ready' : 'idle')
    }
    setRenameSessionKey(null)
    setRenameDraft('')
  }, [selectedSessionKey])

  useEffect(() => {
    const pinnedKeys = new Set([
      selectedSessionKey,
      ...openTabSessions.map((session) => sessionKey(session)),
    ].filter((key): key is string => Boolean(key)))
    pruneSessionCaches(
      sessionDetailCacheRef.current,
      sessionContextUsageCacheRef.current,
      sessionMetadataFetchedAtRef.current,
      pinnedKeys,
    )
  }, [openTabSessions, selectedSessionKey])
  const {
    theme, composerSyntaxStyle, densityState, presentationFocusMode, showRail, effectiveFocus,
    selectedIndex, sessionsByKeyRef,
  } = useThemeGroup({
    themeMode, terminalPaletteEpoch, renderer, density, focusMode, fullscreenMode, railVisible,
    focusedPane, selectedSessionKey, sessions,
  })
  useMouseHover(theme.text)
  // The rail's own palette: its surface is the view's rail fill.
  const railIconSet = viewSpec.railIconSet ?? viewSpec.iconSet
  const railGlyphs = railGlyphsOf(viewSpec)
  const railTheme = useMemo(() => railThemeFor(theme, viewSpec.railFill), [theme, viewSpec.railFill])
  useEffect(() => {
    sessionsRef.current = sessions
    const byKey = new Map<string, Session>()
    for (const session of sessions) byKey.set(sessionKey(session), session)
    sessionsByKeyRef.current = byKey
  }, [sessions])
  // Fall back to openTabSessions when the key doesn't match anything in
  // `sessions` — that's the case for freshly created pending provider sessions
  // (added to openTabSessions immediately, but only appears in `sessions` once
  // the SDK materialises it on first send).
  // Read from the workspace runtime each render rather than subscribed: it is
  // written after every selection, which has rendered already, and as state
  // that write cost the root a second render per switch.
  const workspaceReaderSession = workspaceContext.runtime.get<Session | null>('readerSession', null, true)
  const setWorkspaceReaderSession = useStableEvent((session: Session | null) => { workspaceContext.runtime.set('readerSession', session) })
  // The rail can retain its cursor after the active reader closes.
  const clearClosedSession = useStableEvent((key: string) => {
    if (key !== selectedSessionKey) return
    setWorkspaceHasSession(false)
    setWorkspaceReaderSession(null)
  })
  const selectedSession = useMemo<Session | null>(
    () => !workspaceHasSession ? null : resolveSelectedSession(
      selectedSessionKey,
      selectedIndex,
      sessions,
      // A row lifted from another Space may be in neither the list nor this workspace's tabs.
      [...openTabSessions, ...(workspaceReaderSession && sessionKey(workspaceReaderSession) === selectedSessionKey ? [workspaceReaderSession] : []), ...otherSpaceOpenSessions],
      sessionKey,
      (session) => Boolean(session.isPending),
    ),
    [openTabSessions, otherSpaceOpenSessions, selectedIndex, selectedSessionKey, sessions, workspaceHasSession, workspaceReaderSession],
  )
  useEffect(() => { if (selectedSession && selectedSession !== workspaceReaderSession) setWorkspaceReaderSession(selectedSession) }, [selectedSession])
  // Every session is shown in a window, and the selected session is whichever
  // one the focused window shows. A popover tab is the one frame drawn outside
  // the windows, in the slot the split tree keeps for it.
  const hasPrimaryFrame = Boolean(shownPopoverTab)
  const selectedSessionIdentity = selectedSession ? sessionKey(selectedSession) : null
  useEffect(() => {
    setTranscriptDiffDraft(null)
    setHoveredTranscriptDiffAnchor(null)
  }, [selectedSessionIdentity])
  // Reflect the active session in the terminal tab/window title so users with
  // several terminals can tell them apart, with a busy marker while its turn runs.
  // Written as OSC 2 on stdout (the renderer's native title is off on Windows);
  // the hook animates the marker itself so a tick never re-renders this root.
  const selectedSessionBusy = useDerived([runningSessionsCell], () => {
    if (!selectedSession) return false
    const sid = selectedSession.sessionId
    const prov = selectedSession.provider ?? 'claude'
    return runningSessionsCell.get().some((running) => running.sessionId === sid && running.provider === prov)
  })
  const terminalTitle = useMemo(() => {
    if (!selectedSession) return 'agent-viewer'
    const label = sessionProviderLabel(selectedSession)
    const name = formatSessionTitle(selectedSession).slice(0, 48)
    return toBmpSafe(`${name} · ${label} · agent-viewer`)
  }, [selectedSession])
  useTerminalTitle(terminalTitle, selectedSessionBusy, viewSpec.activityMarker)
  useEffect(() => setSpinnerFramesStyle(viewSpec.spinnerFrames), [viewSpec.spinnerFrames])
  setToolColorMode(viewSpec.toolColors)
  setStreamRefresh(viewSpec.streamRefresh)
  setBehavior(viewSpec)
  setStreamReveal(viewSpec.streamReveal)
  setWording(viewSpec.wording)
  setPlaceholderMode(viewSpec.composerPlaceholder)
  setChromeRail(railGlyphsOf(viewSpec))
  setMarkdownGlyphs(viewSpec.taskMarkers, viewSpec.tableBorder, viewSpec.transcriptIconSet ?? viewSpec.iconSet)
  setChromeText(viewSpec.railTitle, viewSpec.railSortLabels, viewSpec.queueMarker, viewSpec.taskFold, viewSpec.railIconSet ?? viewSpec.iconSet)
  const {
    activateTranscriptDiffHover, openScopedTranscriptDiffNote, openTranscriptDiffNote,
    deleteTranscriptDiffNote, toggleTranscriptDiffCardSet, clearTranscriptDiffSelectionForCard,
    setTranscriptDiffSelectionAnchorForCard, setTranscriptDiffRowCursorForCard,
    selectedSessionTarget, transcriptSession, committedSessionKey, focusedSplitPaneSession,
    composerTargetSession, composerTargetSessionIdentity, activeQueuedComposerSends,
    composerTargetTurnKnownRunning, composerTargetSessionRef,
  } = useTranscriptDiffHoverScrollTopRefGroup({
    setHoveredTranscriptDiffAnchor, transcriptDiffNotesCell,
    setTranscriptDiffDraft, setTranscriptDiffNotes, setTranscriptDiffSelectionAnchorByCardKey,
    setTranscriptDiffRowCursorByCardKey, selectedSession, selectedSessionIdentity, sessionDetail,
    runningSessionsCell, provider, splitFocusIndex, windowOrder, splitPinnedKeys, splitPaneCount,
    windowSurfaces, floatingWindow, openTabSessions, composerPaneTargetKey,
    composerPreferredTargetKey, sessions, queuedComposerSends,
  })
  useLayoutEffect(() => { composerTargetSessionRef.current = composerTargetSession }, [composerTargetSession])
  // The history panel lists either the prompts sent to the composer's target
  // session or every prompt (⌃S in the panel flips it, and it is remembered).
  // A session with nothing sent yet falls back to every prompt, so history is
  // never empty just because this chat is new.
  const composerHistoryScopeCell = useCell<ComposerHistoryScope>(readComposerHistoryScope), setComposerHistoryScope = composerHistoryScopeCell.set
  // This session's prompts come from its own transcript as well as from what
  // this TUI recorded: prompts sent before history recorded sessions, or from
  // another client, are in the transcript and nowhere else. Only a transcript
  // that is the target's own counts.
  const composerTargetTranscriptPromptsCell = useDerivedCell([composerHistoryScopeCell], () => {
    const composerHistoryScope = composerHistoryScopeCell.get()
    if (composerHistoryScope !== 'session' || !composerTargetSession) return null
    const raw = sessionDetail?.rawMessages
    if (!raw?.length || raw[0]?.session_id !== composerTargetSession.id) return null
    return rewindCandidates(raw).reverse().map(candidate => candidate.text)
  }, [composerTargetSession, sessionDetail])
  const scopedComposerHistoryCell = useDerivedCell([allSentHistoryCell, composerHistoryScopeCell, composerTargetTranscriptPromptsCell], () => scopeComposerHistory(allSentHistoryCell.get(), composerHistoryScopeCell.get(), composerTargetSessionIdentity, composerTargetTranscriptPromptsCell.get()),
    [composerTargetSessionIdentity],
  )
  const sentHistoryCell = useDerivedCell([scopedComposerHistoryCell], () => scopedComposerHistoryCell.get().entries, [])
  const composerHistoryScopeLabelCell = useDerivedCell([scopedComposerHistoryCell], () => scopedComposerHistoryCell.get().label, [])
  // historyIndex points into the scoped list, so a different target session
  // (another list) must not keep it.
  useEffect(() => {
    const composerHistoryScope = composerHistoryScopeCell.get()
    if (composerHistoryScope !== 'session') return
    setHistoryIndex(-1)
    setComposerHistoryOpen(false)
    setComposerHistoryIndex(0)
  }, [composerTargetSessionIdentity])
  useSessionRecapSuggestion({
    session: composerTargetSession ?? selectedSession,
    draft: composerDraft,
    sending: composerSendState === 'sending',
    livePromptSuggestionCell,
    setLivePromptSuggestion,
  })
  const canUseChannelBridge = Boolean(
    selectedSessionTarget
    && (selectedSessionTarget.provider ?? 'claude') === 'claude'
    && composerTargetSession
    && (composerTargetSession.provider ?? 'claude') === 'claude',
  )
  // The IDE bridge shares the channel bridge's Claude-only availability gate.
  const canUseIdeBridge = canUseChannelBridge
  const composerAutoTargetingRunning = Boolean(
    composerTargetSession
    && selectedSession
    && (
      composerTargetSession.sessionId !== selectedSession.sessionId
      || composerTargetSession.provider !== selectedSession.provider
    ),
  )
  // Unified attention list: prompts blocking any running turn (selected
  // session's from pendingPermissions, others' from the registry poll), then
  // background turn completions. Prompt order is arrival order within each
  // source; needs-input always sorts above finished.
  const attentionItemsCell = useDerivedCell([backgroundPromptsCell, waitingSessionsCell, viewerAttentionNotesCell, attentionDoneCell], () => runAttentionItems({
    pendingPermissions, backgroundPrompts: backgroundPromptsCell.get(), composerTargetSession, sessionsByKeyRef,
    waitingSessions: waitingSessionsCell.get(), viewerAttentionNotes: viewerAttentionNotesCell.get(), attentionDone: attentionDoneCell.get(),
  }), [pendingPermissions, sessions, composerTargetSession])
  const attentionNeedsInputCount = useDerived([attentionItemsCell], () => attentionItemsCell.get().filter(attentionItemNeedsInput).length)

  // Keep the sidebar's activity marker aligned with the fleet strip. Running
  // sessions are actively receiving transcript events; attention takes
  // precedence so a blocked turn is visible even while its runtime is live.
  // Teams needing the user in any conversation, not just observed ones. The
  // store commits only on a changed mark, so this subscription re-renders the
  // root on a change and never on its 5s poll.
  useEffect(() => startTeamAttentionFeed(), [])
  useEffect(() => startBeadMarkFeed(), [])
  const beadMarks = useSyncExternalStore(subscribeBeadMarks, getBeadMarks, getBeadMarks)
  useEffect(() => tuiActivityFeed.attachDismissals(tuiIslandDismissals), [])
  const teamAttention = useSyncExternalStore(subscribeTeamAttention, getTeamAttention, getTeamAttention)

  // A session another process is writing right now — a native CLI, a second
  // agent-viewer — never reaches the running registry, which only knows turns
  // this host started. Its transcript's mtime is the evidence, so a write in
  // the last RECENT_WRITE_ACTIVE_MS marks the row as active. The set keeps its
  // identity while its members do, and the only timer is the one that retires
  // the next mark, so an idle rail never re-renders the root.
  const recentWriteClockCell = useCell(0), setRecentWriteClock = recentWriteClockCell.set
  const recentlyWrittenRef = useRef<{ keys: ReadonlySet<string>; signature: string; nextExpiry: number | null }>({
    keys: new Set(), signature: '', nextExpiry: null,
  })
  const recentlyWrittenSessionsCell = useDerivedCell([recentWriteClockCell], () => {
    const recentWriteClock = recentWriteClockCell.get()
    void recentWriteClock
    const now = Date.now()
    const keys: string[] = []
    let nextExpiry: number | null = null
    for (const session of sessions) {
      const activityMs = sessionActivityMs(session)
      if (activityMs <= 0 || activityMs < now - RECENT_WRITE_ACTIVE_MS) continue
      keys.push(sessionKey(session))
      const expiry = activityMs + RECENT_WRITE_ACTIVE_MS
      if (nextExpiry === null || expiry < nextExpiry) nextExpiry = expiry
    }
    const signature = keys.sort().join('\n')
    const previous = recentlyWrittenRef.current
    const next = signature === previous.signature
      ? { ...previous, nextExpiry }
      : { keys: new Set(keys), signature, nextExpiry }
    recentlyWrittenRef.current = next
    return next.keys === previous.keys && next.nextExpiry === previous.nextExpiry ? previous : next
  }, [sessions])
  useCellEffect([recentlyWrittenSessionsCell], () => {
    const recentlyWrittenSessions = recentlyWrittenSessionsCell.get()
    const { nextExpiry } = recentlyWrittenSessions
    if (nextExpiry === null) return
    const timer = setTimeout(() => setRecentWriteClock((tick) => tick + 1), Math.max(nextExpiry - Date.now(), 0) + 50)
    return () => clearTimeout(timer)
  })
  const {
    recentlyWrittenKeysCell, sidebarSessionActivityCell, fleetViewShown, fleetAlertsCell, fleetStripVisible,
    fleetPageCount, activeFleetPageCell, visibleFleetEntriesCell,
  } = useRecentlyWrittenKeysGroup({
    recentlyWrittenSessionsCell, attentionItemsCell, runningSessionsCell, waitingSessionsCell,
    viewerAttentionNotesCell, pluginOverlay, windowedPopoverKinds, sessionsByKeyRef, attentionDoneCell,
    sessions, fleetStripEnabled, presentationFocusMode, fleetPageCell,
  })
  useCellEffect([activeFleetPageCell, fleetPageCell], () => {
    const fleetPage = fleetPageCell.get(), activeFleetPage = activeFleetPageCell.get()
    if (fleetPage !== activeFleetPage) setFleetPage(activeFleetPage)
  })
  const fleetStripSegmentsCell = useDerivedCell<InlineTextSegment[]>([visibleFleetEntriesCell, activeFleetPageCell], () => {
    const visibleFleetEntries = visibleFleetEntriesCell.get()
    if (!fleetStripVisible) return []
    const pageLabel = fleetPageCount > 1 ? ` ${activeFleetPageCell.get() + 1}/${fleetPageCount}` : ''
    const fleetGlyphs = railGlyphsOf(viewSpec)
    const fleetIcons = viewSpec.railIconSet ?? viewSpec.iconSet
    const fleetName = viewSpec.fleetLabel === 'agents' ? 'AGENTS' : viewSpec.fleetLabel === 'none' ? '' : 'FLEET'
    const segs: InlineTextSegment[] = [{ text: fleetName ? `${fleetName}${pageLabel}  ` : pageLabel ? `${pageLabel.trimStart()}  ` : '', fg: theme.dim }]
    visibleFleetEntries.forEach((entry, index) => {
      const selected = entry.key === selectedSessionKey
      const accent = getProviderAccent(entry.provider)
      const glyph = entry.status === 'needs-input' ? railActivityGlyph('needs-input', fleetIcons, fleetGlyphs) : entry.status === 'running' ? railActivityGlyph('running', fleetIcons, fleetGlyphs) : entry.status === 'waiting' ? railActivityGlyph('waiting', fleetIcons, fleetGlyphs) : railSettledGlyph(fleetIcons, fleetGlyphs)
      const glyphColor = entry.status === 'needs-input' ? theme.amber : entry.status === 'running' ? accent : entry.status === 'waiting' ? theme.cyan : theme.green
      if (index > 0) segs.push({ text: '   ', fg: theme.dim })
      segs.push({ text: `${index + 1} `, fg: selected ? accent : theme.dim })
      segs.push({ text: `${glyph} `, fg: glyphColor })
      segs.push({
        text: entry.title.length > 18 ? `${entry.title.slice(0, 17)}…` : entry.title,
        fg: selected ? theme.text : theme.muted,
      })
    })
    if (fleetPageCount > 1) segs.push({ text: '  { } pages', fg: theme.dim })
    return segs
  }, [fleetPageCount, fleetStripVisible, selectedSessionKey, theme, viewSpec])

  // A keys.json that did not apply cleanly says so once, instead of a chord that quietly does nothing.
  useEffect(() => {
    const problems = userKeyProblems()
    if (problems.length > 0) showNotice('error', `keys.json: ${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}`, 8000)
  }, [])
  // A finished-turn notice is cleared on every client at once: whoever looks first
  // records `seenAt` on the session's inbox state, and every surface drops notices
  // older than it. Only a real notice writes — navigating must not touch the file.
  const markAttentionSeen = useStableEvent((sessionKeyToMark: string) => {
    const session = sessionsByKeyRef.current.get(sessionKeyToMark)
    if (session) void updateTuiSessionInbox(session, 'seen').catch(() => {})
  })
  useCellEffect([attentionDoneCell], () => {
    const attentionDone = attentionDoneCell.get()
    if (attentionDone.length === 0) return
    const seenAtByKey = new Map(sessions.map((session) => [sessionKey(session), session.inbox?.seenAt ?? 0]))
    const next = attentionDone.filter((done) => (seenAtByKey.get(done.sessionKey) ?? 0) < done.createdAt)
    if (next.length !== attentionDone.length) setAttentionDone(next)
  }, [sessions])

  // Viewing a session resolves its "turn finished" notice.
  useEffect(() => {
    const attentionDone = attentionDoneCell.get()
    if (!selectedSessionKey) return
    if (attentionDone.some((done) => done.sessionKey === selectedSessionKey)) markAttentionSeen(selectedSessionKey)
    setAttentionDone((prev) => {
      const next = prev.filter((done) => done.sessionKey !== selectedSessionKey)
      return next.length === prev.length ? prev : next
    })
  }, [selectedSessionKey])
  const {
    composerProvider, composerPermissionModeCell, composerCodexApprovalCell, composerCodexModeCell,
    composerCopilotPermissionModeCell, composerCopilotContextTierCell, composerConfig, composerExample,
    composerAccentColor,
  } = useComposerProviderGroup({
    composerTargetSession, selectedSession, tuiPermissionModeByKeyCell, tuiCodexApprovalByKeyCell,
    tuiCodexModeByKeyCell, tuiCopilotPermissionModeByKeyCell, tuiCopilotContextTierByKeyCell, theme,
  })

  useEffect(() => {
    if (canUseChannelBridge) return
    setRouteComposerToBridge(false)
    setBridgeTranscriptEntries(keepEmpty)
    persistedBridgeCountRef.current = 0
    lastBridgeChatIdRef.current = undefined
  }, [canUseChannelBridge])

  useEffect(() => {
    if (canUseIdeBridge) return
    setRouteComposerToIde(false)
  }, [canUseIdeBridge])

  // Subscribe only while a Claude session can actively use the bridge.
  useEffect(() => runBridgeSubscribeEffect({
    canUseChannelBridge, channelBridgeOpen, routeComposerToBridge, setBridgeTranscriptEntries,
    selectedSessionTarget, showNotice,
  }), [canUseChannelBridge, channelBridgeOpen, routeComposerToBridge, selectedSessionTarget?.sessionId])

  // Load persisted bridge messages when selected session changes
  useEffect(() => runLoadBridgeMessagesEffect({
    canUseChannelBridge, selectedSessionTarget, setBridgeTranscriptEntries,
    persistedBridgeCountRef,
  }), [canUseChannelBridge, selectedSessionTarget?.provider, selectedSessionTarget?.sessionId])

  // Persist new bridge messages to disk when they arrive
  useEffect(() => runPersistBridgeMessagesEffect({
    canUseChannelBridge, selectedSessionTarget, bridgeTranscriptEntries, persistedBridgeCountRef,
  }), [canUseChannelBridge, selectedSessionTarget?.provider, selectedSessionTarget?.sessionId, bridgeTranscriptEntries.length])

  const liveTranscriptMessagesCacheRef = useRef<ThreadedMessage[] | null>(null)
  const codexThinking = useMemo(() => {
    if (selectedSessionTarget?.provider !== 'codex') return undefined
    const key = sessionKey(selectedSessionTarget)
    for (let index = liveTranscriptMessages.length - 1; index >= 0; index--) {
      const message = liveTranscriptMessages[index]
      if (liveMessageSessionKey(message) !== key) continue
      if (openReasoning(message)) return message
    }
    return undefined
  }, [liveTranscriptMessages, selectedSessionTarget])
  const sessionOverlay = useMemo(() => {
    if (!selectedSessionTarget) return []
    const key = sessionKey(selectedSessionTarget)
    return [
      ...liveTranscriptMessages.filter(message => liveMessageSessionKey(message) === key),
      ...localCommandOutputs.filter(message => liveMessageSessionKey(message) === key),
    ]
  }, [liveTranscriptMessages, localCommandOutputs, selectedSessionIdentity])
  // Only live rows need reconciliation. Keep the index stable across token deltas.
  const needsComposerIndex = sessionOverlay.length > 0
  const persistedComposerMessages = useMemo(() => {
    if (!needsComposerIndex || !sessionDetail || !selectedSessionTarget) return EMPTY_COMPOSER_INDEX
    const baseline = liveTranscriptBaselineRef.current.get(sessionKey(selectedSessionTarget))
    return getComposerHistoryIndex(sessionDetail, baseline?.count)
  }, [needsComposerIndex, sessionDetail, selectedSessionIdentity, composerSendStartedAt])
  const liveTranscriptMessagesForSession = useMemo(() => {
    const filtered = visibleComposerMessages(sessionOverlay, persistedComposerMessages)
    const prev = liveTranscriptMessagesCacheRef.current
    if (prev && prev.length === filtered.length && prev.every((m, i) => m === filtered[i])) {
      return prev
    }
    return filtered
  }, [sessionOverlay, persistedComposerMessages])
  useLayoutEffect(() => {
    liveTranscriptMessagesCacheRef.current = liveTranscriptMessagesForSession
  }, [liveTranscriptMessagesForSession])
  const {
    readPanelMessages, taskSnapshot, liveAssistantTextCardVisible, setWorkerCardCacheVersion,
    baseAndBridgeTranscriptCards, transcriptCards, groupedToolView, visibleTranscriptCards,
  } = useTaskPanelMessagesGroup({
    sessionDetail, liveTranscriptMessagesForSession, transcriptSession, density, showToolCalls,
    bridgeTranscriptEntries, selectedSessionTarget, liveTranscriptBaselineRef, transcriptView,
    viewSpec, isChatLikeView,
  })

  const observesSelected = selectedSessionTarget && sessionDetail?.info && sessionKey(sessionDetail.info) === sessionKey(selectedSessionTarget)
  usePublishObservedTranscript('tui', selectedSessionTarget ? {
    provider: selectedSessionTarget.provider ?? 'claude', providerInstanceId: selectedSessionTarget.providerInstanceId,
    sessionId: selectedSessionTarget.sessionId,
  } : null, observesSelected ? readPanelMessages : liveTranscriptMessagesForSession,
  { messages: liveTranscriptMessagesForSession }, observesSelected ? taskSnapshot : undefined)

  useLayoutEffect(() => runLiveTranscriptOverlayEffect({
    selectedSessionTarget, sessionDetail, liveTranscriptBaselineRef, hasLiveText,
    liveTranscriptMessages, liveTranscriptMessagesForSession, awaitingPersistedTurn, ownsComposerStream,
    setLiveTranscriptMessages, persistedComposerMessages, liveToolIndexesRef, liveToolInputJsonRef,
    setComposerLiveText, setAwaitingPersistedTurn,
  }), [awaitingPersistedTurn, hasLiveText, liveTranscriptMessages, liveTranscriptMessagesForSession, selectedSessionIdentity, selectedSessionTarget, sessionDetail])

  // Escape hatch mirroring the web composer: if the persisted rows for a
  // completed turn never arrive, force-reveal the polled transcript after a
  // bounded wait so the live overlay / "Syncing…" state can't stick forever.
  useEffect(() => runLiveOverlayTimeoutEffect({
    awaitingPersistedTurn, composerActivitySessionKey, liveTranscriptBaselineRef,
    setLiveTranscriptMessages, liveToolIndexesRef, liveToolInputJsonRef, setComposerLiveText,
    setAwaitingPersistedTurn,
  }), [awaitingPersistedTurn, composerActivitySessionKey])

  // (Auto-open of the composer on a pending session was removed: with
  // composerActive=true, the global key handler's `N` / `c` / `q` shortcuts
  // were intercepted by the composer-active branch. The welcome banner +
  // explicit `c` keypress is the native model here.)

  // Warm the worker + client caches when the user toggles density/showToolCalls
  // to a variant that isn't yet cached. The synchronous fallback above keeps the
  // UI responsive in the meantime; this effect just ensures subsequent toggles
  // hit the cache instead of running a main-thread format every time.
  useEffect(() => runTranscriptCardsSyncEffect({
    sessionDetail, transcriptSession, density, showToolCalls, setError, setWorkerCardCacheVersion,
  }), [density, sessionDetail, transcriptSession, showToolCalls])
  const baseTranscriptIndexByKey = useMemo(
    () => createLazyTranscriptIndexLookup(baseAndBridgeTranscriptCards),
    [baseAndBridgeTranscriptCards],
  )
  const stableVisiblePrefixLength = (
    visibleTranscriptCards === transcriptCards
    && baseAndBridgeTranscriptCards.length <= visibleTranscriptCards.length
    && (
      baseAndBridgeTranscriptCards.length === 0
      || (
        visibleTranscriptCards[0] === baseAndBridgeTranscriptCards[0]
        && visibleTranscriptCards[baseAndBridgeTranscriptCards.length - 1]
          === baseAndBridgeTranscriptCards[baseAndBridgeTranscriptCards.length - 1]
      )
    )
  ) ? baseAndBridgeTranscriptCards.length : null
  const transcriptIndexByKey = useMemo(
    () => createLazyTranscriptIndexLookup(
      visibleTranscriptCards,
      stableVisiblePrefixLength == null
        ? undefined
        : { length: stableVisiblePrefixLength, lookup: baseTranscriptIndexByKey },
    ),
    [baseTranscriptIndexByKey, stableVisiblePrefixLength, visibleTranscriptCards],
  )

  const selectedWindowHandleRef = useRef<(() => SplitPaneHandle | undefined) | null>(null)
  // The selected transcript's window reports its cursor here; a null one
  // (following, nothing chosen) leaves the reader's as it is.
  const reportSelectedWindowCursor = useCallback((cardKey: string | null) => {
    if (cardKey) setTranscriptCursorKey((current) => (current === cardKey ? current : cardKey))
  }, [])
  const jumpToTranscriptIndex = useStableEvent((index: number) => {
    if (visibleTranscriptCards.length === 0) return
    const nextIndex = clamp(index, 0, visibleTranscriptCards.length - 1)
    const nextCard = visibleTranscriptCards[nextIndex]
    if (!nextCard) return
    // An explicit jump must be revealed, even to the card scrolling left the
    // cursor on.
    scrollbackSyncedCursorKeyRef.current = null
    setTranscriptCursorKey(nextCard.key)
    const atTail = nextIndex === visibleTranscriptCards.length - 1
    setFollowTail(atTail)
    // A window drawing the selected transcript takes the jump.
    selectedWindowHandleRef.current?.()?.jumpToKey(nextCard.key, atTail)
    if (atTail) {
      setPendingNewCount(0)
      setUnreadBoundaryKey(null)
    }
  })


  const selectSidebarSession = useStableEvent((session: Session) => runSelectSidebarSession({
    setSidebarSubagentCursor, windowItems, focusSplitPane, floatingItem, splitFocusIndex,
    checkpointWindowLayout, setWorkspaceLaunched, setOpenTabSessions, focusedWindowItem,
    windowItemKey, orderedWindowKeys, floatingWindow, setFloatingWindow, commitWindowKeys,
    setWindowSplitTree, reconciledSplitTree, setWindowStacks, liveWindowStacks,
    setComposerPaneTargetKey, setOverviewPendingTarget, setFocusedPane, setActivePopoverTab,
    setWorkspaceHasSession, setSelectedSessionKey, setError,
  }, session))

  // A transcript another workspace has open is shown there rather than opened a second time here.
  // A tab, floating window or window tab here wins; a preview left by browsing the rail does not.
  const revealInOtherWorkspace = useStableEvent((session: Session): boolean => {
    const controller = workspaceContext?.controller
    const key = sessionKey(session)
    if (!workspacesEnabled || !controller || openTabSessions.some(tab => sessionKey(tab) === key) || floatingKey === key || windowStackFor(key)) return false
    // This Space's workspaces first.
    const spaces = [...controller.getSnapshot().spaces].sort((a, b) => Number(b.id === workspaceContext.space.id) - Number(a.id === workspaceContext.space.id))
    for (const space of spaces) for (const workspace of space.workspaces) {
      if (workspace.id === workspaceId || !workspaceOpenSessions(controller.runtime(workspace)).some(open => sessionKey(open) === key)) continue
      pendingOverviewOpen = { workspaceId: workspace.id, session }
      controller.activate(space.id, workspace.id)
      return true
    }
    return false
  })
  const openRailSession = useStableEvent((session: Session) => { if (!revealInOtherWorkspace(session)) selectSidebarSession(session) })

  const toggleLiftAcrossSpaces = useCallback(() => {
    if (!workspacesEnabled) { showNotice('info', 'Enable workspaces with Ctrl+B, Shift+W'); return }
    showToggleOutcome('Other Spaces\' pinned/running/open/needs-you:', liftAcrossSpaces ? 'hidden' : 'shown')
    setLiftAcrossSpaces(!liftAcrossSpaces)
  }, [workspacesEnabled, liftAcrossSpaces])
  // The list was read without (or with) the other Spaces' providers: read it again once that set changes.
  const otherSpaceProvidersKey = otherSpaceProviders.join(',')
  const otherSpaceProvidersSeenRef = useRef(otherSpaceProvidersKey)
  useEffect(() => {
    if (otherSpaceProvidersSeenRef.current === otherSpaceProvidersKey) return
    otherSpaceProvidersSeenRef.current = otherSpaceProvidersKey
    void refreshSessions(provider, true, false)
  }, [otherSpaceProvidersKey])
  const toggleHideScratch = useCallback(() => {
    setHideScratch((current) => {
      const next = !current
      showToggleOutcome('Scratch sessions', next ? 'hidden' : 'shown')
      void writeTuiHideScratchSessions(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store scratch visibility'))
      return next
    })
  }, [])
  const toggleShowSettled = useCallback(() => {
    setShowSettled((current) => {
      const next = !current
      showToggleOutcome('Settled sessions', next ? 'shown' : 'hidden')
      void writeTuiShowSettledSessions(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store settled visibility'))
      return next
    })
  }, [])
  useEffect(() => {
    void readTuiShowSettledSessions().then(setShowSettled).catch(() => {})
  }, [])
  // Sections (`railSections`): the bar picks what the rail shows. Coordinator is the rail's other view.
  const railSectionsOn = viewSpec.railSections !== 'off'
  const [storedRailSection, setStoredRailSection] = useWorkspaceState<RailSection>('railSection', 'sessions')
  const railSection: RailSection = sidebarView === 'coordinator' ? 'coordinator'
    : storedRailSection === 'coordinator' || (storedRailSection === 'spaces' && !workspacesEnabled) ? 'sessions' : storedRailSection
  // Open and Needs-you are lists of their own: the stored filters and search do not narrow them.
  const railFixed = railSectionsOn && (railSection === 'open' || railSection === 'active')
  const railQueryCell = useDerivedCell([sessionSearchQueryCell], () => railSectionsOn && railSection !== 'search' ? '' : sessionSearchQueryCell.get(), [railSectionsOn, railSection])
  const listActivity = railFixed ? 'open' : sidebarActivity
  const activeRailSessionsCell = useDerivedCell([sidebarSessionActivityCell], () => {
    const sidebarSessionActivity = sidebarSessionActivityCell.get()
    if (!railSectionsOn) return NO_SESSIONS
    const busy = new Map<string, Session>()
    for (const session of [...openTabSessions, ...sessions]) {
      const activity = sidebarSessionActivity.get(sessionKey(session))
      if (activity === 'running' || activity === 'needs-input') busy.set(sessionKey(session), session)
    }
    return [...busy.values()]
  }, [railSectionsOn, openTabSessions, sessions])
  const selectRailSection = useStableEvent((next: RailSection) => {
    setStoredRailSection(next)
    setSidebarView(next === 'coordinator' ? 'coordinator' : 'sessions')
    setComposerActive(false); setFocusedPane('sessions')
    setSessionSearchMode(next === 'search')
  })
  const cycleRailSection = useStableEvent(() => {
    const all = availableRailSections(workspacesEnabled)
    const next = all[(all.indexOf(railSection) + 1) % all.length]!
    setStoredRailSection(next)
    setSidebarView(next === 'coordinator' ? 'coordinator' : 'sessions')
    showToggleOutcome('Rail section:', railSectionTitle(next))
  })
  // `/` means search wherever the rail is, so it opens the section that has the field.
  useEffect(() => {
    if (railSectionsOn && sessionSearchMode && sidebarView === 'sessions' && railSection !== 'search') setStoredRailSection('search')
  }, [sessionSearchMode])
  // "Open transcripts": this workspace's tabs and the transcript on screen, and every Space's when they are lifted.
  const openOnlySessionsCell = useDerivedCell([activeRailSessionsCell], () => railSectionsOn && railSection === 'active' ? activeRailSessionsCell.get()
    : listActivity === 'open' ? [...otherSpaceOpenSessions, ...openTabSessions, ...(selectedSession ? [selectedSession] : [])] : null,
  [railSectionsOn, railSection, listActivity, otherSpaceOpenSessions, openTabSessions, selectedSession])
  const {
    toggleSidebarSort, resolvedExpandedKeys, normalizedSearchQueryCell,
    searchMatchesCell, readCursorIndex, unreadBoundaryIndex, readerTitle, readerModel, gitRepoCwd,
    gitSessionId, shouldEnableSyntaxHighlighting, syntaxStyle, handoffBriefSyntaxStyle,
    normalizedSessionQueryCell, spaceSessionsCell, isLiftedFromOtherSpaceCell, scratchFilterCell, settledFilterCell,
    filteredSessionsForSidebarCell, setCollapsedSubagentParents, collapsedSubagentSetCell,
    subagentTranscriptSelection, setSubagentTranscriptSelection, toggleSidebarSubagents,
    providerSubagentSummariesCell, setProviderSubagentSummaries, subagentSummariesReadRef,
  } = useToggleSidebarSortGroup({
    setSidebarSort, setError, visibleTranscriptCards, transcriptView, isChatLikeView,
    expandedCardKeys, collapsedCardKeys, searchQueryCell, followTail, readTranscriptCursorKey,
    transcriptIndexByKey, unreadBoundaryKey, sessionDetail, selectedSession,
    focusedSplitPaneSession, workspaceCwd, sessions, composerSendState, hasLiveText, theme,
    renderer, railQueryCell, allProjects, worktreePathsCell, includeWorktrees, sidebarTag: railFixed ? null : sidebarTag, hideScratch: listActivity === 'settled' || listActivity === 'open' ? false : hideScratch, openOnlySessionsCell, otherSpaceOpenSessions, selectedSessionKey,
    liftAcrossSpaces: liftAcrossSpaces && workspacesEnabled, sidebarPinnedKeys,
    sidebarSessionActivityCell, recentlyWrittenSessionsCell, teamAttention, showSettled: showSettled || listActivity === 'settled' || listActivity === 'open',
  })
  useEffect(() => runProviderSubagentSummariesEffect({
    selectedSessionTarget, subagentSummariesReadRef, setProviderSubagentSummaries,
  }), [selectedSessionTarget])

  // Why the rail shows fewer sessions than the scope holds (the bottom border's `n of m`): what is hidden, and
  // which filter narrows it. A click clears the tag and activity filters.
  const sidebarFilterNoteCell = useDerivedCell([scratchFilterCell, settledFilterCell], () => {
    const scratchFilter = scratchFilterCell.get(), settledFilter = settledFilterCell.get()
    const hiddenNote = [
      scratchFilter.hidden ? `${scratchFilter.hidden} scratch` : '',
      settledFilter.hidden ? `${settledFilter.hidden} settled` : '',
    ].filter(Boolean).join(' · ')
    const narrowingNote = [
      sidebarActivity ? SIDEBAR_ACTIVITY_OPTIONS.find(([value]) => value === sidebarActivity)?.[1] ?? '' : '',
      sidebarTag ? `#${sidebarTag}` : '',
    ].filter(Boolean)
    // Short enough to sit beside the count in the bottom border: the count alone when
    // hidden sessions are the only reason; the kinds are named once a filter makes it a longer note.
    const hiddenCount = scratchFilter.hidden + settledFilter.hidden
    return narrowingNote.length
      ? [hiddenNote ? `${hiddenNote} hidden` : '', ...narrowingNote].filter(Boolean).join(' · ') + '  ×'
      : hiddenCount ? `${hiddenCount} hidden` : ''
  }, [sidebarActivity, sidebarTag])
  const sidebarFilteredSessionsCell = useDerivedCell([filteredSessionsForSidebarCell, sidebarSessionActivityCell], () => {
    const filteredSessionsForSidebar = filteredSessionsForSidebarCell.get(), sidebarSessionActivity = sidebarSessionActivityCell.get()
    return filterSessionsByActivity(filteredSessionsForSidebar, listActivity,
      session => sidebarSessionActivity.get(sessionKey(session)), session => sidebarPinnedKeys.has(sessionKey(session)))
  }, [listActivity, sidebarPinnedKeys])

  const childrenByParentIdCell = useDerivedCell([filteredSessionsForSidebarCell, providerSubagentSummariesCell], () => {
    const filteredSessionsForSidebar = filteredSessionsForSidebarCell.get(), providerSubagentSummaries = providerSubagentSummariesCell.get()
    const map = new Map<string, SidebarSubagentEntry[]>()
    for (const session of filteredSessionsForSidebar) {
      if (!session.parentSessionId) continue
      const parentKey = sessionKey({ sessionId: session.parentSessionId, provider: session.provider, providerInstanceId: session.providerInstanceId })
      const siblings = map.get(parentKey)
      const entry: SidebarSubagentEntry = { kind: 'session', session }
      if (siblings) siblings.push(entry)
      else map.set(parentKey, [entry])
    }
    for (const [parentKey, summaries] of providerSubagentSummaries) {
      if (summaries.length === 0) continue
      const parentSession = filteredSessionsForSidebar.find((session) => sessionKey(session) === parentKey)
      if (!parentSession) continue
      const existing = map.get(parentKey)
      const listed = new Set(existing?.flatMap(child => child.kind === 'session' ? [child.session.sessionId] : []))
      const entries: SidebarSubagentEntry[] = summaries.filter(summary => !listed.has(summary.agentId)).map(summary => ({ kind: 'summary', summary }))
      if (existing) existing.push(...entries)
      else map.set(parentKey, entries)
    }
    return map
  }, [])

  const sidebarFolderBySessionRef = useRef<Map<string, string>>(new Map())
  // Folded groups are toggles against each group's default, kept per workspace so an opened "This month" stays open.
  const collapsedDateGroupKeysCell = useWorkspaceCell<string[]>('sidebarCollapsedGroups', []), setCollapsedDateGroupKeys = collapsedDateGroupKeysCell.set
  const collapsedDateGroupsCell = useDerivedCell([collapsedDateGroupKeysCell], () => new Set(collapsedDateGroupKeysCell.get()), [])
  const toggleDateGroup = useCallback((key: string) => setCollapsedDateGroupKeys(previous => previous.includes(key) ? previous.filter(value => value !== key) : [...previous, key]), [setCollapsedDateGroupKeys])
  const sidebarEntriesCell = useDerivedCell([sidebarFilteredSessionsCell, filteredSessionsForSidebarCell, childrenByParentIdCell, collapsedSubagentSetCell, normalizedSessionQueryCell, collapsedDateGroupsCell, sidebarSessionActivityCell], () => {
    const sidebarFilteredSessions = sidebarFilteredSessionsCell.get(), childrenByParentId = childrenByParentIdCell.get(), collapsedSubagentSet = collapsedSubagentSetCell.get(), sidebarSessionActivity = sidebarSessionActivityCell.get(), normalizedSessionQuery = normalizedSessionQueryCell.get(), collapsedDateGroups = collapsedDateGroupsCell.get()
    // A tree shows each folder once, so the explorer is always grouped by project (folders ordered by their latest session).
    const builtEntries = buildSidebarEntries(sidebarFilteredSessions, viewSpec.railStyle === 'explorer' ? 'project' : sidebarSort, childrenByParentId, collapsedSubagentSet)
    // Sessions waiting on the user lead the rail; a search shows results in place.
    const liftsActivity = !railSectionsOn || railSection === 'active'
    const pinnedEntries = railSectionsOn && railSection === 'active' ? builtEntries : liftSidebarGroup(builtEntries, session => sidebarPinnedKeys.has(sessionKey(session)), PINNED_SESSIONS_KEY, 'PINNED')
    const runningEntries = !liftsActivity ? pinnedEntries : liftSidebarGroup(pinnedEntries, session => sidebarSessionActivity.get(sessionKey(session)) === 'running', RUNNING_SESSIONS_KEY, 'RUNNING')
    const rawEntries = normalizedSessionQuery ? builtEntries : mergeCoordinatorGroups(liftsActivity ? liftNeedsInput(runningEntries, session => sidebarSessionActivity.get(sessionKey(session)) === 'needs-input') : runningEntries)
    // Folding hides a session's row, so remember each session's folder from the unfolded list.
    const folders = new Map<string, string>()
    let folderKey = ''
    for (const entry of rawEntries) {
      if (entry.type === 'project') folderKey = entry.key
      else if (entry.type === 'session') folders.set(entry.key, folderKey)
    }
    sidebarFolderBySessionRef.current = folders
    const entries = normalizedSessionQuery ? rawEntries : groupSidebarDates(rawEntries, collapsedDateGroups)
    if (sidebarFilteredSessions === sessions) return entries
    const originalIndex = new Map<string, number>()
    sessions.forEach((s, i) => { originalIndex.set(sessionKey(s), i) })
    return entries.map((entry) => {
      if (entry.type !== 'session') return entry
      const idx = originalIndex.get(sessionKey(entry.session))
      return idx === undefined ? entry : { ...entry, absoluteIndex: idx }
    })
  }, [sessions, sidebarSort, sidebarPinnedKeys, viewSpec.railStyle, railSectionsOn, railSection])
  // Keep keyboard navigation and neighbour prefetch on the same flattened
  // session order as the rendered sidebar. Rebuilding this array inside every
  // j/k handler was needlessly allocating one wrapper array per keypress.
  const sidebarSessionEntriesCell = useDerivedCell([sidebarEntriesCell], () => {
    const sidebarEntries = sidebarEntriesCell.get()
    const sessionsInOrder: Session[] = []
    for (const entry of sidebarEntries) {
      const session = sidebarEntrySession(entry)
      if (session) sessionsInOrder.push(session)
    }
    return sessionsInOrder
  }, [])
  // Ref mirror for the neighbour-prefetch effect: it needs the current sidebar
  // order at fire time without re-triggering on every 5s sessions poll (the
  // entries array gets a fresh identity each refresh).
  const sidebarEntriesRef = useRef<SidebarEntry[]>([])
  const sidebarSessionEntriesRef = useRef<Session[]>([])
  useCellEffect([sidebarEntriesCell, sidebarSessionEntriesCell], () => {
    const sidebarEntries = sidebarEntriesCell.get(), sidebarSessionEntries = sidebarSessionEntriesCell.get()
    sidebarEntriesRef.current = sidebarEntries
    sidebarSessionEntriesRef.current = sidebarSessionEntries
  })
  const sidebarSortLabel = sidebarSort === 'project' ? 'PROJECT' : 'TIME'
  const sidebarSubagentCursorCell = useCell<string | null>(null), setSidebarSubagentCursor = sidebarSubagentCursorCell.set
  useEffect(() => { setSidebarSubagentCursor(null) }, [selectedSessionKey])
  useCellEffect([sidebarEntriesCell, sidebarSubagentCursorCell], () => { const sidebarSubagentCursor = sidebarSubagentCursorCell.get(), sidebarEntries = sidebarEntriesCell.get(); if (sidebarSubagentCursor && !sidebarEntries.some(entry => entry.key === sidebarSubagentCursor)) setSidebarSubagentCursor(null) })
  // The row the rail highlights. Selecting the session it is already on leaves this as it was, and the rail with it.
  const listedSelectionKey = selectedIndex >= 0 && sessions[selectedIndex] ? sessionKey(sessions[selectedIndex]) : null
  const highlightedSessionKeyCell = useDerivedCell([browsedKeyCell], () => browsedKeyCell.get() ?? listedSelectionKey, [listedSelectionKey])
  const selectedSidebarEntryIndexCell = useDerivedCell([sidebarEntriesCell, sidebarSubagentCursorCell, highlightedSessionKeyCell], () => {
    const sidebarSubagentCursor = sidebarSubagentCursorCell.get(), sidebarEntries = sidebarEntriesCell.get()
    if (sidebarSubagentCursor) { const child = sidebarEntries.findIndex(entry => entry.key === sidebarSubagentCursor); if (child >= 0) return child }
    const selectedKey = highlightedSessionKeyCell.get()
    const idx = selectedKey
      ? sidebarEntries.findIndex((entry) => {
          const entrySession = sidebarEntrySession(entry)
          return entrySession ? sessionKey(entrySession) === selectedKey : false
        })
      : -1
    return idx >= 0 ? idx : 0
  }, [])


  // The rail owns this state now (coordinatorStore). The root needs only the
  // run count, for the rail's box title — a string prop, so it cannot come
  // from a memoized child; the agent counts are drawn by the rail itself, in
  // its bottom border. Key handlers read the store imperatively instead, so
  // this is the root's ONLY coordinator subscription, and a refresh that
  // changes rows without changing the run count never reaches this component.
  const coordinatorHeaderCounts = useSyncExternalStore(
    subscribeCoordinator,
    () => `${getCoordinatorState().runs.length}`,
    () => '0',
  )
  const moveCoordinatorSelection = useStableEvent((delta: number) => {
    const { navigationEntries, selectedKey } = getCoordinatorState()
    if (navigationEntries.length === 0) return
    const currentPos = navigationEntries.findIndex((entry) => entry.key === selectedKey)
    const nextPos = clamp((currentPos >= 0 ? currentPos : 0) + delta, 0, navigationEntries.length - 1)
    setCoordinatorSelectedKey(navigationEntries[nextPos]?.key ?? null)
  })
  const jumpCoordinatorSelection = useStableEvent((edge: 'first' | 'last') => {
    const { navigationEntries } = getCoordinatorState()
    const target = edge === 'first' ? navigationEntries[0] : navigationEntries.at(-1)
    if (target) setCoordinatorSelectedKey(target.key)
  })
  const openSelectedCoordinatorAgent = useStableEvent(() => {
    const { navigationEntries, selectedKey: coordinatorSelectedKey } = getCoordinatorState()
    const selected = navigationEntries.find((entry) => entry.key === coordinatorSelectedKey)
    if (selected?.type !== 'agent') {
      navigateCoordinatorTree('return')
      return
    }
    if (selected?.machine) {
      setRemoteCoordinatorTarget({ machine: selected.machine, runId: selected.runId, agentId: selected.agent.id, sessionId: selected.agent.sessionId, provider: selected.agent.provider })
      return
    }
    openCoordinationAgentSession(selected.agent)
  })
  const composerDraftShapeRef = useRef<ComposerDraftShape | null>(null)
  const composerDraftLines = composerDraftLineCount(composerDraft, composerTextareaRef.current?.plainText === composerDraft ? composerTextareaRef.current.editorView.getTotalVirtualLineCount() : null)
  const stripExtraRows = viewSpec.stripRows === 'two' ? 1 : 0
  const composerDockChromeHeight = (fullscreenMode ? 1 : COMPOSER_DOCK_CHROME_HEIGHT) + stripExtraRows
  const {
    presentationHidesComposer, composerDockHeight, composerDockTextareaHeight,
    composerTargetSessionInfo, composerCurrentModelCell, composerModelLookupSettledCell,
  } = useComposerHeightGroup({
    composerHeightPreference: manualComposerHeight, composerSize: viewSpec.composerSize, stripExtraRows,
    embeddedComposer, composerDraftLines, height, reservedHeaderRows: headerRows, fullscreenMode, composerDockChromeHeight,
    windowPresentation, composerTargetSessionIdentity, composerWindowOpen, composerHidden,
    composerTargetSession, sessionDetail, selectedSessionKey, sessionDetailCacheRef,
    tuiModelOverrideCell, tuiReportedModelByKeyCell, contextUsageCell,
  })
  const composerAccessoryRows = composerWindowOpen || composerHidden || presentationHidesComposer ? 0 : accessoryRows
  const {
    setComposerPlanLimits, baseComposerKnobSegmentsCell,
    composerWorkingDirectory, composerGitBranch, composerGitSummaryCell, setComposerGitSummary,
    composerContextUsageCell, composerPlanLimitsCell, sessionCostUsdCell,
  } = useComposerReadouts({
    composerTargetSession, selectedSessionKey, contextUsageCell,
    sessionContextUsageCacheRef, composerPermissionModeCell, theme, composerCurrentModelCell,
    composerAccentColor, composerModelLookupSettledCell, tuiEffortCell, tuiOpenCodeAgentCell,
    composerCodexModeCell, composerCodexApprovalCell, tuiCopilotModeCell, composerCopilotPermissionModeCell,
    composerCopilotContextTierCell, composerEnableWorkflowCell, composerFastModeCell, composerTargetSessionInfo,
    selectedDocument: sessionDetail && rawDocument(sessionDetail), viewSpec,
  })
  const composerIconSet = viewSpec.composerIconSet ?? viewSpec.iconSet
  const composerPromptIcon = viewSpec.composerPrompt !== 'auto' ? tuiGlyph(composerIconSet, viewSpec.composerPrompt) : tuiIcon(composerIconSet, 'prompt', '')
  // Readings plugins add to the strip. A click runs the item's command, which may open a popover.
  const pluginStripItemsCell = useCell<StripItemEntry[]>([])
  const pluginStripSegmentsCell = useDerivedCell([pluginStripItemsCell], () => {
    const pluginStripItems = pluginStripItemsCell.get()
    const tones = { dim: theme.dim, good: theme.green, warn: theme.amber, bad: theme.red }
    return pluginStripItems.map((item): { item: typeof item; segment: InlineTextSegment } => ({
      item,
      segment: { text: item.text, fg: tones[item.tone], part: item.part, ...(item.group === 'stats' ? { statRow: true } : {}), ...(item.popover ? { action: `popover:${item.part}` as const } : item.command ? { action: `plugin:${item.command}` as const } : {}) },
    }))
  }, [theme.dim, theme.green, theme.amber, theme.red])
  const composerKnobSegmentsCell = useDerivedCell([baseComposerKnobSegmentsCell, pluginStripSegmentsCell], () => shapeStripSegments([...baseComposerKnobSegmentsCell.get(), ...pluginStripSegmentsCell.get().filter(entry => entry.item.group !== 'location').map(entry => entry.segment)], viewSpec, { muted: theme.dim, accent: composerAccentColor, bright: theme.text }).map(segment => {
    if (segment.part === 'cost' && engineeringLayout.active) return { ...segment, text: segment.text.replace('cost:', 'session cost:') }
    const icon = segment.action === 'model' && composerIconSet !== 'standard' ? tuiIcon(composerIconSet, segment.part === 'effort' ? 'effort' : 'model', '') : ''
    return icon ? { ...segment, text: `${icon} ${segment.text}` } : segment
  }), [composerIconSet, engineeringLayout.active, composerAccentColor, theme.dim, theme.text, viewSpec])
  useEffect(() => runComposerGitSummaryEffect({
    composerWorkingDirectory, setComposerGitSummary,
  }), [composerWorkingDirectory])
  const composerLocationSegmentsCell = useDerivedCell<InlineTextSegment[]>([pluginStripSegmentsCell, composerGitSummaryCell, selectedWorktreeTaskCell], () => {
    const composerGitSummary = composerGitSummaryCell.get(), selectedWorktreeTask = selectedWorktreeTaskCell.get(), pluginStripSegments = pluginStripSegmentsCell.get()
    const parts: InlineTextSegment[] = []
    if (composerWorkingDirectory) parts.push({ text: `${composerWorkingDirectory}  `, fg: theme.dim, action: 'path', part: 'folder' })
    const branch = composerGitSummary?.branch ?? composerGitBranch
    const gitIcon = tuiIcon(composerIconSet, 'repository', '')
    if (branch) parts.push({ text: gitIcon ? `${gitIcon} ${branch}` : branch, fg: theme.green, action: 'git', part: 'branch' })
    if (composerGitSummary?.modified) parts.push({ text: `  ~${composerGitSummary.modified}`, atomic: true, fg: theme.amber, action: 'git', part: 'git-count' })
    if (composerGitSummary?.untracked) parts.push({ text: `  ?${composerGitSummary.untracked}`, atomic: true, fg: theme.dim, action: 'git', part: 'git-count' })
    if (composerGitSummary?.stashes) parts.push({ text: `  *${composerGitSummary.stashes}`, atomic: true, fg: theme.amber, action: 'git', part: 'git-count' })
    if (selectedWorktreeTask) {
      const counts = [
        selectedWorktreeTask.dirtyFiles > 0 ? `${selectedWorktreeTask.dirtyFiles} dirty` : null,
        selectedWorktreeTask.aheadCommits > 0 ? `+${selectedWorktreeTask.aheadCommits}` : null,
      ].filter(Boolean).join(' ')
      parts.push({ text: ` · ⧉ worktree task${counts ? ` · ${counts}` : ''}`, fg: theme.amber })
    }
    for (const entry of pluginStripSegments) if (entry.item.group === 'location') parts.push({ ...entry.segment, text: ` · ${entry.segment.text}` })
    return shapeStripSegments(parts, viewSpec, { muted: theme.dim, accent: composerAccentColor, bright: theme.text })
  }, [composerGitBranch, composerIconSet, composerWorkingDirectory, theme.amber, theme.dim, theme.green, theme.text, composerAccentColor, viewSpec])
  const stripStatRowCell = useDerivedCell([composerKnobSegmentsCell], () => stripExtraRows ? joinStripSegments(composerKnobSegmentsCell.get().filter(isStripStat), viewSpec.stripSeparator, theme.dim) : null,
    [stripExtraRows, theme.dim, viewSpec.stripSeparator])
  const buildComposerStatsSegments = (lineCount: number, draftLength: number) => runBuildComposerStatsSegments({
    composerConfig, theme, composerAccentColor, composerProvider, composerAttachmentLabel,
    composerKnobSegments: stripExtraRows ? composerKnobSegmentsCell.get().filter(segment => !isStripStat(segment)) : composerKnobSegmentsCell.get(),
    composerLocationSegments: composerLocationSegmentsCell.get(), composerWorkingDirectory, composerPathIcon: tuiIcon(composerIconSet, 'folder', ''),
    stripBadge: viewSpec.stripBadge, stripSeparator: viewSpec.stripSeparator, stripOrder: viewSpec.stripOrder, stripFolderStyle: viewSpec.stripFolderStyle,
  }, lineCount, draftLength)
  const canBackgroundClaudeCommand = useDerived([liveToolActivitiesCell], () => composerTargetSession?.provider === 'claude'
    && composerSendState === 'sending'
    && liveToolActivitiesCell.get().some(activity => activity.status === 'running' && /^(Bash|Agent|Task)$/.test(activity.label)))
  const composerWaitingSuffixCell = useDerivedCell<string | null>([liveOutputTokensCell, interruptPressActiveCell], () => {
    const liveOutputTokens = liveOutputTokensCell.get()
    const parts: string[] = []
    // Model, context, and effort already live in the dock footer.
    if (composerSendState === 'sending' && liveOutputTokens > 0) {
      parts.push(`↓ ${formatLiveOutputTokens(liveOutputTokens)} tokens`)
    }
    if (composerSendState === 'sending' && viewSpec.workingAnimation !== 'spinner') {
      const hook = liveHookStatus(liveTranscriptMessages, composerActivitySessionKey)
      if (hook) parts.push(hook)
    }
    // Native CLIs keep the interrupt affordance inside the live status line,
    // not only in the footer — the user's eye is on the spinner, not the hint
    // bar. Mirrors the two-press arm/confirm the ⌃C handler implements.
    if (composerSendState === 'sending') {
      parts.push(interruptPressActiveCell.get() ? '⌃C again to interrupt' : '⌃C cancel')
    }
    if (canBackgroundClaudeCommand) parts.push('⌃B ⌃B background')
    return parts.length > 0 ? parts.join(' · ') : null
  }, [canBackgroundClaudeCommand, composerSendState, liveTranscriptMessages, composerActivitySessionKey, viewSpec.workingAnimation])

  const {
    composerWaitingStatusSeedCell, composerSlashOpen, composerSlashCell,
    composerAffordancesCacheRef, committedSessionKeyRef,
  } = useComposerWaitingStatusSeedGroup({
    composerWaitingSeedCell, composerTargetSession, composerDraftCell, composerSlashDismissedCell,
    selectedSession, composerLiveSlashCommandsCell,
  })
  useEffect(() => { committedSessionKeyRef.current = committedSessionKey }, [committedSessionKey])
  const composerAffordancesInFlightRef = useRef(new Set<string>())
  const clearComposerAffordances = useCallback(() => {
    setComposerLiveSlashCommands(keepEmpty)
    setComposerAgentOptions(keepEmpty)
    setComposerMentionAgents(keepEmpty)
    setTuiOpenCodeAgent('')
  }, [])
  const applyComposerAffordances = useCallback((
    target: Session,
    commands: SlashCommandSuggestion[],
    composerOptions: Awaited<ReturnType<typeof readViewSessionComposerOptions>>,
  ) => {
    setComposerLiveSlashCommands(commands)
    const agentOptions = composerOptions.agents ?? []
    setComposerAgentOptions(agentOptions)
    setComposerMentionAgents(composerOptions.mentionAgents ?? [])
    if (target.provider === 'opencode') {
      const currentAgent = composerOptions.currentAgent
      setTuiOpenCodeAgent(
        currentAgent && agentOptions.some((agent) => agent.value === currentAgent)
          ? currentAgent
          : agentOptions[0]?.value ?? '',
      )
    } else {
      setTuiOpenCodeAgent('')
    }
  }, [])
  const fetchComposerAffordances = useCallback(async (target: Session, key: string) => runFetchComposerAffordances({
    composerAffordancesInFlightRef, composerAffordancesCacheRef, committedSessionKeyRef,
    applyComposerAffordances, clearComposerAffordances,
  }, target, key), [applyComposerAffordances, clearComposerAffordances])
  const { composerEngaged, engageComposer } = useComposerEngagement(composerActive, committedSessionKey)
  useEffect(() => runComposerAffordancesClearEffect({
    transcriptSession, committedSessionKey, clearComposerAffordances, composerAffordancesCacheRef,
    applyComposerAffordances, fetchComposerAffordances,
  }), [committedSessionKey, fetchComposerAffordances])
  // Composer engagement: warm the send path while the user types, then fetch
  // the deferred Claude affordances. Prewarm spawns the pool Query the send
  // will attach to (removing the ~1-3s CLI boot from first-token latency) or
  // resumes the Codex thread; running the affordances fetch AFTER it lets the
  // Claude branch reuse the warm Query instead of spawning a second CLI.
  const composerPrewarmInFlightRef = useRef(new Set<string>())
  useCellEffect([tuiEffortCell, tuiModelOverrideCell], () => runComposerPrewarmEffect({
    transcriptSession, committedSessionKey, sessionsByKeyRef, composerEngaged,
    composerAffordancesCacheRef, composerPrewarmInFlightRef, tuiModelOverride: tuiModelOverrideCell.get(), tuiEffort: tuiEffortCell.get(),
    fetchComposerAffordances,
  }), [committedSessionKey, composerEngaged, fetchComposerAffordances])
  const composerSlashHint = useMemo(() => {
    if (!composerSlashOpen) return ''
    const provider = selectedSession?.provider ?? 'claude'
    const suggestions = TUI_SLASH_HINTS[provider] ?? TUI_SLASH_HINTS.claude
    return `slash · ${suggestions.join(' · ')}`
  }, [composerSlashOpen, selectedSession?.provider])

  const composerMentionSourceSession = composerTargetSession ?? selectedSession
  const composerMentionSearchSession = useMemo(() => {
    if (!composerMentionSourceSession) return null
    const parentSessionId = composerMentionSourceSession.parentSessionId
    if (!parentSessionId) return composerMentionSourceSession
    const parentSession = sessions.find((session) =>
      session.sessionId === parentSessionId
      && session.provider === composerMentionSourceSession.provider,
    ) ?? openTabSessions.find((session) => session.sessionId === parentSessionId)
      ?? sessions.find((session) => session.sessionId === parentSessionId)
    return parentSession ?? composerMentionSourceSession
  }, [composerMentionSourceSession, openTabSessions, sessions])
  const composerMentionProvider = composerMentionSourceSession?.provider ?? 'claude'
  const composerMentionCwd = composerMentionSearchSession?.cwd ?? composerMentionSourceSession?.cwd ?? null

  useCellEffect([composerMentionCell, composerMentionAgentsCell], () => {
    const mention = composerMentionCell.get()
    return runComposerMentionSearchEffect({
      composerMention: mention, setComposerMentionResults, composerMentionProvider, composerMentionAgents: composerMentionAgentsCell.get(),
      composerMentionCwd, setComposerMentionIndex,
      mentionAddressesTerminals: mention ? /^(\s*@\S+\s+)*\s*$/.test(composerDraftCell.get().slice(0, mention.start)) : false,
    })
  }, [composerMentionCwd, composerMentionProvider])

  const ensureComposerPastePartTypeId = useStableEvent((renderable: TextareaRenderable): number => {
    let typeId = composerPastePartTypeIdRef.current
    if (typeId == null) {
      typeId = renderable.extmarks.registerType('composer-paste')
      composerPastePartTypeIdRef.current = typeId
    }
    return typeId
  })

  const restoreComposerPromptPartExtmarks = useStableEvent((parts: ComposerPromptPart[], text: string) => runRestoreComposerPromptPartExtmarks({
    composerTextareaRef, ensureComposerPastePartTypeId,
  }, parts, text))

  const makeComposerSnapshot = useStableEvent((): ComposerDraftSnapshot => ({
    text: composerTextareaRef.current?.plainText ?? composerDraft,
    attachments: [...composerMentionAttachments],
    promptParts: [...composerPromptParts],
    cursorOffset: composerTextareaRef.current?.cursorOffset,
  }))

  const applyComposerSnapshot = useStableEvent((snapshot: ComposerDraftSnapshot) => {
    const text = snapshot.text
    composerTextareaRef.current?.setText(text)
    if (composerTextareaRef.current) composerTextareaRef.current.cursorOffset = snapshot.cursorOffset ?? text.length
    setComposerDraft(text)
    setComposerMentionAttachments(snapshot.attachments)
    setComposerPromptParts(snapshot.promptParts)
    restoreComposerPromptPartExtmarks(snapshot.promptParts, text)
  })

  // `trailing` follows the prompt, and the cursor lands after it: a prompt that
  // ends on the line the user is meant to finish passes ''.
  const appendDiffCommentPromptToComposer = useStableEvent((prompt: string, trailing = '\n\n') => {
    const trimmed = trailing ? prompt.trim() : prompt.trimStart()
    if (!trimmed.trim()) return
    const existing = composerTextareaRef.current?.plainText ?? composerDraft
    const separator = existing.length > 0 ? (existing.endsWith('\n') ? '\n' : '\n\n') : ''
    const next = `${existing}${separator}${trimmed}${trailing}`
    applyComposerSnapshot({
      text: next,
      attachments: [...composerMentionAttachments],
      promptParts: [...composerPromptParts],
      cursorOffset: next.length,
    })
    setComposerActive(true)
  })

  // A "why" with no history of its own asks the provenance index and git
  // blame who wrote the lines; every other intent goes straight in.
  const askAgentAboutSelection = useStableEvent(async (input: SelectionAskInput) => {
    let request = input
    if (input.intent === 'why' && !input.history && gitRepoCwd) {
      showNotice('info', 'Looking up who wrote these lines…')
      const history = await readTuiLineHistory(gitRepoCwd, input.filePath, input.startLine, input.endLine).catch(() => [])
      request = { ...input, history }
    }
    appendDiffCommentPromptToComposer(buildSelectionAskPrompt(request), request.intent === 'ask' ? '' : '\n\n')
    showNotice('info', `${request.filePath.split('/').pop()} ${request.startLine === request.endLine ? `L${request.startLine}` : `L${request.startLine}-${request.endLine}`} added to composer`)
  })

  const sendTranscriptDiffNoteToComposer = useStableEvent((
    card: TuiTranscriptCard,
    note: TranscriptDiffNote,
    label: string,
    diffText: string | null,
  ) => {
    if (committedSessionKey) sendScopedTranscriptDiffNote(committedSessionKey, card, note, label, diffText)
  })

  const sendScopedTranscriptDiffNote = useStableEvent((namespace: string, card: TuiTranscriptCard, note: TranscriptDiffNote, label: string, diffText: string | null) => {
    setPendingTranscriptDiffPrompt({ target: namespace, prompt: buildDiffCommentComposerPrompt({
      filePath: filePathFromDiffText(diffText, card.label), range: note.range, comment: note.text,
      context: diffText ?? cardClipboardText(card), source: `Transcript diff card ${label}`,
    }) })
    setComposerPaneTargetKey(namespace)
  })

  const activeComposerPromptPartRanges = useStableEvent((text: string, parts: ComposerPromptPart[]) => runActiveComposerPromptPartRanges({
    composerTextareaRef, composerPastePartTypeIdRef,
  }, text, parts))

  const displayAttachments = useStableEvent((text: string, attachments: SendAttachment[], parts: ComposerPromptPart[]) =>
    composerAttachmentsForDisplay({ activeComposerPromptPartRanges }, text, attachments, parts))

  const prepareComposerSubmission = useStableEvent((visibleText: string, attachments: SendAttachment[], parts: ComposerPromptPart[]) => runPrepareComposerSubmission({
    activeComposerPromptPartRanges,
  }, visibleText, attachments, parts))

  const insertMentionAtCursor = useStableEvent((entry: TuiMentionResult) => runInsertMentionAtCursor({
    composerTextareaRef, composerMention: composerMentionCell.get(), composerMentionCwd, setComposerDraft,
    setComposerMentionAttachments, setComposerMention, setComposerMentionResults,
  }, entry))

  const insertSlashAtCursor = useCallback((command: string) => {
    const renderable = composerTextareaRef.current
    if (!renderable) return
    const text = renderable.plainText
    const newlineIdx = text.indexOf('\n')
    const after = newlineIdx === -1 ? '' : text.slice(newlineIdx)
    const insertion = `${command} `
    const next = `${insertion}${after}`
    renderable.setText(next)
    renderable.cursorOffset = insertion.length
    setComposerDraft(next)
    setComposerSlashIndex(0)
  }, [])

  const selectComposerHistoryEntry = useStableEvent((displayIndex: number) => {
    const sentHistory = sentHistoryCell.get()
    if (sentHistory.length === 0) return
    const nextDisplayIndex = clamp(displayIndex, 0, sentHistory.length - 1)
    const sourceIndex = sentHistory.length - 1 - nextDisplayIndex
    const replacement = sentHistory[sourceIndex] ?? { text: '', attachments: [], promptParts: [] }
    setComposerHistoryIndex(nextDisplayIndex)
    setHistoryIndex(sourceIndex)
    applyComposerSnapshot(replacement)
  })

  const openComposerHistory = useStableEvent((displayIndex = 0) => {
    const sentHistory = sentHistoryCell.get()
    const composerHistoryOpen = composerHistoryOpenCell.get()
    const historyIndex = historyIndexCell.get()
    if (sentHistory.length === 0) return
    if (!composerHistoryOpen && historyIndex === -1) {
      setDraftBeforeHistory(makeComposerSnapshot())
    }
    setComposerMention(null)
    setComposerMentionResults(keepEmpty)
    setComposerStashOpen(false)
    setComposerHistoryOpen(true)
    selectComposerHistoryEntry(displayIndex)
  })

  // ⌃R, as in the native CLIs: the newest earlier prompt containing what was
  // typed; pressed again, the next older match.
  const searchComposerHistory = useStableEvent(() => {
    const sentHistory = sentHistoryCell.get()
    const composerHistoryOpen = composerHistoryOpenCell.get()
    const draftBeforeHistory = draftBeforeHistoryCell.get()
    const query = (composerHistoryOpen ? composerSnapshotText(draftBeforeHistory) : composerDraft).trim().toLowerCase()
    for (let display = composerHistoryOpen ? composerHistoryIndex.get() + 1 : 0; display < sentHistory.length; display += 1) {
      const entry = sentHistory[sentHistory.length - 1 - display]
      if (entry && (!query || composerSnapshotText(entry).toLowerCase().includes(query))) {
        openComposerHistory(display)
        return
      }
    }
    showNotice('info', query ? `No earlier prompt contains "${query}"` : 'No earlier prompts yet')
  })

  // ⌃G, as in Claude Code and Codex: write the prompt in $VISUAL/$EDITOR.
  const editComposerInExternalEditor = useStableEvent(() => {
    const current = composerTextareaRef.current?.plainText ?? composerDraft
    void editTextInEditor(renderer, current).then((result) => {
      if (!result.ok) {
        showNotice('error', `${result.command}: ${result.error}`)
        return
      }
      composerTextareaRef.current?.setText(result.text)
      setComposerDraft(result.text)
    }, (err) => {
      showNotice('error', `Could not hand the terminal to the editor: ${err instanceof Error ? err.message : String(err)}`)
    })
  })

  const toggleComposerHistoryScope = useStableEvent(() => {
    const composerHistoryScope = composerHistoryScopeCell.get(), allSentHistory = allSentHistoryCell.get()
    const nextScope: ComposerHistoryScope = composerHistoryScope === 'session' ? 'all' : 'session'
    setComposerHistoryScope(nextScope)
    writeComposerHistoryScope(nextScope)
    const raw = sessionDetail?.rawMessages
    const transcriptPrompts = nextScope === 'session' && composerTargetSession && raw
      && raw[0]?.session_id === composerTargetSession.id
      ? rewindCandidates(raw).reverse().map(candidate => candidate.text)
      : null
    const nextEntries = scopeComposerHistory(allSentHistory, nextScope, composerTargetSessionIdentity, transcriptPrompts).entries
    const newest = nextEntries[nextEntries.length - 1]
    if (!newest) return
    setComposerHistoryIndex(0)
    setHistoryIndex(nextEntries.length - 1)
    applyComposerSnapshot(newest)
  })

  const commitComposerHistory = useCallback(() => {
    setComposerHistoryOpen(false)
    setComposerHistoryIndex(0)
  }, [])

  const cancelComposerHistory = useStableEvent(() => {
    const draftBeforeHistory = draftBeforeHistoryCell.get()
    setComposerHistoryOpen(false)
    setComposerHistoryIndex(0)
    applyComposerSnapshot(draftBeforeHistory)
    setHistoryIndex(-1)
  })

  const moveComposerHistory = useStableEvent((delta: number) => runMoveComposerHistory({
    sentHistory: sentHistoryCell.get(), composerHistoryOpen: composerHistoryOpenCell.get(), historyIndex: historyIndexCell.get(), openComposerHistory, cancelComposerHistory,
    composerHistoryIndex, selectComposerHistoryEntry,
  }, delta))

  const handleComposerContentChange = useStableEvent(() => {
    const sentHistory = sentHistoryCell.get()
    const composerError = composerErrorCell.get()
    const composerMention = composerMentionCell.get(), composerSlashDismissed = composerSlashDismissedCell.get()
    const historyIndex = historyIndexCell.get(), composerMentionDismissedStart = composerMentionDismissedStartCell.get()
    const renderable = composerTextareaRef.current
    const text = renderable?.plainText ?? ''
    const cursor = renderable?.cursorOffset ?? text.length
    // Typing writes the draft quietly. The root re-renders only when something it draws from the
    // draft changed (see ComposerDraftShape).
    const virtualLines = renderable ? renderable.editorView.getTotalVirtualLineCount() : null
    const attachments = composerPromptParts.length > 0 || composerMentionAttachments.length > 0
      ? attachmentCountLabel(displayAttachments(text, composerMentionAttachments, composerPromptParts)) ?? ''
      : ''
    const nextShape = { ...computeComposerDraftShape(text, textareaInnerWidth, composerWindowInputWidth, virtualLines), attachments }
    composerDraftRef.current = text
    composerDraftState.write(text, !sameComposerDraftShape(composerDraftShapeRef.current, nextShape))
    if (composerDraftStorageKeyRef.current) writeWorkspaceDraft(composerDraftStorageKeyRef.current, text)
    if (historyIndex !== -1 && text !== (sentHistory[historyIndex]?.text ?? '')) setHistoryIndex(-1)
    if (composerError) setComposerError(null)
    if (composerSendState === 'error') setComposerSendState('idle')
    const mention = detectMentionAtCursor(text, cursor)
    const dismissedStart = composerMentionDismissedStart
    if (!mention || (dismissedStart !== null && mention.start !== dismissedStart)) {
      if (dismissedStart !== null) setComposerMentionDismissedStart(null)
    }
    const nextMention = !mention || (dismissedStart !== null && mention.start === dismissedStart)
      ? null
      : mention
    if (nextMention && (!composerMention || composerMention.start !== nextMention.start || composerMention.query !== nextMention.query)) {
      setComposerMentionIndex(0)
    }
    setComposerMention((current) => {
      if (!nextMention) return current ? null : current
      return current && current.start === nextMention.start && current.query === nextMention.query ? current : nextMention
    })
    if (!nextShape.slashLine) {
      setComposerSlashIndex(0)
      if (composerSlashDismissed) setComposerSlashDismissed(false)
    }
  })
  const {
    composerListRows, composerPopoverHeight, hasSubagentTail,
    activeRunningToolCountCell, composerActivityVisible, visibleComposerSending,
  } = useComposerMentionVisibleCountGroup({
    composerMentionResultsCell, composerSlashCell, sentHistoryCell, composerStashCell, composerRewindItemsCell,
    presentationHidesComposer, composerWindowOpen, composerActive, composerMentionCell,
    composerHistoryOpenCell, composerStashOpenCell, speakingSubagentIds,
    liveToolActivitiesCell, composerActivitySessionKey, selectedSessionIdentity, composerSendState,
  })
  const composerTurnStatusInBorder = visibleComposerSending && !embeddedComposer && !fullscreenMode && !composerWindowOpen && !composerHidden && !presentationHidesComposer
  const visibleAwaitingPersistedTurn = composerActivityVisible && awaitingPersistedTurn
  const visibleLiveText = composerActivityVisible && hasLiveText
  const visibleComposerErrorCell = useDerivedCell([composerErrorCell], () => composerActivityVisible ? composerErrorCell.get() : null, [composerActivityVisible])
  const visibleLiveToolActivitiesCell = useDerivedCell([liveToolActivitiesCell], () => composerActivityVisible ? liveToolActivitiesCell.get() : NO_TOOL_ACTIVITIES, [composerActivityVisible])
  const visibleRunningToolCountCell = useDerivedCell([activeRunningToolCountCell], () => composerActivityVisible ? activeRunningToolCountCell.get() : 0, [composerActivityVisible])
  // The live tools row as the view shapes it. Hidden means an empty list, which also drops its rows from the dock's height.
  const toolsRowActivitiesCell = useDerivedCell([visibleLiveToolActivitiesCell], () => {
    const visibleLiveToolActivities = visibleLiveToolActivitiesCell.get()
    if (viewSpec.toolsRow === 'off') return []
    const keep = viewSpec.toolsLatest === 'all' ? Infinity : Number(viewSpec.toolsLatest)
    const only = viewSpec.toolsRow === 'running' ? visibleLiveToolActivities.filter(a => a.status === 'running') : visibleLiveToolActivities
    return only.length > keep ? only.slice(-keep) : only
  }, [viewSpec.toolsRow, viewSpec.toolsLatest])
  // A stalled owned stream can drop composerSendState to idle while the turn
  // continues server-side. Treat reconciliation and reattachment as running
  // everywhere that reserves or renders the live-turn status row. Owned state
  // is visible only on its origin tab; reattachedRunning is already scoped to
  // the selected session by reconcileSelectedRunningRegistry.
  // A turn blocked on the user must say so, not keep cycling "Warming the
  // context…" while a question or an approval waits to be answered.
  const composerPendingAsk = pendingPermissions.find((entry) => entry.sessionId === composerTargetSession?.sessionId) ?? null
  const composerWaitingOnUser = composerPendingAsk
    ? (composerPendingAsk.questions?.length ?? 0) > 0 ? 'Waiting for your answer' : 'Waiting for your approval'
    : null
  const turnRunningForComposer = visibleComposerSending || reattachedRunning || visibleAwaitingPersistedTurn
  // Plan limits are re-read between turns (a turn is what spends them) and as
  // the composer engages, through the session's warm entry — never a spawn.
  useEffect(() => runPlanLimitsEffect({
    composerTargetSession, setComposerPlanLimits, composerActive, turnRunningForComposer,
  }), [composerActive, composerTargetSession?.provider, composerTargetSession?.providerInstanceId, composerTargetSession?.sessionId, turnRunningForComposer])
  const {
    composerKeysTargetTurn, questionPickerPlan, composerStatusBlockHeight, statusBarInDock,
    surfacePanelVisible, surfacePanelOnRight, surfacePanelAtBottom, surfacePanelMaxRows,
    effectiveSurfacePanelRows, mainContentHeight, taskPanelVisible, maxTaskPanelWidth,
    effectiveTaskPanelWidth, surfacePanelMaxWidth, effectiveSurfacePanelWidth, rightPanelsWidth,
    maxSidebarWidth, sidebarWidth, verticalTabsWidth, readerAreaWidth, splitCandidateSessions,
    splitPinnedSessions, splitAxisStacked, windowBudgetHeight, pinnedWindowSessions, sessionsByKey, previewWindowRef, heldPreview,
    orderedWindowKeys, windowZoom,
  } = useComposerKeysTargetTurnGroup({
    accessoryRows: composerAccessoryRows,
    tabBarHeight: TAB_BAR_HEIGHT,
    visibleComposerSending, reattachedRunning, visibleComposerErrorCell, visibleAwaitingPersistedTurn,
    embeddedComposer, activeQueuedComposerSends, visibleLiveText, steeredSendNoticeCell,
    pendingPermissions, questionFocusIndexCell, questionOptionIndexCell, height, workspaceSwitcherVisible,
    searchMode, sessionSearchMode, composerDockHeight, composerPopoverHeight,
    presentationHidesComposer, composerTurnStatusInBorder, composerActivityVisible,
    hasSubagentTail, visibleLiveToolActivitiesCell: toolsRowActivitiesCell, visibleRunningToolCountCell, livePromptSuggestionCell,
    composerSendState, hideLiveText: !viewSpec.liveText, liveAssistantTextCardVisible, liveStatusCell,
    hasLiveReasoning, hideLiveReasoning: !viewSpec.liveReasoning, composerTargetSession, sessionDetail, width,
    composerWindowOpen, composerHidden, fullscreenMode, surfacePanelOpen, surfacePanelPlacement,
    surfacePanelExpanded, surfacePanelRows, taskPanelOpen, showRail, sidebarWidthPreference,
    taskPanelExpanded, taskPanelWidth, surfacePanelWidth, openTabSessions, popoverTabs,
    selectedSession, tabsEnabled, tabOrientation, splitPinnedKeys, selectedSessionKey,
    splitOrientation, measuredWindowAreaHeight, splitPaneCount, windowOrder, windowSurfaces,
    windowPresentation, floatingWindow, shownPopoverTab, parkedWindowKeysRef,
  })
  presentationIndexRef.current = windowZoom
  const {
    primaryLeaf, legacyReaderSlot, reconciledSplitTree, splitTreeLimits, baseTreeGeometry,
    treeOverflowRows, popoverHostSlot, resolvedPopoverHostKey,
  } = usePopoverTakesWindowGroup({
    hasPrimaryFrame, orderedWindowKeys, splitOrientation, windowSplitTree, selectedSessionKey,
    windowZoom, readerAreaWidth, windowBudgetHeight, fullscreenMode, popoverTabHostKey,
  })
  useEffect(() => {
    if (resolvedPopoverHostKey && popoverTabHostKey !== resolvedPopoverHostKey && !(popoverTabHostKey && orderedWindowKeys.includes(popoverTabHostKey))) setPopoverTabHostKey(resolvedPopoverHostKey)
  }, [resolvedPopoverHostKey, popoverTabHostKey, orderedWindowKeys, setPopoverTabHostKey])
  // Windows are numbered in order; a popover tab in a slot of its own is 1,
  // one that took a window has that window's number.
  const windowNumberOffset = primaryLeaf ? 2 : 1
  const treeGeometry = useMemo(() => {
    if (!baseTreeGeometry || popoverHostSlot < 0) return baseTreeGeometry
    const host = baseTreeGeometry.rects.get(popoverHostSlot)!
    return { ...baseTreeGeometry, rects: new Map(baseTreeGeometry.rects).set(-1, host), layout: { ...baseTreeGeometry.layout, reader: { width: host.width, height: host.height } } }
  }, [baseTreeGeometry, popoverHostSlot])
  const splitTreeSignature = JSON.stringify(reconciledSplitTree)
  useEffect(() => {
    if (windowSplitTree && splitTreeSignature !== JSON.stringify(windowSplitTree)) setWindowSplitTree(reconciledSplitTree)
  }, [splitTreeSignature])
  const responsiveWindows = treeGeometry ? { layout: treeGeometry.layout, overflowRows: treeOverflowRows } : computeResponsiveWindowLayout({
    arrangement: splitArrangement,
    orientation: splitOrientation,
    width: readerAreaWidth,
    height: windowBudgetHeight,
    requestedCount: splitPaneCount + windowSurfaces.length,
    availableCount: Math.min(splitPinnedSessions.length, splitPaneCount) + windowSurfaces.length,
    maxPanes: splitArrangement === 'split' ? SPLIT_PANE_MAX : SPLIT_PANE_ARRANGED_MAX,
    readerShare: splitReaderShare,
    secondaryShare: splitSecondaryShare,
    bottomShare: splitBottomShare,
    weights: splitWeights,
    minPaneWidth: windowZoom === null ? SPLIT_PANE_MIN_WIDTH : 0,
    minPaneRows: windowZoom === null ? SPLIT_PANE_MIN_ROWS : 0,
    minReaderWidth: windowZoom === null ? MIN_READER_WIDTH : 0,
    minReaderRows: windowZoom === null ? MIN_READER_ROWS : 0,
  })
  const windowOverflowRows = fullscreenMode || windowZoom !== null ? 0 : responsiveWindows.overflowRows
  const windowAreaHeight = Math.max(1, windowBudgetHeight - windowOverflowRows)
  const fittedWindows = responsiveWindows.layout
  const splitLayout = {
    visibleCount: fittedWindows.visibleCount,
    paneExtent: splitAxisStacked ? fittedWindows.panes[0]?.height ?? 0 : fittedWindows.panes[0]?.width ?? 0,
    readerExtent: splitAxisStacked ? fittedWindows.reader.height : fittedWindows.reader.width,
  }
  const arrangedLayout = treeGeometry || splitArrangement === 'split' || fullscreenMode ? null : fittedWindows
  const arrangedVisible = arrangedLayout !== null && arrangedLayout.visibleCount > 0
  // The split's own axis only applies to the split arrangement; the others lay
  // the reader out side by side with whatever is beside it.
  const stackedSplit = !treeGeometry && splitAxisStacked && !arrangedVisible
  const visibleSplitPaneCount = fittedWindows.visibleCount
  const {
    stackedPanesVisible, fittedWindowKeys, openTabByKey, windowItemFor, windowItems,
    laidOutWindowKeys, floatingKey, liveWindowStacks,
  } = useStackedPanesVisibleGroup({
    stackedSplit, visibleSplitPaneCount, treeGeometry, orderedWindowKeys, pinnedWindowSessions,
    openTabSessions, sessionsByKey, floatingWindow, windowSurfaces, popoverTabs, windowStacks,
  })
  parkedWindowKeysRef.current = new Set([
    ...liveWindowStacks.flat().filter((key) => !laidOutWindowKeys.has(key)),
    ...(floatingKey ? [floatingKey] : []),
    ...shelvedWindowKeys.map(item => item.key),
  ])
  const {
    floatingItem, windowStackFor, windowItemKey, pinIndexOfWindow, splitPaneSessions,
    visibleWindowSurfaces, lastFocusedSplitPaneRef, selectedWindowIndex,
  } = useFloatingItemGroup({
    floatingKey, windowItemFor, liveWindowStacks, windowItems, splitPinnedKeys, selectedSessionKey,
  })
  // The window showing the selected session, if any.
  selectedWindowHandleRef.current = () => (selectedWindowIndex !== -1 ? splitPaneHandlesRef.current.get(selectedWindowIndex) : undefined)
  const focusedWindowItem = splitFocusIndex === null ? null
    : splitFocusIndex === FLOATING_PANE_INDEX ? floatingItem
    : splitFocusIndex === FULLSCREEN_PANE_INDEX ? (fullscreenMode && selectedSession ? { kind: 'session' as const, session: selectedSession } : null)
    : windowItems[splitFocusIndex] ?? null
  presentationResolverRef.current = (index = splitFocusIndex) => index === 'reader' || index === null
    ? (shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : selectedSessionKey)
    : index === FLOATING_PANE_INDEX ? floatingKey
    : windowItems[index] ? windowItemKey(windowItems[index]!) : null
  const focusedSessionPaneKey = focusedWindowItem?.kind === 'session' ? sessionKey(focusedWindowItem.session) : null
  // The selection follows the focused window, however focus got there — but
  // a selection made in the same commit wins (returning a pinned popover
  // selects its session while closing its window moves focus). Following it
  // anyway undid that selection, the selected session was put back in the
  // focused window, and the two effects swapped sessions forever.
  const followedSelectionRef = useRef(selectedSessionKey)
  useEffect(() => {
    const selectionMoved = followedSelectionRef.current !== selectedSessionKey
    followedSelectionRef.current = selectedSessionKey
    if (!focusedSessionPaneKey || selectionMoved) return
    setWorkspaceHasSession(true)
    setComposerPaneTargetKey(focusedSessionPaneKey)
    setSelectedSessionKey(focusedSessionPaneKey)
  }, [focusedSessionPaneKey, selectedSessionKey])
  // `w` closes a window's tab and shows the next one there — the nearest tab
  // no other window shows — or closes the window when every tab is on screen.
  const closeWindowSessionTab = useStableEvent((session: Session) => runCloseWindowSessionTab({ isolatedView: engineeringLayout.active,
    openTabSessions, orderedWindowKeys, liveWindowStacks, floatingKey, windowStackFor,
    closeWindowTab, setOpenTabSessions, floatingWindow, checkpointWindowLayout, setFloatingWindow,
    setSelectedSessionKey, closeFloatingWindow, windowItems, closeSplitPane, commitWindowKeys,
    setWindowStacks,
  }, session))
  // The selected session is always on screen: in the focused session window,
  // else the one focused last, else a new window. Browsing the rail is
  // debounced, or every j would remount a window.
  const showSelectedSessionInWindow = useStableEvent(() => {
    if (selectedSession && selectedSessionKey) placeSessionInWindow(selectedSessionKey)
  })
  // The session the rail's highlight came to rest on, in the render that selects it.
  const openBrowsedSession = useStableEvent((session: Session) => {
    const key = sessionKey(session)
    placeSessionInWindow(key)
    if (!bootstrapped || session.isPending) return
    selectedSessionKeyRef.current = key
    browsedSessionOpenedRef.current = key
    void refreshSelectedSessionDetail(session, true)
  })
  const readBrowsedSession = useStableEvent((session: Session, since: number) => {
    const key = sessionKey(session)
    navSelectStartRef.current = { key, at: since }
    const revision = sessionTranscriptUpdatedAt(session, sessionsByKeyRef.current.get(key))
    // A running session is read again whatever is at hand, and a read under way takes the next one when it ends.
    if (session.isPending || revision === undefined || foregroundLoadInFlightRef.current || liveTranscriptBaselineRef.current.has(key)
      || runningSessionsRef.current.some(running => sessionKey(running) === key)) return null
    const held = loader.peek(session, densityRef.current, showToolCallsRef.current)
    if (held?.revision !== undefined && held.revision >= revision) return null
    return loader.read(session, densityRef.current, showToolCallsRef.current, revision)
  })
  // Called with the selection itself where the target is known (a tab), so the root renders once
  // for both; the effect above then finds the session already laid out.
  const placeSessionInWindow = useStableEvent((key: string) => {
    if (shownPopoverTab) return
    if (laidOutWindowKeys.has(key) || parkedWindowKeysRef.current.has(key)) return
    if (legacyReaderSlot && reconciledSplitTree) {
      const tree = adoptPrimaryWindow(reconciledSplitTree, key)
      commitWindowKeys(tree.keys, tree)
      setWorkspaceHasSession(true); setWorkspaceLaunched(true)
      return
    }
    const targetIndex = splitFocusIndex ?? lastFocusedSplitPaneRef.current
    const target = targetIndex === FLOATING_PANE_INDEX ? null : windowItems[targetIndex] ?? null
    // The window that previewed the last session takes the next one.
    const held = waitingPreview(previewWindowRef.current, { pins: splitPinnedKeys, selectedKey: key, parked: parkedWindowKeysRef.current })
    const old = held ? sessionKey(held) : target?.kind === 'session' ? windowItemKey(target) : null
    const nextKeys = old ? orderedWindowKeys.map(entry => entry === old ? key : entry) : [...orderedWindowKeys, key]
    commitWindowKeys(nextKeys)
    setWindowSplitTree(reconciledSplitTree ? reconcileWindowSplitTree(reconciledSplitTree, nextKeys, false) : arrangePaneTree(nextKeys, false, 'columns'))
    if (old) setWindowStacks(liveWindowStacks.map(stack => stack.map(entry => entry === old ? key : entry)))
    setWorkspaceHasSession(true); setWorkspaceLaunched(true)
  })
  useEffect(() => {
    if (effectiveFocus !== 'sessions') { showSelectedSessionInWindow(); return }
    const timer = setTimeout(showSelectedSessionInWindow, DETAIL_OPEN_DELAY_MS)
    return () => clearTimeout(timer)
  }, [selectedSessionIdentity, shownPopoverTab, engineeringLayout.active])
  // Focus with no window under it lands on the window showing the selection.
  useEffect(() => {
    if (effectiveFocus !== 'messages' || splitFocusIndex !== null || hasPrimaryFrame || composerActive) return
    if (selectedWindowIndex === FLOATING_PANE_INDEX) { focusSplitPane(FLOATING_PANE_INDEX); return }
    if (!windowItems.length) return
    const shown = windowItems.findIndex(item => item.kind === 'session' && sessionKey(item.session) === selectedSessionKey)
    focusSplitPane(shown >= 0 ? shown : Math.min(lastFocusedSplitPaneRef.current, windowItems.length - 1))
  })
  // With no window at all it goes back to the rail, once the selection's own has had time to open: Enter can come first.
  const focusHasNoWindow = effectiveFocus === 'messages' && splitFocusIndex === null && !hasPrimaryFrame && !composerActive
    && selectedWindowIndex !== FLOATING_PANE_INDEX && !windowItems.length && showRail && !floatingKey
  useEffect(() => {
    if (!focusHasNoWindow) return
    const timer = setTimeout(() => setFocusedPane('sessions'), DETAIL_OPEN_DELAY_MS * 2)
    return () => clearTimeout(timer)
  }, [focusHasNoWindow])
  // A popover tab in the reader's place takes the keys while the reader is focused.
  const popoverTabFocused = Boolean(shownPopoverTab) && splitFocusIndex === null && !windowSurfacePeek && effectiveFocus === 'messages'
  const focusedWindowSurface: WindowSurfaceId | null = windowSurfacePeek ?? (focusedWindowItem?.kind === 'surface' ? focusedWindowItem.surface : null) ?? (popoverTabFocused ? shownPopoverTab : null)
  const focusedWindowSurfaceKind: WindowSurfaceKind | null = focusedWindowSurface ? surfaceKindOf(focusedWindowSurface) : null
  const describeCoordinatorWindow = (target: WindowTarget): WindowTarget => {
    const agent = watchedCoordinator?.agents.find(entry => entry.sessionId && sessionKey({ ...entry, sessionId: entry.sessionId! }) === target.key)
    if (!agent) return target
    const task = watchedCoordinator?.tasks.find(entry => entry.ownerAgentId === agent.id && !['completed', 'failed', 'cancelled'].includes(entry.status))
    return { ...target, title: `${agent.name} · ${target.title}`, detail: `${agent.role}${task ? ` · ${task.title}` : ''} · ${target.detail}` }
  }
  const windowTargets: WindowTarget[] = [
    ...splitPinnedSessions.slice(0, splitPaneCount).map((session) => describeCoordinatorWindow(windowSessionTarget(session, !splitPaneSessions.some((visible) => sessionKey(visible) === sessionKey(session))))),
    ...windowSurfaces.map((surface) => ({ key: surfaceWindowKey(surface), title: surfaceTitle(surface), detail: `${gitRepoCwd || process.cwd()} · surface${visibleWindowSurfaces.includes(surface) ? '' : ' · hidden'}`, hidden: !visibleWindowSurfaces.includes(surface), surface })),
  ]
  // The overview includes every session owned by this workspace, including
  // overflowed sessions that have not made it into the currently pinned panes.
  // Keep those entries pickable so choosing one can swap it into the layout.
  for (const session of [...openTabSessions, ...(workspaceReaderSession ? [workspaceReaderSession] : [])]) {
    const key = sessionKey(session)
    if (!windowTargets.some((target) => target.key === key)) {
      windowTargets.push(describeCoordinatorWindow(windowSessionTarget(session, true)))
    }
  }
  for (const id of popoverTabs) windowTargets.push({ key: surfaceWindowKey(id), title: surfaceTitle(id), detail: 'workspace tab', surface: id, hidden: shownPopoverTab !== id })
  // Background tabs and the floating window are windows too, for the switcher.
  for (const key of parkedWindowKeysRef.current) {
    if (windowTargets.some((target) => target.key === key)) continue
    const item = windowItemFor(key)
    if (item.kind === 'session' && !item.session) continue
    windowTargets.push(item.kind === 'session'
      ? { ...describeCoordinatorWindow(windowSessionTarget(item.session, true)), detail: `${key === floatingKey ? 'floating window' : 'background tab'} · ${windowSessionTarget(item.session, false).detail}` }
      : { key, title: surfaceTitle(item.surface), detail: key === floatingKey ? 'floating window' : 'background tab', hidden: true, surface: item.surface })
  }
  const currentFocusedTargetKey = splitFocusIndex === null
    ? shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : selectedSessionKey
    : focusedWindowItem ? windowItemKey(focusedWindowItem) : null
  for (const target of windowTargets) {
    const inWorkspaceTab = popoverTabs.includes(target.surface ?? '')
    const overflow = orderedWindowKeys.includes(target.key) && !fittedWindowKeys.includes(target.key)
    const isFloating = target.key === floatingKey
    const hiddenByZoom = windowPresentation?.mode === 'zoom' && windowPresentation.target !== target.key
    const hiddenByFullscreen = windowPresentation?.mode === 'fullscreen' && windowPresentation.target !== target.key
    const focused = windowPresentation?.target === target.key || (!windowPresentation && currentFocusedTargetKey === target.key)
    if (inWorkspaceTab && shownPopoverTab !== target.surface) {
      target.hidden = true
      target.detail = 'workspace tab · select from the tab strip (←/→)'
    } else if (hiddenByFullscreen) {
      target.hidden = true
      target.detail = `hidden by fullscreen · Ctrl+B p to switch target · Shift+Z to restore${focused ? ' · owns input' : ''}`
    } else if (hiddenByZoom) {
      target.hidden = true
      target.detail = `hidden by zoom · Ctrl+B p to switch target · Ctrl+B m to restore${focused ? ' · owns input' : ''}`
    } else if (overflow) {
      target.hidden = true
      target.detail = `overflow · Ctrl+B p, then select this window${focused ? ' · owns input' : ''}`
    } else if (isFloating) {
      target.hidden = Boolean(hiddenByZoom || hiddenByFullscreen)
      target.detail = `${(hiddenByZoom || hiddenByFullscreen) ? 'floating · hidden by presentation' : 'floating window'} · Ctrl+B p, then select this window${focused ? ' · owns input' : ''}`
    } else if (target.hidden) {
      target.detail = `${target.detail.replace(/ · hidden$/, '')} · background tab · Ctrl+B p, then select this window${focused ? ' · owns input' : ''}`
    } else if (focused) {
      const capture = target.surface ? windowSurfaceCaptureRef.current.get(target.surface) : undefined
      const captureHint = capture === 'terminal' ? ' · terminal receives keys'
        : capture === 'input' ? ' · editor input receives keys' : ''
      target.detail = `${target.detail} · owns input${captureHint}`
    }
  }
  const overflowWindowItems: WindowItem[] = orderedWindowKeys
    .filter((key) => !fittedWindowKeys.includes(key))
    .map(windowItemFor)
  const focusedWindowKey = splitFocusIndex === null ? null
    : focusedWindowItem?.kind === 'session' ? sessionKey(focusedWindowItem.session) : null
  useLayoutEffect(() => { windowObservedFocusRef.current = focusedWindowKey }, [focusedWindowKey])
  const reportWindowActivity = useCallback((key: string, version: string, errorVersion: string | null) => {
    setWindowAttention((previous) => {
      const before = previous.get(key)
      const next = observeWindowAttention(before, 'transcript', version, errorVersion, key === windowObservedFocusRef.current)
      if (next === before) return previous
      return new Map(previous).set(key, next)
    })
  }, [setWindowAttention])
  // Which open windows wait on the user. A session in no window is the rail's to show.
  const windowNeedsInputKeys = useDerivedData([attentionItemsCell], () => new Set(attentionItemsCell.get().filter(item => attentionItemNeedsInput(item) && (item.sessionKey === selectedSessionKey || splitPinnedKeys.includes(item.sessionKey) || openTabByKey.has(item.sessionKey))).map((item) => item.sessionKey)))
  const windowPinSignature = splitPinnedKeys.join('\u0000')
  useEffect(() => runWindowAttentionEffect({
    setWindowAttention, selectedSessionKey, splitPinnedKeys, sessionsByKeyRef, focusedWindowKey,
    openTabSessions,
  }), [sessions, windowPinSignature, selectedSessionKey, focusedWindowKey, openTabSessions, setWindowAttention])
  const badgeForWindow = (key: string, compact = false) => [coordinatorBadges.get(key) ? (compact ? '?' : coordinatorBadges.get(key)) : null, windowAttentionBadge({ ...windowAttention.get(key), needsInput: windowNeedsInputKeys.has(key) }, compact)].filter(Boolean).join(' · ') || null
  // The window holding the transcript being read, whichever renderer draws it:
  // the reader's own chrome (composer bar, status widths) is sized to it.
  const transcriptWindowIndex = selectedWindowIndex
  const transcriptWindowFloating = transcriptWindowIndex === FLOATING_PANE_INDEX
  // Where the reader's chrome goes when panes draw the transcript: the window
  // showing the selected session, else the focused (or last focused) one.
  const chromeWindowIndex = selectedWindowIndex !== -1 ? selectedWindowIndex : splitFocusIndex ?? lastFocusedSplitPaneRef.current
  const treeReaderRect = transcriptWindowFloating && floatingWindow && !fullscreenMode
    ? clampFloatingRect(floatingWindow.rect, { width: readerAreaWidth, height: windowAreaHeight })
    : treeGeometry
    ? (transcriptWindowIndex >= 0 ? treeGeometry.rects.get(transcriptWindowIndex) : treeGeometry.rects.get(-1)) ?? { x: 0, y: 0, ...treeGeometry.layout.reader }
    : transcriptWindowIndex >= 0 && !transcriptWindowFloating && !fullscreenMode && fittedWindows.panes[transcriptWindowIndex]
    ? { x: 0, y: 0, ...fittedWindows.panes[transcriptWindowIndex]! }
    : null
  const activeTranscriptWidth = treeReaderRect ? treeReaderRect.width : arrangedVisible ? arrangedLayout.reader.width : stackedSplit ? readerAreaWidth : splitLayout.readerExtent
  const openCodeContextWidth = viewContextSidebar && visibleSplitPaneCount === 0
    ? Math.min(Math.max(24, Math.floor(activeTranscriptWidth * 0.22)), Math.max(activeTranscriptWidth - MIN_READER_WIDTH, 0))
    : 0
  const rightPaneWidth = activeTranscriptWidth - openCodeContextWidth
  // Row budget the reader column actually gets. Stacked panes take theirs out
  // of it, so every downstream height (transcript viewport included) must be
  // measured from this rather than from the whole frame. In the grid the
  // reader has the top row only.
  const readerRowBudget = treeReaderRect ? treeReaderRect.height + (mainContentHeight - windowBudgetHeight)
    : arrangedVisible && arrangedLayout.reader.height < windowAreaHeight
    ? arrangedLayout.reader.height + (mainContentHeight - windowBudgetHeight)
    : stackedPanesVisible ? splitLayout.readerExtent + (mainContentHeight - windowBudgetHeight) : mainContentHeight - windowOverflowRows
  const splitPaneKeys = splitPaneSessions.map((pane) => sessionKey(pane))
  const splitPaneKeysSignature = splitPaneKeys.join('\u0000')
  // Live slices for the split panes. The app-wide live list is already tagged
  // by session, so a pane needs no second subscription — but each slice keeps
  // its array identity across polls (the same trick the reader uses) so an idle
  // pane's card pipeline bails out instead of reformatting every 2s.
  const splitPaneLiveCacheRef = useRef(new Map<string, ThreadedMessage[]>())
  const splitPaneLiveMessages = useMemo(() => {
    const cache = splitPaneLiveCacheRef.current
    return groupItemsBySplitPaneKey(
      splitPaneKeys,
      liveTranscriptMessages,
      liveMessageSessionKey,
      cache,
    )
  }, [liveTranscriptMessages, splitPaneKeysSignature])
  useEffect(() => {
    splitPaneLiveCacheRef.current = splitPaneLiveMessages
  }, [splitPaneLiveMessages])
  const {
    splitPaneRunningKeys, textareaInnerWidth, rightSidePanelVisible, composerAreaOffset,
    composerAreaWidth, composerDockTextareaWidth, composerWindowWidth, composerWindowHeight,
    composerWindowLeft, composerWindowTop, composerWindowContentWidth, composerWindowTextareaWidth,
    composerLineCounts, composerWindowInputWidth,
  } = useSplitPaneRunningKeysGroup({
    runningSessionsCell, windowSessionKeys: [...splitPinnedKeys, selectedSessionKey ?? '', floatingWindow?.key ?? ''], rightPaneWidth, taskPanelVisible, surfacePanelOnRight, showRail, sidebarWidth,
    readerAreaWidth, width, fullscreenMode, height, composerDraft, composerInReaderColumn: viewSpec.composerWidth === 'reader',
    composerPromptIcon, embeddedComposer,
  })
  composerDraftShapeRef.current = { ...composerLineCounts, lines: composerDraftLines, attachments: '' }
  const composerVisualLineCount = composerLineCounts.dock
  const composerWindowVisualLineCount = composerLineCounts.window
  const composerWindowSuggestionHeight = composerListRows
  const composerWindowHeaderHeight = 2
  const composerWindowFooterHeight = 2
  const composerWindowEditorHeight = Math.max(
    4,
    composerWindowHeight - composerWindowHeaderHeight - composerWindowFooterHeight - composerWindowSuggestionHeight - 2,
  )
  const {
    isPreviewMode, visibleTabSessions,
    showTabs, showHorizontalTabs, pinnedRowCount,
  } = useVisibleTabsGroup({
    selectedSessionKey,
    laidOutWindowKeys, openTabSessions, selectedSession, fullscreenMode, tabsEnabled, popoverTabs,
    verticalTabsWidth, heldPreview,
  })
  const showPreviewBar = false
  // SCROLLBACK has no card for these actions to apply to, and its own keys are
  // already in the status bar.
  const streamActionFooterRows = isChatLikeView && !isScrollbackView && !embeddedComposer && visibleTranscriptCards.length > 0 ? 1 : 0
  const chatTurnStatusRows = embeddedComposer && turnRunningForComposer && visibleTranscriptCards.length > 0 ? 1 : 0
  // Two-row "new messages" banner above the transcript; see where it renders.
  const newMessagesWaiting = useDerived([pendingNewCountCell], () => pendingNewCountCell.get() > 0)
  const tailBannerRows = !followTail && (!isScrollbackView || newMessagesWaiting) ? 2 : 0
  // Frame, header, context row and the ticker-or-banner pair. The stream views
  // draw only the frame and the banner, and were handing the transcript's rows
  // to chrome they never render.
  const readerChromeRows = isStreamView ? 1 + tailBannerRows + (!presentationFocusMode && viewAppTabs ? 1 : 0) : 7
  const estimatedTranscriptViewportRows = Math.max(
    readerRowBudget
    // Sticky headers sit directly beneath the pane title; reclaim its inset.
    + (stickyHeaders ? 1 : 0)
    // Fullscreen removes the two-row reader frame, leaving only the compact
    // restore affordance plus the transcript's top/bottom content insets.
    - (fullscreenMode ? 3 : focusMode ? 4 : readerChromeRows)
    - (fullscreenMode && !presentationFocusMode && viewAppTabs ? 1 : 0)
    - (showHorizontalTabs || showPreviewBar ? TAB_BAR_HEIGHT : 0)
    - (pinnedRowCount > 0 ? 1 : 0)
    // Fleet strip is one header row when visible.
    - (fleetStripVisible ? 1 : 0)
    - streamActionFooterRows
    - (showToolCalls ? 0 : 1)
    // Pin Chat's live-turn status directly above its composer. Keeping this
    // outside the scrollbox prevents a short transcript from leaving the
    // spinner at the top of an otherwise empty full-height viewport.
    - chatTurnStatusRows
    // The chat-mode composer bar lives inside this same bordered box, below
    // the scrollbox, so its rows come out of the viewport budget here.
    - (embeddedComposer && !composerWindowOpen && !composerHidden && !presentationHidesComposer ? composerDockHeight : 0),
    8,
  )
  const {
    transcriptViewportRows, activeTabIndex, runningTabKeys, tabWidth, tabOptions,
  } = useTranscriptViewportRowsGroup({
    estimatedTranscriptViewportRows, selectedSessionKey, shownPopoverTab, visibleTabSessions, pinnedRowCount,
    sidebarSessionActivityCell, attentionDoneCell, recentlyWrittenKeysCell, verticalTabsWidth, readerAreaWidth,
    popoverTabs, splitPinnedKeys, splitPaneCount, teamAttention, coordinatorBadges, isPreviewMode,
    windowSurfaceMeta, openTabByKey, sessions, tabDisplay,
  })
  const {
    activeStripIndex, tabStripLength, surfacePanelHeight, sidebarExtraRows, sidebarRowBudget,
    sidebarInnerWidth, showProviderInSessionRows, sidebarProviderBadgeText,
    sidebarHeaderPrefixWidth, sidebarHeaderBaseTextCell, sidebarProviderAccent, sidebarCountLabelCell,
    coordinatorSidebarHeader, imessageStyle, transcriptDiffControls, selectAgentTool,
    refreshSessions, markSessionRunning, clearSessionRunning, refreshSessionMetadata,
  } = useActiveStripIndexGroup({
    shownPopoverTab, visibleTabSessions, popoverTabs, activeTabIndex, mainContentHeight,
    effectiveSurfacePanelRows, composerStatusBlockHeight, composerPopoverHeight, embeddedComposer,
    composerDockHeight, fullscreenMode, rightSidePanelVisible, composerAreaOffset, composerAccessoryRows, workspacesEnabled, spacesState,
    sidebarWidth, provider, sessions, normalizedSessionQueryCell, scratchFilterCell, settledFilterCell,
    sidebarFilteredSessionsCell, spaceSessionsCell, providerInstances, providerInstanceId,
    sidebarSortLabel, sessionSearchQueryCell, coordinatorHeaderCounts, themeMode, transcriptDiffNotesCell,
    transcriptDiffDraftCell, hoveredTranscriptDiffAnchorCell, activateTranscriptDiffHover,
    openScopedTranscriptDiffNote, sendScopedTranscriptDiffNote, transcriptDiffPlainCardKeysCell,
    transcriptDiffHiddenLineNumberCardKeysCell, transcriptDiffHiddenHunkHeaderCardKeysCell,
    transcriptDiffRowCursorByCardKeyCell, transcriptDiffSelectionAnchorByCardKeyCell,
    setTranscriptDiffRowCursorForCard, setTranscriptDiffSelectionAnchorForCard,
    setAgentToolCursorByGroupKey, sessionRequestRef, setLoadingSessions,
    providerSwitchRef, setError, providerInstanceIdRef, pendingInboxEditsRef,
    selectedSessionKeyRef, sessionsRef, setSessions, setSelectedSessionKey, openTabSessionsRef, otherSpaceProvidersRef,
    setRunningSessions, runningSessionsRef, tabsEnabledRef, composerTargetSessionRef,
    sessionContextUsageCacheRef, sessionMetadataFetchedAtRef, sessionDetailCacheRef,
    sessionMetadataInFlightRef, setContextUsageStatus, setTuiReportedModelByKey, setContextUsage,
    setSessionDetail,
  })

  // The composer can explicitly target another window's session. Resolve
  // metadata for that actual target
  // instead of waiting for a reader-detail load that may never happen.
  useCellEffect([composerCurrentModelCell, composerModelLookupSettledCell], () => {
    const targetKey = composerTargetSessionIdentity
    if (!bootstrapped || !targetKey || composerCurrentModelCell.get() || composerModelLookupSettledCell.get()) return
    const target = composerTargetSessionRef.current
    if (!target || sessionKey(target) !== targetKey) return
    // The selected session's transcript is being read, which brings its model or asks for it.
    if (targetKey === selectedSessionKey && !target.isPending) return
    if (target.provider === 'claude-acp' || target.provider === 'codex-acp' || target.provider === 'acp') return
    const cached = sessionDetailCacheRef.current.get(targetKey) ?? null
    refreshSessionMetadata(target, false, cached ?? undefined, cached, false)
  }, [bootstrapped, composerTargetSessionIdentity, refreshSessionMetadata, selectedSessionKey])
  const {
    refreshSelectedSessionDetail, prefetchSessionDetail, jumpToTranscriptTail,
    jumpToUnreadBoundary, jumpToResumeMarker, focusSidebarEntry, moveSelection, moveCursor,
    moveAgentToolCursor, velocityScrollStep, moveViewport, jumpToMatchingCard, jumpToSearchMatch,
    toggleExpansion, openProviderMenu, closeProviderMenu, openThemeMenu, closeThemeMenu,
    chooseTheme, applyTerminalThemeMode,
  } = useRefreshSelectedSessionDetailGroup({
    sessionsByKeyRef, reattachedRunningKeyRef, runningSessionsRef, loadingDetailRef,
    backgroundRefreshInFlightRef, liveTranscriptBaselineRef, awaitingPersistedTurnRef,
    sessionDetailMtimeRef, foregroundLoadInFlightRef, pendingForegroundLoadRef, loader, densityRef,
    showToolCallsRef, sessionDetailCacheRef, navDetailSetAtRef, setSessionDetail, setLoadingDetail,
    selectedSessionKeyRef, setContextUsage, setContextUsageStatus, refreshSessionMetadata,
    setError, detailRequestRef, openTabSessionsRef, sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef, pendingLiveTextRef, liveTranscriptStore, ownsComposerStream,
    setLiveTranscriptMessages, liveToolIndexesRef, liveToolInputJsonRef, setComposerLiveText,
    setAwaitingPersistedTurn, sessionDetailRef, visibleTranscriptCards, jumpToTranscriptIndex,
    setFollowTail, setPendingNewCount, setUnreadBoundaryKey, unreadBoundaryIndex, resumeMarkerKeyCell,
    transcriptIndexByKey, setSidebarSubagentCursor, railBrowse,
    sidebarEntriesCell, selectedSidebarEntryIndexCell, sidebarSubagentCursorCell, selectedSession,
    readCursorIndex, setTranscriptCursorKey, groupedToolView, resolvedExpandedKeys,
    agentToolCursorByGroupKeyCell, setAgentToolCursorByGroupKey, velocityScrollEnabled,
    velocityScrollStateRef, height, focusMode, searchMatchesCell, searchMatchIndexCell,
    setSearchMatchIndex, transcriptView, isChatLikeView, expandedCardKeys, collapsedCardKeys,
    setCollapsedCardKeys, setExpandedCardKeys, setProviderMenuIndex, providerInstances, provider,
    providerInstanceId, setProviderMenuOpen, setProviderInstances, themeMenuOriginRef, themeMode,
    setThemeMenuOpen, setThemeMode,
    themeSlotsRef, themeFollowsTerminalRef, setThemeFollowsTerminal,
  })

  useEffect(() => {
    const onThemeMode = (mode: 'light' | 'dark') => applyTerminalThemeMode(mode)
    renderer.on('theme_mode', onThemeMode)
    return () => { renderer.off('theme_mode', onThemeMode) }
  }, [renderer])

  // With a listener attached the renderer re-reads the palette itself when the
  // terminal's appearance changes, and reports only a palette that differs.
  useEffect(() => {
    const onPalette = (colors: TerminalReportedColors) => {
      setTerminalPaletteTheme(terminalPaletteTheme(colors))
      setTerminalPaletteEpoch((epoch) => epoch + 1)
    }
    renderer.on('palette', onPalette)
    return () => { renderer.off('palette', onPalette) }
  }, [renderer])

  // Asking costs a round of OSC queries, so it waits until the theme is used —
  // chosen, restored, or passed over while browsing the theme menu. OpenTUI
  // caches the answer, so coming back to the theme does not ask again.
  useEffect(() => {
    if (themeMode !== TERMINAL_PALETTE_MODE) return
    void renderer.getPalette({ size: 16 }).then((colors) => {
      const built = terminalPaletteTheme(colors)
      setTerminalPaletteTheme(built)
      setTerminalPaletteEpoch((epoch) => epoch + 1)
      if (!built) showNotice('info', 'This terminal did not report its colours; showing the dark theme instead')
    }).catch(() => {
      showNotice('info', 'This terminal did not report its colours; showing the dark theme instead')
    })
  }, [renderer, themeMode])

  const toggleThemeFollowsTerminal = useStableEvent(() => {
    const next = !themeFollowsTerminalRef.current
    themeFollowsTerminalRef.current = next
    setThemeFollowsTerminal(next)
    void writeTuiThemeFollow({ follow: next }).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store theme')
    })
    if (!next) return
    if (renderer.themeMode) {
      applyTerminalThemeMode(renderer.themeMode)
    } else {
      showNotice('info', 'This terminal has not reported a light or dark background; the theme stays as it is')
    }
  })

  // The view (or the View Studio's draft) chooses the border glyphs; 'none' is
  // carried by showBorders, so its boxes keep square glyphs painted as gutters.
  const viewBorderTheme = viewSpec.borderTheme === 'none' ? 'square' : viewSpec.borderTheme
  useEffect(() => { setBorderTheme(viewBorderTheme, renderer.root) }, [viewBorderTheme, renderer])

  const toggleBorders = useStableEvent(() => {
    const next = !showBorders
    setShowBorders(next)
    void writeTuiBorders(next).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store border setting')
    })
  })

  // The `v` menu lists the built-ins, the user's views and "New view…".
  // Arrowing previews; Esc returns to the view it opened on.
  const viewMenuItems = useMemo(() => buildViewMenuItems(allCustomViews), [allCustomViews])
  const editedBuiltinViews = useMemo(() => new Set(Object.keys(builtinViewEdits)), [builtinViewEdits])
  const viewMenuOriginRef = useRef<{ view: TuiTranscriptView; customId: string | null } | null>(null)
  const currentViewMenuIndex = () => Math.max(viewMenuItems.findIndex((item) => item.key === viewMenuItemKey(transcriptView, customViewId)), 0)
  const openTranscriptViewMenu = useStableEvent(() => {
    transcriptViewMenuOriginRef.current = transcriptView
    viewMenuOriginRef.current = { view: transcriptView, customId: customViewId }
    setTranscriptViewMenuIndex(currentViewMenuIndex())
    setTranscriptViewMenuOpen(true)
  })
  const showView = (view: TuiTranscriptView, customId: string | null) => {
    setCustomViewId(customId)
    setTranscriptView(view)
  }
  const persistView = (view: TuiTranscriptView, customId: string | null) => {
    void Promise.all([writeTuiTranscriptView(view), writeTuiCustomViews({ activeId: customId })]).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store transcript view')
    })
  }

  const closeTranscriptViewMenu = useStableEvent(() => {
    const origin = viewMenuOriginRef.current
    setTranscriptViewMenuOpen(false)
    if (origin) showView(origin.view, origin.customId)
    transcriptViewMenuOriginRef.current = null
    viewMenuOriginRef.current = null
  })

  const chooseTranscriptView = useStableEvent((nextView: TuiTranscriptView) => {
    showView(nextView, null)
    transcriptViewMenuOriginRef.current = null
    viewMenuOriginRef.current = null
    persistView(nextView, null)
    setTranscriptViewMenuOpen(false)
  })
  const chooseCustomView = useStableEvent((view: CustomView) => {
    showView(view.base, view.id)
    transcriptViewMenuOriginRef.current = null
    viewMenuOriginRef.current = null
    persistView(view.base, view.id)
    setTranscriptViewMenuOpen(false)
  })
  const previewViewMenuItem = useStableEvent((item: ViewMenuItem) => {
    if (item.kind === 'builtin') showView(item.view, null)
    else if (item.kind === 'custom') showView(item.view.base, item.view.id)
  })

  // ── View Studio ──
  // The draft is shown while the studio is open (provider.ts resolves it ahead
  // of the active custom view), with `transcriptView` following its base.
  const viewStudioKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string; meta?: boolean }) => boolean | void) | null>(null)
  const viewStudioOriginRef = useRef<{ view: TuiTranscriptView; customId: string | null }>({ view: 'conversation', customId: null })
  // `edit` opens the view itself — a custom view, or a built-in (its edits are
  // kept apart and can be reset); otherwise a new custom view starts from it.
  const openViewStudio = useStableEvent((from: ViewMenuItem | null, edit: boolean) => {
    const origin = viewMenuOriginRef.current ?? { view: transcriptView, customId: customViewId }
    viewStudioOriginRef.current = origin
    setTranscriptViewMenuOpen(false)
    transcriptViewMenuOriginRef.current = null
    viewMenuOriginRef.current = null
    const picked = from && from.kind !== 'new' ? from : null
    const source = picked ?? (activeCustomView ? { kind: 'custom' as const, key: '', view: activeCustomView } : { kind: 'builtin' as const, key: '', view: transcriptView })
    const id = newCustomViewId(customViews)
    const editable = source.kind === 'builtin' && VIEW_SPEC_BASES.includes(source.view)
    const draft: CustomView = source.kind === 'custom'
      ? edit ? { ...source.view, overrides: { ...source.view.overrides } } : { id, name: `${source.view.name} copy`.slice(0, CUSTOM_VIEW_NAME_MAX), base: source.view.base, overrides: { ...source.view.overrides } }
      : edit && editable
        ? { id: builtinDraftId(source.view), name: TRANSCRIPT_VIEW_LABELS[source.view], base: source.view, overrides: { ...builtinViewEdits[source.view] }, builtin: true }
        : { id, name: picked ? `${TRANSCRIPT_VIEW_LABELS[source.view]} copy` : 'My view', base: editable ? source.view : 'stream', overrides: editable ? { ...builtinViewEdits[source.view] } : {} }
    setViewDraft(draft)
    setTranscriptView(draft.base)
  })
  const changeViewDraft = useStableEvent((next: CustomView) => {
    setViewDraft(next)
    setTranscriptView(next.base)
  })
  const closeViewStudio = (view: TuiTranscriptView, customId: string | null) => {
    setViewDraft(null)
    showView(view, customId)
    viewStudioKeyHandlerRef.current = null
  }
  const storeBuiltinEdits = (view: TuiTranscriptView, overrides: CustomView['overrides']) => {
    const edits = { ...builtinViewEdits }
    if (Object.keys(overrides).length) edits[view] = overrides
    else delete edits[view]
    setBuiltinViewEdits(edits)
    void Promise.all([writeTuiCustomViews({ builtins: edits, activeId: null }), writeTuiTranscriptView(view)]).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store the view')
    })
  }
  const saveViewDraft = useStableEvent((asNew: boolean) => {
    if (!viewDraft) return
    if (viewDraft.builtin && !asNew) {
      storeBuiltinEdits(viewDraft.base, viewDraft.overrides)
      closeViewStudio(viewDraft.base, null)
      showNotice('info', Object.keys(viewDraft.overrides).length ? `Saved ${viewDraft.name}` : `${viewDraft.name} is back to its defaults`, 2500)
      return
    }
    // A plugin's view is read-only: saving one always makes the user a copy of their own.
    const fromPlugin = isPluginViewId(viewDraft.id)
    const editing = viewDraft.builtin || fromPlugin || customViews.some((view) => view.id === viewDraft.id)
    const name = viewDraft.name.trim() || 'My view'
    const { builtin: _builtin, ...draftView } = viewDraft
    const saved: CustomView = (asNew || fromPlugin) && editing
      ? { ...draftView, id: newCustomViewId(customViews), name: `${name} copy`.slice(0, CUSTOM_VIEW_NAME_MAX) }
      : { ...draftView, name }
    const views = customViews.some((view) => view.id === saved.id)
      ? customViews.map((view) => view.id === saved.id ? saved : view)
      : [...customViews, saved]
    setCustomViews(views)
    closeViewStudio(saved.base, saved.id)
    void Promise.all([writeTuiCustomViews({ views, activeId: saved.id }), writeTuiTranscriptView(saved.base)]).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store the view')
    })
    showNotice('info', `Saved view "${saved.name}"`, 2500)
  })
  const discardViewDraft = useStableEvent(() => {
    const origin = viewStudioOriginRef.current
    closeViewStudio(origin.view, origin.customId)
  })
  const deleteViewDraft = useStableEvent(() => {
    if (!viewDraft) return
    // A built-in cannot be deleted; `x` puts it back the way it ships.
    if (viewDraft.builtin) {
      storeBuiltinEdits(viewDraft.base, {})
      closeViewStudio(viewDraft.base, null)
      showNotice('info', `${viewDraft.name} is back to its defaults`, 2500)
      return
    }
    if (isPluginViewId(viewDraft.id)) { showNotice('info', `"${viewDraft.name}" comes from a plugin; disable the plugin to remove it`, 3500); return }
    const deleted = viewDraft
    const views = customViews.filter((view) => view.id !== deleted.id)
    setCustomViews(views)
    const origin = viewStudioOriginRef.current
    // A deleted view that was showing falls back to the built-in it was made from.
    const next = origin.customId === deleted.id ? { view: deleted.base, customId: null } : origin
    closeViewStudio(next.view, next.customId)
    void Promise.all([writeTuiCustomViews({ views, activeId: next.customId }), writeTuiTranscriptView(next.view)]).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store the view')
    })
    showNotice('info', `Deleted view "${deleted.name}"`, 2500)
  })
  const chooseViewMenuItem = useStableEvent((item: ViewMenuItem) => {
    if (item.kind === 'builtin') chooseTranscriptView(item.view)
    else if (item.kind === 'custom') chooseCustomView(item.view)
    else openViewStudio(null, false)
  })
  // `n` and `e` in the `v` menu: a new view from the highlighted row, or edit it.
  const handleViewMenuKey = useStableEvent((sequence: string): boolean => {
    const transcriptViewMenuIndex = transcriptViewMenuIndexCell.get()
    const item = viewMenuItems[transcriptViewMenuIndex]
    // `c` clones the highlighted view into a new one (`n` too, its older name).
    if (sequence === 'c' || sequence === 'n') { openViewStudio(item && item.kind !== 'new' ? item : null, false); return true }
    if (sequence === 'e' && (item?.kind === 'custom' || (item?.kind === 'builtin' && VIEW_SPEC_BASES.includes(item.view)))) { openViewStudio(item, true); return true }
    return false
  })
  useEffect(() => {
    let cancelled = false
    void readTuiCustomViews().then(({ views, activeId, builtins }) => {
      if (cancelled) return
      // Read again on every workspace mount; an unchanged answer keeps its identity, so it re-renders nothing.
      setCustomViews(current => JSON.stringify(current) === JSON.stringify(views) ? current : views)
      setCustomViewId(activeId)
      setBuiltinViewEdits(current => JSON.stringify(current) === JSON.stringify(builtins) ? current : builtins)
    }).catch(() => {})
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A view's "on entering" panel settings, applied when it is chosen (and while
  // the studio changes them, so the draft previews them too).
  const activeViewKey = viewDraft ? `draft:${viewDraft.id}` : customViewId ?? transcriptView
  useEffect(() => {
    if (viewSpec.sidebarView) setSidebarView(viewSpec.sidebarView)
    if (viewSpec.taskPanel) setTaskPanelOpen(viewSpec.taskPanel === 'open')
    const panel = viewSpec.sidePanel
    if (panel === 'closed') setSurfacePanelOpen(false)
    else if (panel && (RIGHT_PANEL_SURFACE_KINDS as readonly string[]).includes(panel)) {
      const kind = panel as RightPanelSurfaceKind
      setSurfacePanelOpen(true)
      setSurfacePanel((current) => {
        const existing = current.surfaces.find((surface) => surface.kind === kind)
        return existing ? { ...current, activeId: existing.id } : openSurfaceIn(current, kind)
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeViewKey, viewSpec.sidebarView, viewSpec.taskPanel, viewSpec.sidePanel])

  // Lightweight windows apply to whichever view is chosen, like the old pane did.
  const toggleLightweightWindows = useStableEvent(() => {
    const next = !globalLightweightWindows
    setLightweightWindows(next)
    showToggleOutcome('Lightweight windows', next)
    if (!engineeringLayout.active) void writeTuiLightweightWindows(next).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store lightweight windows')
    })
  })

  const persistTheme = useCallback(() => {
    try { writeTuiThemeSync(currentThemeRef.current, themeFollowsTerminalRef.current) } catch { /* best-effort */ }
  }, [])

  const confirmExit = useStableEvent(() => runConfirmExit({
    exitInProgressRef, setExitCleanupInProgress, setQueuedComposerSends, queuedComposerSendsRef,
    workspaceContext, activeComposerSendCleanupRef, composerAbortRef,
    activeComposerTurnRequestIdRef, composerTargetSessionRef, runningSessionsRef, composerSessions,
    persistTheme, renderer,
  }))

  const requestExit = useCallback(() => {
    setExitConfirmOpen(true)
  }, [])

  const cancelExit = useCallback(() => {
    if (exitInProgressRef.current) return
    setExitConfirmOpen(false)
  }, [])

  // Open the composer settings overlay. Model metadata stays provider-owned;
  // the TUI only filters the reported effort levels to values each backend
  // accepts, then applies both settings to the next send.
  const openModelPicker = useStableEvent(async () => openModelPickerAction({
    composerTargetSession, selectedSession, showNotice, modelPicker, setModelPickerOpen,
    setTuiCopilotPermissionModeByKey, tuiModelOverride: tuiModelOverrideCell.get(), setTuiCopilotContextTierByKey,
  }))

  const applyModelPickerOption = useStableEvent((selectedOption?: ModelPickerOption) => {
    const picker = modelPicker.get()
    const option = selectedOption ?? modelPickerChoices(picker).model
    const target = picker.target ?? composerTargetSession ?? selectedSession
    const value = typeof option?.value === 'string' ? option.value : ''
    if (!target || !value) return
    setTuiModelOverride((prev) => ({ ...prev, [sessionKey(target)]: value }))
    pushClaudeControl(target, { action: 'setModel', model: value })
    if (effortPickerOptions(target.provider, option).length > 1) {
      modelPicker.set({ ...picker, focus: 'effort' })
    } else if (picker.permissions.length > 0) {
      setTuiEffort('auto')
      modelPicker.set({ ...picker, focus: 'permissions' })
    } else {
      setTuiEffort('auto')
      setModelPickerOpen(false)
    }
  })

  const switchComposerModel = useStableEvent(async (target: Session, requested: string) => {
    let models: Array<{ value?: unknown; displayName?: string }> = []
    try {
      models = (await readTuiSessionMetadata(target)).models
    } catch {
      // Claude takes aliases itself; the others need a listed model below.
    }
    const needle = requested.toLowerCase()
    const listed = models.filter((m): m is { value: string; displayName?: string } => typeof m.value === 'string' && m.value.length > 0)
    const found = listed.find((m) => m.value.toLowerCase() === needle || m.displayName?.toLowerCase() === needle)
      ?? listed.find((m) => m.value.toLowerCase().includes(needle) || m.displayName?.toLowerCase().includes(needle))
    // Claude resolves its own aliases (haiku, opus[1m], …), as its CLI does.
    const value = found?.value ?? (target.provider === 'claude' ? requested : null)
    if (!value) {
      showNotice('error', `No model matches "${requested}" — /model lists them`, 6000)
      return
    }
    setTuiModelOverride((prev) => ({ ...prev, [sessionKey(target)]: value }))
    pushClaudeControl(target, { action: 'setModel', model: value })
    showNotice('info', `Model set to ${found?.displayName || value}`, 4000)
  })

  /** Undefined flips it. Refused only when the provider's list says this model has none. */
  const setFastMode = useStableEvent(async (requested?: boolean) => {
    const target = composerTargetSession
    if (!target || !providerHasFastMode(target.provider)) {
      showNotice('info', 'Fast mode is a Claude and Codex setting', 4000)
      return
    }
    const next = requested ?? !composerFastModeCell.get()
    if (next) {
      const metadata = await readTuiSessionMetadata(target).catch(() => null)
      const model = tuiModelOverrideCell.get()[sessionKey(target)] || metadata?.currentModel
      if (modelHasFastMode(metadata?.models ?? [], model) === false) {
        showNotice('info', `${model || 'This model'} has no fast mode. /model picks another`, 6000)
        return
      }
    }
    composerSessions.set(sessionKey(target), 'fastMode', false, next)
    showNotice('info', next ? 'Fast mode is on for this chat. It uses more of your plan or costs more per token' : 'Fast mode is off', 5000)
  })

  const applyModelPickerEffort = useStableEvent((value: string | undefined) => {
    if (value) setTuiEffort(value as TuiEffort)
    if (modelPicker.get().permissions.length > 0) modelPicker.set((picker) => ({ ...picker, focus: 'permissions' }))
    else setModelPickerOpen(false)
  })

  const applyModelPickerPermission = useStableEvent((value: string | undefined) => {
    const target = modelPicker.get().target ?? composerTargetSession ?? selectedSession
    if (!target || !value) return
    if (target.provider === 'claude' && CLAUDE_PERMISSION_MODE_ORDER.some(mode => mode === value)) {
      setClaudeComposerPermissionMode(target, value as TuiPermissionMode)
    } else if (target.provider === 'codex' && (value === 'auto' || value === 'untrusted' || value === 'on-request' || value === 'never')) {
      setTuiCodexApprovalByKey((prev) => ({ ...prev, [sessionKey(target)]: value }))
    } else if (target.provider === 'copilot' && (value === 'off' || value === 'auto' || value === 'on')) {
      setTuiCopilotPermissionModeByKey((prev) => ({ ...prev, [sessionKey(target)]: value }))
      if (!target.isPending) {
        void runTuiSessionAction(target, {
          action: 'setPermissionMode',
          permissionMode: value,
        }).catch(() => { /* next send carries permissionMode */ })
      }
    }
    setModelPickerOpen(false)
  })

  const closeCommandPalette = useCallback(() => {
    setCommandPaletteOpen(false)
    commandPalette.set(EMPTY_COMMAND_PALETTE)
  }, [])

  // Every command the palette can run right now; the Omni bar's `>` search lists the same set.
  const availablePaletteCommands = useMemo(() => {
    // One entry per custom view, so a view is reachable by name.
    const withViews = allCustomViews.length
      ? [...COMMANDS, ...allCustomViews.map((view): PaletteCommand => ({ id: `view:${view.id}`, label: `View: ${view.name}`, key: '', category: 'View' }))]
      : COMMANDS
    const enabledCommands = disabledPlugins.size
      ? withViews.filter((cmd) => { const plugin = getPluginCommand(cmd.id)?.pluginId; return !plugin || !disabledPlugins.has(plugin) })
      : withViews
    const bridgeFiltered = canUseChannelBridge
      ? enabledCommands
      : enabledCommands.filter((cmd) => cmd.id !== 'channel-bridge')
    return canUseIdeBridge
      ? bridgeFiltered
      : bridgeFiltered.filter((cmd) => cmd.id !== 'ide-bridge')
  }, [canUseChannelBridge, canUseIdeBridge, disabledPlugins, allCustomViews])

  useEffect(() => runExitConfirmOpenEffect({
    currentThemeRef, themeMode,
  }), [themeMode])

  useEffect(() => runExitDelayEffect({
    exitConfirmOpenRef, confirmExit, setExitConfirmOpen, persistTheme,
  }), [confirmExit, persistTheme])

  const chooseProvider = useStableEvent(async (nextProvider: ProviderSelection, targetSession: Session | null = null, nextInstanceId: string | null = null) => runChooseProvider({
    provider, providerInstanceIdRef, closeProviderMenu, setComposerPaneTargetKey,
    setSelectedSessionKey, providerSwitchRef, setProviderInstanceId, setProvider, setSessionDetail,
    setTranscriptCursorKey, setExpandedCardKeys, setCollapsedCardKeys, setFollowTail,
    setPendingNewCount, setUnreadBoundaryKey, setResumeMarkerKey, setSearchMode, setSearchQuery,
    setSearchMatchIndex, restoredReaderStateRef, setError, refreshSessions,
  }, nextProvider, targetSession, nextInstanceId))

  // Select a session that is already an open tab. If the tab belongs to a
  // different provider than the one currently active, transparently switch
  // providers first (carrying the target session through) so cross-provider
  // tab navigation works without losing the tab's context.
  // Close a tab in the strip, and its window if it has one.
  const closeSessionTab = useStableEvent((session: Session) => {
    const key = sessionKey(session)
    // A pinned tab is closed on purpose: unpin it first.
    if (isPluginEnabled('tab-manager') && readPinnedTabs().has(key)) { showNotice('info', 'Pinned tab — unpin it to close'); return }
    const pane = windowItems.findIndex(item => windowItemKey(item) === key)
    if (windowStackFor(key)) closeWindowTab(key)
    else if (floatingKey === key) closeFloatingWindow()
    else if (pane >= 0) closeSplitPane(pane)
    else if (laidOutWindowKeys.has(key)) {
      rememberClosedWindow(key)
      checkpointWindowLayout()
      commitWindowKeys(orderedWindowKeys.filter(entry => entry !== key))
    }
    setOpenTabSessions(current => current.filter(tab => sessionKey(tab) !== key))
    clearClosedSession(key)
  })

  /** True when the session was selected and still needs a window, which the selection effect gives it. */
  const selectTabSession = useStableEvent((session: Session): boolean => {
    setActivePopoverTab(null)
    const key = sessionKey(session)
    setComposerPaneTargetKey(key)
    const existing = windowItems.findIndex(item => windowItemKey(item) === key)
    if (existing >= 0) { setSelectedSessionKey(key); focusSplitPane(existing); return false }
    if (floatingKey === key) { setSelectedSessionKey(key); focusSplitPane(FLOATING_PANE_INDEX); return false }
    if (windowStackFor(key)) { activateWindowTab(key); setOverviewPendingTarget(key); return false }
    setWorkspaceHasSession(true); setWorkspaceLaunched(true)
    const targetProvider: ProviderSelection = session.provider ?? 'claude'
    // A tab from another instance than the one the list is narrowed to is not
    // in that list either; widen to the whole provider.
    const outsideInstance = providerInstanceId !== null && (session.providerInstanceId ?? targetProvider) !== providerInstanceId
    if (provider !== 'all' && (targetProvider !== provider || outsideInstance)) {
      void chooseProvider(targetProvider, session)
      return false
    }
    setSelectedSessionKey(key)
    return true
  })
  // Switching tabs is a selection and nothing else, so the window takes the session in the same
  // render. Callers of selectTabSession that also change the layout leave it to the effect:
  // placing here works from the layout as it was before their change.
  const switchToTab = useStableEvent((session: Session) => {
    if (selectTabSession(session) && openTabByKey.has(sessionKey(session))) placeSessionInWindow(sessionKey(session))
  })

  // Diagnostics is the diagnostics plugin's; every opener names the session to read.
  const openDiagnostics = useStableEvent((session?: Session | null) => { runPluginCommandId('diagnostics', session ?? selectedSession) })

  // Fire-and-forget push of model/permission changes through the actions
  // route, mirroring MessageView.tsx. For warm Claude sessions the server's
  // claudePool applies these live via setModel/setPermissionMode on the
  // persistent Query; otherwise the change still rides on the next send's
  // body. Skips when no Claude target, or when the target is still pending.
  const pushClaudeControl = useCallback((
    target: Session | null | undefined,
    body: Record<string, unknown>,
  ): void => {
    if (!target || target.provider !== 'claude' || target.isPending) return
    void runTuiSessionAction(target, body).catch(() => { /* swallow */ })
  }, [])

  const claudePermissionRequests = useRef(new Map<string, symbol>())
  const setClaudeComposerPermissionMode = useStableEvent((target: Session | null | undefined, nextMode: TuiPermissionMode) => {
    if (!target || target.provider !== 'claude') return
    const targetKey = sessionKey(target)
    const current = tuiPermissionModeByKeyRef.current
    const next = current[targetKey] === nextMode ? current : { ...current, [targetKey]: nextMode }
    tuiPermissionModeByKeyRef.current = next
    setTuiPermissionModeByKey(next)
    if (target.isPending) return
    const token = Symbol()
    claudePermissionRequests.current.set(targetKey, token)
    void runTuiSessionAction(target, { action: 'setPermissionMode', permissionMode: nextMode }).then(result => {
      const mode = result.permissionMode
      if (claudePermissionRequests.current.get(targetKey) !== token || !isClaudeComposerPermissionMode(mode)) return
      const latest = tuiPermissionModeByKeyRef.current
      if (latest[targetKey] !== nextMode || mode === nextMode) return
      const applied = { ...latest, [targetKey]: mode }
      tuiPermissionModeByKeyRef.current = applied
      setTuiPermissionModeByKey(applied)
      showToggleOutcome('Claude applied permission mode:', mode)
    }).catch(() => { /* next send carries permissionMode */ }).finally(() => {
      if (claudePermissionRequests.current.get(targetKey) === token) claudePermissionRequests.current.delete(targetKey)
    })
  })

  const cycleClaudeComposerPermissionMode = useStableEvent((target: Session | null | undefined) => {
    if (!target || target.provider !== 'claude') return
    const current = tuiPermissionModeByKeyRef.current[sessionKey(target)] ?? 'default'
    const currentIndex = CLAUDE_PERMISSION_MODE_ORDER.findIndex(mode => mode === current)
    const next = CLAUDE_PERMISSION_MODE_ORDER[(currentIndex + 1) % CLAUDE_PERMISSION_MODE_ORDER.length]!
    showToggleOutcome('Claude permission mode:', next)
    setClaudeComposerPermissionMode(target, next)
  })

  const cancelComposerSend = useStableEvent(() => cancelComposerSendAction({
    composerTargetSession, activeComposerTurnRequestIdRef, steeredComposerSendsRef,
    setLiveTranscriptMessages, composerTextareaRef, composerDraft, setComposerDraft,
    composerRetryTimerRef, composerRetryCountRef, liveTranscriptBaselineRef,
    composerInterruptPendingRef, composerAbortRef, reattachedRunningKeyRef, reattachedRunningRef,
    setReattachedRunning, reattachMarksRef, clearSessionRunning, setInterruptPressActive,
    interruptPressTimeoutRef, setPendingPermissions, setPermissionOptionIndex,
    queuedComposerSendsRef, commitQueuedComposerSends, composerMentionAttachmentsRef,
    composerPromptPartsRef, setComposerMentionAttachments, setComposerPromptParts,
    restoreComposerPromptPartExtmarks, setComposerSendState, setAwaitingPersistedTurn,
    setLiveStatus, setComposerLiveText, setComposerLiveReasoning, setComposerThinkingTokens,
    pendingLiveReasoningRef, liveToolIndexesRef, liveToolInputJsonRef, liveTextFlushTimerRef,
    pendingLiveTextRef, liveTextTargetSessionRef, setLiveSubagentText, setLiveToolActivities,
  }))

  const backgroundComposerTasks = useStableEvent(async () => {
    const backgroundingTasks = backgroundingTasksCell.get()
    const target = composerTargetSession
    if (!target || target.provider !== 'claude' || target.isPending || backgroundingTasks) return
    setBackgroundingTasks(true)
    try {
      const result = await runTuiSessionAction(target, { action: 'backgroundTasks', provider: 'claude' })
      const backgrounded = result.backgrounded === true
      showNotice('info', backgrounded ? 'Claude task moved to background' : 'No foreground Claude task to background', 3500)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to background Claude task')
    } finally {
      setBackgroundingTasks(false)
    }
  })

  // Cancel a running Claude SDK background task via query.stopTask(). Routed at
  // the live warm pool entry (a fresh control query wouldn't know the task), so
  // it only works while the session is warm — the backend reports stopped:false
  // otherwise.
  const stopTaskInSession = useStableEvent(async (target: Session, taskId: string) => {
    if (!target || target.provider !== 'claude' || target.isPending) return
    try {
      const result = await runTuiSessionAction(target, { action: 'stopTask', taskId, provider: 'claude' })
      const stopped = result.stopped === true
      showNotice(stopped ? 'info' : 'error', stopped ? `Stopped task #${taskId}` : 'No running task to stop (session not warm)', 3500)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to stop task')
    }
  })
  const readTaskOutput = useStableEvent(async (target: Session, taskId: string) => {
    if (target.provider !== 'claude' || target.isPending) {
      return { available: false, output: '', totalBytes: 0, truncated: false }
    }
    const result = await runTuiSessionAction(target, { action: 'getTaskOutput', taskId, provider: 'claude' })
    return {
      available: result.available === true,
      output: typeof result.output === 'string' ? result.output : '',
      totalBytes: typeof result.totalBytes === 'number' ? result.totalBytes : 0,
      truncated: result.truncated === true,
    }
  })

  const respondToTuiPermission = useStableEvent(async (permission: PendingPermission, response: PermissionResponse, permissionMode?: TuiPermissionMode) => runRespondToTuiPermission({
    setAsyncQuestionPrompt, composerTargetSession, permissionActionLoading: permissionActionLoadingCell.get(),
    setPermissionActionLoading, setLiveTranscriptMessages, setPendingPermissions,
    setPermissionOptionIndex, showNotice,
  }, permission, response, permissionMode))

  // Respond to an ExitPlanMode plan-approval. Approving allows the tool (the SDK
  // exits plan mode for this turn) and switches the composer + warm query to the
  // chosen mode so subsequent turns aren't back in plan mode. Reject keeps planning.
  const respondToTuiPlan = useStableEvent(async (permission: PendingPermission, decision: 'acceptEdits' | 'default' | 'reject') => {
    if (decision === 'reject') {
      await respondToTuiPermission(permission, 'reject')
      return
    }
    const target = composerTargetSession
    if (target) setClaudeComposerPermissionMode(target, decision)
    // The mode rides the approval itself (see claudePermissionDecision), or
    // the CLI's exit from plan mode restores the old mode over it.
    await respondToTuiPermission(permission, 'once', decision)
  })

  // Toggle an AskUserQuestion option for the focused question. Single-select
  // replaces; multi-select adds/removes.
  const toggleTuiQuestionOption = useStableEvent((qi: number, multiSelect: boolean, label: string) => {
    if (!multiSelect) {
      setQuestionFreeformAnswers((prev) => prev[qi] ? { ...prev, [qi]: '' } : prev)
    }
    setQuestionSelections((prev) => {
      const current = prev[qi] ?? []
      const next = multiSelect
        ? (current.includes(label) ? current.filter((l) => l !== label) : [...current, label])
        : [label]
      return { ...prev, [qi]: next }
    })
  })

  // Submit the AskUserQuestion answers back into the running turn (allows the
  // tool with the user's selections merged into its input).
  const submitTuiQuestion = useStableEvent(async (permission: PendingPermission, options?: QuestionResponseOptions) => runSubmitTuiQuestion({
    composerTargetSession, permissionActionLoading: permissionActionLoadingCell.get(), questionSelections: questionSelectionsCell.get(), questionFreeformAnswers: questionFreeformAnswersCell.get(),
    setQuestionFocusIndex, setQuestionOptionIndex, setAsyncQuestionPrompt, showNotice,
    composerTextareaRef, composerDraft, setComposerDraft, setComposerActive, setFocusedPane,
    setPermissionActionLoading, setLiveTranscriptMessages, setPendingPermissions,
    setQuestionSelections, setQuestionFreeformAnswers, setQuestionFreeformEditing,
  }, permission, options))

  // Desktop-notify that a background turn is blocked on a prompt the user
  // can't see (mirrors the slow-send OSC notification; BMP-sanitized).
  const notifyAttention = useStableEvent((title: string, sessionId: string, sessionProvider: AgentProvider) => {
    const key = sessionKey({ sessionId, provider: sessionProvider })
    const session = sessionsByKeyRef.current.get(key)
    const sessionTitle = session ? formatSessionTitle(session) : sessionId.slice(-8)
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.notifications !== false) {
      try {
        renderer.triggerNotification(
          toBmpSafe(title),
          toBmpSafe(`agent-viewer · needs input · ${sessionTitle}`),
        )
      } catch {
        // terminal doesn't support OSC notifications — silently ignore
      }
    }
  })

  // A turn finished on a session the user wasn't viewing — record it in the
  // attention inbox (one entry per session, newest first) and notify.
  const recordAttentionTurnDone = useStableEvent((ref: RunningSessionRef) => {
    const key = sessionKey({ sessionId: ref.sessionId, provider: ref.provider })
    const session = sessionsByKeyRef.current.get(key)
    const title = session ? formatSessionTitle(session) : ref.sessionId.slice(-8)
    setAttentionDone((prev) => [
      { key: `done:${key}:${Date.now()}`, sessionId: ref.sessionId, provider: ref.provider, sessionKey: key, title, createdAt: Date.now() },
      ...prev.filter((item) => item.sessionKey !== key),
    ].slice(0, ATTENTION_DONE_LIMIT))
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.notifications !== false) {
      try {
        renderer.triggerNotification(
          toBmpSafe('Turn finished'),
          toBmpSafe(`agent-viewer · ${title}`),
        )
      } catch {
        // terminal doesn't support OSC notifications — silently ignore
      }
    }
  })

  // Answer a plain tool permission straight from the inbox. Questions and plan
  // approvals need their full pickers — those route through openAttentionSession.
  const respondToAttentionItem = useStableEvent(async (item: AttentionItem, response: PermissionResponse) => runRespondToAttentionItem({
    attentionRespondingId: attentionRespondingIdCell.get(), setAttentionRespondingId, setPendingPermissions, setBackgroundPrompts,
    showNotice,
  }, item, response))

  const openAttentionSession = useStableEvent((item: AttentionItem) => {
    setAttentionOpen(false)
    if (item.kind === 'turn-done') {
      setAttentionDone((prev) => keepFiltered(prev, (done) => done.key !== item.key))
      markAttentionSeen(item.sessionKey)
    }
    if (item.kind === 'viewer-note' && item.attentionId) {
      setViewerAttentionNotes((prev) => keepFiltered(prev, (note) => note.id !== item.attentionId))
      void dismissTuiViewerAttention(item.attentionId)
    }
    if (!item.sessionId) return
    if (item.sessionKey === selectedSessionIdentity) {
      setFocusedPane('messages')
      return
    }
    const session = sessionsByKeyRef.current.get(item.sessionKey)
      ?? ({ sessionId: item.sessionId, provider: item.provider } as Session)
    selectTabSession(session)
    setFocusedPane('messages')
  })

  const dismissAttentionItem = useStableEvent((item: AttentionItem) => {
    if (item.kind === 'turn-done') {
      setAttentionDone((prev) => keepFiltered(prev, (done) => done.key !== item.key))
      markAttentionSeen(item.sessionKey)
    } else if (item.kind === 'viewer-note' && item.attentionId) {
      setViewerAttentionNotes((prev) => keepFiltered(prev, (note) => note.id !== item.attentionId))
      void dismissTuiViewerAttention(item.attentionId)
    }
  })

  // ⌃N: jump straight to whatever needs a human next — prefer prompts over
  // completions, and another session over the one already on screen.
  const jumpToNextAttention = useStableEvent(() => {
    const attentionItems = attentionItemsCell.get()
    const needing = attentionItems.filter(attentionItemNeedsInput)
    const pool = needing.length > 0 ? needing : attentionItems
    if (pool.length === 0) {
      showNotice('info', 'Nothing needs attention', 2500)
      return
    }
    const target = pool.find((item) => item.sessionKey !== selectedSessionIdentity) ?? pool[0]!
    openAttentionSession(target)
  })

  // Digits 1-9 jump straight to a fleet cell on the visible page.
  const jumpToFleetEntry = useStableEvent((index: number) => {
    const visibleFleetEntries = visibleFleetEntriesCell.get()
    const entry = visibleFleetEntries[index]
    if (!entry || entry.key === selectedSessionIdentity) return
    const session = sessionsByKeyRef.current.get(entry.key)
      ?? ({ sessionId: entry.sessionId, provider: entry.provider } as Session)
    selectTabSession(session)
    setFocusedPane('messages')
  })

  // Resolve whether the selected session lives in an agent worktree — drives
  // the composer badge and the merge/discard affordances.
  const selectedSessionCwdForWorktree = selectedSession?.cwd ?? sessionDetail?.info?.cwd ?? null
  useEffect(() => runWorktreeTaskSelectionEffect({
    selectedSessionCwdForWorktree, setSelectedWorktreeTask, selectedWorktreeTaskCacheRef,
  }), [selectedSessionCwdForWorktree])

  // Name → isolated worktree + branch + fresh session cwd'd into it, composer
  // focused for the first prompt. The task then runs without touching the main
  // checkout until the user merges it back.
  const submitWorktreeTask = useStableEvent(async () => runSubmitWorktreeTask({
    worktreeDraft: worktreeDraftCell.get(), worktreeSubmitInFlightRef, selectedSession, sessionDetail, setWorktreeBusy,
    provider, setOpenTabSessions, setSelectedSessionKey, setComposerPaneTargetKey,
    setComposerPreferredTargetKey, prepareCreatedSessionForComposer, setWorktreeModalOpen,
    setWorktreeDraft, setComposerActive, showNotice,
  }))

  // Adopt the task's work: commit whatever the agent left uncommitted, then
  // squash-merge into the main checkout, leaving the result STAGED for review.
  const mergeSelectedWorktreeTask = useStableEvent(async () => {
    const selectedWorktreeTask = selectedWorktreeTaskCell.get(), worktreeBusy = worktreeBusyCell.get()
    const task = selectedWorktreeTask
    if (!task || worktreeBusy) return
    setWorktreeBusy(true)
    try {
      const result = await mergeTuiWorktreeTask(task)
      showNotice(
        'info',
        result.staged
          ? `Merged ${task.branch} — changes are staged in the main checkout`
          : `${task.branch} has no changes to merge`,
        5000,
      )
      const refreshedTask = await findTuiWorktreeTask(task.path).catch(() => null)
      selectedWorktreeTaskCacheRef.current.set(task.path, refreshedTask)
      setSelectedWorktreeTask(refreshedTask)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Merge failed — resolve in the main checkout')
    } finally {
      setWorktreeBusy(false)
    }
  })

  const discardSelectedWorktreeTask = useStableEvent(async () => {
    const selectedWorktreeTask = selectedWorktreeTaskCell.get(), worktreeBusy = worktreeBusyCell.get()
    const task = selectedWorktreeTask
    if (!task || worktreeBusy) return
    setWorktreeBusy(true)
    try {
      await removeTuiWorktreeTask(task, { force: true })
      selectedWorktreeTaskCacheRef.current.set(task.path, null)
      setSelectedWorktreeTask(null)
      showNotice('info', `Discarded worktree and branch ${task.branch}`, 5000)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to remove worktree')
    } finally {
      setWorktreeBusy(false)
    }
  })

  // The control center loads and polls its own data; a command opens it on the latest run.
  const openCoordinationBoard = useStableEvent(() => runPluginCommandId('coord-board'))

  const openSelectedTranscriptInPager = useStableEvent(() => {
    const persisted = sessionDetail?.threadedMessages ?? []
    if (!selectedSession || persisted.length + liveTranscriptMessagesForSession.length === 0) {
      showNotice('info', 'Open a conversation to page its transcript', 3500)
      return
    }
    const seen = new Set(persisted.map((m) => m.uuid))
    const messages = [...persisted, ...liveTranscriptMessagesForSession.filter((m) => !seen.has(m.uuid))]
    void transcriptText(messages).then(text => openTranscriptInPager(renderer, text)).then((result) => {
      if (!result.ok) showNotice('error', `Could not open ${result.command}: ${result.error}`, 5000)
    }, (err) => {
      showNotice('error', `Could not hand the terminal to the pager: ${err instanceof Error ? err.message : String(err)}`, 5000)
    })
  })

  const openTeammatesPanel = useStableEvent(() => runOpenTeammatesPanel({
    showNotice, selectedSession,
  }))

  // Turning the selected provider off in the plugin manager moves the list to all providers still on.
  useEffect(() => {
    if (provider !== 'all' && !isProviderEnabled(provider)) void chooseProvider('all')
  }, [provider, disabledPlugins, chooseProvider])

  // A click on the composer's status row acts on the segment under the pointer:
  // model and effort open the model picker, the folder shows its full path, and
  // the branch and change counts open the Git view for the composer's session.
  const composerStatusHoverCell = useCell<{ site: 'chat' | 'dock'; index: number } | null>(null), setComposerStatusHover = composerStatusHoverCell.set
  const hoverComposerStatus = useStableEvent((site: 'chat' | 'dock', event: { x: number; currentTarget: { x: number } | null }, segments: InlineTextSegment[], width: number) => {
    const index = inlineSegmentIndexAt(segments, width, event.x - (event.currentTarget?.x ?? 0))
    const next = index !== null && segments[index]?.action ? { site, index } : null
    setComposerStatusHover(current => current?.site === next?.site && current?.index === next?.index ? current : next)
  })
  const clickComposerStatus = useStableEvent((event: { button: number; x: number; y: number; currentTarget: { x: number } | null; stopPropagation: () => void }, segments: InlineTextSegment[], width: number) => {
    if (event.button !== 0) return
    const action = inlineSegmentActionAt(segments, width, event.x - (event.currentTarget?.x ?? 0))
    if (!action) return
    event.stopPropagation()
    if (action === 'model') void openModelPicker()
    else if (action === 'analytics') runPluginCommandId('analytics', composerTargetSession)
    else if (action.startsWith('popover:')) {
      const popover = pluginStripItemsCell.get().find(item => item.part === action.slice('popover:'.length))?.popover
      if (popover) setContextMenu({
        x: event.x, y: event.y, title: popover.title ?? 'Details',
        items: [
          ...popover.rows.map(row => ({ label: row.label ?? row.value ?? '', ...(row.label && row.value ? { value: row.value } : {}), ...(row.tone ? { tone: row.tone } : {}), ...(row.heading ? { heading: true } : { inert: true }), run: () => {} })),
          ...(popover.footer ? [{ label: popover.footer, tone: 'dim' as const, inert: true, run: () => {} }] : []),
        ],
      })
    }
    else if (action.startsWith('plugin:')) runPluginCommandId(action.slice('plugin:'.length), composerTargetSession)
    else if (action === 'path') showNotice('info', composerWorkingDirectory ?? 'No working directory', 10_000)
    else runPluginCommandId('git', composerTargetSession)
  })

  // The composer window's backdrop leaves the spaces rail uncovered (see backdropHole.ts). The rail's rect
  // is read on every layout pass while the window is open — a rail that just mounted or grew has no
  // geometry until layout runs — and the listener is gone while the window is closed.
  const composerBackdropHoleCell = useCell<Rect | null>(null), setComposerBackdropHole = composerBackdropHoleCell.set
  useLayoutEffect(() => {
    if (!composerWindowOpen) return
    const measure = () => {
      const rail = renderer.root.findDescendantById('spaces-rail')
      const next = rail && rail.visible !== false && rail.width > 0 ? { x: rail.x, y: rail.y, width: rail.width, height: rail.height } : null
      setComposerBackdropHole(current => sameRect(current, next) ? current : next)
    }
    measure()
    renderer.root.on(LayoutEvents.LAYOUT_CHANGED, measure)
    return () => { renderer.root.off(LayoutEvents.LAYOUT_CHANGED, measure) }
  }, [composerWindowOpen, renderer])

  // A chat tied to no repository (lib/scratchSessions.ts): the dialog's Scratch row.
  const newSessionScratchCell = useCell(false), setNewSessionScratch = newSessionScratchCell.set
  useEffect(() => { if (!newSessionModalOpen) setNewSessionScratch(false) }, [newSessionModalOpen])

  const openNewSessionModal = useStableEvent(() => {
    setNewSessionScratch(false)
    const defaultProvider: AgentProvider = provider === 'all'
      ? (selectedSession?.provider ?? 'claude')
      : provider
    const choices = enabledNewSessionProviders()
    setNewSessionProvider(choices.includes(defaultProvider) ? defaultProvider : (choices[0] ?? 'claude'))
    setNewSessionCwd(selectedSession?.cwd ?? process.cwd())
    setNewSessionBusy(false)
    setFolderPickerForNewSession(false)
    setNewSessionModalOpen(true)
  })

  const openNewScratchSession = useStableEvent(() => {
    openNewSessionModal()
    setNewSessionScratch(true)
  })

  const cycleNewSessionProvider = useStableEvent((direction: 1 | -1) => {
    setNewSessionProvider((current) => {
      const choices = enabledNewSessionProviders()
      const index = Math.max(0, choices.indexOf(current))
      return choices[(index + direction + choices.length) % choices.length] ?? current
    })
  })

  const openNewSessionFolderPicker = useStableEvent(() => {
    if (!isPluginEnabled('files')) {
      showNotice('info', 'Folder browsing needs Files · turn it on in Plugins')
      return
    }
    setFolderPickerForNewSession(true)
  })

  const handleNewSessionFolderSelected = useStableEvent((path: string) => {
    setFolderPickerForNewSession(false)
    // The picker was opened from "New space": hand the folder back to it.
    if (folderPickerForSpaceRef.current) {
      folderPickerForSpaceRef.current = false
      setSpacesPickedFolder(path)
      openSpaces(NEW_SPACE_ID)
      return
    }
    setNewSessionCwd(path)
  })
  // The Spaces manager's "New space" borrows the new-session folder picker. Both take keys ahead of the
  // workspace, and the manager's come first, so it closes while the picker is up and reopens with the result.
  const folderPickerForSpaceRef = useRef(false)
  const spacesPickedFolderCell = useCell<string | undefined>(), setSpacesPickedFolder = spacesPickedFolderCell.set
  const browseFolderForSpace = useStableEvent((from: string) => {
    if (!isPluginEnabled('files')) { showNotice('info', 'Folder browsing needs Files · turn it on in Plugins'); return }
    folderPickerForSpaceRef.current = true
    setSpacesMenuOpen(false)
    setNewSessionCwd(from.trim() || process.cwd())
    setFolderPickerForNewSession(true)
  })
  const closeFolderPickerFor = useStableEvent(() => {
    if (!folderPickerForSpaceRef.current) { closeFolderPicker(); return }
    folderPickerForSpaceRef.current = false
    setFolderPickerForNewSession(false)
    openSpaces(NEW_SPACE_ID)
  })

  const prepareCreatedSessionForComposer = useStableEvent(async (draft: Session) => runPrepareCreatedSessionForComposer({
    composerPreparingTargetKeyRef, setComposerPreparingTargetKey, refreshSessions, provider,
    tuiModelOverride: tuiModelOverrideCell.get(), tuiEffort: tuiEffortCell.get(), refreshSelectedSessionDetail, fetchComposerAffordances,
  }, draft))

  const submitNewSession = useStableEvent(() => {
    const newSessionBusy = newSessionBusyCell.get(), newSessionProvider = newSessionProviderCell.get(), newSessionCwd = newSessionCwdCell.get(), newSessionScratch = newSessionScratchCell.get()
    if (newSessionBusy) return
    void startFreshSession(newSessionProvider, newSessionCwd.trim() || workspaceCwd, newSessionScratch)
  })

  const pendingForkSendRef = useRef<{ key: string; text: string } | null>(null)
  const openCreatedSession = useStableEvent(async (draft: Session) => {
    setOpenTabSessions((prev) => prev.some((s) => sessionKey(s) === sessionKey(draft)) ? prev : [...prev, draft])
    setSelectedSessionKey(sessionKey(draft))
    setComposerPaneTargetKey(sessionKey(draft))
    setComposerPreferredTargetKey(sessionKey(draft))
    await prepareCreatedSessionForComposer(draft)
    setComposerActive(true)
  })

  // /rewind: return the conversation to just before an earlier prompt and put
  // that prompt back in the composer, as Claude Code's rewind and Codex's
  // backtrack do. Codex and OpenCode rewind in place; the Claude SDK has no
  // in-place conversation rewind, so Claude continues in a fork taken just
  // before the prompt. Files are left as they are — ⇧U's checkpoints restore code.
  const rewindConversationToPrompt = useStableEvent(async (chosen: RewindCandidate) => runRewindConversationToPrompt({
    composerTargetSession, sessionDetail, composerTextareaRef, setComposerDraft, setComposerActive,
    sessionDetailMtimeRef, loader, refreshSelectedSessionDetail, showNotice, startFreshSession,
    writeWorkspaceDraft, openCreatedSession,
  }, chosen))

  // Rewind the conversation, and with `restoreFiles` the working tree too: the
  // checkpoint taken as that prompt's turn began is the file state to return to.
  const rewindToPrompt = useStableEvent(async (chosen: RewindCandidate, options?: { restoreFiles?: boolean }) => {
    const target = composerTargetSession
    const checkpoints = options?.restoreFiles && target?.cwd
      ? await listTuiCheckpoints(target.cwd).catch(() => [])
      : []
    const checkpoint = target
      ? checkpointForPrompt(checkpoints, { sessionId: target.sessionId, text: chosen.text, timestamp: chosen.timestamp })
      : null
    if (!(await rewindConversationToPrompt(chosen)) || !options?.restoreFiles || !target?.cwd) return
    if (!checkpoint) {
      showNotice('info', 'Rewound the conversation — no checkpoint was taken at that prompt, so files are unchanged', 7000)
      return
    }
    try {
      const result = await restoreTuiCheckpoint(target.cwd, checkpoint.sha, undefined, { sessionId: target.sessionId, provider: target.provider, providerInstanceId: target.providerInstanceId })
      showNotice('info', `Rewound conversation and files — ${result.restored} restored, ${result.deleted} removed`, 7000)
    } catch (err) {
      showNotice('error', `Rewound the conversation, but restoring files failed: ${err instanceof Error ? err.message : String(err)}`, 8000)
    }
  })

  // /fork: continue in a copy of this conversation, leaving the original as it is.
  const forkIntoNewSession = useStableEvent(async (target: Session, sendInFork?: string) => runForkIntoNewSession({
    showNotice, pendingForkSendRef, openCreatedSession,
  }, target, sendInFork))

  // Create a session and open it with the composer focused — the New Session
  // dialog's action, and what /clear and /new do, as in the native CLIs.
  const startFreshSession = useStableEvent(async (targetProvider: AgentProvider, cwd: string, scratch?: boolean) => runStartFreshSession({
    setWorkspaceHasSession, setWorkspaceLaunched, newSessionBusy: newSessionBusyCell.get(), setNewSessionBusy,
    selectedSession, provider, providerInstances, providerInstanceId, openCreatedSession,
    setNewSessionModalOpen, showNotice, setError,
  }, targetProvider, cwd, scratch))

  // /handoff <provider>: continue this conversation on another provider. A new
  // session opens in the same folder with the handoff — the brief plus the recent
  // exchange — as its draft, so the user reads it (and edits it) before it is sent.
  const handoffToProvider = useStableEvent(async (target: Session, providerName: string) => runHandoffToProvider({
    showNotice, newSessionBusy: newSessionBusyCell.get(), sessionDetail, setNewSessionBusy, writeWorkspaceDraft,
    openCreatedSession,
  }, target, providerName))

  // CLI built-ins that are TUI views rather than agent requests. The Claude SDK
  // answers these "isn't available in this environment" (or, for /todos, not at
  // all — it went to the model as prompt text); the native CLIs show them.
  const runTuiLocalCommand = useStableEvent((target: Session, text: string) => runRunTuiLocalCommand({
    startFreshSession, setCodexCollaborationMode, sendComposerMessage, showNotice,
    setComposerActive, executeCommandPalette, editComposerInExternalEditor, sessionDetailMtimeRef,
    loader, refreshSelectedSessionDetail, forkIntoNewSession, composerSendState,
    reattachedRunningRef, sessionDetail, setComposerRewindIndex, setComposerRewindItems,
    handoffToProvider, composerTextareaRef, setComposerDraft, runPluginCommandId, openDiagnostics,
    setFocusedPane, setSessionSearchMode, setExitConfirmOpen, renderer, openModelPicker,
    switchComposerModel, composerCurrentModel: composerCurrentModelCell.get(), contextUsage: contextUsageCell.get(), composerPermissionMode: composerPermissionModeCell.get(),
    tuiAddedDirsByKey: tuiAddedDirsByKeyCell.get(), setTuiAddedDirsByKey, composerLiveSlashCommands: composerLiveSlashCommandsCell.get(), setLocalCommandOutputs,
    openEditorAt, setFastMode,
  }, target, text))

  const copyCoordinationJoinCommand = useStableEvent((runId: string) => {
    const attachUrl = process.env.AGENT_VIEWER_ATTACH?.trim().replace(/\/+$/, '') || 'http://127.0.0.1:3000'
    const command = `agent-viewer coord worker --join ${runId} --name <name> --provider codex --attach ${attachUrl}`
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.osc52 !== false) {
      renderer.copyToClipboardOSC52(command)
      showNotice('info', 'External CLI join command copied', 4000)
    } else {
      showNotice('info', command, 8000)
    }
  })

  // Jump from an Agent Operations row straight into that agent's transcript.
  // External MCP participants carry a synthetic `external:` session id with no
  // transcript behind it — refuse those with an honest notice instead of
  // letting the reader fall back to an unrelated session. Sessions the
  // sidebar has not indexed yet (other provider, or not materialised) are
  // pinned as open tabs BEFORE selecting, so resolveSelectedSession can never
  // fall through to sessions[0] and open the wrong agent's transcript.
  const openCoordinationAgentSession = useStableEvent((agent: ProtocolAgent) => {
    const target = resolveCoordinationTranscriptTarget(agent, sessionsByKeyRef.current, Date.now())
    if (target.kind === 'unreadable') {
      showNotice('info', target.reason, 5000)
      return
    }
    if (!target.indexed) {
      setOpenTabSessions((prev) => prev.some((tab) => sessionKey(tab) === target.sessionKey)
        ? prev
        : [...prev, target.session])
    }
    if (windowTargets.some(entry => entry.key === target.sessionKey)) pickWindowTarget(target.sessionKey)
    else { selectTabSession(target.session); setFocusedPane('messages') }
  })

  const watchCoordinatorRun = useStableEvent((snapshot: ProtocolRunSnapshot) => runWatchCoordinatorRun({
    sessionsByKeyRef, showNotice, checkpointWindowLayout, watchedRosterRef,
    setCoordinatorWorkspace, setCoordinatorWorkspaceRunId, setOpenTabSessions, selectTabSession,
    setSplitPinnedKeys, setSplitPaneCount, setWindowOrder, setWindowSplitTree, setWindowSurfaces,
    setWindowZoom, setWindowSurfacePeek, setFullscreenMode, setSplitFocusIndex, setFocusedPane,
  }, snapshot))

  // Herdr's everyday view: the lead's chat in the reader and teammates live
  // beside it. Each watched teammate becomes an open tab pinned to a split
  // pane, first in the order given (the panel passes attention order), so the
  // teammate that needs the user is the one that gets a pane when there are
  // more teammates than panes.
  const watchCoordinationAgentSessions = useStableEvent((agents: ProtocolAgent[]) => runWatchCoordinationAgentSessions({
    sessionsByKeyRef, selectedSessionKey, splitPinnedKeys, splitPaneCount, showNotice,
    setOpenTabSessions, setSplitPinnedKeys, setSplitPaneCount, setError, splitOrientation,
    mainContentHeight, readerAreaWidth, splitReaderShare,
  }, agents))

  // Desktop-notify a team event (run finished, teammate blocked) — the whole
  // point of a team is walking away while it works.
  const notifyTeamEvent = useStableEvent((title: string, body: string) => {
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.notifications !== false) {
      try {
        renderer.triggerNotification(toBmpSafe(body), toBmpSafe(`agent-viewer · ${title}`))
      } catch {
        // terminal doesn't support OSC notifications — silently ignore
      }
    }
  })

  // Interactive teammates notify on transitions, not on what a read already
  // held (the store baselines each conversation's first read). Herdr's rule for
  // quiet: the user is looking at that team AND the terminal is not known to be
  // blurred — focus is unknown until the terminal reports it, which counts as
  // focused so a terminal without focus reporting is not spammed.
  const terminalFocusedRef = useRef<boolean | null>(null)
  const applicationNotice = useStableEvent((text: string) => showNotice('info', text, 6000))
  const applicationServices = useMemo<PluginApplicationServices>(() => ({ activity: tuiActivityFeed, repository: { readGit: cwd => readGitSummaryCached(cwd, { maxAgeMs: 4_000 }), readProof: async (cwd, signal) => (await import('./shell/proofService')).tuiProof.read(cwd, signal) }, permissions: {
    respond: async (target, permissionId, response) => {
      await runTuiSessionAction({ sessionId: target.sessionId, provider: target.provider, providerInstanceId: target.providerInstanceId } as Session,
        { action: 'respondPermission', permissionId, response, provider: target.provider })
      // The ask is answered; drop it now rather than waiting for the next registry poll.
      setPendingPermissions(prev => prev.filter(entry => entry.id !== permissionId))
      setBackgroundPrompts(prev => prev.filter(entry => entry.id !== permissionId))
    },
    answer: async (target, permissionId, answers) => {
      await runTuiSessionAction({ sessionId: target.sessionId, provider: target.provider, providerInstanceId: target.providerInstanceId } as Session,
        { action: 'respondQuestion', permissionId, answers, provider: target.provider })
      setPendingPermissions(prev => prev.filter(entry => entry.id !== permissionId))
      setBackgroundPrompts(prev => prev.filter(entry => entry.id !== permissionId))
    },
  }, notifications: {
    ...tuiNotifications.service,
    notice: applicationNotice,
    desktop: notifyTeamEvent,
  }, focus: tuiFocus, ide: tuiIde }), [applicationNotice, notifyTeamEvent])
  const pendingAsksByKeyCell = useDerivedCell([backgroundPromptsCell], () => {
    const backgroundPrompts = backgroundPromptsCell.get()
    const byKey = new Map<string, PendingPermission[]>()
    for (const ask of [...pendingPermissions, ...backgroundPrompts]) {
      if (!ask.sessionId || !ask.provider) continue
      const key = sessionKey({ sessionId: ask.sessionId, provider: ask.provider, providerInstanceId: ask.providerInstanceId } as Session)
      const list = byKey.get(key) ?? []
      if (!list.some(entry => entry.id === ask.id)) byKey.set(key, [...list, ask])
    }
    return byKey
  }, [pendingPermissions])
  const { publish: publishApplicationActivity, observesActivity } = useApplicationPlugins('tui', tuiApplicationPlugins, applicationServices)
  const activitySessionsCell = useDerivedCell([runningSessionsCell, waitingSessionsCell, viewerAttentionNotesCell], () => {
    const runningSessions = runningSessionsCell.get(), waitingSessions = waitingSessionsCell.get(), viewerAttentionNotes = viewerAttentionNotesCell.get()
    if (!runningRegistryReady || !observesActivity) return null
    // A turn in another workspace may be in neither this listing nor these tabs: it is named from that
    // workspace's open sessions, and failing that by the registry's own reference, so it can still be opened.
    const listed = new Map([...otherWorkspaceOpenSessions, ...openTabSessions, ...sessions].map(session => [sessionKey(session), { key: sessionKey(session), title: formatSessionTitle(session), cwd: session.cwd ?? null as string | null, target: { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId } }]))
    for (const ref of [...runningSessions, ...waitingSessions, ...viewerAttentionNotes]) {
      const key = sessionKey(ref)
      if (!listed.has(key)) listed.set(key, { key, title: '', cwd: null, target: { provider: ref.provider ?? 'claude', providerInstanceId: ref.providerInstanceId, sessionId: ref.sessionId } })
    }
    // Focus and selection publish independently of session metadata.
    // Freeze once so observers can reuse the same immutable catalogue.
    return freezeActivitySessions([...listed.values()])
  }, [runningRegistryReady, observesActivity, sessions, openTabSessions, otherWorkspaceOpenSessions])
  useCellEffect([activitySessionsCell, sidebarSessionActivityCell, pendingAsksByKeyCell], () => {
    const activitySessions = activitySessionsCell.get(), sidebarSessionActivity = sidebarSessionActivityCell.get(), pendingAsksByKey = pendingAsksByKeyCell.get(), waitingSessions = waitingSessionsCell.get()
    if (!activitySessions) return
    const publish = () => publishApplicationActivity({
      now: Date.now(), activity: sidebarSessionActivity,
      sessions: activitySessions,
      selectedKey: selectedSessionKey, focused: terminalFocusedRef.current,
      cwd: gitRepoCwd || workspaceCwd || null, pending: pendingAsksByKey, teams: teamAttention,
      waiting: pluginWaiting(waitingSessions),
      started: new Map([...runningRegistryByKeyRef.current].flatMap(([key, entry]) => entry.startedAt ? [[key, entry.startedAt] as const] : [])),
    })
    publish()
    // Coming back to the terminal is seeing the conversation in front of you.
    const focused = () => { terminalFocusedRef.current = true; publish() }
    renderer.on('focus', focused)
    // Running times and long-turn rows move with the clock, not with any state here.
    const timer = sidebarSessionActivity.size ? setInterval(publish, 30_000) : undefined
    return () => { renderer.off('focus', focused); clearInterval(timer) }
  }, [selectedSessionKey, publishApplicationActivity, teamAttention, gitRepoCwd, workspaceCwd])

  useEffect(() => runRendererListenersEffect({
    terminalFocusedRef, renderer, showNotice, notifyTeamEvent,
  }), [renderer])

  // Watch active runs started this session: notify on terminal status and on
  // newly blocked teammates, then drop finished runs from the watch list.
  useCellEffect([coordWatchIdsCell], () => runCoordWatchEffect({
    coordWatchIds: coordWatchIdsCell.get(), coordWatchStateRef, setCoordWatchIds, showNotice, notifyTeamEvent,
  }))

  // Palette actions resolve the latest run on demand — the interactive board
  // (CoordinationPopover) has its own run-scoped stop/cleanup keys.
  const stopActiveCoordinatedRun = useStableEvent(async () => {
    const coordinationActionBusy = coordinationActionBusyCell.get()
    if (coordinationActionBusy) return
    setCoordinationActionBusy(true)
    try {
      const runs = await listTuiProtocolRuns(1)
      const runId = runs[0]?.id
      if (!runId) {
        showNotice('info', 'No coordinated run to stop', 3000)
        return
      }
      await stopTuiProtocolRun(runId)
      showNotice('info', 'Stopped coordinated run', 4000)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to stop coordinated run')
    } finally {
      setCoordinationActionBusy(false)
    }
  })

  const cleanupCompletedCoordinatedRunWorktrees = useStableEvent(async () => {
    const coordinationActionBusy = coordinationActionBusyCell.get()
    if (coordinationActionBusy) return
    setCoordinationActionBusy(true)
    try {
      const runs = await listTuiProtocolRuns(1)
      const runId = runs[0]?.id
      if (!runId) {
        showNotice('info', 'No coordinated run to clean up', 3000)
        return
      }
      const result = await cleanupTuiProtocolRunWorktrees(runId)
      const removed = result.results.filter((entry) => entry.status === 'removed').length
      const skipped = result.results.filter((entry) => entry.status === 'skipped').length
      const failed = result.results.filter((entry) => entry.status === 'failed').length
      showNotice('info', `Cleaned ${removed} worktree${removed === 1 ? '' : 's'}${skipped || failed ? ` · skipped ${skipped} · failed ${failed}` : ''}`, 5000)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to clean up worktrees')
    } finally {
      setCoordinationActionBusy(false)
    }
  })

  // Reset picker state whenever the active question prompt changes.
  useEffect(() => {
    const active = pendingPermissions[0]
    const qid = active?.questions && active.questions.length > 0 ? active.id : null
    if (questionPermissionIdRef.current !== qid) {
      questionPermissionIdRef.current = qid
      const initial = initialQuestionState(active?.questions ?? [])
      setQuestionSelections(initial.selections)
      setQuestionFreeformAnswers(initial.freeformAnswers)
      setQuestionFreeformEditing(false)
      setQuestionFocusIndex(0)
      setQuestionOptionIndex(0)
    }
  }, [pendingPermissions])

  // The inline editor on a rail row renames a session, or (from the menu's Add tags) edits its tags.
  const renameModeRef = useRef<'title' | 'tag'>('title')
  // Closing the editor any way (Escape included) returns it to renaming, so ⌃R never saves tags.
  useCellEffect([renameSessionKeyCell], () => { const renameSessionKey = renameSessionKeyCell.get(); if (!renameSessionKey) renameModeRef.current = 'title' })
  const commitTags = async () => {
    const renameSessionKey = renameSessionKeyCell.get(), renameDraft = renameDraftCell.get()
    const key = renameSessionKey
    const target = key ? sessions.find((session) => sessionKey(session) === key) : null
    const tag = serializeSessionTags(parseSessionTagInput(renameDraft))
    renameModeRef.current = 'title'
    setRenameSessionKey(null)
    setRenameDraft('')
    if (!target || (tag ?? null) === (target.tag ?? null)) return
    setSessions((current) => current.map((session) => sessionKey(session) === key ? { ...session, tag: tag ?? undefined } : session))
    try {
      await patchTuiSession(target, { tag })
      showNotice('info', tag ? `Tagged ${parseStoredSessionTags(tag).map((value) => `#${value}`).join(' ')}` : 'Tags cleared')
    } catch (err) {
      setSessions((current) => current.map((session) => sessionKey(session) === key ? { ...session, tag: target.tag } : session))
      showNotice('error', err instanceof Error ? err.message : 'Failed to save the tags')
    }
  }
  const commitRename = useStableEvent(async () => renameModeRef.current === 'tag' ? commitTags() : runCommitRename({
    renameSessionKey: renameSessionKeyCell.get(), selectedSession, renameDraft: renameDraftCell.get(), setRenameSessionKey, setRenameDraft,
    setSessions, setOpenTabSessions, setSessionDetail, sessionDetailCacheRef, refreshSessions,
    provider,
  }))

  // Build the sidebar row elements once per relevant-state change instead of
  // on every App render. The per-row formatting (fitText/timeAgo/joinMeta/
  // formatSessionTitle/getProviderAccent) is O(sessions) and previously re-ran
  // on every 2s poll, keystroke, and live-stream RAF flush; a stable element
  // array also lets OpenTUI's reconciler bail on the whole subtree when nothing
  // here changed. `timeAgo` output refreshes whenever sidebarEntries does (the
  // 5s sessions poll produces a new array), which is frequent enough.
  const firstSidebarEntryKeyCell = useDerivedCell([sidebarEntriesCell], () => sidebarEntriesCell.get()[0]?.key ?? null, [])
  const pinnedTabs = usePinnedTabs()
  const pinnedTabsRowOption = usePinnedTabsRow()
  const sessionInsightsOn = !useDisabledPlugins().has('session-insights')
  const tabManagerPluginOn = !useDisabledPlugins().has('tab-manager')
  const coordinatorRunGoals = useSyncExternalStore(subscribeCoordinatorRunGoals, getCoordinatorRunGoals)
  useEffect(() => {
    const ids = sessions.flatMap(session => parseCoordinatorSessionTitle(session.customTitle ?? session.summary ?? '')?.runId ?? [])
    if (ids.length > 0) void requestCoordinatorRunGoals([...new Set(ids)])
  }, [sessions])
  // Which rail rows are open: in a tab in this workspace, or only in another.
  // The cursor row is on screen and marks itself, so browsing the rail does not rebuild every row.
  const openSessionMarks = useMemo(() => {
    const marks = new Map<string, 'here' | 'elsewhere'>()
    for (const session of otherWorkspaceOpenSessions) marks.set(sessionKey(session), 'elsewhere')
    for (const session of openTabSessions) marks.set(sessionKey(session), 'here')
    return marks
  }, [otherWorkspaceOpenSessions, openTabSessions])
  const railExplorer = viewSpec.railStyle === 'explorer'
  const railBadgesCell = useDerivedCell([activeRailSessionsCell, sidebarSessionActivityCell], (): RailBadges => {
    const activeRailSessions = activeRailSessionsCell.get(), sidebarSessionActivity = sidebarSessionActivityCell.get()
    if (!railSectionsOn) return {}
    const count = (value: number, urgent = false) => value ? { text: value > 99 ? '99+' : String(value), urgent } : undefined
    const needsYou = activeRailSessions.some(session => sidebarSessionActivity.get(sessionKey(session)) === 'needs-input')
    const teamWaiting = [...teamAttention.values()].reduce((total, team) => total + team.waiting, 0)
    return { open: count(openTabSessions.length), active: count(activeRailSessions.length, needsYou), coordinator: count(teamWaiting, true) }
  }, [railSectionsOn, openTabSessions, teamAttention])
  // Each project heading's name as its directory spells it, and whether anything in it (folded or not) is busy.
  const explorerFoldersCell = useDerivedCell([sidebarEntriesCell, sidebarFilteredSessionsCell, sidebarSessionActivityCell], () => {
    const sidebarFilteredSessions = sidebarFilteredSessionsCell.get(), sidebarSessionActivity = sidebarSessionActivityCell.get()
    if (!railExplorer) return undefined
    const folders = new Map<string, { name: string | null; active: boolean }>()
    for (const session of sidebarFilteredSessions) {
      const key = sidebarFolderBySessionRef.current.get(`session:${sessionKey(session)}`)
      if (!key) continue
      const activity = sidebarSessionActivity.get(sessionKey(session))
      const folder = folders.get(key) ?? { name: formatSessionProject(session), active: false }
      if (activity === 'running' || activity === 'needs-input') folder.active = true
      folders.set(key, folder)
    }
    return folders
  }, [railExplorer])
  // Judged over everything listed (folded rows and open tabs too), so folding never changes how rows read.
  const explorerBadgesCell = useDerivedCell([sidebarFilteredSessionsCell], () => railExplorer && hasMixedProviders([...sidebarFilteredSessionsCell.get(), ...openTabSessions]), [railExplorer, openTabSessions])
  const explorerOpenCollapsedCell = useWorkspaceCell('explorerOpenSessionsCollapsed', false), setExplorerOpenCollapsed = explorerOpenCollapsedCell.set
  const buildSidebarRowCell = useDerivedCell([sidebarEntriesCell, explorerBadgesCell, explorerFoldersCell, collapsedSubagentSetCell, childrenByParentIdCell, firstSidebarEntryKeyCell, renameSessionKeyCell, renameDraftCell, isLiftedFromOtherSpaceCell, sidebarSessionActivityCell, recentlyWrittenKeysCell], () => (entry: SidebarEntry, selected: boolean) => runBuildSidebarRow({
    pinnedSessionKeys: sidebarPinnedKeys, toggleSessionPin: toggleSidebarPin, sessionInsightsOn, toggleDateGroup, coordinatorRunGoals, sidebarEntries: sidebarEntriesCell.get(), sidebarInnerWidth, firstSidebarEntryKey: firstSidebarEntryKeyCell.get(), theme: railTheme, iconSet: railIconSet, railGlyphs, sidebarSessionActivity: sidebarSessionActivityCell.get(),
    explorer: explorerFoldersCell.get(), explorerBadges: explorerBadgesCell.get(), openSessionMarks, showProviderInSessionRows, selectSidebarSession: openRailSession, setSidebarSubagentCursor, isLiftedFromOtherSpace: isLiftedFromOtherSpaceCell.get(),
    setSubagentTranscriptSelection, setPluginOverlay, recentlyWrittenKeys: recentlyWrittenKeysCell.get(), teamAttention, beadMarks, density,
    renameSessionKey: renameSessionKeyCell.get(), childrenByParentId: childrenByParentIdCell.get(), splitPaneActions, sessionDragHandlers, renameDraft: renameDraftCell.get(),
    setRenameDraft, commitRename, toggleSidebarSubagents, collapsedSubagentSet: collapsedSubagentSetCell.get(),
  }, entry, selected), [openSessionMarks, sidebarPinnedKeys, toggleSidebarPin, sessionInsightsOn, coordinatorRunGoals, toggleSidebarSubagents, railTheme, railIconSet, railGlyphs, density, sidebarInnerWidth, commitRename, openRailSession, showProviderInSessionRows, teamAttention, beadMarks, sessionDragHandlers, splitPaneActions])


  const revealSidebarRow = useRef<RevealRow | null>(null)
  const sidebarRowElementsCell = useDerivedCell([sidebarEntriesCell, sidebarSubagentCursorCell, highlightedSessionKeyCell, buildSidebarRowCell], () => {
    const sidebarEntries = sidebarEntriesCell.get(), sidebarSubagentCursor = sidebarSubagentCursorCell.get(), buildSidebarRow = buildSidebarRowCell.get()
    return <VirtualSidebarRows entries={sidebarEntries} selectedKey={sidebarSubagentCursor ?? highlightedSessionKeyCell.get()} build={buildSidebarRow}
      density={density} explorer={railExplorer} scroll={sidebarScrollRef} reveal={revealSidebarRow} />
  }, [density, railExplorer, sidebarScrollRef])

  // Stable scrollbar config objects so the two long-lived <scrollbox>
  // renderables don't see a fresh prop reference on every render.
  // The rail's thumb in its frame's border colour (lit when the rail has focus): visible, but quieter than the
  // selected row beside it. Transcript windows do the same with theirs.
  const sidebarFocused = effectiveFocus === 'sessions'
  const sidebarScrollbarOptions = useMemo(
    () => ({ trackOptions: { foregroundColor: sidebarFocused ? theme.border2 : theme.border, backgroundColor: railTheme.surface } }),
    [sidebarFocused, theme.border2, theme.border, railTheme.surface],
  )
  const transcriptScrollbarOptions = useMemo(
    () => ({ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface2 } }),
    [theme.muted, theme.surface2],
  )
  const flushLiveText = useCallback(() => {
    liveTextFlushTimerRef.current = null
    const text = pendingLiveTextRef.current
    const session = liveTextTargetSessionRef.current
    if (!session) return
    setComposerLiveText(revealedText(text))
    setComposerLiveReasoning(pendingLiveReasoningRef.current)
  }, [liveTextFlushTimerRef, pendingLiveTextRef, liveTextTargetSessionRef, pendingLiveReasoningRef, setComposerLiveText, setComposerLiveReasoning])

  const composerViewActions = { setComposerDraft, setComposerMentionAttachments, setComposerPromptParts, setComposerMention, setComposerMentionResults, setComposerMentionDismissedStart, setComposerSlashIndex, setComposerSlashDismissed, setComposerHistoryIndex, setComposerHistoryOpen, setDraftBeforeHistory, setFollowTail, setPendingNewCount, setUnreadBoundaryKey, setHistoryIndex, setPermissionOptionIndex, setContextUsage, setSessionDetail, setTuiCopilotMode }
  const composerViewRefs = { textarea: composerTextareaRef, storage: composerDraftStorageKeyRef, attachments: composerMentionAttachmentsRef, parts: composerPromptPartsRef }
  const sendSessionComposerMessage = useStableEvent(async (draftOverride?: string, attachmentsOverride?: SendAttachment[], isRetry?: boolean, promptPartsOverride?: ComposerPromptPart[], retryTurnRequestId?: string) => runSendComposerMessage({
    composerTargetSessionRef, composerTargetSession, composerSessions, composerViewActions,
    composerViewRefs, showNotice, composerDraft, prepareComposerSubmission,
    composerMentionAttachments, composerPromptParts, composerPaneTargetKey,
    composerPreparingTargetKeyRef, composerSendState, reattachedRunningRef,
    commitQueuedComposerSends, queuedComposerSendsRef, sendComposerMessage, runTuiLocalCommand,
    canUseChannelBridge, selectedSessionTarget, routeComposerToBridgeRef, lastBridgeChatIdRef,
    setBridgeTranscriptEntries, canUseIdeBridge, routeComposerToIdeRef, composerAbortRef,
    composerRetryTimerRef, activeComposerTurnRequestIdRef, setSteeredSendNotice,
    steeredEchoCounterRef, steeredComposerSendsRef, setLiveTranscriptMessages,
    composerRetryCountRef, composerTurnProducedOutputRef, writeWorkspaceDraft,
    activeComposerSendCleanupRef, setComposerSendState, setComposerSendStartedAt,
    setComposerWaitingSeed, setComposerError, flushLiveText, pendingLiveTextRef,
    pendingLiveReasoningRef, liveTextTargetSessionRef, liveTextFlushTimerRef, setComposerLiveText,
    setComposerLiveReasoning, setComposerThinkingTokens, setLivePromptSuggestion, setLiveStatus,
    setLiveSubagentText, setLiveOutputTokens, setLiveToolActivities, setPendingPermissions,
    markSessionRunning, ownedTurnKeyRef, setComposerActivitySessionKey, selectedSessionKeyRef,
    sessionDetail, sessionDetailCacheRef, liveTranscriptBaselineRef, liveToolIndexesRef,
    liveToolInputJsonRef, setLocalCommandOutputs, tuiModelOverride: tuiModelOverrideCell.get(), taskBudgetTokens: taskBudgetTokensCell.get(),
    composerEnableWorkflow: composerEnableWorkflowCell.get(), composerFastMode: composerFastModeCell.get(), tuiOpenCodeAgent: tuiOpenCodeAgentCell.get(), tuiEffort: tuiEffortCell.get(), tuiCopilotMode: tuiCopilotModeCell.get(),
    composerCopilotContextTier: composerCopilotContextTierCell.get(), composerPermissionMode: composerPermissionModeCell.get(), composerCopilotPermissionMode: composerCopilotPermissionModeCell.get(),
    tuiAddedDirsByKey: tuiAddedDirsByKeyCell.get(), tuiCodexModeByKey: tuiCodexModeByKeyCell.get(), composerCodexApproval: composerCodexApprovalCell.get(), sessionContextUsageCacheRef,
    tuiPermissionModeByKeyRef, setTuiPermissionModeByKey, setOpenTabSessions, setSessions,
    setComposerPaneTargetKey, setSelectedSessionKey, setComposerLiveTodos, openModelPicker,
    setTuiModelOverride, openCreatedSession, setComposerLiveSlashCommands, reattachedRunningKeyRef,
    setReattachedRunning, setSentHistory, setInterruptPressActive, interruptPressTimeoutRef,
    setAwaitingPersistedTurn, refreshSessions, provider, refreshSelectedSessionDetail, renderer,
    composerInterruptPendingRef, readWorkspaceDraft, writeWorkspaceDraftParts,
    readWorkspaceDraftParts, restoreComposerPromptPartExtmarks, clearSessionRunning,
    exitInProgressRef,
  }, draftOverride, attachmentsOverride, isRetry, promptPartsOverride, retryTurnRequestId))
  // The composer's targets are terminals while this is non-empty: the prompt goes
  // to each of those shells instead of a session, and none of the session
  // machinery (turn stream, permissions, queue) is involved.
  type ComposerTerminalTarget = { id: string; name: string }
  const composerTerminalTargetsCell = useCell<ComposerTerminalTarget[]>([]), setComposerTerminalTargets = composerTerminalTargetsCell.set
  const sendComposerMessage = useStableEvent(async (draftOverride?: string, attachmentsOverride?: SendAttachment[], isRetry?: boolean, promptPartsOverride?: ComposerPromptPart[], retryTurnRequestId?: string) => {
    const composerTerminalTargets = composerTerminalTargetsCell.get()
    if (!isRetry && composerTargetSession) {
      const draft = draftOverride ?? composerTextareaRef.current?.plainText ?? composerDraftRef.current
      const localCommand = matchPluginComposerSlashCommand(draft, 'tui', composerTargetSession.provider ?? 'claude')
      if (localCommand) { runPluginCommand(localCommand, composerTargetSession, pluginComposerSlashInput(localCommand, draft)); return }
    }
    let targets = composerTerminalTargets
    let text = (draftOverride ?? composerDraft).trim()
    // Leading @handles address terminals for this prompt alone, whatever the composer targets.
    if (text.startsWith('@') && !isRetry) {
      const addressed = parseTerminalAddressing(text, await listComposerTerminals())
      if (addressed) { targets = addressed.targets; text = addressed.text }
    }
    if (targets.length === 0) return sendSessionComposerMessage(draftOverride, attachmentsOverride, isRetry, promptPartsOverride, retryTurnRequestId)
    const clearDraft = () => { setComposerDraft(''); if (composerDraftStorageKeyRef.current) writeWorkspaceDraft(composerDraftStorageKeyRef.current, '') }
    // Each target is judged on its own state: one may be blocked, another working.
    const outcomes = await Promise.all(targets.map(async (target): Promise<{ target: ComposerTerminalTarget; ok: boolean; what: string }> => {
      const state = await readTerminalAgentState(target.id)
      if (state === 'blocked') {
        const bytes = terminalAnswerBytes(text)
        if (bytes === null) return { target, ok: false, what: 'is waiting on an answer · 1-9, y or n, or Enter for the default' }
        const answered = await sendTerminalAnswer(target.id, bytes)
        return { target, ok: answered.ok, what: answered.ok ? 'answered' : answered.error }
      }
      if (!text) return { target, ok: false, what: 'nothing to send' }
      if (state === 'working') {
        const position = queueTerminalPrompt(target.id, text, (result) => showNotice(result.ok ? 'info' : 'error', result.ok ? `Sent to ${target.name} · it finished its turn` : result.error))
        return { target, ok: true, what: `queued${position > 1 ? ` (${position})` : ''} until idle` }
      }
      const result = await sendTerminalPrompt(target.id, text)
      return { target, ok: result.ok, what: result.ok ? 'sent' : result.error }
    }))
    if (outcomes.some(outcome => outcome.ok)) clearDraft()
    const summary = outcomes.length === 1
      ? `${outcomes[0]!.target.name} ${outcomes[0]!.what}`
      : outcomes.map(outcome => `${outcome.target.name}: ${outcome.what}`).join(' · ')
    showNotice(outcomes.every(outcome => outcome.ok) ? 'info' : outcomes.some(outcome => outcome.ok) ? 'info' : 'error', summary)
  })
  const openComposerTargetMenu = useStableEvent(async (point?: { x: number; y: number }) => {
    const composerTerminalTargets = composerTerminalTargetsCell.get()
    const terminals = await listComposerTerminals()
    const glyph = (state: string | null) => state === 'working' ? '●' : state === 'blocked' ? '▲' : state === 'idle' ? '○' : state === 'done' ? '✓' : ' '
    const current = composerTerminalTargets
    const at = point ?? { x: Math.max(0, Math.floor(width / 3)), y: Math.max(1, height - 12) }
    const reopen = () => { void openComposerTargetMenu(at) }
    const queuedCount = current.reduce((total, target) => total + queuedTerminalPromptCount(target.id), 0)
    const items = [
      { label: `${current.length === 0 ? '✓' : ' '} A session — the selected one`, run: () => { cancelQueuedTerminalPrompts(); setComposerTerminalTargets([]) } },
      ...terminals.map(terminal => {
        const on = current.some(target => target.id === terminal.id)
        return {
          label: `${on ? '✓' : ' '} ${glyph(terminal.agentState)} ${terminal.name} @${terminalHandle(terminal.name)}${terminal.agent ? ` · ${terminal.agent}${terminal.agentState ? ` ${terminal.agentState}` : ''}` : ''}`,
          // Picking toggles, so several terminals can be addressed at once.
          run: () => { setComposerTerminalTargets(list => on ? list.filter(target => target.id !== terminal.id) : [...list, { id: terminal.id, name: terminal.name }]); setFocusedPane('messages'); setTimeout(reopen, 0) },
        }
      }),
    ]
    if (terminals.length === 0) items.push({ label: '  No terminal is open · o in the Terminal tab starts one', run: () => {} })
    if (queuedCount > 0) items.push(
      { label: `  Send ${queuedCount} queued now`, run: () => { for (const target of current) void releaseQueuedTerminalPrompts(target.id) } },
      { label: `  Cancel ${queuedCount} queued`, run: () => { cancelQueuedTerminalPrompts() } },
    )
    setContextMenu({ x: at.x, y: at.y, title: current.length > 1 ? `Composer sends to ${current.length} terminals` : 'Composer sends to', items })
  })

  // Flush queued prompt once the active turn lands (CLI-style queueing).
  // Gate on === 'idle' (not !== 'sending'): the prior turn can settle into
  // 'error', and auto-firing a queued follow-up after a failed turn is a
  // surprise-send. On error we clear the queue (see the error branch above),
  // so the only state that reaches here with a queued send is a clean idle.
  useEffect(() => runQueuedSendDrainEffect({
    activeQueuedComposerSends, runningRegistryReady, composerSendState, composerAbortRef,
    composerRetryTimerRef, reattachedRunning, composerTargetTurnKnownRunning,
    queuedComposerSendsRef, commitQueuedComposerSends, sendComposerMessage,
  }), [activeQueuedComposerSends, composerSendState, composerTargetTurnKnownRunning, reattachedRunning, runningRegistryReady, sendComposerMessage])

  // Reattach to turns this composer doesn't own a stream for. In-process the
  // running registry is a cheap synchronous read; remotely attached it's the
  // daemon's /api/sessions/running (same shape). Reconcile sidebar running
  // marks for every live session, flag the selected session as reattached
  // when its turn runs unowned, and re-surface any pending Claude prompts the
  // turn is blocked on (the stream that delivered them is gone after a stream
  // death; answering still resolves them server-side by id).
  const registryPollInFlightRef = useRef(false)
  const runningRegistryByKeyRef = useRef(new Map<string, RunningRegistryEntry>())
  const reconcileSelectedRunningRegistry = useCallback((runningByKey: Map<string, RunningRegistryEntry>, ownedKey: string | null) => runReconcileSelectedRunningRegistry({
    selectedSessionKeyRef, ownsComposerStream, awaitingPersistedTurnRef, reattachedRunningKeyRef,
    setReattachedRunning, setPendingPermissions, sessionsByKeyRef,
  }, runningByKey, ownedKey), [])
  useEffect(() => runRunningRegistryEffect({
    registryPollInFlightRef, setRunningRegistryReady, setWaitingSessions, setViewerAttentionNotes,
    runningRegistryByKeyRef, composerAbortRef, ownedTurnKeyRef, ownsComposerStream,
    reattachMarksRef, markSessionRunning, clearSessionRunning, selectedSessionKeyRef,
    recordAttentionTurnDone, setBackgroundPrompts, attentionNotifiedRef, notifyAttention,
    reconcileSelectedRunningRegistry,
  }), [markSessionRunning, clearSessionRunning, reconcileSelectedRunningRegistry])

  useEffect(() => {
    reconcileSelectedRunningRegistry(
      runningRegistryByKeyRef.current,
      composerAbortRef.current ? ownedTurnKeyRef.current : null,
    )
  }, [reconcileSelectedRunningRegistry, selectedSessionKey])

  // Pull the most-recently queued message back into the composer to edit it
  // (cancels that one send). Any current draft is preserved by prepending it,
  // mirroring the interrupt-restore ordering. Attachments restore too.
  const popNewestQueuedComposerSend = useStableEvent(() => {
    const targetKey = composerTargetSessionIdentity
    const queue = selectComposerQueueTarget(queuedComposerSendsRef.current, targetKey)
    if (queue.length === 0) return
    const item = queue[queue.length - 1]!
    commitQueuedComposerSends(removeComposerQueueItem(queuedComposerSendsRef.current, item.id))
    const currentDraft = (composerTextareaRef.current?.plainText ?? composerDraft).trim()
    const restored = [currentDraft, item.text].filter(Boolean).join('\n\n')
    const restoredAttachments = mergeComposerAttachments(composerMentionAttachmentsRef.current, item.attachments)
    const restoredParts = [...item.promptParts, ...composerPromptPartsRef.current]
    composerTextareaRef.current?.setText(restored)
    setComposerDraft(restored)
    composerMentionAttachmentsRef.current = restoredAttachments
    composerPromptPartsRef.current = restoredParts
    setComposerMentionAttachments(restoredAttachments)
    setComposerPromptParts(restoredParts)
    restoreComposerPromptPartExtmarks(restoredParts, restored)
    setComposerActive(true)
  })

  // Cancel every queued message at once without firing any of them.
  const clearQueuedComposerSends = useStableEvent(() => {
    const targetKey = composerTargetSessionIdentity
    if (!targetKey || !queuedComposerSendsRef.current.some((entry) => entry.targetKey === targetKey)) return
    commitQueuedComposerSends(clearComposerQueueTarget(queuedComposerSendsRef.current, targetKey))
  })

  useEffect(() => runThemeFollowEffect({
    sessionRequestRef,
    showNotice, themeSlotsRef, themeFollowsTerminalRef, setThemeFollowsTerminal, renderer,
    setThemeMode, workspaceContext, provider, providerInstanceId, providerInstanceIdRef,
    setProviderInstanceId, setProviderInstances, setProvider, setRailVisible, setFocusMode,
    setStickyHeaders, setLightweightWindows, setShowBorders, setDensity, setDiffLayout, setTranscriptView,
    setTranscriptWidth, setTabsEnabled, setTabOrientation, setSidebarSort, setHideScratch,
    setSidebarWidthPreference, setShowToolCalls, setVelocityScrollEnabled, setSplitPaneCount,
    setSplitOrientation, setSplitReaderShare, setFocusedPane, refreshSessions, setError,
    setLoadingSessions, setBootstrapped,
  }), [refreshSessions])

  // Ready once the session list is in and the selected transcript is on screen.
  // The short hold covers the list arriving a commit after loading ends.
  const startupFailed = useDerived([errorCell], () => Boolean(errorCell.get()))
  const startupSettled = bootstrapped && !loadingSessions && (startupFailed || !selectedSessionTarget || Boolean(selectedSession?.isPending)
    || Boolean(sessionDetail?.info && sessionKey(sessionDetail.info) === sessionKey(selectedSessionTarget)))
  useEffect(() => {
    if (!startupSettled) return
    const timer = setTimeout(markStartupReady, 80)
    return () => clearTimeout(timer)
  }, [startupSettled])

  useEffect(() => {
    if (!bootstrapped || !selectedSessionTarget || selectedSession?.isPending) return
    return loader.retainReader(selectedSessionTarget, density, showToolCalls)
  }, [bootstrapped, loader, selectedSessionTarget, selectedSession?.isPending, density, showToolCalls])

  useEffect(() => runSessionDetailLoadEffect({
    bootstrapped, selectedSessionTarget, selectedSession, setSessionDetail, setLoadingDetail,
    setError, navSelectStartRef, sessionsByKeyRef, loader, densityRef, showToolCallsRef,
    sessionDetailMtimeRef, sessionDetailCacheRef, awaitingPersistedTurnRef,
    liveTranscriptBaselineRef, refreshSelectedSessionDetail, browsedSessionOpenedRef,
  }), [bootstrapped, loader, refreshSelectedSessionDetail, selectedSession?.isPending, selectedSessionIdentity, selectedSessionTarget])

  // Close the nav-latency sample: this effect runs after the commit that put the
  // newly-selected session's transcript on screen, so it measures what the user
  // feels — keypress to new transcript visible.
  useEffect(() => {
    const pending = navSelectStartRef.current
    if (!pending || pending.key !== committedSessionKey) return
    if (navPaintedKeyRef.current === committedSessionKey) return
    navPaintedKeyRef.current = committedSessionKey
    navSelectStartRef.current = null
    const now = performance.now()
    const detailSet = navDetailSetAtRef.current
    if (detailSet?.key === committedSessionKey) noteTuiNavLatency('detail-to-paint', now - detailSet.at)
    noteTuiNavLatency('select-to-paint', now - pending.at)
  }, [committedSessionKey, sessionDetail])

  // Neighbour prefetch: once a session settles (committedSessionKey catches up
  // to the selection), warm the threading worker for the sessions around it in
  // sidebar order — nearest first, alternating below/above — so scrubbing one
  // step in either direction reads from warm worker caches instead of paying
  // the first-visit read, threading and formatting in full. Keyed on the
  // SETTLED key so it never fires mid-scrub, and
  // each step re-checks that no real open is (or is about to be) running —
  // the threading worker is serial, so a prefetch posted ahead of a real open
  // would delay it.
  useEffect(() => runOverlaySettleEffect({
    bootstrapped, committedSessionKey, sidebarSessionEntriesRef, foregroundLoadInFlightRef,
    pendingForegroundLoadRef, selectedSessionKeyRef, prefetchSessionDetail,
  }), [bootstrapped, committedSessionKey, prefetchSessionDetail])

  // Clear stale live todos on session switch
  useEffect(() => {
    setComposerLiveTodos((current) => current.length === 0 ? current : [])
  }, [selectedSessionIdentity])

  // Drafts follow the effective send target, not merely the primary reader.
  // A pane-targeted composer must never inherit or clear another session's
  // draft just because that session remains selected behind the overlay.
  useEffect(() => runDraftRestoreEffect({
    composerTargetSessionIdentity, composerDraftStorageKeyRef, composerTextareaRef,
    composerDraftRef, writeWorkspaceDraft, writeWorkspaceDraftParts, composerPromptPartsRef,
    setComposerMentionAttachments, readWorkspaceDraft, readWorkspaceDraftParts,
    setComposerPromptParts, setComposerDraft, restoreComposerPromptPartExtmarks,
  }), [composerTargetSessionIdentity])

  useEffect(() => {
    if (!pendingTranscriptDiffPrompt || composerTargetSessionIdentity !== pendingTranscriptDiffPrompt.target) return
    appendDiffCommentPromptToComposer(pendingTranscriptDiffPrompt.prompt)
    setPendingTranscriptDiffPrompt(null)
  }, [pendingTranscriptDiffPrompt, composerTargetSessionIdentity])

  // Persist the placeholder content with the draft whenever it changes.
  useEffect(() => {
    const key = composerDraftStorageKeyRef.current
    if (key) writeWorkspaceDraftParts(key, composerPromptParts)
  }, [composerPromptParts])

  useEffect(() => {
    if (selectedSession || sessions.length === 0) return
    // A closed reader leaves no selected session but keeps its key as the rail's cursor. Replacing
    // that key here overrode the focus-follow selection made in the same commit, and the closed
    // session was put straight back on screen; only a key that names no session needs a fallback.
    if (selectedSessionKey && sessions.some(session => sessionKey(session) === selectedSessionKey)) return
    setSelectedSessionKey(sessionKey(sessions[0]))
  }, [selectedSession, selectedSessionKey, sessions])

  useEffect(() => {
    if (!bootstrapped) return undefined
    let active = true
    const interval = setInterval(() => {
      if (!active || loadingSessions || providerSwitchRef.current) return
      void refreshSessions(provider, true, false, true)
    }, SESSION_REFRESH_MS)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [bootstrapped, loadingSessions, provider, refreshSessions])

  useEffect(() => runDetailRefreshIntervalEffect({
    bootstrapped, selectedSessionTarget, selectedSession, providerSwitchRef, composerActiveRef,
    composerDraftRef, searchModeRef, sessionSearchModeRef, refreshSelectedSessionDetail,
  }), [bootstrapped, refreshSelectedSessionDetail, selectedSession?.isPending, selectedSessionIdentity, selectedSessionTarget])


  useEffect(() => runTranscriptCursorEffect({
    committedSessionKey, tabReaderPositionsRef, setTranscriptCursorKey, setExpandedCardKeys,
    setCollapsedCardKeys, setFollowTail, setPendingNewCount, setUnreadBoundaryKey,
    setResumeMarkerKey, setSearchMode, setScrollbackExpanded, setSearchQuery, setSearchMatchIndex,
    restoredReaderStateRef, applyRestoredReaderState: () => { syncTranscriptScroll(); persistReaderState() }, workspaceId: engineeringLayout.active ? `${workspaceId}:engineering` : workspaceId,
  }), [committedSessionKey, engineeringLayout.active])

  useEffect(() => runExpansionResetEffect({
    transcriptCards, setExpandedCardKeys, setCollapsedCardKeys,
  }), [transcriptCards])

  const syncTranscriptScroll = useStableEvent(() => runTranscriptScrollSyncEffect({
    transcriptCards, previousTranscriptRef, committedSessionKey, setTranscriptCursorKey,
    setPendingNewCount, setUnreadBoundaryKey, restoredReaderState: restoredReaderStateRef.current, transcriptIndexByKey,
    visibleTranscriptCards, setFollowTail, setResumeMarkerKey, setComposerLiveTodos, followTail,
    readCursorIndex,
  }))
  useEffect(() => { syncTranscriptScroll() }, [
    followTail,
    committedSessionKey,
    transcriptCards,
    visibleTranscriptCards,
    transcriptIndexByKey,
  ])

  // Load bookmarks for the session whose transcript is actually displayed.
  // Keyed on the committed (debounced) session, not the live selection, so
  // scrubbing doesn't fire a fetch — and a stale resolve doesn't churn
  // bookmarkKeys (a transcriptChildren dep) while an older transcript shows.
  useEffect(() => {
    const target = transcriptSession
    if (!target) { setBookmarkKeys(keepEmpty); return }
    let cancelled = false
    void readTuiSessionBookmarkIds({ sessionId: target.sessionId, provider: target.provider } as Session)
      .then((ids) => { if (!cancelled) setBookmarkKeys((current) => sameKeys(current, ids) ? current : new Set(ids)) })
      .catch(() => { if (!cancelled) setBookmarkKeys(keepEmpty) })
    return () => { cancelled = true }
  }, [committedSessionKey])

  // Land on a bookmark target once its session transcript has loaded. Runs
  // after the cursor-reconcile effect above, so it wins the final cursor state.
  useEffect(() => {
    const pending = pendingBookmarkCursorRef.current
    if (!pending || pending.sessionKey !== selectedSessionKey) return
    const idx = transcriptIndexByKey.get(pending.uuid)
    if (idx === undefined || idx < 0) return
    pendingBookmarkCursorRef.current = null
    setTranscriptCursorKey(visibleTranscriptCards[idx].key)
    setFollowTail(false)
    setPendingNewCount(0)
    setUnreadBoundaryKey(null)
  }, [selectedSessionKey, visibleTranscriptCards, transcriptIndexByKey])


  // Saves the reader position, debounced. Run when its inputs change, and when
  // the cursor moves (the cursor is not root state, so it is subscribed to).
  const persistReaderState = useStableEvent(() => runPersistReaderState({
    readerStateWriteTimeoutRef, selectedSessionKey, restoredReaderState: restoredReaderStateRef.current, readTranscriptCursorKey,
    followTail, expandedKeysRevisionRef, collapsedKeysRevisionRef, readerStatePersistSignatureRef,
    transcriptCards, expandedCardKeys, collapsedCardKeys, workspaceId: engineeringLayout.active ? `${workspaceId}:engineering` : workspaceId, setError,
  }))
  useEffect(() => { persistReaderState() }, [
    collapsedCardKeys,
    expandedCardKeys,
    followTail,
    selectedSessionKey,
    transcriptCards,
  ])
  useEffect(() => {
    const unsubscribe = cursorRuntime.subscribe(engineeringLayout.active ? 'engineering:transcriptCursorKey' : 'transcriptCursorKey', persistReaderState)
    return () => {
      unsubscribe()
      if (readerStateWriteTimeoutRef.current) clearTimeout(readerStateWriteTimeoutRef.current)
    }
  }, [cursorRuntime, engineeringLayout.active])

  const activeSearchKeyCell = useDerivedCell([searchMatchesCell, searchMatchIndexCell],
    () => visibleTranscriptCards[searchMatchesCell.get()[searchMatchIndexCell.get()] ?? -1]?.key ?? null, [visibleTranscriptCards])
  useCellEffect([searchMatchesCell], () => {
    const searchMatches = searchMatchesCell.get()
    if (searchMatches.length === 0) {
      setSearchMatchIndex(0)
      return
    }
    setSearchMatchIndex((current) => clamp(current, 0, searchMatches.length - 1))
  })

  // Promote the currently-previewed session to a real open tab.
  // We use the full `selectedSession` object so tabs retain provider context
  // even when the user later switches to a different provider.
  const promotePreviewToTab = useStableEvent(() => {
    if (!selectedSession) return
    const key = sessionKey(selectedSession)
    setOpenTabSessions((current) => {
      if (current.some((s) => sessionKey(s) === key)) return current
      return [...current, selectedSession]
    })
  })

  // Entering the composer cancels an outgoing reader chord. A fresh Ctrl+B
  // while editing can still open the workspace switcher or window commands.
  useEffect(() => {
    const splitChordPending = splitChordPendingCell.get(), commandChordPending = commandChordPendingCell.get()
    if (!composerActive) return
    if (splitChordPending) setSplitChordPending(false)
    if (commandChordPending) setCommandChordPending(false)
  }, [composerActive])

  // Prefix chords allow time to read the pop-up. A dropped key event (remote
  // shell, terminal multiplexer, focus change) must not leave the next ordinary
  // key trapped as a command indefinitely.
  useCellEffect([commandChordPendingCell, splitChordPendingCell], () => {
    const splitChordPending = splitChordPendingCell.get(), commandChordPending = commandChordPendingCell.get()
    if (!splitChordPending && !commandChordPending) return
    const timeout = setTimeout(() => {
      setSplitChordPending(false)
      setCommandChordPending(false)
    }, CHORD_PENDING_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  })

  // Hesitate on a prefix and its keys appear on their own — the behaviour
  // which-key is named for, and the only part of the help that reaches someone
  // who does not already know `?` exists. It closes with the chord, so pressing
  // the key you were reaching for resolves the chord and takes the panel with
  // it; a self-revealed panel never consumes that key (see the dismiss branch).
  useCellEffect([commandChordPendingCell, splitChordPendingCell], () => {
    const splitChordPending = splitChordPendingCell.get(), commandChordPending = commandChordPendingCell.get()
    const pending = splitChordPending ? SPLIT_CHORD_MAP : commandChordPending ? COMMAND_CHORD_MAP : null
    if (!pending) {
      setChordHelp((current) => (current && !current.dismissOnKey ? null : current))
      return
    }
    const timeout = setTimeout(() => {
      // An overlay the user opened deliberately is left alone: it is already
      // showing what they asked for, and replacing it would reset its state.
      setChordHelp((current) => (current ? current : { map: pending, dismissOnKey: false }))
    }, CHORD_HELP_REVEAL_MS)
    return () => clearTimeout(timeout)
  })

  // Focus can outlive the pane that held it: closing a pane, a narrower
  // terminal, or a closed tab all shrink visibleSplitPaneCount. Opening the
  // composer also hands the keys back — the composer branch runs first, so a
  // pane left "focused" would only be a lie in the frame.
  useEffect(() => {
    if (splitFocusIndex === null) return
    // Leaving full screen hands the keys to the selected session's window.
    if (splitFocusIndex === FULLSCREEN_PANE_INDEX && !fullscreenMode) { focusReaderFromSplit(); return }
    const floatingFocused = splitFocusIndex === FLOATING_PANE_INDEX && floatingKey !== null
    const fullscreenFocused = splitFocusIndex === FULLSCREEN_PANE_INDEX && fullscreenMode
    if (composerActive || (splitFocusIndex >= visibleSplitPaneCount && !floatingFocused && !fullscreenFocused)) setSplitFocusIndex(null)
  }, [composerActive, floatingKey, splitFocusIndex, visibleSplitPaneCount, fullscreenMode])

  // Track the window area's real height. Reads after every commit (cheap
  // property read) and only setStates when it actually changed, so a resize
  // settles in one extra frame and idle renders don't loop.
  // No dependency list, deliberately: the area moves with the dock, the tab bar
  // and the status rows as well as with the terminal. Yoga lays out on the
  // frame after a commit, so the reading taken at commit can itself be one
  // layout behind; the timer picks up the settled value.
  useLayoutEffect(() => {
    const measure = () => {
      const area = (windowAreaRef.current?.height ?? 0) + (windowOverflowRef.current?.height ?? 0)
      if (area > 0) setMeasuredWindowAreaHeight((current) => (current === area ? current : area))
    }
    // Absolute split frames settle on the renderer's next layout pass;
    // measuring them synchronously feeds the previous geometry back into React.
    if (!treeGeometry) measure()
    const timer = setTimeout(measure, 50)
    return () => clearTimeout(timer)
  })


  useEffect(() => runComposerPreferredTargetEffect({
    composerPreferredTargetKey, selectedSessionKey, composerActive, composerPreparingTargetKey,
    newSessionModalOpen, worktreeModalOpen, setComposerPreferredTargetKey,
  }), [composerPreparingTargetKey, composerActive, composerPreferredTargetKey, newSessionModalOpen, selectedSessionKey, worktreeModalOpen])

  // Reconcile window pins against the open tabs:
  //   · a pin whose tab was closed is dropped (the previewed session excepted)
  //   · short lists fill from the remaining tabs in tab order
  useEffect(() => runSplitPinnedFillEffect({
    splitPaneCount, setSplitPinnedKeys, parkedWindowKeysRef, openTabSessions, selectedSessionKey: selectedSessionIdentity, previewWindowRef,
  }), [openTabSessions, selectedSessionIdentity, splitPaneCount])

  // New participants append once; gates/status polls never reorder or focus.
  // Explicitly closed panes stay closed on subsequent refreshes.
  const updateWatchedRoster = useStableEvent((watchedCoordinator: ProtocolRunSnapshot | null) => {
    if (!watchedCoordinator) { watchedRosterRef.current = null; return }
    const previous = watchedRosterRef.current
    if (!previous || previous.runId !== watchedCoordinator.run.id) {
      watchedRosterRef.current = { runId: watchedCoordinator.run.id, keys: new Set(planCoordinatorWorkspace(watchedCoordinator, sessionsByKeyRef.current).targets.map(target => target.sessionKey)) }
      return
    }
    const readable = planCoordinatorWorkspace(watchedCoordinator, sessionsByKeyRef.current).targets
    const added = readable.filter(target => !previous.keys.has(target.sessionKey))
    for (const target of readable) previous.keys.add(target.sessionKey)
    const targets = added.filter(target => target.sessionKey !== selectedSessionKey && !splitPinnedKeys.includes(target.sessionKey))
    if (!targets.length) return
    setOpenTabSessions(current => {
      const keys = new Set(current.map(sessionKey))
      return [...current, ...targets.filter(target => !keys.has(target.sessionKey)).map(target => target.session)]
    })
    setSplitPinnedKeys(current => [...current, ...targets.map(target => target.sessionKey)])
    setSplitPaneCount(current => current + targets.length)
  })
  useEffect(() => { updateWatchedRoster(watchedCoordinator) }, [watchedCoordinator])

  // Keep open-tab metadata in sync when the current provider's sessions list
  // refreshes (e.g. title updates from polling). Tabs for *other* providers
  // are left untouched — they retain whatever snapshot was captured when the
  // user last visited them.
  useEffect(() => runOpenTabsOrderEffect({
    sessions, setOpenTabSessions,
  }), [sessions])

  // Sync tab-select visual position when active tab changes
  useEffect(() => {
    if (!tabSelectRef.current || activeStripIndex < 0) return
    syncingTabSelectionRef.current = true
    // The strip holds the tabs after the pinned row's.
    try { tabSelectRef.current.setSelectedIndex(Math.max(activeStripIndex - pinnedRowCount, 0)) }
    finally { syncingTabSelectionRef.current = false }
  }, [activeStripIndex, showHorizontalTabs, pinnedRowCount])

  // Animate the running tabs' spinner IMPERATIVELY, through the renderable's
  // own setOptions. Driving it from state would re-render the root — and the
  // mounted transcript with it — ten times a second for a one-glyph change;
  // the root's render is the most expensive thing in this app (see the nav
  // perf notes). setOptions keeps the selected index and emits nothing, so
  // this cannot move the active tab.
  //
  // React owns the `options` prop, so a root render repaints the plain names;
  // the next tick puts the frame back. Applying one immediately is what keeps
  // that invisible.
  useEffect(() => runOptionsEffect({
    renderer, tabSelectRef, runningTabKeys, tabOptions, tabWidth: tabPaintWidth(tabDisplay.tabStyle, tabWidth), activity: tabDisplay.tabActivity, truncate: tabDisplay.tabTruncate,
  }), [runningTabKeys, tabOptions, showHorizontalTabs, tabWidth, tabDisplay.tabStyle, tabDisplay.tabActivity, tabDisplay.tabTruncate])

  useCellEffect([selectedSidebarEntryIndexCell, sidebarEntriesCell], () => {
    const sidebarEntries = sidebarEntriesCell.get(), selectedSidebarEntryIndex = selectedSidebarEntryIndexCell.get()
    const entry = sidebarEntries[selectedSidebarEntryIndex]
    if (!entry) return
    const prev = sidebarEntries[selectedSidebarEntryIndex - 1]
    const scrollKey = prev?.type === 'project' ? prev.key : entry.key
    const timer = setTimeout(() => {
      if (revealSidebarRow.current) return revealSidebarRow.current(selectedSidebarEntryIndex, prev?.type === 'project')
      sidebarScrollRef.current?.scrollChildIntoView(`sidebar:${scrollKey}`)
    }, 0)
    return () => clearTimeout(timer)
  })

  // When switching to a filtered/grouped transcript mode the cursor may be on a
  // hidden technical card. Snap it to the last visible card so navigation stays coherent.
  useEffect(() => {
    if (viewSpec.cardFilter !== 'prose' && !isStreamView && viewSpec.toolGrouping !== 'agents') return
    if (visibleTranscriptCards.length === 0) return
    const cursorKey = readTranscriptCursorKey()
    const isVisible = cursorKey
      ? visibleTranscriptCards.some((c) => c.key === cursorKey)
      : false
    if (!isVisible) {
      setTranscriptCursorKey(visibleTranscriptCards[visibleTranscriptCards.length - 1].key)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewSpec])
  const {
    footerSegmentsCell, composerStatusMessageCell, composerTargetMessage, composerIdleFooterHint,
    resizeSidebar, resizeTaskPanel, showNotice, toggleSelectedSessionSettled, openTurnCheckpoint,
  } = useFooterSegmentsGroup({
    composerActive, composerKeysTargetTurn, effectiveFocus, sidebarView, isScrollbackView,
    scrollbackExpandedCell, commandChordPendingCell, theme, splitChordPendingCell, attentionNeedsInputCount,
    width, statusBarInDock, composerDockTextareaWidth, splitFocusIndex, visibleComposerErrorCell,
    activeQueuedComposerSends, composerQueueDurableCell, visibleAwaitingPersistedTurn,
    embeddedComposer, turnRunningForComposer, steeredSendNoticeCell, visibleComposerSending,
    visibleLiveText, composerPaneTargetKey, composerTargetSession,
    composerAutoTargetingRunning, composerConfig, sentHistoryCell, sidebarWidth, maxSidebarWidth,
    setSidebarWidthPreference, setError, taskPanelOpen, taskPanelWidth, maxTaskPanelWidth,
    setTaskPanelExpanded, setTaskPanelWidth, selectedSession, setSessions, pendingInboxEditsRef,
    showSettled, gitRepoCwd, sessionDetail, setCheckpointFocusPrompt, setPluginOverlay,
  })
  useEffect(() => registerTurnSummaryOpener(openTurnCheckpoint), [])
  const openSubagentTranscript = useStableEvent((parent: Session, activity: SubagentActivity) => {
    if (!isPluginEnabled('subagents')) {
      showNotice('info', 'Sub-agents are off · turn them on in Plugins (⌃K palette)')
      return
    }
    setSubagentTranscriptSelection({ parent, agent: {
      agentId: activity.threadId, taskDescription: subagentName(activity.path), messageCount: 0,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, provider: parent.provider ?? 'codex',
    } })
    setPluginOverlay('subagents')
  })
  useEffect(() => registerSubagentRowOpener(openSubagentTranscript), [openSubagentTranscript])

  // Clicking a link in the transcript.
  //
  // `renderer.getLinkAt(x, y)` reads the link id out of the painted cell, so the
  // handler needs no idea which card or row was hit — the renderer already knows,
  // cell-precisely, which is why this is one handler rather than one per row.
  //
  // It fires on mouse UP and only when the pointer has not moved since the
  // press. Opening on mouse DOWN would hijack the start of a text selection that
  // happens to begin on a URL, and selecting a line containing a path is a far
  // more common thing to want than following it.
  const linkPressRef = useRef<{ x: number; y: number } | null>(null)
  const noteTranscriptLinkPress = useStableEvent((event: MouseEvent) => {
    linkPressRef.current = event.button === 0 ? { x: event.x, y: event.y } : null
  })
  const openCardAsyncQuestions = useStableEvent((session: Session, card: TuiTranscriptCard) => {
    if (!card.asyncQuestions?.length) return
    setAsyncQuestionPrompt({ id: `async:${card.key}`, sessionId: session.sessionId,
      provider: session.provider, providerInstanceId: session.providerInstanceId, asyncQuestion: true, title: 'Follow-up questions', questions: card.asyncQuestions })
  })
  const openTranscriptLinkAt = useStableEvent((event: MouseEvent, source: Session): boolean => {
    const press = linkPressRef.current
    linkPressRef.current = null
    if (event.button !== 0 || !press) return false
    if (press.x !== event.x || press.y !== event.y) return false
    const url = renderer.getLinkAt(event.x, event.y)
    if (!url) return false
    const target = parseTuiLinkTarget(url)
    if (!target) return false
    if (target.kind === 'codex-thread') {
      if (source.provider !== 'codex') return false
      openSessionAtMessage({ provider: 'codex', providerInstanceId: source.providerInstanceId ?? 'codex', sessionId: target.sessionId })
      return true
    }
    if (target.kind === 'url') {
      void openExternalUrl(target.url).catch((err) => {
        showNotice('error', err instanceof Error ? err.message : `Open this URL in a browser: ${target.url}`)
      })
      return true
    }
    // A file target opens in the project editor rather than externally — the
    // editor is already the TUI's file surface, and handing the path to the OS
    // would bounce the user out of the terminal.
    openEditorAt(target.path, target.line ?? null)
    return true
  })

  // SCROLLBACK folds with the mouse: a click on a folded tool row or group
  // expands it. Like a link it acts on mouse UP with the pointer unmoved, so a
  // drag is still a text selection. Folding again takes a click on the item's
  // first row only — an expanded diff has its own click targets below it.
  const openSelectedAsyncQuestionsOrFold = useStableEvent(() => {
    const cursorKey = readTranscriptCursorKey()
    const index = cursorKey ? transcriptIndexByKey.get(cursorKey) : undefined
    const card = index == null ? null : visibleTranscriptCards[index]
    if (card?.asyncQuestions?.length && selectedSession) {
      setAsyncQuestionPrompt({ id: `async:${card.key}`, sessionId: selectedSession.sessionId,
        provider: selectedSession.provider, providerInstanceId: selectedSession.providerInstanceId,
        asyncQuestion: true, title: 'Follow-up questions', questions: card.asyncQuestions })
    } else toggleExpansion('parent')
  })


  const toggleSurfacePanelPlacement = useStableEvent(() => {
    const next = surfacePanelPlacement === 'right' ? 'bottom' : 'right'
    setSurfacePanelPlacement(next)
    showNotice('info', next === 'bottom' ? 'Panel under the panes · | moves it back beside' : 'Panel beside the panes · | moves it under')
    if (!engineeringLayout.active) void writeTuiSurfacePanelPlacement(next).catch(() => {})
  })

  useEffect(() => runSurfacePlacementEffect({
    workspaceContext, setSurfacePanelPlacement, setSplitArrangement, setSplitReaderLast,
    setSplitSecondaryShare, setSplitBottomShare, setSplitWeights,
  }), [])

  const showToggleOutcome = useStableEvent((label: string, outcome: string | boolean) => {
    const state = typeof outcome === 'boolean' ? (outcome ? 'enabled' : 'disabled') : outcome
    showNotice('info', `${label} ${state}`, undefined, `toggle:${label}`)
  })

  const presentationReturnFocus = useWorkspaceRef<{ key: string | null; pane: PaneFocus; composer: boolean } | null>('presentationReturnFocus', null)
  const restoreWindowPresentation = useStableEvent(() => {
    const previous = presentationReturnFocus.current
    presentationReturnFocus.current = null
    setWindowPresentation(null)
    setWindowSurfacePeek(null)
    if (previous) {
      if (previous.key) {
        if (popoverTabs.includes(surfaceIdOfKey(previous.key))) setActivePopoverTab(surfaceIdOfKey(previous.key))
        const stack = windowStackFor(previous.key)
        const active = stack?.find(key => laidOutWindowKeys.has(key))
        if (active && active !== previous.key) commitWindowKeys(replaceWindowKey(shownFirstWindowKeys(), active, previous.key))
        const index = previous.key === floatingKey ? FLOATING_PANE_INDEX : orderedWindowKeys.indexOf(active ?? previous.key)
        setSplitFocusIndex(index >= 0 ? index : null)
        if (!isSurfaceWindowKey(previous.key) && openTabByKey.has(previous.key)) {
          setSelectedSessionKey(previous.key)
          setComposerPaneTargetKey(previous.key)
        }
      }
      setFocusedPane(previous.pane)
      setComposerActive(previous.composer)
    }
    showNotice('info', 'Layout restored')
  })
  const presentWindow = useStableEvent((mode: 'zoom' | 'fullscreen', target = presentationResolverRef.current()) => {
    if (!target) { showNotice('info', 'Focus a window first'); return }
    if (!windowPresentation) presentationReturnFocus.current = {
      key: presentationResolverRef.current(), pane: focusedPane, composer: composerActive,
    }
    setWindowSurfacePeek(null)
    setWindowPresentation({ mode, target })
    setFocusedPane('messages')
    setSplitChordPending(false)
    setCommandChordPending(false)
    setSessionSearchMode(false)
    if (isSurfaceWindowKey(target)) setComposerActive(false)
  })
  const toggleFullscreenMode = useStableEvent((forced?: boolean) => {
    if (forced === false || (forced === undefined && fullscreenMode)) restoreWindowPresentation()
    else presentWindow('fullscreen', windowPresentation?.target ?? presentationResolverRef.current())
  })

  const rememberComposerCursor = useCallback(() => {
    composerCursorOffsetRef.current = composerTextareaRef.current?.cursorOffset ?? null
  }, [])

  const openComposerWindow = useStableEvent(() => {
    rememberComposerCursor()
    setComposerActive(true)
    setComposerWindowOpen(true)
  })

  const toggleComposerWindow = useStableEvent(() => {
    rememberComposerCursor()
    setComposerActive(true)
    setComposerWindowOpen((open) => !open)
  })

  const toggleComposerHidden = useStableEvent(() => {
    const next = !composerHidden
    setComposerHidden(next)
    if (next) setComposerActive(false)
    showToggleOutcome('Composer', next ? 'hidden' : 'shown')
  })
  const {
    attachComposerImage, insertCompactPastedText, pasteFilePathToComposer,
    insertComposerTextAtCursor, voiceStatusCell, setVoiceStatus, voiceJob,
  } = useInsertComposerPasteMarkerGroup({
    composerTextareaRef, ensureComposerPastePartTypeId, setComposerDraft,
    composerDraftStorageKeyRef, writeWorkspaceDraft, setComposerHistoryOpen,
    setComposerHistoryIndex, composerPromptParts, setComposerMentionAttachments,
    setComposerPromptParts, showNotice, composerDraft, prepareComposerSubmission,
    composerMentionAttachments, composerTargetSession, selectedSession,
  })
  useEffect(() => () => {
    voiceJob.current?.controller.abort()
    voiceJob.current = null
    setVoiceStatus('')
  }, [composerTargetSession?.provider, composerTargetSession?.sessionId])
  const {
    toggleVoice, pasteTextToComposer, pasteSystemClipboardToComposer, stashComposerPrompt,
    popComposerStash, openComposerStashList, selectComposerStashEntry, commitComposerStashEntry,
  } = useToggleVoiceGroup({
    voiceJob, setVoiceStatus, setComposerActive, insertComposerTextAtCursor,
    pasteFilePathToComposer, insertCompactPastedText, attachComposerImage, showNotice,
    composerTextareaRef, setComposerDraft, setComposerMentionAttachments, setComposerPromptParts,
    setComposerMention, setComposerMentionResults, setComposerMentionDismissedStart,
    setComposerSlashIndex, setComposerSlashDismissed, setComposerHistoryOpen,
    setComposerHistoryIndex, setComposerStashOpen, setComposerStashIndex,
    composerDraftStorageKeyRef, writeWorkspaceDraft, setComposerStash, makeComposerSnapshot,
    composerStashCell, applyComposerSnapshot, composerStashIndex,
  })

  useSelectionHandler((selection) => {
    const text = selection.getSelectedText()
    if (!text.trim()) return
    terminalSelectionRef.current = { text, capturedAt: Date.now() }
    // Copy only after mouse-up. During a drag OpenTUI emits every intermediate
    // range, and spawning a Windows clipboard process for each frame makes
    // selection lag badly. Non-Windows terminals keep the OSC 52 path. Native
    // Windows deliberately avoids that renderer FFI path (opentui.dll has
    // faulted there), so use the host clipboard command instead; WSL uses the
    // same bridge when OSC 52 is unavailable. Text stays verbatim rather than
    // BMP-sanitized so selections keep their exact Unicode contents.
    const windowsClipboard = IS_WINDOWS || isWslRuntime()
    const destination = terminalSelectionCopyDestination({
      isDragging: selection.isDragging,
      nativeOscEnabled: NATIVE_OSC_ENABLED,
      osc52Supported: renderer.capabilities?.osc52 !== false,
      windowsClipboard,
    })
    if (destination === 'osc52') {
      // The native call can refuse (InvalidPhase while a frame is in flight); that
      // is a failed copy, not a reason to throw out of the mouse handler.
      let copied = false
      try { copied = renderer.copyToClipboardOSC52(text) } catch {}
      if (copied || !windowsClipboard) return
    }
    if (destination === 'host' || windowsClipboard) {
      // Keep the selection usable even if the automatic bridge fails: `y`
      // still retries through copySelectedMessage and reports the real error.
      void writeClipboard(text, renderer).catch(() => {})
    }
  })

  usePaste((event) => {
    const spacesMenuOpen = spacesMenuOpenCell.get(), windowSwitcherOpen = windowSwitcherOpenCell.get(), windowBroadcastOpen = windowBroadcastOpenCell.get()
    const questionFreeformEditing = questionFreeformEditingCell.get(), questionFocusIndex = questionFocusIndexCell.get()
    if (windowControlMode && pendingPermissions.length === 0) { event.preventDefault(); event.stopPropagation(); return }
    if (spacesMenuOpen || windowPickerOpen || windowSwitcherOpen || windowBroadcastOpen) return // the focused window input owns bracketed paste
    // A shell with the keyboard takes the paste too, bracketed if it asked.
    const pasteKey = { name: 'paste', ctrl: false, shift: false, sequence: Buffer.from(event.bytes).toString('utf8') }
    if (pendingPermissions.length === 0 && focusedWindowSurface && focusedWindowSurfaceKind && isPluginSurfaceId(focusedWindowSurfaceKind) && windowSurfaceCaptureRef.current.get(focusedWindowSurface) === 'terminal') {
      event.preventDefault()
      event.stopPropagation()
      windowSurfaceKeysRef.current.get(focusedWindowSurface)?.(pasteKey)
      return
    }
    const pastePanelKind = activeSurface(surfacePanel)?.kind
    if (pendingPermissions.length === 0 && surfacePluginKeyCaptureRef.current === 'terminal' && surfacePanelOpen && surfacePanelFocused && pastePanelKind && isPluginSurfaceId(pastePanelKind)) {
      event.preventDefault()
      event.stopPropagation()
      surfacePluginKeyRef.current?.(pasteKey)
      return
    }
    if (isInteractiveCoordinatorOpen()) {
      event.preventDefault()
      event.stopPropagation()
      if (!pasteImageMimeType(event.metadata?.mimeType) && !inferPastedImageMimeType(event.bytes)) {
        teammatesKeyHandlerRef.current?.({ name: 'paste', ctrl: false, shift: false, sequence: Buffer.from(event.bytes).toString('utf8') })
      }
      return
    }
    if (questionFreeformEditing) {
      const activePermission = pendingPermissions[0]
      const questions = activePermission?.questions ?? []
      const qi = Math.min(questionFocusIndex, questions.length - 1)
      const question = questions[qi]
      if (question?.allowFreeform) {
        event.preventDefault()
        event.stopPropagation()
        const text = Buffer.from(event.bytes).toString('utf8')
        setQuestionFreeformAnswers((prev) => ({ ...prev, [qi]: `${prev[qi] ?? ''}${text}` }))
        if (!question.multiSelect) setQuestionSelections((prev) => ({ ...prev, [qi]: [] }))
        return
      }
    }
    if (!composerActiveRef.current) return
    engageComposer()
    if (!composerTextareaRef.current) return
    const imageMimeType = pasteImageMimeType(event.metadata?.mimeType) ?? inferPastedImageMimeType(event.bytes)
    if (imageMimeType) {
      event.preventDefault()
      event.stopPropagation()
      attachComposerImage({
        data: Buffer.from(event.bytes).toString('base64'),
        mimeType: imageMimeType,
        displayName: pastedImageDisplayName(imageMimeType),
      })
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const text = Buffer.from(event.bytes).toString('utf8')
    void pasteTextToComposer(text)
  })
  const {
    copySelectedMessage, replySelectedMessage, toggleBookmarkForCursor, jumpToBookmark,
    toggleComposerBridgeRoute,
    toggleComposerIdeRoute, insertComposerPromptText, openSessionAtMessage, copyCliCommand,
    captureWindowLayout, windowHistoryCell, checkpointWindowLayout, restoreWindowSnapshot,
  } = useCopySelectedMessageGroup({
    terminalSelectionRef, renderer, showNotice, readCursorIndex, visibleTranscriptCards,
    composerTextareaRef, composerDraft, applyComposerSnapshot, composerMentionAttachments,
    composerPromptParts, setComposerActive, selectedSessionTarget, bookmarkKeysCell,
    setBookmarkKeys, readerTitle, jumpToTranscriptIndex,
    canUseChannelBridge, setRouteComposerToBridge, canUseIdeBridge,
    setRouteComposerToIde, insertComposerTextAtCursor, selectedSessionKeyRef, transcriptIndexByKey,
    pendingBookmarkCursorRef, setFocusedPane, selectTabSession, selectedSession, sessionDetail,
    splitArrangement, splitOrientation, splitReaderLast, splitReaderShare, splitSecondaryShare,
    splitBottomShare, splitWeights, reconciledSplitTree, splitPaneCount, splitPinnedKeys,
    windowSurfaces, windowOrder, popoverTabs, activePopoverTab, windowStacks, floatingWindow,
    windowSurfaceMeta, selectedSessionKey, windowZoom, fullscreenMode, windowPresentation,
    coordinatorWorkspaceRunId, coordinatorWorkspace, openTabSessions, splitFocusIndex,
    surfacePanel, surfacePanelOpen, windowResizeGroupRef, windowResizeCheckpointRef,
    setCoordinatorWorkspace, setCoordinatorWorkspaceRunId, liveWindowStacks, floatingKey,
    workspaceContext, setWindowSurfacePeek, setOpenTabSessions, setWorkspaceHasSession,
    setWorkspaceReaderSession, setSelectedSessionKey, setSplitPinnedKeys, setSplitPaneCount,
    setWindowSplitTree, setSplitArrangement, setSplitOrientation, setSplitReaderLast,
    setSplitReaderShare, setSplitSecondaryShare, setSplitBottomShare, setSplitWeights,
    setWindowSurfaces, setWindowOrder, setPopoverTabs, setActivePopoverTab, setWindowStacks,
    setFloatingWindow, setWindowSurfaceMeta, setWindowZoom, setFullscreenMode, setSplitFocusIndex,
    setSurfacePanel, setSurfacePanelOpen, setSurfacePanelFocused, setError, setWindowPresentation,
  })
  const undoWindowLayout = useStableEvent(() => {
    const windowHistory = windowHistoryCell.get()
    const previous = windowHistory.undo(captureWindowLayout())
    if (!previous) { showNotice('info', 'No window changes to undo'); return }
    restoreWindowSnapshot(previous)
    showNotice('info', 'Window change undone · Ctrl+B U to redo')
  })
  const redoWindowLayout = useStableEvent(() => {
    const windowHistory = windowHistoryCell.get()
    const next = windowHistory.redo(captureWindowLayout())
    if (!next) { showNotice('info', 'No window changes to redo'); return }
    restoreWindowSnapshot(next)
    showNotice('info', 'Window change redone')
  })
  const currentPaneTree = (): WindowSplitTree => reconciledSplitTree ?? {
    keys: orderedWindowKeys,
    root: splitTreeFromRects(windowLayoutRects(fittedWindows, { width: readerAreaWidth, height: windowAreaHeight, orientation: splitOrientation, readerLast: splitReaderLast }).map((rect, index) => ({ ...rect, slot: index - 1 }))),
  }
  const closedWindowsCell = useWorkspaceCell<Array<{ key: string; snapshot: ReturnType<typeof captureWindowLayout> }>>('closedWindows', [], false), setClosedWindows = closedWindowsCell.set
  const rememberClosedWindow = useStableEvent((key: string) => {
    setClosedWindows(previous => [...previous.slice(-19), { key, snapshot: captureWindowLayout() }])
  })
  const reopenClosedWindow = useStableEvent(() => runReopenClosedWindow({ isolatedView: engineeringLayout.active,
    closedWindows: closedWindowsCell.get(), showNotice, orderedWindowKeys, liveWindowStacks, floatingKey, setClosedWindows,
    checkpointWindowLayout, setOpenTabSessions, setPopoverTabs, setWindowSurfaceMeta,
    setActivePopoverTab, setSplitFocusIndex, teammatesOpen, openTeammatesPanel, setWindowStacks,
    commitWindowKeys, setFloatingWindow, setWindowSplitTree, setOverviewPendingTarget,
  }))

  // Split panes are driven by a tmux-style prefix chord (⌃B then a command key),
  // so the reader's single-key namespace stays free. applySplitPaneCount is the
  // one writer of the count — it persists and narrates every change.
  const applySplitPaneCount = useStableEvent((next: number, label?: string, orientation?: SplitPaneOrientation) => runApplySplitPaneCount({ isolatedView: engineeringLayout.active,
    checkpointWindowLayout, setSplitPaneCount, setError, windowSplitTree, showNotice,
    splitOrientation, mainContentHeight, readerAreaWidth, splitCandidateSessions, splitReaderShare,
  }, next, label, orientation))

  // tmux shape: % splits the focused frame right; " splits it below.
  // Existing branches retain their orientation, allowing mixed layouts.
  const addSplitPane = useStableEvent((orientation: SplitPaneOrientation) => splitFocusedWindow(orientation))

  const closeSplitPane = useStableEvent((paneIndex?: number) => runCloseSplitPane({ isolatedView: engineeringLayout.active,
    splitFocusIndex, closeFloatingWindow, checkpointWindowLayout, splitPaneCount, showNotice,
    windowItems, windowStackFor, windowItemKey, closeWindowTab, pinIndexOfWindow, splitPinnedKeys,
    rememberClosedWindow, clearClosedSession, setSplitPinnedKeys, setSplitFocusIndex, lastFocusedSplitPaneRef,
    applySplitPaneCount,
  }, paneIndex))

  // ── Window layouts ─────────────────────────────────────────────────────────
  const setWindowArrangement = useStableEvent((arrangement: WindowArrangement, readerLast: boolean) => {
    checkpointWindowLayout()
    setWindowSplitTree(null)
    setSplitArrangement(arrangement)
    setSplitReaderLast(readerLast)
    if (!engineeringLayout.active) void writeTuiWindowArrangement({ arrangement, readerLast, secondaryShare: splitSecondaryShare, bottomShare: splitBottomShare, weights: splitWeights }).catch(() => {})
  })

  // Ask for `wanted` panes from the open tabs; say so when there are not enough.
  const requestWindowPanes = useStableEvent((wanted: number, label: string) => runRequestWindowPanes({ isolatedView: engineeringLayout.active,
    splitCandidateSessions, openTabSessions, selectedSessionKey, sessions, setOpenTabSessions,
    showNotice, setSplitPaneCount, setError,
  }, wanted, label))

  // Tab manager: reorder within the pinned or unpinned group, and pin.
  const moveSessionTab = useStableEvent((session: Session, delta: -1 | 1) => {
    const key = sessionKey(session)
    setOpenTabSessions((current) => {
      const next = moveTabKey(current.map(sessionKey), key, delta, readPinnedTabs())
      if (next.every((entry, index) => entry === sessionKey(current[index]!))) return current
      const byKey = new Map(current.map((tab) => [sessionKey(tab), tab]))
      return next.map((entry) => byKey.get(entry)!)
    })
  })
  // A drag along the strip: the tab takes the dragged-over tab's place.
  const moveSessionTabTo = useStableEvent((session: Session, target: Session) => {
    setOpenTabSessions((current) => {
      const next = moveTabKeyTo(current.map(sessionKey), sessionKey(session), sessionKey(target), readPinnedTabs())
      if (next.every((entry, index) => entry === sessionKey(current[index]!))) return current
      const byKey = new Map(current.map((tab) => [sessionKey(tab), tab]))
      return next.map((entry) => byKey.get(entry)!)
    })
  })
  const openTabManagerFromStrip = useStableEvent(() => runPluginCommandId('tab-manager'))
  const toggleSessionTabsRow = useStableEvent((): boolean => {
    const on = togglePinnedTabsRow()
    showNotice('info', on ? 'Pinned tabs on their own row' : 'Pinned tabs back in the strip')
    return on
  })
  const toggleSessionTabPin = useStableEvent((session: Session): boolean => {
    const pinned = togglePinnedTab(sessionKey(session))
    showNotice('info', pinned ? 'Pinned tab' : 'Unpinned tab')
    return pinned
  })

  const [sessionMenuRequest, setSessionMenuRequest] = useDistinctState<{ key: string; action: string; ready?: boolean } | null>(null)
  const openSessionMenuDialog = useStableEvent((session: Session, action: string) => {
    selectTabSession(session)
    setSessionMenuRequest({ key: sessionKey(session), action })
  })
  const runDeferredSessionCommand = useStableEvent((id: string) => runPluginCommandId(id, composerTargetSession))
  useEffect(() => {
    if (!sessionMenuRequest) return
    if (!composerTargetSession || sessionKey(composerTargetSession) !== sessionMenuRequest.key) {
      if (sessionMenuRequest.ready) setSessionMenuRequest(null)
      return
    }
    if (!sessionMenuRequest.ready) { setSessionMenuRequest({ ...sessionMenuRequest, ready: true }); return }
    setSessionMenuRequest(null)
    if (sessionMenuRequest.action === 'model') void openModelPicker()
    else runDeferredSessionCommand(sessionMenuRequest.action)
  }, [sessionMenuRequest, composerTargetSession, runDeferredSessionCommand, openModelPicker])
  const sessionMenuTranscript = useStableEvent(async (session: Session, action: 'copy' | 'export' | 'pager') => {
    try {
      const detail = await loader.read(session, density, showToolCalls, undefined)
      if (!detail.threadedMessages.length) { showNotice('info', 'Nothing to export yet'); return }
      const text = await transcriptText(detail.threadedMessages)
      if (action === 'copy') { await writeClipboard(text, renderer); showNotice('info', 'Copied session transcript') }
      else if (action === 'pager') {
        const result = await openTranscriptInPager(renderer, text)
        if (!result.ok) showNotice('error', `Could not open ${result.command}: ${result.error}`)
      } else {
        const destination = resolve(session.cwd ?? process.cwd(), `conversation-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`)
        await writeFile(destination, text, 'utf8')
        showNotice('info', `Exported conversation to ${destination}`, 8000)
      }
    } catch (error) { showNotice('error', error instanceof Error ? error.message : 'Session transcript action failed') }
  })

  // What a right-click on a session offers, depending on where it is now.
  const openSessionMenu = useStableEvent((session: Session, source: 'rail' | 'tab' | 'pane', point: { x: number; y: number }, paneIndex?: number) => {
    const sidebarSessionActivity = sidebarSessionActivityCell.get()
    const key = sessionKey(session)
    if (source === 'pane') { openWindowControlMenu(paneIndex === undefined ? 'reader' : key, point); return }
    const title = fitText(formatSessionTitle(session), 34).trimEnd()
    const items: ContextMenuItem[] = []
    items.push(
      { label: 'Open session', run: () => (source === 'tab' ? selectTabSession(session) : openRailSession(session)) },
      { label: 'Open as a pane on the right', run: () => dropSessionInWindow(session, 'right', null) },
      { label: 'Open as a pane below', run: () => dropSessionInWindow(session, 'bottom', null) },
    )
    items.push(
      { label: sidebarPinnedKeys.has(key) ? 'Unpin session' : 'Pin session', run: () => toggleSidebarPin(session) },
      { label: 'Rename session', hint: '⌃R', run: () => { renameModeRef.current = 'title'; setRenameSessionKey(key); setRenameDraft(formatSessionTitle(session)); setFocusedPane('sessions') } },
      // Tags (the web row's tag field): the rail's tag filter lists them. The rename editor takes them comma separated.
      { label: parseStoredSessionTags(session.tag).length ? 'Edit tags' : 'Add tags', run: () => {
        renameModeRef.current = 'tag'
        setRenameSessionKey(key)
        setRenameDraft(parseStoredSessionTags(session.tag).join(', '))
        setFocusedPane('sessions')
        showNotice('info', 'Tags, comma separated · ⏎ saves · empty clears')
      } },
      { label: session.inbox?.settledAt ? 'Reopen session' : 'Settle session', hint: 'x', run: () => runToggleSelectedSessionSettled({ selectedSession: session, setSessions, pendingInboxEditsRef, showNotice, showSettled }) },
      // The web rail's z: out of the way for an hour, without settling it.
      { label: session.inbox?.snoozedUntil && session.inbox.snoozedUntil > Date.now() ? 'Unsnooze session' : 'Snooze 1 hour', run: () => changeSessionInbox(session, session.inbox?.snoozedUntil && session.inbox.snoozedUntil > Date.now() ? 'unsnooze' : 'snooze') },
      ...(session.inbox?.linkedPr ? [
        { label: `Open pull request #${session.inbox.linkedPr.number}`, run: () => { void openExternalUrl(session.inbox!.linkedPr!.url).catch(error => showNotice('error', String(error))) } },
        ...sessionPr.menuItems(session),
        { label: 'Unlink pull request', run: () => changeSessionInbox(session, 'unlink-pr') },
      ] : []),
      { label: 'Open composer', run: () => { selectTabSession(session); setComposerActive(true) } },
      { label: 'Change model', run: () => openSessionMenuDialog(session, 'model') },
    )
    const capabilities = getProviderCapabilities(session.provider ?? 'claude')
    if (capabilities.messageFork) items.push({ label: 'Fork session', run: () => { void forkIntoNewSession(session) } })
    if (capabilities.resumeAtMessage || capabilities.inPlaceRewind) items.push({ label: 'Rewind conversation', run: () => {
      selectTabSession(session)
      void loader.read(session, density, showToolCalls, undefined).then(detail => {
        if (selectedSessionKeyRef.current !== key) return
        const candidates = rewindCandidates(detail.rawMessages)
        if (!candidates.length) { showNotice('info', 'No earlier prompt to rewind to'); return }
        setComposerRewindItems(candidates)
        setComposerRewindIndex(0)
      }, error => showNotice('error', error instanceof Error ? error.message : 'Could not load rewind points'))
    } })
    if (sidebarSessionActivity.get(key) === 'running') items.push({ label: 'Interrupt session', danger: true, run: () => {
      void interruptTuiSessionTurn(session).catch(error => showNotice('error', error instanceof Error ? error.message : 'Could not interrupt session'))
    } })
    const cli = getContinueInCliCommand(session.provider ?? 'claude', session.sessionId, session.cwd)
    if (cli) items.push({ label: 'Copy CLI resume command', run: () => { void writeClipboard(cli, renderer).then(() => showNotice('info', 'Copied CLI resume command'), error => showNotice('error', String(error))) } })
    items.push(
      { label: 'Copy session ID', run: () => { void writeClipboard(session.sessionId, renderer).catch(error => showNotice('error', String(error))) } },
      { label: 'Copy transcript', run: () => { void sessionMenuTranscript(session, 'copy') } },
      { label: 'Export transcript', run: () => { void sessionMenuTranscript(session, 'export') } },
      { label: 'Open transcript in pager', run: () => { void sessionMenuTranscript(session, 'pager') } },
    )
    for (const command of listPluginCommands('tui')) {
      if (command.requires !== 'session' || !isPluginEnabled(command.pluginId)) continue
      items.push({ label: command.label, hint: command.tuiKeyLabel, run: () => runPluginCommand(command, session) })
    }
    // A repository-scoped command that asks to be in the menu (`sessionMenu`) is offered for a session with a folder.
    if (session.cwd) {
      for (const command of listPluginCommands('tui')) {
        if (!command.sessionMenu || command.requires === 'session' || !isPluginEnabled(command.pluginId)) continue
        items.push({ label: command.label, hint: command.tuiKeyLabel, run: () => runPluginCommand(command, session) })
      }
    }
    // A tab's own actions lead its menu: the session's list runs past a screen
    // (every plugin's session command joins it), and Close tab sat clipped below.
    const tabItems: ContextMenuItem[] = source === 'tab' ? [
      { label: 'Close tab', hint: '×', danger: true, run: () => closeSessionTab(session) },
      ...(isPluginEnabled('tab-manager') ? [
        { label: readPinnedTabs().has(key) ? 'Unpin tab' : 'Pin tab', run: () => toggleSessionTabPin(session) },
        { label: 'Move tab left', run: () => moveSessionTab(session, -1) },
        { label: 'Move tab right', run: () => moveSessionTab(session, 1) },
        { label: readPinnedTabsRow() ? 'Pinned tabs: back in the strip' : 'Pinned tabs: own row', run: () => toggleSessionTabsRow() },
      ] : []),
    ] : []
    setContextMenu({ ...point, title, items: [...tabItems, ...items] })
  })
  const openSurfaceWindowMenu = useStableEvent((surface: WindowSurfaceId, _index: number, point: { x: number; y: number }) => {
    openWindowControlMenu(surfaceWindowKey(surface), point)
  })

  const windowLayoutProject = gitRepoCwd || process.cwd()
  // Diff, files and pull requests need a repository; the rest open anywhere.
  const surfaceRestorable = (surface: string) => Object.hasOwn(WINDOW_SURFACE_TITLES, surfaceKindOf(surface)) && (Boolean(gitRepoCwd) || !['diff', 'files', 'pull-request'].includes(surfaceKindOf(surface)))
  useEffect(() => {
    if (!windowPickerOpen) return
    try { setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject)) } catch { setSavedWindowLayouts(keepEmpty) }
  }, [windowLayoutProject, windowPickerOpen])

  const currentWindowLayoutContents = useStableEvent(() => ({
    primaryOpen: false,
    splitTree: reconciledSplitTree ?? undefined,
    arrangement: splitArrangement, orientation: splitOrientation,
    readerLast: splitReaderLast, readerShare: splitReaderShare,
    secondaryShare: splitSecondaryShare, bottomShare: splitBottomShare, weights: splitWeights,
    reader: null,
    coordinatorRunId: coordinatorWorkspaceRunId ?? undefined,
    panes: splitPinnedSessions.slice(0, splitPaneCount).map((pane) => sessionKey(pane)),
    surfaces: windowSurfaces,
    order: orderedWindowKeys,
    popoverTabs, activePopoverTab,
    floating: floatingWindow,
    stacks: liveWindowStacks,
    surfaceMeta: windowSurfaceMeta,
  }))
  const saveCurrentWindowLayout = useStableEvent((name?: string) => {
    try {
      const saved = saveWindowLayout(windowLayoutProject, currentWindowLayoutContents(), name)
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
      showNotice('info', `Saved ${saved.name} · ${describeSavedLayout(saved)}`)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not save the layout')
    }
  })
  const editSavedWindowLayout = useStableEvent((id: string, name?: string) => {
    try {
      const saved = updateWindowLayout(windowLayoutProject, id, name === undefined
        ? { layout: currentWindowLayoutContents() } : { name })
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
      showNotice('info', `${name === undefined ? 'Updated' : 'Renamed'} ${saved.name}`)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not edit the layout')
    }
  })

  // Put a saved layout back. Sessions that no longer exist are skipped and said so.
  const restoreWindowLayout = useStableEvent(async (id: string) => {
    const savedWindowLayouts = savedWindowLayoutsCell.get()
    const saved = savedWindowLayouts.find(entry => entry.id === id)
    if (!saved) return
    const request = ++windowLayoutRestoreRequestRef.current
    const project = windowLayoutProject
    let snapshot: ProtocolRunSnapshot | null = null
    if (saved.coordinatorRunId) {
      try { snapshot = await readTuiProtocolRun(saved.coordinatorRunId) } catch { /* Restore known tabs if the ledger is unavailable. */ }
    }
    applySavedWindowLayout(id, snapshot, request, project)
  })
  const applySavedWindowLayout = useStableEvent((id: string, snapshot: ProtocolRunSnapshot | null, request: number, project: string) => runApplySavedWindowLayout({ isolatedView: engineeringLayout.active,
    windowLayoutRestoreRequestRef, windowLayoutProject, windowPickerOpen, setWindowSurfacePeek,
    checkpointWindowLayout, setCoordinatorWorkspace, savedWindowLayouts: savedWindowLayoutsCell.get(),
    setCoordinatorWorkspaceRunId, setWindowPickerOpen, sessions, openTabSessions,
    setWindowArrangement, applySplitOrientation, setSplitReaderShare, setSplitSecondaryShare,
    setSplitBottomShare, setSplitWeights, setOpenTabSessions, setSplitPinnedKeys,
    setSplitPaneCount, setWindowSurfaces, surfaceRestorable, setWindowOrder, setPopoverTabs,
    setActivePopoverTab, setWindowSplitTree, setWindowStacks, setWindowSurfaceMeta,
    setFloatingWindow, setSplitFocusIndex, setSurfacePanelFocused, setFocusedPane, setWindowZoom,
    selectedSessionKey, setWorkspaceHasSession, setWorkspaceReaderSession, setSelectedSessionKey,
    showNotice,
  }, id, snapshot, request, project))

  const deleteSavedWindowLayout = useStableEvent((id: string) => {
    try {
      deleteWindowLayout(windowLayoutProject, id)
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
    } catch { /* the list stays as it was */ }
  })

  // A surface into the layout: out of the side panel, into a window, focused.
  // `another` opens a further window of a kind that can have several; otherwise
  // a kind already in a window is focused there rather than opened twice.
  const pendingEngineeringInspector = useRef(false)
  const openSurfaceWindow = useStableEvent((kind: WindowSurfaceKind, options: { another?: boolean; fromPanelId?: string; fromTab?: WindowSurfaceId; cwd?: string } = {}) => {
    if (kind === 'engineering-inspector') {
      if (!engineeringLayout.active) { pendingEngineeringInspector.current = true; chooseTranscriptView('engineering'); return }
      engineeringLayout.setPreferences(previous => ({ ...previous, inspectorPlacement: 'window', inspectorOpen: true, inspectorExpanded: false }))
      const parked = [...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)
      const existing = [...popoverTabs, ...parked].find(id => surfaceKindOf(id) === kind)
      if (existing) {
        if (popoverTabs.includes(existing)) showPopoverTab(existing)
        else activateWindowTab(surfaceWindowKey(existing))
        return
      }
    }
    return runOpenSurfaceWindow({ isolatedView: engineeringLayout.active,
      showNotice, surfacePanel, windowSurfaces, pendingSurfaceFocusRef, setFocusedPane,
      setWindowSurfaces, popoverTabs, parkedWindowKeysRef, checkpointWindowLayout, pluginOverlay,
      workspaceContext, windowShellSelectionRef, setSurfacePanel, setSurfacePanelOpen,
      setSurfacePanelFocused, setWindowSurfaceMeta, gitRepoCwd, windowSplitTree, splitArrangement,
      splitPaneCount, setWindowArrangement, splitReaderLast,
    }, kind, options)
  })
  useEffect(() => {
    if (engineeringLayout.active && pendingEngineeringInspector.current) { pendingEngineeringInspector.current = false; openSurfaceWindow('engineering-inspector') }
  }, [engineeringLayout.active, openSurfaceWindow])
  const returningPopoverRef = useRef(false)
  const closeSurfaceWindow = useStableEvent((surface: WindowSurfaceId, moving = false) => {
    if (surfaceKindOf(surface) === 'engineering-inspector' && !moving) engineeringLayout.setPreferences(previous => ({ ...previous, inspectorPlacement: 'dock', inspectorOpen: false, inspectorExpanded: false }))
    if (!moving && !returningPopoverRef.current) {
      if (surfaceKindOf(surface) === 'teammates' && teammatesOpen) closeInteractiveCoordinator()
    }
    if (floatingKey === surfaceWindowKey(surface)) { closeFloatingWindow(!moving); return }
    if (windowStackFor(surfaceWindowKey(surface))) { closeWindowTab(surfaceWindowKey(surface), !moving); return }
    if (windowSurfacePeek === surface) setWindowSurfacePeek(null)
    if (!moving) rememberClosedWindow(surfaceWindowKey(surface))
    checkpointWindowLayout()
    setWindowSurfaces((current) => keepFiltered(current, (entry) => entry !== surface))
    setWindowSurfaceMeta((current) => { if (!(surface in current)) return current; const next = { ...current }; delete next[surface]; return next })
    windowSurfaceKeysRef.current.delete(surface)
    windowSurfaceCaptureRef.current.delete(surface)
    setSplitFocusIndex(focusAfterWindowClose(splitFocusIndex, windowItems.findIndex(item => item.kind === 'surface' && item.surface === surface), windowItems.length))
  })
  // A window's title, naming what it is pinned to.
  const windowSurfaceTitle = (surface: WindowSurfaceId): string => {
    const meta = windowSurfaceMeta[surface]
    const base = WINDOW_SURFACE_TITLES[surfaceKindOf(surface)] ?? surface
    if (meta?.session) {
      const session = openTabByKey.get(meta.session) ?? sessions.find((entry) => sessionKey(entry) === meta.session)
      return `${base} · ${session ? fitText(formatSessionTitle(session), 32).trimEnd() : 'session gone'}`
    }
    if (meta?.path) return `${base} · ${meta.path}`
    return surfaceTitle(surface)
  }
  const pinnedSessionOf = (surface: WindowSurfaceId): Session | null => {
    const key = windowSurfaceMeta[surface]?.session
    if (!key) return null
    return openTabByKey.get(key) ?? sessions.find((entry) => sessionKey(entry) === key) ?? null
  }
  // The popover of a kind, open or closed: what a window of it replaces.
  // `pin` reopens a path-pinned popover (file history) on its path.
  const setPopoverOpen = (kind: WindowSurfaceKind, open: boolean, pin?: SurfaceMeta) => {
    // File history has an overlay slot of its own, above the plugin overlay.
    if (kind === 'engineering-inspector' && open) { chooseTranscriptView('engineering'); engineeringLayout.setPreferences(previous => ({ ...previous, inspectorPlacement: 'dock', inspectorOpen: true, inspectorExpanded: true })) }
    else if (kind === 'file-history') setFileHistoryPath(open ? pin?.path ?? null : null)
    // Teammates stay open while windowed (below); every other plugin surface is the overlay.
    else if (isPluginSurfaceId(kind) && kind !== 'teammates') setPluginOverlay((current) => open ? kind : current === kind ? null : current)
    else if (kind === 'attention') setAttentionOpen(open)
    // Teammates and diagnostics stay open while windowed (their modal is
    // suppressed), so moving between the two forms changes nothing here.
  }
  // The popover open now, if it can become a window. Order is the popovers' own
  // key-routing order, so ⌃⇧W takes the one that is taking the keys.
  const openPopoverKind = (): PopoverWindowKind | null => (
    fileHistoryPath && gitRepoCwd ? 'file-history'
    : pluginOverlay && isPopoverWindowKind(pluginOverlay) ? pluginOverlay
    : attentionOpen ? 'attention'
    : teammatesModalOpen ? 'teammates' : null)
  const readerPin = () => ({ session: selectedSessionIdentity, path: fileHistoryPath })
  // A popover into a window, pinned to the reader's session (or nothing),
  // focused. A window already showing it for that pin is focused instead.
  // `placement`: beside the reader (a window in the layout), filling this tab's
  // window area (that window zoomed; ⌃B m restores the layout), or a new
  // workspace tab of its own.
  const openPopoverWindow = useStableEvent((kind: PopoverWindowKind, pin: SurfaceMeta = pinFor(kind, readerPin()), placement: 'beside' | 'fill' | 'tab' = 'beside') => {
    if (kind === 'engineering-inspector') { openSurfaceWindow(kind); return }
    return runOpenPopoverWindow({ isolatedView: engineeringLayout.active,
    readerPin, teammatesOpen, openTeammatesPanel, setPopoverOpen, openPopoverInNewTab,
    openPopoverTab, parkedWindowKeysRef, windowSurfaces, windowSurfaceMeta, activateWindowTab,
    pendingSurfaceFocusRef, setFocusedPane, setWindowSurfaces, checkpointWindowLayout,
    workspaceContext, setWindowSurfaceMeta, windowSplitTree, splitArrangement, splitPaneCount,
    setWindowArrangement, splitReaderLast, showNotice,
  }, kind, pin, placement)
  })
  // A popover in a new workspace tab: the tab's layout is that one window,
  // filling the area — split, tab or float it there like any other.
  const openPopoverInNewTab = useStableEvent((kind: WindowSurfaceKind, pin: SurfaceMeta) => {
    const controller = workspaceContext.controller
    const pinned = pin.session ? openTabByKey.get(pin.session) ?? sessions.find((entry) => sessionKey(entry) === pin.session) ?? null : null
    const workspace = controller.addWorkspace(workspaceContext.space.id)
    if (!workspace) { showNotice('error', 'Could not open a new tab'); return }
    const runtime = controller.runtime(workspace)
    // Persisted like any workspace state (workspaceWindowMove writes the same way).
    const write = (key: string, value: unknown) => { runtime.persistent.add(key); runtime.set(key, value) }
    write('workspaceLaunched', true)
    write('windowSurfaces', [kind])
    write('windowSurfaceMeta', { [kind]: pin })
    runtime.set('windowPresentation', { mode: 'zoom', target: surfaceWindowKey(kind) })
    write('splitFocusIndex', 0)
    if (pinned) {
      write('openTabSessions', [pinned])
      write('selectedSessionKey', sessionKey(pinned))
    }
    controller.rename(workspace.id, WINDOW_SURFACE_TITLES[kind].slice(2))
  })
  // A popover as a tab of this workspace's tab strip, shown in the reader's place.
  const showPopoverTab = useStableEvent((id: WindowSurfaceId) => {
    if (windowPresentation) setWindowPresentation({ ...windowPresentation, target: surfaceWindowKey(id) })
    const focused = splitFocusIndex !== null && splitFocusIndex >= 0 ? windowItems[splitFocusIndex] : null
    setPopoverTabHostKey(focused?.kind === 'session' ? sessionKey(focused.session) : selectedSessionKey ?? null)
    setActivePopoverTab(id)
    setSplitFocusIndex(null)
    setWindowSurfacePeek(null)
    setFocusedPane('messages')
  })
  // `from` is a window being turned into the tab: its view state (a shell's
  // scrollback selection, a browser's page) goes with it, and a kind that may
  // have several instances gets a fresh tab rather than reusing the first.
  const openPopoverTab = useStableEvent((kind: WindowSurfaceKind, pin: SurfaceMeta, from?: WindowSurfaceId) => {
    setPopoverOpen(kind, false)
    const existing = isPopoverWindowKind(kind)
      ? findPopoverWindow(popoverTabs, windowSurfaceMeta, kind, pin)
      : MULTI_INSTANCE_SURFACES.has(kind) && from ? null : popoverTabs.find((id) => surfaceKindOf(id) === kind) ?? null
    if (existing) { showPopoverTab(existing); return }
    const parked = [...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)
    const id = nextSurfaceId(kind, new Set([...windowSurfaces, ...parked, ...popoverTabs]))
    if (isPluginSurfaceId(kind) && (!isPopoverWindowKind(kind) || !POPOVER_WINDOWS[kind].single)) copySurfaceViewState(workspaceContext.runtime, 'root', surfaceViewNamespace(kind, id), getPluginSurface(kind).pluginId)
    if (from && from !== id) {
      copySurfaceViewState(workspaceContext.runtime, surfaceViewNamespace(kind, from), surfaceViewNamespace(kind, id))
      const selected = workspaceContext.runtime.values.get(`${surfaceViewNamespace(kind, id)}:process:selectedId`) ?? windowShellSelectionRef.current.get(from)
      if (typeof selected === 'string') windowShellSelectionRef.current.set(id, selected)
    }
    setWindowSurfaceMeta((current) => ({ ...current, [id]: pin }))
    setPopoverTabs((current) => [...current, id])
    showPopoverTab(id)
  })
  // The focused window, else the side panel's active surface, becomes a tab of the strip.
  const surfaceToTab = useStableEvent(() => {
    if (focusedWindowSurface && !popoverTabs.includes(focusedWindowSurface)) {
      const from = focusedWindowSurface
      const pin = windowSurfaceMeta[from] ?? {}
      closeSurfaceWindow(from, true)
      openPopoverTab(surfaceKindOf(from), pin, from)
      return
    }
    const entry = surfacePanelOpen ? activeSurface(surfacePanel) : null
    if (!entry) { showNotice('info', 'Focus a window or open the side panel first'); return }
    setSurfacePanel(current => closeSurfaceIn(current, entry.id))
    if (surfacePanel.surfaces.length <= 1) setSurfacePanelOpen(false)
    openPopoverTab(entry.kind, { cwd: entry.cwd ?? gitRepoCwd }, `panel:${entry.id}`)
  })
  // `keep` leaves a store-backed popover open (it is moving, not closing).
  const closePopoverTab = useStableEvent((id: WindowSurfaceId, keep = false) => {
    if (!keep) { checkpointWindowLayout(); rememberClosedWindow(surfaceWindowKey(id)) }
    const kind = surfaceKindOf(id)
    if (!keep) {
      if (kind === 'teammates' && teammatesOpen) closeInteractiveCoordinator()
    }
    setPopoverTabs((current) => keepFiltered(current, (entry) => entry !== id))
    if (!keep) setWindowSurfaceMeta((current) => { if (!(id in current)) return current; const next = { ...current }; delete next[id]; return next })
    windowSurfaceKeysRef.current.delete(id)
    windowSurfaceCaptureRef.current.delete(id)
    if (activePopoverTab === id) setActivePopoverTab(null)
  })
  // A popover tab back to full screen, or out into a window.
  const popoverTabToFullScreen = useStableEvent((id: WindowSurfaceId) => {
    const kind = surfaceKindOf(id)
    if (!isPopoverWindowKind(kind) && !SURFACE_POPOVER_KINDS.has(kind)) return
    const meta = windowSurfaceMeta[id]
    const pinned = pinnedSessionOf(id)
    closePopoverTab(id, true)
    if (pinned && sessionKey(pinned) !== selectedSessionKey) {
      if (!openTabByKey.has(sessionKey(pinned))) setOpenTabSessions((current) => [...current, pinned])
      selectTabSession(pinned)
    }
    setPopoverOpen(kind, true, meta)
  })
  const popoverTabToWindow = useStableEvent((id: WindowSurfaceId) => {
    const kind = surfaceKindOf(id)
    const meta = windowSurfaceMeta[id] ?? {}
    closePopoverTab(id, true)
    if (isPopoverWindowKind(kind)) openPopoverWindow(kind, meta)
    else openSurfaceWindow(kind as RightPanelSurfaceKind, { fromTab: id, cwd: meta.cwd })
  })
  const openPopoverTabMenu = useStableEvent((id: WindowSurfaceId, point: { x: number; y: number }) => {
    setContextMenu({ ...point, title: windowSurfaceTitle(id), items: [
      { label: 'Open as a window', run: () => popoverTabToWindow(id) },
      { label: 'Open full screen', hint: '⌃⇧W', run: () => popoverTabToFullScreen(id) },
      { label: 'Close tab', hint: '×', danger: true, run: () => closePopoverTab(id) },
    ] })
  })
  // A popover tab into another workspace, as a window of its layout.
  const openPopoverTabMoveMenu = useStableEvent((id: WindowSurfaceId) => {
    openMoveWorkspaceMenu(workspaceId, surfaceWindowKey(id), true)
  })

  // The strip's entry at `index`: a session tab or a popover tab.
  const selectStripIndex = useStableEvent((index: number) => {
    if (syncingTabSelectionRef.current) return
    if (index < visibleTabSessions.length) { const tab = visibleTabSessions[index]; if (tab) switchToTab(tab); return }
    const id = popoverTabs[index - visibleTabSessions.length]
    if (id) showPopoverTab(id)
  })

  // Where the ⧉ button puts a popover: one menu for every popover — Git, Files
  // and pull requests included, which are side-panel surface kinds as well.
  // A plugin command opens its surface: in the window already showing it for
  // this pin when there is one (the open-popover effect routes it), else as an overlay.
  // `session` is the one the command is for (a pane's, a slash command's
  // target); by default the selected one.
  const sendAccessoryDraft = useStableEvent((text: string) => {
    composerTextareaRef.current?.setText('')
    composerTextareaRef.current?.extmarks.clear()
    setComposerDraft(''); setComposerMentionAttachments([]); setComposerPromptParts([])
    return sendComposerMessage(text)
  })
  const stageAccessoryDraft = useStableEvent((text: string, original: string) => {
    const current = composerTextareaRef.current?.plainText ?? composerDraftRef.current
    const next = mergeComposerRewrite(current, original, text)
    composerTextareaRef.current?.setText(next)
    setComposerDraft(next)
    setComposerActive(true)
  })
  const hasComposerError = useDerived([visibleComposerErrorCell], () => Boolean(visibleComposerErrorCell.get()))
  const accessoryTurn = useComposerTurnContext(composerTargetSession ?? selectedSession,
    (visibleComposerSending || reattachedRunning) && !visibleAwaitingPersistedTurn,
    pendingPermissions.length > 0 || hasComposerError || composerInterruptPendingRef.current,
    composerSendStartedAt)
  const composerAccessoryServices = useMemo(() => ({ composer: { sendDraft: sendAccessoryDraft, stageDraft: stageAccessoryDraft }, commands: { run: runDeferredSessionCommand } }), [sendAccessoryDraft, stageAccessoryDraft, runDeferredSessionCommand])
  const executeSessionPluginAction = usePluginCommands('tui', tuiPluginCommands, composerOwnerKey)
  const executeApplicationPluginAction = usePluginCommands('tui', tuiPluginCommands, 'application')
  const executeRepositoryPluginAction = usePluginCommands('tui', tuiPluginCommands, gitRepoCwd)
  const runPluginCommand = useStableEvent((command: ResolvedPluginCommand, session: Session | null = selectedSession, input?: import('../../lib/plugins/commands').PluginCommandInput) => {
    if (command.handler) {
      if ((command.services.includes('composer-accessories') || command.services.includes('bridge-routing')) && session && sessionKey(session) !== (composerTargetSession ? sessionKey(composerTargetSession) : null)) {
        openSessionMenuDialog(session, command.id)
        return
      }
      if (!isPluginEnabled(command.pluginId)) { showNotice('info', `${command.label} is off · turn its plugin on in Plugins`); return }
      const notices = { show: (kind: NoticeTone, text: string) => showNotice(kind, text) }
      const target = { session: command.scope === 'application' ? null : session, cwd: command.scope === 'application' ? null : session?.cwd || gitRepoCwd || null }
      const run = command.scope === 'application' ? executeApplicationPluginAction : command.scope === 'repository' ? executeRepositoryPluginAction : executeSessionPluginAction
      const source = session && pluginSelectedDetail.key === sessionKey(session) ? pluginSelectedDetail.read() : undefined
      void run(command.id, target, command.scope === 'session' && session ? {
        ...(canUseChannelBridge || canUseIdeBridge ? { 'bridge-routing': {
          ...(canUseChannelBridge ? { channel: { toggle: toggleComposerBridgeRoute } } : {}),
          ...(canUseIdeBridge ? { ide: { toggle: toggleComposerIdeRoute } } : {}),
        } } : {}),
        'composer-accessories': { open: (id, request) => { if (!composerAccessories.controller.open(id, request)) throw new Error(`Composer accessory unavailable: ${id}`) } },
        transcript: { read: async () => source?.threadedMessages ?? (await readTuiSessionDetailAsync(session, density, showToolCalls)).threadedMessages },
        composer: {
          insertText: text => { insertComposerTextAtCursor(text); setComposerActive(true) },
          replaceText: text => { applyComposerSnapshot({ text, attachments: [], promptParts: [], cursorOffset: text.length }); setComposerActive(true) },
        },
        schedules: tuiSchedules,
        commands: { run: id => { runCommandForPlugin(id) } },
        notices,
      } : { notices }, input).catch(error => { if (!(error instanceof Error && error.name === 'AbortError')) showNotice('error', error instanceof Error ? error.message : 'Plugin command failed') })
      return
    }
    if (isPluginSurfaceId(command.opens)) setScopedRepositoryOverlay(null)
    if (isPluginSurfaceId(command.opens) && pluginSurfaceWants(command.opens, 'composer')) rememberComposerCursor()
    runRunPluginCommand({
    selectedSession, showNotice, pluginServiceGaps, gitRepoCwd, setEditorInitialPath,
    setEditorInitialLine, setCheckpointFocusPrompt, setCoordBoardRunId, openTeammatesPanel,
    setSurfacePanelOpen, setSurfacePanelFocused, setSurfacePanel, setPluginOpenRequests,
    setPluginOverlay,
  }, command, session)
  })
  const runPluginCommandId = useStableEvent((id: string, session?: Session | null) => {
    const command = getPluginCommand(id)
    if (command) runPluginCommand(command, session === undefined ? selectedSession : session)
  })
  useEffect(() => {
    const command = pendingStartupCommand.current
    pendingStartupCommand.current = undefined
    const surface = command ? getPluginCommand(command) : undefined
    if (surface && !surface.handler && surface.scope === 'application') runPluginCommandId(surface.id)
  }, [pendingStartupCommand, runPluginCommandId])
  const runComposerWindowWidgetCommand = useStableEvent((id: string) => {
    setComposerWindowOpen(false)
    runPluginCommandId(id)
  })
  // The linked pull request: auto-linked when this transcript shows it being
  // opened, and acted on from the window's bottom border, the menu or the palette.
  useSessionPrAutoLink(selectedSession, sessionDetail, setSessions)
  const sessionPr = useSessionPrActions({
    openReview: session => runPluginCommandId('pull-requests', session),
    selectSession: session => selectTabSession(session),
    composerTargetSession,
    insertPrompt: text => { insertComposerTextAtCursor(text); setComposerActive(true); showNotice('info', 'Added to composer — review it, then send') },
    notify: message => showNotice('info', message),
  })
  // What a plugin view's runCommand reaches: another plugin's command, or a host
  // command a plugin may ask for by id. Plugins never import each other.
  const runCommandForPlugin = useStableEvent((id: string): boolean => {
    const command = getPluginCommand(id)
    if (command) { runPluginCommand(command); return true }
    // A host command runs as the palette would run it (`runCommand` promises both kinds).
    if (HOST_PALETTE_COMMAND_IDS.has(id)) { executeCommandPalette(id); return true }
    return false
  })
  const activityControl = useActivityControl({
    sessions, openTabSessions, selectedSessionKeyRef, openSession: openSessionAtMessage, runCommand: runPluginCommandId,
    composerTargetSession, composerTargetSessionIdentity, composerTextareaRef, composerDraftRef, applyComposerSnapshot,
    setComposerActive, showNotice,
  })
  const modOpenFile = useStableEvent((path: string, line?: number) => openEditorAt(path, line ?? null))
  const modAppActions = useMemo(() => ({ runCommand: runCommandForPlugin, openSession: openSessionAtMessage, openFile: modOpenFile, readFocus: () => terminalFocusedRef.current }), [runCommandForPlugin, openSessionAtMessage, modOpenFile])
  // Selection changes independently of the session catalogue.
  const modSessionsCell = useDerivedCell<import('../../lib/plugins/modApp').ModAppSnapshot['sessions']>([sidebarSessionActivityCell], () => {
    const sidebarSessionActivity = sidebarSessionActivityCell.get()
    const byKey = new Map(sessions.map(session => [sessionKey(session), session]))
    for (const session of openTabSessions) byKey.set(sessionKey(session), session)
    return Array.from(byKey, ([key, session]) => {
      const activity = sidebarSessionActivity.get(key)
      return {
        key, title: formatSessionTitle(session), cwd: session.cwd || null,
        activity: activity === 'needs-input' || activity === 'running' || activity === 'waiting' ? activity : 'idle',
        target: { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId },
      }
    })
  }, [sessions, openTabSessions])
  const modAppSnapshot = useMemo<React.ComponentProps<typeof ModAppPublisher>['snapshot']>(() => ({ renderer: 'tui', cwd: gitRepoCwd || null, theme: themeMode, focused: terminalFocusedRef.current,
    focusedSurface: pluginOverlay ?? (surfacePanelOpen && surfacePanelFocused ? activeSurface(surfacePanel)?.kind : null) ?? focusedWindowSurface ?? null,
    surfaces: [...new Set([...windowSurfaces, ...popoverTabs, ...(pluginOverlay ? [pluginOverlay] : []), ...(surfacePanelOpen ? surfacePanel.surfaces.map(surface => surface.kind) : [])])].map(id => ({ id, placement: id === pluginOverlay ? 'overlay' : surfacePanelOpen && surfacePanel.surfaces.some(surface => surface.kind === id) ? 'panel' : popoverTabs.includes(id) ? 'tab' : 'window' })),
    selectedKey: selectedSessionKey,
  } as const), [gitRepoCwd, themeMode, pluginOverlay, surfacePanelOpen, surfacePanel, surfacePanelFocused, focusedWindowSurface, windowSurfaces, popoverTabs, selectedSessionKey])
  const toggleVelocityScroll = useStableEvent(() => {
    setVelocityScrollEnabled((v) => {
      const next = !v
      showToggleOutcome('Velocity scroll', next)
      void writeTuiVelocityScroll(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store velocity scroll'))
      return next
    })
  })
  const registerAcceptedRun = useStableEvent((result: StartProtocolRunResult) => {
    const now = Date.now()
    const drafts: Session[] = result.sessions.map(session => ({ ...session, createdAt: now, lastModified: now }))
    setOpenTabSessions(previous => {
      const seen = new Set(previous.map(sessionKey))
      return [...previous, ...drafts.filter(session => !seen.has(sessionKey(session)))]
    })
    coordWatchStateRef.current.set(result.snapshot.run.id, { status: result.snapshot.run.status, blockedAgents: new Set() })
    setCoordWatchIds(previous => previous.includes(result.snapshot.run.id) ? previous : [...previous, result.snapshot.run.id])
  })
  const revealAcceptedRun = useStableEvent((snapshot: ProtocolRunSnapshot) => {
    if (!isPluginEnabled('coordination')) return
    setCoordBoardRunId(snapshot.run.id)
    const lead = snapshot.agents.find(agent => agent.role === 'lead')
    if (lead) openCoordinationAgentSession(lead)
    setPluginOverlay('coordination')
  })
  const runLaunchCell = useDerivedCell([tuiModelOverrideCell, tuiEffortCell], () => {
    const tuiModelOverride = tuiModelOverrideCell.get(), tuiEffort = tuiEffortCell.get()
    const suggestedProvider = provider === 'all' ? selectedSession?.provider ?? 'claude' : provider
    return createTuiRunLaunchService(startTuiProtocolRun, registerAcceptedRun, {
      provider: suggestedProvider,
      providerInstanceId: selectedSession?.provider === suggestedProvider ? selectedSession.providerInstanceId : providerInstanceId ?? undefined,
      model: tuiModelOverride[selectedSessionKey ?? ''] || undefined,
      effort: tuiEffort === 'auto' ? undefined : tuiEffort,
      prompt: composerDraft.trim() || selectedSession?.firstPrompt || '',
    })
  }, [provider, providerInstanceId, selectedSession, selectedSessionKey, composerDraft, registerAcceptedRun])
  const runLaunchService = useMemo(() => liveService(runLaunchCell), [runLaunchCell])
  const choosePluginTheme = useStableEvent((mode: TuiThemeMode) => chooseTheme(mode))
  // The inbox changes while a summary is open; each read files what it holds at the ask.
  const readPluginDailySummary = useStableEvent((range: DailySummaryRange, signal?: AbortSignal) => {
    const attentionItems = attentionItemsCell.get()
    signal?.throwIfAborted()
    return readTuiDailySummary({ range, waiting: attentionItems.map((item) => ({ provider: item.provider, sessionId: item.sessionId, kind: item.kind, text: item.title })) })
  })
  const readPluginWhatsNew = useStableEvent((options?: { cwd?: string; limit?: number }, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    return readTuiWhatsNew({ cwd: options?.cwd ?? selectedSession?.cwd ?? undefined, limit: options?.limit })
  })
  const jumpToTaskCard = useStableEvent((uuid: string) => {
    const idx = visibleTranscriptCards.findIndex((card) => card.key === uuid)
    if (idx >= 0) jumpToTranscriptIndex(idx)
  })
  // Only a warm Claude session can stop its background tasks (query.stopTask()).
  // What the root offers plugin views. Each surface receives only the services it declares.
  const runShellOverviewAction = useStableEvent((action: ShellOverviewAction) => {
    switch (action) {
      case 'repository': runPluginCommandId('git'); break
      case 'session':
        if (selectedSession) { focusReaderFromSplit(); setComposerActive(false); setFocusedPane('messages') }
        break
      case 'attention': setAttentionOpen(true); break
      case 'spaces': openSpaces(undefined, false, true); break
      case 'commands': commandPalette.set(EMPTY_COMMAND_PALETTE); setCommandPaletteOpen(true); break
      case 'new-session': openNewSessionModal(); break
    }
  })
  // Up to 4s old: the Omni bar remounts with every workspace and reads at once (three `git`s).
  const readOverviewGit = useStableEvent((cwd: string) => readGitSummaryCached(cwd, { maxAgeMs: 4_000 }))
  const overviewEntry = (session: Session, seenIn?: string): ShellOverviewSession => ({
    key: sessionKey(session), title: formatSessionTitle(session), provider: session.provider,
    project: session.cwd?.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? '',
    target: session, workspaceId: seenIn,
  })
  const listOverviewSessions = useStableEvent(() => sessions.map(session => overviewEntry(session)))
  const readOverviewSession = useStableEvent(() => selectedSession ? overviewEntry(selectedSession, workspaceId) : null)
  const showOverviewSession = useStableEvent((session: Session) => {
    // It may be in no list here: another workspace, project or provider.
    setOpenTabSessions(tabs => tabs.some(tab => sessionKey(tab) === sessionKey(session)) ? tabs : [...tabs, session])
    selectTabSession(session)
    setFocusedPane('messages')
  })
  const openOverviewSession = useStableEvent((entry: ShellOverviewSession) => {
    const session = entry.target as Session | undefined
    if (!session) return
    const space = entry.workspaceId && entry.workspaceId !== workspaceId
      ? workspaceContext?.controller.getSnapshot().spaces.find(candidate => candidate.workspaces.some(item => item.id === entry.workspaceId)) : undefined
    if (space && entry.workspaceId) {
      pendingOverviewOpen = { workspaceId: entry.workspaceId, session }
      workspaceContext!.controller.activate(space.id, entry.workspaceId)
    } else if (entry.workspaceId || !revealInOtherWorkspace(session)) showOverviewSession(session)
  })
  useEffect(() => {
    if (!pendingOverviewOpen || pendingOverviewOpen.workspaceId !== workspaceId) return
    const { session } = pendingOverviewOpen
    pendingOverviewOpen = null
    showOverviewSession(session)
  }, [workspaceId, showOverviewSession])
  const stopOverviewTurn = useStableEvent(() => {
    if (!selectedSession) return
    // A turn this composer owns is cancelled through it, which keeps its queued text.
    if (composerTargetSession && sessionKey(composerTargetSession) === sessionKey(selectedSession) && composerSendState !== 'idle') cancelComposerSend()
    else void interruptTuiSessionTurn(selectedSession).catch(error => showNotice('error', error instanceof Error ? error.message : 'Could not interrupt session'))
  })
  const copyOverviewText = useStableEvent((text: string) => { void writeClipboard(text, renderer).then(() => showNotice('info', `Copied ${text}`), error => showNotice('error', String(error))) })
  const insertOverviewText = useStableEvent((text: string) => { insertComposerTextAtCursor(text); setComposerActive(true); showNotice('info', 'Added to composer') })
  const overviewCwd = gitRepoCwd || workspaceCwd || process.cwd()
  const overviewFiles = useRef<{ cwd: string; at: number; files: ReturnType<typeof listProjectFiles> } | null>(null)
  const searchOverviewFiles = useStableEvent(async (query: string) => {
    // One listing serves the keystrokes of one search.
    const held = overviewFiles.current
    const files = held && held.cwd === overviewCwd && Date.now() - held.at < 10_000 ? held.files : listProjectFiles(overviewCwd, runGitCommand)
    if (files !== held?.files) overviewFiles.current = { cwd: overviewCwd, at: Date.now(), files }
    return (await filterComposerMentionFilesAsync(await files, query, 50, undefined, `omni:${overviewCwd}`)).map(entry => entry.path)
  })
  const openOverviewFile = useStableEvent((file: string) => openEditorAt(resolve(overviewCwd, file), null))
  const searchOverviewHistory = useStableEvent(async (query: string) => (await searchTuiSessionIndex({ query, limit: 50 })).results.map(({ session, matches, nativeSnippet }) => {
    const listed = sessions.find(candidate => candidate.sessionId === session.sessionId && (candidate.provider ?? 'claude') === session.provider)
    return {
      session: overviewEntry(listed ?? { sessionId: session.sessionId, provider: session.provider, cwd: session.cwd, summary: session.summary || session.title, customTitle: session.customTitle, firstPrompt: session.firstPrompt, lastModified: session.lastModified } as Session),
      snippet: matches[0]?.snippet ?? nativeSnippet ?? '',
    }
  }))
  const overviewRunning = useDerived([runningSessionsCell], () => Boolean(selectedSessionKey && runningSessionsCell.get().some(session => sessionKey(session) === selectedSessionKey)))
  const overviewNeedsInput = useDerived([attentionItemsCell], () => attentionItemsCell.get().some(item => item.sessionKey === selectedSessionKey && attentionItemNeedsInput(item)))
  // The Omni bar's "needs you": one entry per waiting session, in arrival order.
  const overviewWaitingKey = useDerived([attentionItemsCell], () => JSON.stringify(attentionItemsCell.get().filter(item => item.sessionId && attentionItemNeedsInput(item)).map(item => [item.sessionKey, item.sessionTitle, item.title])))
  const overviewRunningCount = useDerived([runningSessionsCell], () => runningSessionsCell.get().length)
  const overviewWaiting = useMemo(() => {
    const entries = JSON.parse(overviewWaitingKey) as [string, string, string][]
    return [...new Map(entries.map(([key, title, detail]) => [key, { key, title, detail }] as const).reverse()).values()].reverse()
  }, [overviewWaitingKey])
  const openOverviewWaiting = useStableEvent((key: string) => {
    const attentionItems = attentionItemsCell.get()
    const item = attentionItems.find(candidate => candidate.sessionKey === key && attentionItemNeedsInput(candidate))
    if (item) openAttentionSession(item)
  })
  // Usage is what the composer already reads, so only while it is aimed at the selected session.
  const overviewUsageOwned = Boolean(composerTargetSession && selectedSessionKey === sessionKey(composerTargetSession))
  const overviewLimit = useDerivedData([composerPlanLimitsCell], () => overviewUsageOwned ? tightestPlanLimit(composerPlanLimitsCell.get()) : undefined)
  const overviewLinkedPr = selectedSession?.inbox?.linkedPr
  const overviewPrCwd = overviewLinkedPr?.cwd ?? (typeof selectedSession?.cwd === 'string' ? selectedSession.cwd : '')
  const hasWorktreeTask = useDerived([selectedWorktreeTaskCell], () => Boolean(selectedWorktreeTaskCell.get()))
  const actOnOverviewPr = useStableEvent(() => sessionPr.runNextStep(selectedSession))
  const overviewPullRequest = useMemo(() => overviewLinkedPr && overviewPrCwd ? {
    id: `${overviewPrCwd} ${overviewLinkedPr.url || `${overviewLinkedPr.repo}#${overviewLinkedPr.number}`}`,
    watch: (listener: (detail: ShellOverviewPr | null) => void) => {
      const emit = () => listener(peekSessionPr(overviewPrCwd, overviewLinkedPr).detail)
      const stop = subscribeSessionPr(overviewPrCwd, overviewLinkedPr, emit)
      emit()
      return stop
    },
    act: actOnOverviewPr,
  } : undefined, [overviewLinkedPr?.url, overviewLinkedPr?.number, overviewPrCwd, actOnOverviewPr])
  const overviewBarItems = useBarItems('tui', gitRepoCwd || workspaceCwd || process.cwd(), selectedSessionKey, { beads: tuiBeads, schedules: tuiSchedules, 'focus-mode': tuiFocus }, runPluginCommandId)
  const toolbarIconSet = viewSpec.toolbarIconSet ?? viewSpec.iconSet
  const popupIconSet = viewSpec.popupIconSet ?? viewSpec.iconSet
  const overviewSpace = workspaceContext?.space
  const overviewWorkspaceName = overviewSpace?.workspaces.find((workspace) => workspace.id === workspaceId)?.name
  const listOverviewCommands = useStableEvent(() => availablePaletteCommands.map(({ id, label, key, category }) => ({
    id, label, detail: [category, key].filter(Boolean).join(' · '), run: () => executeCommandPalette(id),
  })))
  // Every bar, menu and top-bar plugin draws from this one value, and much of what it is made from changes without
  // changing it (focus, the palette's rows). `listSessions` is read while drawing, so a new session list counts.
  const shellOverviewCell = useSteadyDerivedCell([visibleLiveToolActivitiesCell, composerContextUsageCell, sessionCostUsdCell], (): PluginShellOverview => ({
    terminalIconSet: toolbarIconSet,
    snapshot: {
      cwd: gitRepoCwd || workspaceCwd || process.cwd(),
      sessionKey: selectedSessionKey,
      sessionTitle: selectedSession ? formatSessionTitle(selectedSession) : null,
      provider: selectedSession?.provider,
      activity: overviewNeedsInput ? 'Needs input' : overviewRunning
        ? visibleLiveToolActivitiesCell.get().find(tool => tool.status === 'running')?.label || 'Working'
        : selectedSession ? 'Idle' : 'No session selected',
      running: overviewRunning,
      startedAt: overviewRunning && composerActivityVisible && composerSendStartedAt !== null && composerSendStartedAt > 0 ? composerSendStartedAt : null,
      runningCount: overviewRunningCount,
      attentionCount: attentionNeedsInputCount,
      waiting: overviewWaiting,
      usage: {
        contextPercent: overviewUsageOwned && composerContextUsageCell.get()?.maxTokens ? composerContextUsageCell.get()!.percentage : undefined,
        costUsd: overviewUsageOwned ? sessionCostUsdCell.get() ?? undefined : undefined, limit: overviewLimit,
      },
      spaces: overviewSpace ? { id: overviewSpace.id, name: overviewSpace.name, workspace: overviewWorkspaceName } : undefined,
    },
    readGit: readOverviewGit,
    run: runShellOverviewAction,
    openWaiting: openOverviewWaiting,
    stop: overviewRunning ? stopOverviewTurn : undefined,
    copyText: copyOverviewText,
    insertText: insertOverviewText,
    searchFiles: searchOverviewFiles,
    openFile: openOverviewFile,
    searchHistory: searchOverviewHistory,
    barItems: overviewBarItems,
    pullRequest: overviewPullRequest,
    listSessions: listOverviewSessions,
    currentSession: selectedSession ? readOverviewSession : undefined,
    openSession: openOverviewSession,
    commands: {
      ids: listPluginCommands('tui').filter(command => !disabledPlugins.has(command.pluginId)
        && (command.requires !== 'session' || selectedSession)
        && (command.requires !== 'repository' || gitRepoCwd || workspaceCwd)).map(command => command.id),
      run: runPluginCommandId,
      // The whole palette, host commands included, each run as the palette runs it.
      list: listOverviewCommands,
    },
  }), [sessions, toolbarIconSet, gitRepoCwd, workspaceCwd, selectedSessionKey, selectedSession, overviewNeedsInput, overviewRunning, composerActivityVisible, composerSendStartedAt, overviewRunningCount, attentionNeedsInputCount, overviewSpace, overviewWorkspaceName, readOverviewGit, runShellOverviewAction, runPluginCommandId, disabledPlugins, overviewWaiting, overviewUsageOwned, overviewLimit?.label, overviewLimit?.percent, overviewPullRequest, openOverviewWaiting, overviewBarItems, listOverviewCommands])
  const shellOverviewService = useMemo(() => liveService(shellOverviewCell), [shellOverviewCell])
  // Services whose value moves while a view is open. Only the view that declares one follows it.
  const browserLocationCell = useDerivedCell<NonNullable<TuiPluginServices['browser-location']>>([surfaceBrowserRecentCell], () => ({
    recent: surfaceBrowserRecentCell.get(),
    opened: (url: string) => setSurfaceBrowserRecent((current) => [url, ...current.filter((entry) => entry !== url)].slice(0, 12)),
  }), [])
  const coordinationServiceCell = useDerivedCell<NonNullable<TuiPluginServices['coordination']>>([coordBoardRunIdCell], () => ({
    initialRunId: coordBoardRunIdCell.get(),
    revealRun: revealAcceptedRun,
    openAgentSession: openCoordinationAgentSession,
    watchAgentSessions: watchCoordinationAgentSessions,
    watchRun: watchCoordinatorRun,
    copyJoinCommand: copyCoordinationJoinCommand,
  }), [revealAcceptedRun])
  const worktreeTasksCell = useDerivedCell<NonNullable<TuiPluginServices['worktree-tasks']>>([worktreeDraftCell, worktreeBusyCell, selectedWorktreeTaskCell], () => ({
    draft: worktreeDraftCell.get(), setDraft: setWorktreeDraft, busy: worktreeBusyCell.get(), submit: submitWorktreeTask,
    cancel: () => { setWorktreeModalOpen(false); setWorktreeDraft('') },
    pending: worktreeConfirm, task: selectedWorktreeTaskCell.get(),
    confirmPending: () => {
      const action = worktreeConfirm
      setWorktreeConfirm(null)
      if (action === 'merge') void mergeSelectedWorktreeTask(); else void discardSelectedWorktreeTask()
    },
    dismissPending: () => setWorktreeConfirm(null),
  }), [worktreeConfirm])
  const pluginServices = useMemo((): TuiProvidedPluginServices => ({
    ...(subagentTranscriptSelection ? { 'subagent-transcript': {
      label: subagentTranscriptSelection.agent.taskDescription || subagentTranscriptSelection.agent.agentId,
      agentId: subagentTranscriptSelection.agent.agentId,
      load: (signal: AbortSignal) => readTuiSubagentTranscriptAsync(subagentTranscriptSelection.parent, subagentTranscriptSelection.agent.agentId, density, signal),
    } } : {}),
    composer: {
      insertPrompt: insertComposerPromptText,
      appendDiffNote: (prompt: string, notice?: string) => {
        appendDiffCommentPromptToComposer(prompt)
        showNotice('info', notice ?? 'Diff comment added to composer')
      },
      askAboutSelection: (request: SelectionAskInput) => { void askAgentAboutSelection(request) },
      insertText: (text: string, notice?: string) => {
        insertComposerTextAtCursor(text)
        setComposerActive(true)
        showNotice('info', notice ?? 'Added to composer')
      },
      readDraft: () => composerTextareaRef.current?.plainText ?? composerDraftRef.current,
      liveCommands: () => composerLiveSlashCommandsCell.get(),
      appendPrompt: (prompt: string, notice: string) => {
        appendDiffCommentPromptToComposer(prompt)
        setSurfacePanelFocused(false)
        showNotice('info', notice)
      },
    },
    clipboard: { write: (text: string) => writeClipboard(text, renderer), read: readClipboardText },
    'open-file': { open: (path: string, line?: number | null) => openEditorAt(path, line ?? null) },
    notices: { show: (kind: 'info' | 'error', text: string, durationMs?: number) => showNotice(kind, text, durationMs) },
    'browser-location': liveService(browserLocationCell),
    ...(gitRepoCwd ? { 'file-history': { open: (path: string, where?: 'overlay' | 'window') => openFileHistory(path, where) } } : {}),
    'scroll-preferences': { velocity: velocityScrollEnabled, toggleVelocity: toggleVelocityScroll },
    coordination: liveService(coordinationServiceCell),
    ...(worktreeModalOpen || worktreeConfirm ? { 'worktree-tasks': liveService(worktreeTasksCell) } : {}),
    ...(viewDraft ? { 'view-studio': {
      draft: viewDraft,
      saved: viewDraft.builtin ? { ...viewDraft, overrides: builtinViewEdits[viewDraft.base] ?? {} } : allCustomViews.find((view) => view.id === viewDraft.id) ?? null,
      layout: { top: focusMode ? 1 : 4, width: Math.min(VIEW_STUDIO_WIDTH, Math.max(width - 4, 30)), height: Math.max(height - (focusMode ? 1 : 4) - 1, 16) },
      density: globalDensity,
      change: changeViewDraft, save: saveViewDraft, discard: discardViewDraft, remove: deleteViewDraft,
    } } : {}),
    themes: {
      mode: themeMode, light: isLightThemeMode(themeMode), choose: choosePluginTheme,
      origin: themeMenuOriginRef.current, preview: setThemeMode, cancel: closeThemeMenu,
      following: themeFollowsTerminal, toggleFollow: toggleThemeFollowsTerminal,
      showBorders, toggleBorders,
    },
    playbooks: tuiPlaybooks,
    bookmarks: tuiBookmarks,
    schedules: tuiSchedules,
    beads: tuiBeads,
    projects: tuiProjects,
    'chief-of-staff': tuiChiefOfStaff,
    pstack: tuiPstack,
    'matt-skills': tuiMattSkills,
    'spec-kit': tuiSpecKit,
    compound: tuiCompound,
    'session-navigation': { open: openSessionAtMessage },
    'workspace-navigation': {
      openGit: cwd => { setPluginOverlay(null); openSurfaceWindow('diff', { cwd }) },
      openRun: id => {
        if (!isPluginEnabled('coordination')) throw new Error('Enable the Coordination plugin to open a team.')
        setCoordBoardRunId(id)
        setPluginOverlay('coordination')
      },
      openWorkflow: (cwd, launch) => {
        if (!isPluginEnabled('coordination')) throw new Error('Enable the Coordination plugin to start a team.')
        setScopedRepositoryOverlay({ surface: 'new-workflow', cwd, launch: {
          ...launch,
          start: async (params, signal) => {
            const result = await launch.start(params, signal)
            registerAcceptedRun(result)
            return result
          },
        } })
        setPluginOverlay('new-workflow')
      },
    },
    'activity-control': activityControl,
    provenance: tuiProvenance,
    'line-cost': tuiLineCost,
    archive: tuiArchive,
    panels: tuiPanels,
    'session-export': tuiSessionExport,
    comprehension: tuiComprehension,
    multiplayer: tuiMultiplayer,
    checkpoints: tuiCheckpoints,
    'session-insights': tuiSessionInsights,
    'remote-access': tuiRemoteAccess,
    'daily-summary': { read: readPluginDailySummary },
    'whats-new': { read: readPluginWhatsNew },
    handoff: tuiHandoff,
    'run-launch': runLaunchService,
    'task-control': {
      jumpTo: jumpToTaskCard,
      readOutput: (session: Session, taskId: string) => readTaskOutput(session, taskId),
      stop: async (session: Session, taskId: string, signal?: AbortSignal) => {
        signal?.throwIfAborted()
        if (session.provider !== 'claude' || session.isPending) throw new Error('This session cannot stop background tasks')
        const result = await runTuiSessionAction(session, { action: 'stopTask', taskId, provider: 'claude' })
        signal?.throwIfAborted()
        if (result.stopped !== true) throw new Error('No running task to stop (session not warm)')
      },
    },
    messaging: { list: (exclude?: string) => listTuiAddressableSessions(exclude), send: sendTuiCrossSessionMessage },
    'session-diagnostics': {
      read: async (session: Session) => (await readTuiSessionDiagnostics(session)).sections ?? [],
      run: (session: Session, action: string, extra: Record<string, unknown>) => runTuiSessionAction(session, { ...extra, action }),
      hasControls: (session: Session) => session.provider === 'claude',
    },
    // The bridges are offered only while a Claude session can use one (pluginServiceGaps says so otherwise).
    ...(canUseChannelBridge ? { 'channel-bridge': { routed: routeComposerToBridge, toggleRoute: toggleComposerBridgeRoute, accentColor: composerAccentColor } } : {}),
    ...(canUseIdeBridge ? { 'ide-bridge': { routed: routeComposerToIde, toggleRoute: toggleComposerIdeRoute, accentColor: composerAccentColor, sendComment: (text: string) => insertComposerPromptText(text) } } : {}),
  // The callbacks are the root's stable events and setters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [subagentTranscriptSelection, density, renderer, velocityScrollEnabled, Boolean(gitRepoCwd), canUseChannelBridge, canUseIdeBridge, routeComposerToBridge, routeComposerToIde, composerAccentColor, browserLocationCell, coordinationServiceCell, worktreeTasksCell, themeMode, runLaunchService, revealAcceptedRun,
    // The theme picker and View Studio read these through their services while open.
    themeFollowsTerminal, showBorders, themeMenuOpen, worktreeModalOpen, worktreeConfirm, viewDraft, builtinViewEdits, allCustomViews, focusMode, width, height, globalDensity])
  // The session fleet changes on every poll, so only a view that asks for it is
  // handed a bag holding it; the rest keep the stable one above.
  const fleetDetailOwned = Boolean(sessionDetail && selectedSession && transcriptSession
    && sessionKey(transcriptSession) === sessionKey(selectedSession))
  const sessionFleetCell = useDerivedCell<NonNullable<TuiPluginServices['session-fleet']>>([sidebarSessionActivityCell, fleetAlertsCell], () => ({
      sessions,
      activity: sidebarSessionActivityCell.get(),
      alerts: fleetAlertsCell.get(),
      selected: selectedSession,
      // The selected session's transcript counts only once the detail on screen is that session's.
      selectedCards: fleetDetailOwned ? transcriptCards : null,
      selectedContext: fleetDetailOwned ? sessionDetail?.contextUsage ?? null : null,
      selectedModel: fleetDetailOwned ? sessionDetail?.info?.currentModel ?? null : null,
      selectedMessageCount: fleetDetailOwned && sessionDetail ? rawDocument(sessionDetail).length : null,
      tabs: {
        sessions: visibleTabSessions,
        pinned: pinnedTabs,
        selectedKey: selectedSessionKey,
        row: pinnedTabsRowOption,
        toggleRow: toggleSessionTabsRow,
        togglePin: toggleSessionTabPin,
        move: moveSessionTab,
        close: closeSessionTab,
      },
      select: (session: Session) => selectTabSession(session),
      open: (session: Session) => {
        // A session found outside the sidebar's page (an index search hit) has no list entry to resolve
        // from, so it is a tab first; the selection falls back to the open tabs.
        const key = sessionKey(session)
        if (!sessions.some((listed) => sessionKey(listed) === key)) {
          setOpenTabSessions((current) => (current.some((tab) => sessionKey(tab) === key) ? current : [...current, session]))
        }
        selectTabSession(session)
        setFocusedPane('messages')
      },
      openAlert: (alertKey: string) => {
        const item = attentionItemsCell.get().find((candidate) => candidate.key === alertKey)
        if (!item) return false
        openAttentionSession(item)
        return true
      },
    }), [sessions, selectedSession, fleetDetailOwned, transcriptCards, sessionDetail, visibleTabSessions, pinnedTabs, pinnedTabsRowOption, toggleSessionTabsRow, selectedSessionKey, toggleSessionTabPin, moveSessionTab, closeSessionTab])
  const fleetPluginServices = useMemo((): TuiProvidedPluginServices => (fleetViewShown ? {
    ...pluginServices,
    'session-fleet': liveService(sessionFleetCell),
    // The strip itself, for the Tab manager (the same contract the Web's tabs serve).
    'session-tabs': {
      sessions: visibleTabSessions,
      pinned: pinnedTabs,
      selectedKey: selectedSessionKey,
      keyOf: sessionKey,
      row: pinnedTabsRowOption,
      toggleRow: toggleSessionTabsRow,
      togglePin: toggleSessionTabPin,
      move: moveSessionTab,
      close: closeSessionTab,
      select: (session: Session) => { selectTabSession(session); setFocusedPane('messages') },
    },
  } : pluginServices), [fleetViewShown, pluginServices, sessionFleetCell, visibleTabSessions, pinnedTabs, pinnedTabsRowOption, toggleSessionTabsRow, selectedSessionKey, toggleSessionTabPin, moveSessionTab, closeSessionTab])
  const overviewPluginServices = useMemo(() => ({ ...pluginServices, 'shell-overview': shellOverviewService }), [pluginServices, shellOverviewService])
  const topBarServices = useMemo(() => ({ 'shell-overview': shellOverviewService }), [shellOverviewService])
  const pluginServicesFor = (surfaceId: PluginSurfaceId): TuiProvidedPluginServices => (
    pluginSurfaceWants(surfaceId, 'shell-overview') ? overviewPluginServices
      : pluginSurfaceWants(surfaceId, 'session-fleet') || pluginSurfaceWants(surfaceId, 'session-tabs') ? fleetPluginServices : pluginServices
  )
  // Why a service the root offers only sometimes is missing right now.
  const pluginServiceGaps = useMemo((): Partial<Record<PluginServiceId, string>> => ({
    ...(canUseChannelBridge ? {} : { 'channel-bridge': 'Select a Claude session to use the channel bridge' }),
    ...(canUseIdeBridge ? {} : { 'ide-bridge': 'Select a Claude session to use the IDE bridge' }),
  }), [canUseChannelBridge, canUseIdeBridge])
  // An overlay whose service went away closes, as the bridge panels did when the session stopped being Claude's.
  useEffect(() => {
    if (pluginOverlay && getPluginSurface(pluginOverlay).services.some((id) => pluginServiceGaps[id])) setPluginOverlay(null)
  }, [pluginOverlay, pluginServiceGaps])
  const {
    pluginSessionFor, pluginLiveTranscript, windowPluginServices, closeFolderPicker,
    folderPickerServices, registerFolderPickerKeys, surfacePluginCaptureChange, closePluginOverlay,
    openFileHistory, closeFileHistory, registerFileHistoryKeys, fileHistoryServices, openEditorAt,
  } = usePluginSessionForGroup({
    pinnedSessionOf, selectedSession, pluginOpenRequestsCell, selectedSessionKey,
    liveTranscriptMessagesForSession, pluginServices, windowShellSelectionRef,
    setFolderPickerForNewSession, handleNewSessionFolderSelected, folderPickerKeyHandlerRef,
    surfacePluginKeyCaptureRef, pluginOverlay, setEditorInitialPath, setEditorInitialLine,
    setCheckpointFocusPrompt, setPluginOverlay, showNotice, openPopoverWindow, setFileHistoryPath,
    fileHistoryKeyHandlerRef, askAgentAboutSelection,
  })
  // Turning a plugin off closes its overlay; its windows say it is off.
  useEffect(() => {
    if (pluginOverlay && disabledPlugins.has(getPluginSurface(pluginOverlay).pluginId)) setPluginOverlay(null)
    if (fileHistoryPath && disabledPlugins.has('file-history')) setFileHistoryPath(null)
  }, [pluginOverlay, fileHistoryPath, disabledPlugins])
  // The teammates panel is the store's, so any opener (⌃K t, the attention
  // badge) can raise it: with its plugin off it closes again and says why. The
  // team is untouched — closing the panel never stops a teammate.
  useEffect(() => {
    if (!teammatesModalOpen || !disabledPlugins.has(getPluginSurface('teammates').pluginId)) return
    showNotice('info', 'Teammates are off · turn Coordination on in Plugins (⌃K palette)')
    closeInteractiveCoordinator()
  }, [teammatesModalOpen, disabledPlugins])
  const {
    registerTeammatesKeys, offerTeammatesPlacement, registerPluginOverlayKeys,
    pluginSelectedDetail, offerPopoverPlacement, returnPopoverWindow, moveSurfaceToPanel: moveStandardSurfaceToPanel,
    currentWindowLayoutAction,
  } = useRegisterTeammatesKeysGroup({
    teammatesKeyHandlerRef, pluginOverlayKeyHandlerRef, selectedSessionKey, sessionDetail,
    openPopoverWindow, setPopoverOpen, openSurfaceWindow, setContextMenu, width, openPopoverTab,
    openPopoverInNewTab, readerPin, pinnedSessionOf, windowSurfaceMeta, workspaceContext,
    returningPopoverRef, closeSurfaceWindow, openTabByKey, setOpenTabSessions, selectTabSession,
    surfacePanel, gitRepoCwd, setSurfacePanelOpen, setSurfacePanelFocused, setSurfacePanel,
    reconciledSplitTree, visibleSplitPaneCount, splitArrangement, stackedSplit, splitReaderLast,
  })

  const moveSurfaceToPanel = useStableEvent((surface: WindowSurfaceId) => {
    if (surfaceKindOf(surface) !== 'engineering-inspector') { moveStandardSurfaceToPanel(surface); return }
    closeSurfaceWindow(surface, true)
    engineeringLayout.setPreferences(previous => ({ ...previous, inspectorPlacement: 'dock', inspectorOpen: true, inspectorExpanded: false }))
    focusReaderFromSplit()
  })

  const planPaneArrangement = (action: WindowLayoutAction) => {
    const focused = splitFocusIndex ?? 0
    if (action.startsWith('reader-')) return movePaneToEdge(currentPaneTree(), focused, action.slice(7) as 'left' | 'right' | 'top' | 'bottom')
    const wanted = action === 'two' ? 2 : action === 'grid-six' ? 6 : action === 'grid' ? 4 : 3
    const keys = [...orderedWindowKeys]
    const candidates = [...openTabSessions, ...sessions].filter((session, index, all) => all.findIndex(entry => sessionKey(entry) === sessionKey(session)) === index)
    if (keys.some(key => !isSurfaceWindowKey(key))) for (const candidate of candidates) {
      if (keys.length >= wanted) break
      const key = sessionKey(candidate)
      if (!keys.includes(key) && !parkedWindowKeysRef.current.has(key)) keys.push(key)
    }
    return arrangePaneTree(keys, false, action === 'main-stack' ? 'stack' : action === 'grid' || action === 'grid-six' ? 'grid' : 'columns', focused)
  }
  // ⌃B space: tmux's next-layout over the menu's arrangements, remembering where it left off.
  const cycledLayoutRef = useRef(-1)
  const cycleWindowLayout = useStableEvent(() => {
    const order: Array<{ action: WindowLayoutAction; label: string }> = [
      { action: 'two', label: 'Two panes' }, { action: 'main-stack', label: 'Focused pane and a stack' },
      { action: 'grid', label: 'Grid of four' }, { action: 'grid-six', label: 'Grid of six' },
    ]
    cycledLayoutRef.current = (cycledLayoutRef.current + 1) % order.length
    const next = order[cycledLayoutRef.current]!
    applyWindowLayout(next.action)
    showNotice('info', `Layout · ${next.label} · ⌃B space for the next`)
  })
  // Stable, so the picker does not re-register its key handler on every root render.
  const setWindowPickerKeyHandler = useStableEvent((handler: (key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean) => { windowPickerKeyHandlerRef.current = handler })
  const applyWindowLayout = useStableEvent((action: WindowLayoutAction) => {
    setWindowSurfacePeek(null)
    setWindowPickerOpen(false)
    if (action === 'fullscreen') { presentWindow('fullscreen'); return }
    if (action === 'fill') { presentWindow('zoom'); return }
    const next = planPaneArrangement(action)
    if (!next) { showNotice('info', 'Open a pane before choosing a layout'); return }
    checkpointWindowLayout()
    setWindowZoom(null)
    const additions = [...openTabSessions, ...sessions].filter(session => next.keys.includes(sessionKey(session)))
    setOpenTabSessions(current => [...current, ...additions.filter(session => !current.some(tab => sessionKey(tab) === sessionKey(session)))])
    commitWindowKeys(next.keys, next)
    showNotice('info', `Layout · ${WINDOW_LAYOUT_NOTICE_LABELS[action]}`)
  })

  const applyWindowSessionDrop = useStableEvent((session: Session, drop: WindowSessionDrop) => {
    const key = sessionKey(session)
    const plan = planWindowSessionDrop({
      arrangement: splitArrangement, orientation: splitOrientation,
      readerLast: splitReaderLast, count: splitPaneCount, pins: splitPinnedKeys,
    }, key, drop)
    if (!plan) { showNotice('info', 'The layout is full · drop on a pane’s middle to replace it'); return }
    checkpointWindowLayout()
    setOpenTabSessions((prev) => prev.some((tab) => sessionKey(tab) === key) ? prev : [...prev, session])
    setSplitPinnedKeys(plan.pins)
    setWindowArrangement(plan.arrangement, plan.readerLast)
    applySplitOrientation(plan.orientation, true)
    setSplitPaneCount(plan.count)
    if (!engineeringLayout.active) void writeTuiSplitPanes(plan.count).catch(() => {})
    showNotice('info', `${fitText(formatSessionTitle(session), 40).trimEnd()} · window moved`)
  })

  // Replace window `index` with `session`; a session already in another pane swaps with it.
  // Drop plans work on the pins, so a window index becomes its session's pin index.
  const dropSessionOnPane = useStableEvent((session: Session, index: number, fromPane: number | null) => {
    const pin = pinIndexOfWindow(index)
    if (fromPane !== index && pin >= 0) applyWindowSessionDrop(session, { kind: 'replace', index: pin })
  })
  const insertSessionBesidePane = useStableEvent((session: Session, index: number, edge: WindowDropZone) => {
    const pin = pinIndexOfWindow(index)
    if (pin >= 0) applyWindowSessionDrop(session, { kind: 'insert', index: pin, edge })
  })

  // Lay out exactly `keys` (every window in display order): the pins, the
  // surface windows and the slot order all follow from it. Tabs and floating
  // windows are moved by handing this a list with them in or out.
  const commitWindowKeys = useStableEvent((keys: string[], tree?: WindowSplitTree) => {
    const sessionKeys = keys.filter((key) => !isSurfaceWindowKey(key))
    setWindowOrder(keys)
    setWindowSurfaces(keys.filter(isSurfaceWindowKey).map(surfaceIdOfKey))
    setSplitPinnedKeys(sessionKeys)
    setSplitPaneCount(sessionKeys.length)
    // Swapping tabs replaces a pin without changing the split preference.
    // Saving it synchronously reads, writes and renames tui.json.
    if (!engineeringLayout.active && sessionKeys.length !== splitPaneCount) void writeTuiSplitPanes(sessionKeys.length).catch(() => {})
    if (tree) setWindowSplitTree(tree)
    else if (!windowSplitTree && splitArrangement === 'split' && keys.length > SPLIT_PANE_MAX) setWindowArrangement('main-stack', splitReaderLast)
  })
  const windowKeyTitle = (key: string) => (isSurfaceWindowKey(key)
    ? surfaceTitle(surfaceIdOfKey(key))
    : (() => { const session = openTabByKey.get(key) ?? sessions.find((entry) => sessionKey(entry) === key); return session ? formatSessionTitle(session) : key })())
  // `key` becomes a tab of `anchor`'s frame, and the frame shows it.
  const tabWindowOnto = useStableEvent((key: string, anchor: string, session?: Session) => runTabWindowOnto({ isolatedView: engineeringLayout.active,
    shownPopoverTab, checkpointWindowLayout, liveWindowStacks, laidOutWindowKeys, currentPaneTree,
    closePopoverTab, setWindowZoom, setWindowStacks, orderedWindowKeys, commitWindowKeys,
    setOverviewPendingTarget, openTabByKey, setOpenTabSessions, floatingKey, setFloatingWindow,
    shownFirstWindowKeys, showNotice, windowKeyTitle,
  }, key, anchor, session))
  // Show tab `key` in its frame.
  const activateWindowTab = useStableEvent((key: string) => {
    const stack = windowStackFor(key)
    const frame = stack?.find((member) => laidOutWindowKeys.has(member))
    if (!stack || !frame || frame === key) return
    checkpointWindowLayout()
    if (windowPresentation) setWindowPresentation({ ...windowPresentation, target: key })
    commitWindowKeys(replaceWindowKey(shownFirstWindowKeys(), frame, key))
    if (!isSurfaceWindowKey(key)) {
      setWorkspaceHasSession(true)
      setComposerPaneTargetKey(key)
      setSelectedSessionKey(key)
      const index = windowItems.findIndex(item => windowItemKey(item) === frame)
      if (index >= 0) setSplitFocusIndex(index)
      setFocusedPane('messages')
    }
  })
  const stepWindowTab = useStableEvent((delta: number) => {
    const item = focusedWindowItem
    const key = item ? windowItemKey(item) : null
    const stack = key ? windowStackFor(key) : null
    const next = key && stack ? stackNeighbour(stack, key, delta) : null
    if (!next) { showNotice('info', 'This window has no other tabs · ⌃B t makes it a tab of the one before'); return }
    activateWindowTab(next)
  })
  const dropWindowSurfaceState = (key: string) => {
    if (!isSurfaceWindowKey(key)) return
    windowSurfaceKeysRef.current.delete(surfaceIdOfKey(key))
    windowSurfaceCaptureRef.current.delete(surfaceIdOfKey(key))
  }
  // Close one tab: the frame goes on showing the next one.
  const closeWindowTab = useStableEvent((key: string, remember = true) => {
    const stack = windowStackFor(key)
    if (!stack) return
    if (remember) rememberClosedWindow(key)
    checkpointWindowLayout()
    setWindowStacks(removeFromStack(liveWindowStacks, key))
    if (laidOutWindowKeys.has(key)) {
      const successor = stackSuccessor(stack, key)
      if (successor) commitWindowKeys(replaceWindowKey(shownFirstWindowKeys(), key, successor))
    }
    clearClosedSession(key)
    dropWindowSurfaceState(key)
  })
  // ⌃B ! — the tab leaves its frame and becomes a window of its own beside it.
  const breakOutWindowTab = useStableEvent((key: string) => runBreakOutWindowTab({ isolatedView: engineeringLayout.active,
    windowStackFor, showNotice, laidOutWindowKeys, currentPaneTree, readerAreaWidth,
    windowAreaHeight, splitTreeLimits, checkpointWindowLayout, setWindowStacks, liveWindowStacks,
    setWindowZoom, commitWindowKeys, setOverviewPendingTarget, floatWindowKey,
  }, key))
  // ⌃B t — the focused window becomes a tab of the window before it.
  const tabFocusedWindow = useStableEvent((target: number | null = splitFocusIndex) => {
    if (target === null && shownPopoverTab && windowItems[0]) {
      const id = shownPopoverTab
      checkpointWindowLayout(); closePopoverTab(id, true)
      tabWindowOnto(surfaceWindowKey(id), windowItemKey(windowItems[0]))
      return
    }
    if (target === FLOATING_PANE_INDEX && floatingKey && windowItems[0]) { tabWindowOnto(floatingKey, windowItemKey(windowItems[0])); return }
    if (target === null || target === FLOATING_PANE_INDEX || !windowItems[target]) {
      showNotice('info', 'Open another pane to create a tab group')
      return
    }
    const anchor = windowItems[target === 0 ? 1 : target - 1]
    if (!anchor) { showNotice('info', 'No other window to join'); return }
    const key = windowItemKey(windowItems[target]!)
    tabWindowOnto(key, windowItemKey(anchor))
    setSplitFocusIndex(Math.max(0, target === 0 ? 0 : target - 1))
  })

  // ⌃B f — the focused window floats over the layout; again, it docks back.
  const floatWindowKey = useStableEvent((key: string, session?: Session) => {
    checkpointWindowLayout()
    const area = windowAreaRect() ?? { width: readerAreaWidth, height: windowAreaHeight }
    let keys = shownFirstWindowKeys()
    if (floatingKey) keys = [...keys, floatingKey]
    const stack = windowStackFor(key)
    if (stack) {
      setWindowStacks(removeFromStack(liveWindowStacks, key))
      const successor = laidOutWindowKeys.has(key) ? stackSuccessor(stack, key) : null
      if (successor) keys = replaceWindowKey(keys, key, successor)
    }
    if (session && !openTabByKey.has(key)) setOpenTabSessions((prev) => prev.some(tab => sessionKey(tab) === sessionKey(session)) ? prev : [...prev, session])
    const slot = keys.indexOf(key)
    commitWindowKeys(keys.filter((entry) => entry !== key))
    setFloatingWindow({ key, slot: slot < 0 ? fittedWindowKeys.length : slot, rect: floatingWindow?.key === key ? clampFloatingRect(floatingWindow.rect, area) : defaultFloatingRect(area) })
    setWindowZoom(null)
    setFocusedPane('messages')
    setSplitFocusIndex(FLOATING_PANE_INDEX)
    showNotice('info', `${fitText(windowKeyTitle(key), 40).trimEnd()} floats · drag its title, ◢ resizes · ⌃B f docks it`)
  })
  const dockFloatingWindow = useStableEvent(() => {
    if (!floatingKey) return
    checkpointWindowLayout()
    // Back in its old slot, and among the windows shown: past them it would dock out of sight.
    const keys = shownFirstWindowKeys()
    keys.splice(Math.min(floatingWindow?.slot ?? keys.length, fittedWindowKeys.length), 0, floatingKey)
    commitWindowKeys(keys)
    setFloatingWindow(null)
    if (isSurfaceWindowKey(floatingKey)) pendingSurfaceFocusRef.current = surfaceIdOfKey(floatingKey)
    else setSplitFocusIndex(null)
    setOverviewPendingTarget(floatingKey)
  })
  const closeFloatingWindow = useStableEvent((remember = true) => {
    if (!floatingKey) return
    if (remember) rememberClosedWindow(floatingKey)
    checkpointWindowLayout()
    dropWindowSurfaceState(floatingKey)
    setFloatingWindow(null)
    clearClosedSession(floatingKey)
    if (splitFocusIndex === FLOATING_PANE_INDEX) setSplitFocusIndex(hasPrimaryFrame ? null : windowItems.length ? 0 : null)
  })
  const toggleFloatingFocused = useStableEvent((target: number | null = splitFocusIndex) => {
    if (target === null && shownPopoverTab) {
      const id = shownPopoverTab
      checkpointWindowLayout(); closePopoverTab(id, true); floatWindowKey(surfaceWindowKey(id)); return
    }
    if (target === FLOATING_PANE_INDEX && floatingKey) { dockFloatingWindow(); return }
    const item = target === null ? null : windowItems[target]
    if (!item) {
      if (floatingKey) { setFocusedPane('messages'); setSplitFocusIndex(FLOATING_PANE_INDEX); return }
      showNotice('info', 'Focus a pane to float it')
      return
    }
    floatWindowKey(windowItemKey(item))
  })
  // A shell straight into a floating window, like tmux's popup.
  const floatNewShell = useStableEvent(() => {
    let surface: WindowSurfaceId = 'terminal'
    const taken = new Set([...windowSurfaces, ...popoverTabs, ...[...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)])
    for (let instance = 2; taken.has(surface); instance += 1) surface = `terminal#${instance}`
    floatWindowKey(surfaceWindowKey(surface))
  })
  const startFloatGesture = (mode: 'move' | 'resize', event: { x: number; y: number }) => {
    // A press always begins a gesture: one still recorded is a release that never arrived.
    if (!floatingWindow || windowPresentation) return
    floatGestureRef.current = { mode, x: event.x, y: event.y, rect: clampFloatingRect(floatingWindow.rect, { width: readerAreaWidth, height: windowAreaHeight }) }
    setFloatGesturing(true)
  }
  // Where a floating window let go here would dock: a window's title row
  // makes it a tab there, the window area's outer edge puts it back in the layout.
  const floatDockTarget = (point: { x: number; y: number }): { kind: 'tab'; pane: number } | { kind: 'edge' } | null => {
    const area = windowAreaRect()
    if (!area) return null
    const target = dropTargetAt(point)
    // A title row, not a window's middle: a float is moved over windows all the
    // time, and letting go there must leave it floating where it was put.
    if (target.pane !== null && target.title) return { kind: 'tab', pane: target.pane }
    if (point.x <= area.x || point.x >= area.x + area.width - 1 || point.y >= area.y + area.height - 1) return { kind: 'edge' }
    return null
  }
  const floatDockHintCell = useCell<{ label: string; rect: { x: number; y: number; width: number; height: number }; x: number; y: number } | null>(null), setFloatDockHint = floatDockHintCell.set
  const moveFloatGesture = (event: { x: number; y: number }) => runMoveFloatGesture({ isolatedView: engineeringLayout.active,
    floatGestureRef, floatingWindow, checkpointWindowLayout, floatDockTarget, windowAreaRect,
    rectOf, dropTargetAt, nestedDropPlan, setFloatDockHint, windowNumberOffset, readerAreaWidth,
    windowAreaHeight, setFloatingWindow,
  }, event)
  floatGestureImplRef.current = { start: (event) => startFloatGesture('move', event), move: (event) => moveFloatGesture(event), end: (event) => endFloatGesture(event) }
  const endFloatGesture = (event?: { x: number; y: number }) => runEndFloatGesture({ isolatedView: engineeringLayout.active,
    floatGestureRef, setFloatGesturing, setFloatDockHint, floatingKey, dropTargetAt,
    nestedDropPlan, setFloatingWindow, applyNestedDrop, floatDockTarget, windowItems,
    tabWindowOnto, windowItemKey, dockFloatingWindow,
  }, event)
  // Esc during a drag puts everything back as it was when the drag started.
  const cancelPointerGesture = () => runCancelPointerGesture({ isolatedView: engineeringLayout.active,
    treeDividerDrag: treeDividerDragCell.get(), setTreeDividerDrag, treeDividerActivePathRef, treeDividerCheckpointedRef,
    undoWindowLayout, floatGestureRef, setFloatGesturing, setFloatDockHint, setFloatingWindow,
    sessionPressRef, setSessionPressing, setSessionDrag, splitDividerDragging: splitDividerDraggingCell.get(), splitDividerPoint: splitDividerPointCell.get(),
    setSplitDividerDragging, setSplitDividerPoint,
  })

  // Set the window order and keep the pins in the same order: sessions fill
  // their slots in pin order, so a pin order that disagreed would undo the move.
  // Visible sessions lead the pins, so a move among them never changes which
  // sessions fit; the hidden ones keep their pin order behind them.
  const applyWindowOrder = useStableEvent((next: string[]) => {
    setWindowOrder(next)
    const shown = new Set(fittedWindowKeys)
    const sessionsInOrder = next.filter((key) => !isSurfaceWindowKey(key) && shown.has(key))
    setSplitPinnedKeys((current) => [...sessionsInOrder, ...current.filter((key) => !sessionsInOrder.includes(key))])
  })
  // The windows on screen, then the hidden ones: every move is made on this,
  // so a hidden session's slot between two visible windows cannot pull a
  // visible session into the place another window was moved to.
  const shownFirstWindowKeys = () => [...fittedWindowKeys, ...orderedWindowKeys.filter((key) => !fittedWindowKeys.includes(key))]
  // Exchange two windows (by window index); either may be a surface.
  const swapWindows = useStableEvent((a: number, b: number) => {
    const keyA = windowItems[a] ? windowItemKey(windowItems[a]!) : null
    const keyB = windowItems[b] ? windowItemKey(windowItems[b]!) : null
    if (!keyA || !keyB || keyA === keyB) return
    checkpointWindowLayout()
    const base = shownFirstWindowKeys()
    applyWindowOrder(swapWindowSlots(base, base.indexOf(keyA), base.indexOf(keyB)))
  })
  // A surface window dragged by its title: the middle of another window swaps
  // the two, an edge puts it beside that window, the reader cannot take it.
  const dropSurfaceWindow = useStableEvent((fromPane: number, target: { zone: WindowDropZone | null; pane: number | null; insert: WindowDropZone | null }, point?: { x: number; y: number }) => {
    if (target.pane === null) {
      // Only a session can be in the reader; a surface let go over it floats there.
      const moving = windowItems[fromPane]
      if (target.zone && point && moving?.kind === 'surface') floatSurfaceAt(moving.surface, point)
      return
    }
    if (target.pane === fromPane) return
    if (!target.insert) { swapWindows(fromPane, target.pane); setSplitFocusIndex(target.pane); return }
    const moving = windowItems[fromPane]
    const anchor = windowItems[target.pane]
    if (!moving || !anchor) return
    checkpointWindowLayout()
    const before = target.insert === 'left' || target.insert === 'top'
    applyWindowOrder(moveWindowBeside(shownFirstWindowKeys(), windowItemKey(moving), windowItemKey(anchor), before))
    pendingSurfaceFocusRef.current = moving.kind === 'surface' ? moving.surface : null
  })
  // A session dropped on a surface window: a session already in a pane trades
  // places with it; one from the rail or a tab becomes a pane beside it.
  const dropSessionOnSurfaceWindow = useStableEvent((session: Session, index: number, edge: WindowDropZone | null, fromPane: number | null) => runDropSessionOnSurfaceWindow({ isolatedView: engineeringLayout.active,
    windowItems, swapWindows, checkpointWindowLayout, applyWindowOrder, shownFirstWindowKeys,
    splitPinnedKeys, splitPaneCount, splitArrangement, splitOrientation, splitReaderLast,
    stackedSplit, showNotice, setOpenTabSessions, setWindowArrangement, applySplitOrientation,
    setSplitPaneCount, setWindowOrder, setSplitPinnedKeys,
  }, session, index, edge, fromPane))

  const findFrame = useMemo(() => createCachedLookup(renderer.root), [renderer])
  const rectOf = (id: string) => {
    // A popover tab holds the reader's place, so the reader's frame is the tab's
    // (the transcript behind it is hidden and has no size of its own).
    const box = findFrame(id === 'transcript-reader' && shownPopoverTab ? 'popover-tab-frame' : id) as unknown as { x: number; y: number; width: number; height: number } | null
    return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
  }
  // The same rectangle in the body's coordinates, for drawing an overlay over it.
  const bodyRect = <R extends { x: number; y: number }>(rect: R | null): R | null => rect ? { ...rect, x: rect.x - bodyOrigin.x, y: rect.y - bodyOrigin.y } : null
  const bodyRectOf = (id: string) => bodyRect(rectOf(id))
  const bodyWindowAreaRect = () => bodyRect(windowAreaRect())
  const inside = (rect: { x: number; y: number; width: number; height: number }, point: { x: number; y: number }) =>
    point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height
  const {
    dropTargetAt, windowAreaRect, dropSessionInWindow, floatSurfaceAt, nestedDropPlan,
    applyNestedDrop, readNestedDragPreview, readProjectedWindowGeometry,
  } = useDropTargetAtGroup({
    visibleSplitPaneCount, renderer, rectOf, inside, windowAreaRef, checkpointWindowLayout,
    selectTabSession, selectSidebarSession, splitFocusIndex, windowItems, hasPrimaryFrame,
    floatWindowKey, setFloatingWindow, windowZoom, fullscreenMode, orderedWindowKeys,
    fittedWindowKeys, windowItemKey, fittedWindows, readerAreaWidth, windowAreaHeight,
    splitOrientation, splitReaderLast, reconciledSplitTree, windowStackFor, shownPopoverTab,
    splitTreeLimits, showNotice, openTabByKey, setOpenTabSessions, setWindowStacks,
    liveWindowStacks, floatingKey, commitWindowKeys, setOverviewPendingTarget, sessionDragCell,
    windowPickerOpen, windowLayoutPreviewCell, primaryLeaf, splitArrangement, splitPaneCount,
    splitReaderShare, splitSecondaryShare, splitBottomShare, splitWeights, windowSurfaces,
    floatingWindow, selectedSessionKey, pinIndexOfWindow, splitPinnedKeys, savedWindowLayoutsCell,
    sessions, openTabSessions, surfaceRestorable, planPaneArrangement, windowBudgetHeight,
  })

  splitPaneActionsRef.current = {
    close: (paneIndex) => closeSplitPane(paneIndex),
    promote: (session) => { const index = windowItems.findIndex(item => item.kind === 'session' && sessionKey(item.session) === sessionKey(session)); if (index >= 0) toggleWindowZoom(index) },
    loadEarlier: (session) => loadEarlierHistory({ loader, refreshSelectedSessionDetail, selectedSession, sessionDetailMtimeRef, showNotice }, session),
    fullscreen: () => toggleFullscreenMode(),
    sessionMenu: (session, source, point, paneIndex) => openSessionMenu(session, source, point, paneIndex),
  }
  sessionDragImplRef.current = {
    press: (session, fromPane, event, onClick) => {
      // A floating window's title moves the window rather than dragging its session.
      if (fromPane === FLOATING_PANE_INDEX) { startFloatGesture('move', event); return }
      sessionPressRef.current = { session, fromPane, x: event.x, y: event.y, dragging: false, onClick }
      setSessionPressing(true)
    },
    pressStripTab: (session, event, onClick) => {
      sessionPressRef.current = { session, fromPane: null, x: event.x, y: event.y, dragging: false, onClick, strip: true }
      setSessionPressing(true)
    },
    pressSurface: (surface, fromPane, event) => {
      sessionPressRef.current = { session: null, surface, fromPane, x: event.x, y: event.y, dragging: false }
      setSessionPressing(true)
    },
    pressTab: (key, fromPane, event, onClick) => {
      sessionPressRef.current = { session: null, tab: key, fromPane, x: event.x, y: event.y, dragging: false, onClick }
      setSessionPressing(true)
    },
    pressReader: (session, event) => {
      sessionPressRef.current = { session, reader: true, fromPane: null, x: event.x, y: event.y, dragging: false }
      setSessionPressing(true)
    },
    move: (event) => {
      const press = sessionPressRef.current
      if (!press) return
      // Two cells of travel make it a drag, so a slightly shaky click is still a click.
      if (!press.dragging && Math.abs(event.x - press.x) + Math.abs(event.y - press.y) < 2) return
      press.dragging = true
      // Along the strip a tab reorders live, as Chrome's do; off it, it drags onto the windows.
      const strip = press.strip ? tabSelectRef.current : null
      if (strip && press.session && event.y === strip.y) {
        setSessionDrag(null)
        const index = tabIndexAt(strip, event.x)
        const target = index === null ? null : visibleTabSessions[pinnedRowCount + index]
        if (target && sessionKey(target) !== sessionKey(press.session)) moveSessionTabTo(press.session, target)
        return
      }
      const target = dropTargetAt(event)
      setSessionDrag({ session: press.session, surface: press.surface, tab: press.tab, reader: press.reader, fromPane: press.fromPane, ...target, x: event.x, y: event.y })
    },
    release: (event) => {
      const press = sessionPressRef.current
      sessionPressRef.current = null
      setSessionPressing(false)
      if (!press) return
      if (!press.dragging) {
        press.onClick?.()
        return
      }
      setSessionDrag(null)
      if (press.strip && tabSelectRef.current && event.y === tabSelectRef.current.y) return
      const target = dropTargetAt(event)
      const targetKey = target.pane !== null && windowItems[target.pane] ? windowItemKey(windowItems[target.pane]!) : null
      const movingKey = press.tab ?? (press.session ? sessionKey(press.session) : press.surface ? surfaceWindowKey(press.surface) : null)
      const sameFrame = (key: string | null) => key !== null && movingKey !== null && (key === movingKey || Boolean(windowStackFor(key)?.includes(movingKey)))
      if (press.reader && movingKey) {
        const edge = target.pane === null ? target.zone : target.insert
        if (edge && edge !== 'center' && !target.title) applyNestedDrop(movingKey, target, press.session ?? undefined)
        else if (targetKey) tabWindowOnto(movingKey, targetKey, press.session ?? undefined)
        return
      }
      const primaryKey = shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : null
      if (movingKey && primaryKey && target.pane === null && target.zone === 'center') {
        tabWindowOnto(movingKey, primaryKey, press.session ?? undefined)
        return
      }
      const edge = target.pane === null ? target.zone : target.insert
      if (movingKey && edge && edge !== 'center' && !target.title) {
        applyNestedDrop(movingKey, target, press.session ?? undefined)
        return
      }
      if (movingKey && targetKey && !target.insert) {
        if (!sameFrame(targetKey)) tabWindowOnto(movingKey, targetKey, press.session ?? undefined)
        return
      }
      // A tab dragged out of its strip: onto another window it joins that
      // window's tabs, anywhere else it becomes a window of its own.
      if (press.tab) {
        if (sameFrame(targetKey)) return
        if (targetKey) tabWindowOnto(press.tab, targetKey)
        else breakOutWindowTab(press.tab)
        return
      }
      // Onto a window's title row: a tab of that window.
      if (target.title && targetKey && movingKey) {
        if (!sameFrame(targetKey)) tabWindowOnto(movingKey, targetKey, press.session ?? undefined)
        return
      }
      if (!press.session) {
        if (press.surface && press.fromPane !== null) dropSurfaceWindow(press.fromPane, target, event)
        return
      }
      if (target.pane !== null && windowItems[target.pane]?.kind === 'surface') {
        dropSessionOnSurfaceWindow(press.session, target.pane, target.insert, press.fromPane)
        return
      }
      if (target.pane !== null && target.insert) insertSessionBesidePane(press.session, target.pane, target.insert)
      else if (target.pane !== null) dropSessionOnPane(press.session, target.pane, press.fromPane)
      else if (target.zone) dropSessionInWindow(press.session, target.zone, press.fromPane)
    },
  }
  const {
    dragSplitDivider, endSplitDividerDrag, toggleSplitPanes, applySplitOrientation,
    rotateSplitOrientation,
  } = useDragSplitDividerGroup({
    splitDividerPointCell, checkpointWindowLayout, windowAreaRect, setSplitDividerPoint,
    splitDividerDraggingCell, fittedWindows, rectOf, setSplitWeights, splitSecondaryShare,
    setSplitSecondaryShare, stackedSplit, splitReaderLast, splitReaderShare, setSplitReaderShare,
    setSplitDividerDragging, splitArrangement, splitBottomShare, splitWeights, splitPaneCount,
    applySplitPaneCount, splitCandidateSessions, showNotice, splitOrientation, setSplitOrientation,
    setError, reconciledSplitTree, splitFocusIndex, setWindowSplitTree,
  })

  const resizeSplitReader = useStableEvent((direction: 1 | -1 | 0) => runResizeSplitReader({ isolatedView: engineeringLayout.active,
    reconciledSplitTree, checkpointWindowLayout, setWindowSplitTree, resizeTreeWindow,
    visibleSplitPaneCount, showNotice, splitReaderShare, setSplitReaderShare, setError,
    splitOrientation,
  }, direction))

  // ── Split pane focus ───────────────────────────────────────────────────────
  // Focus is a third keyboard owner alongside the sidebar and the reader. It is
  // an index rather than a session key so a pane keeps focus when its pinned
  // session changes under it (⌃B n).
  const focusSplitPane = useStableEvent((paneIndex: number) => {
    const nextTarget = paneIndex === popoverHostSlot && shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : presentationResolverRef.current(paneIndex)
    if (windowPresentation && nextTarget) {
      setWindowPresentation({ ...windowPresentation, target: nextTarget })
      if (isSurfaceWindowKey(nextTarget)) setComposerActive(false)
    }
    // The window a popover tab took shows the tab: focusing it focuses the tab.
    if (paneIndex >= 0 && paneIndex === popoverHostSlot) { setWindowSurfacePeek(null); setSplitFocusIndex(null); setFocusedPane('messages'); return }
    if (paneIndex < 0 || (paneIndex >= visibleSplitPaneCount && !(paneIndex === FLOATING_PANE_INDEX && floatingKey))) return
    setWindowSurfacePeek(null)
    lastFocusedSplitPaneRef.current = paneIndex
    setSplitFocusIndex(paneIndex)
    const focused = paneIndex === FLOATING_PANE_INDEX ? floatingItem : windowItems[paneIndex]
    if (focused?.kind === 'session') {
      const key = sessionKey(focused.session)
      setWorkspaceHasSession(true)
      setComposerPaneTargetKey(key)
      setSelectedSessionKey(key)
      // Entering a previewed session's window keeps it: it becomes a tab.
      setOpenTabSessions(current => current.some(tab => sessionKey(tab) === key) ? current : [...current, focused.session])
    }
    // The reader keeps its own cursor, but the sidebar must not look focused
    // while a pane owns the keys.
    setFocusedPane('messages')
  })

  const focusReaderFromSplit = useStableEvent(() => {
    setWindowSurfacePeek(null)
    if (!hasPrimaryFrame && selectedWindowIndex === FLOATING_PANE_INDEX) { focusSplitPane(FLOATING_PANE_INDEX); return }
    if (!hasPrimaryFrame && windowItems.length) { focusSplitPane(Math.max(selectedWindowIndex, 0)); return }
    setSplitFocusIndex(null)
  })

  // Every visible window participates, including a floating window and a tool tab.
  const cycleSplitFocus = useStableEvent((direction: 1 | -1) => {
    const stops: Array<number | null> = [
      ...(hasPrimaryFrame ? [null] : []),
      ...Array.from({ length: visibleSplitPaneCount }, (_, index) => index).filter((index) => index !== popoverHostSlot),
      ...(floatingKey ? [FLOATING_PANE_INDEX] : []),
    ]
    if (!stops.length) {
      showNotice('info', 'No windows open')
      return
    }
    const current = stops.indexOf(splitFocusIndex)
    const start = current < 0 ? (direction === 1 ? -1 : 0) : current
    const next = stops[(start + direction + stops.length) % stops.length]!
    if (next === null) { if (windowPresentation && shownPopoverTab) setWindowPresentation({ ...windowPresentation, target: surfaceWindowKey(shownPopoverTab) }); setWindowSurfacePeek(null); setSplitFocusIndex(null); setFocusedPane('messages') }
    else focusSplitPane(next)
  })
  // Tab moves between the rail and the transcript, as it always did from the
  // reader; ⌃B o cycles windows. Without a rail it cycles windows.
  const tabFromSplitPane = useStableEvent(() => {
    if (showRail) {
      setSplitFocusIndex(null)
      setFocusedPane('sessions')
      return
    }
    cycleSplitFocus(1)
  })
  // The rail's Tab returns to the reader, or to a pane when it is closed.
  const tabFromRail = useStableEvent(() => {
    if (floatingKey && (lastFocusedSplitPaneRef.current === FLOATING_PANE_INDEX || (!hasPrimaryFrame && !windowItems.length))) {
      focusSplitPane(FLOATING_PANE_INDEX)
      return
    }
    if (!hasPrimaryFrame && windowItems.length) {
      focusSplitPane(Math.min(lastFocusedSplitPaneRef.current, windowItems.length - 1))
      return
    }
    promotePreviewToTab()
    setFocusedPane('messages')
  })

  // Opening a popover that already has a window for this pin goes to the window:
  // a singleton must not exist twice, and two copies of one view is a surprise.
  useEffect(() => {
    const kind = openPopoverKind()
    if (!kind) return
    const parked = [...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)
    const pin = pinFor(kind, readerPin())
    const tab = findPopoverWindow(popoverTabs, windowSurfaceMeta, kind, pin)
    if (tab) { setPopoverOpen(kind, false); showPopoverTab(tab); return }
    if (!findPopoverWindow([...windowSurfaces, ...parked], windowSurfaceMeta, kind, pin)) return
    openPopoverWindow(kind, pin)
  }, [pluginOverlay, attentionOpen,
    fileHistoryPath])
  // Closed from inside its window (D, ⌃C, the panel's own close): the window goes too.
  useEffect(() => {
    if (!teammatesOpen && windowedPopoverKinds.has('teammates')) closeSurfaceWindow('teammates')
  }, [teammatesOpen, windowSurfaces])

  // A surface window just opened takes focus once it has a place in the layout.
  useEffect(() => runWindowSurfaceFocusEffect({
    pendingSurfaceFocusRef, windowItems, windowSurfaces, setWindowSurfacePeek, setSplitFocusIndex,
    setSurfacePanelFocused, showNotice, setWindowZoom: windowPresentation ? () => {} : setWindowZoom,
  }))

  // A zoom ends when the window it names goes away.
  useEffect(() => {
    if (!windowPresentation) return
    if (windowZoom === null) {
      // The target closed. Keep the close operation's nearest surviving focus.
      setWindowPresentation(null)
      presentationReturnFocus.current = null
      return
    }
    const index = windowZoom === 'reader' ? null : windowZoom
    if (splitFocusIndex !== index) setSplitFocusIndex(index)
  }, [windowPresentation?.target, windowZoom])

  const toggleWindowZoom = useStableEvent((target: number | null = splitFocusIndex) => {
    if (windowSurfacePeek) { setWindowSurfacePeek(null); setSplitFocusIndex(null); return }
    if (windowPresentation) { restoreWindowPresentation(); return }
    presentWindow('zoom', presentationResolverRef.current(target))
  })

  // ⌃B +/-: the second divider, from the keyboard.
  const resizeSecondaryDivider = useStableEvent((direction: 1 | -1) => {
    if (reconciledSplitTree && treeGeometry) {
      const divider = treeGeometry.dividers.find(entry => entry.axis === 'y')
      if (!divider) { showNotice('info', 'This layout has no horizontal divider'); return }
      const extent = divider.rect.height
      const first = Math.max(divider.minFirst, Math.min(extent - divider.minSecond, divider.firstExtent + direction * 2))
      if (first === divider.firstExtent) { showNotice('info', 'The neighbouring pane is at its minimum height'); return }
      checkpointWindowLayout()
      setWindowSplitTree({ ...reconciledSplitTree, root: updateSplitRatio(reconciledSplitTree.root, divider.path, first / extent) })
      return
    }
    checkpointWindowLayout()
    if (!arrangedVisible || splitArrangement !== 'grid' || !arrangedLayout.secondary) {
      showNotice('info', 'No row split here · it is the grid\'s · a pane resizes in its row or column with ⌃B [ ]')
      return
    }
    const base = splitSecondaryShare === SPLIT_SHARE_EVEN ? 0.5 : splitSecondaryShare
    const next = Math.min(0.8, Math.max(0.2, Math.round((base + direction * SPLIT_SHARE_STEP) * 100) / 100))
    setSplitSecondaryShare(next)
    if (!engineeringLayout.active) void writeTuiWindowArrangement({ arrangement: splitArrangement, readerLast: splitReaderLast, secondaryShare: next, bottomShare: splitBottomShare, weights: splitWeights }).catch(() => {})
    showNotice('info', `Top row ${Math.round(next * 100)}% of the height`)
  })

  // ⌃B [ ]: shrink or grow the focused pane within its row or column, against its neighbour.
  const resizeFocusedWindow = useStableEvent((direction: 1 | -1, focus: number | null = splitFocusIndex) => runResizeFocusedWindow({ isolatedView: engineeringLayout.active,
    splitFocusIndex, reconciledSplitTree, resizeTreeWindow, fittedWindows, showNotice,
    checkpointWindowLayout, splitWeights, setSplitWeights, splitArrangement, splitReaderLast,
    splitSecondaryShare, splitBottomShare,
  }, direction, focus))

  // ⌃B ⇧arrows: swap the focused window with the one that way; focus moves with it.
  const swapWindowInDirection = useStableEvent((direction: WindowDirection, target: number | null = splitFocusIndex) => runSwapWindowInDirection({ isolatedView: engineeringLayout.active,
    splitFocusIndex, checkpointWindowLayout, visibleSplitPaneCount, showNotice, rectOf,
    setWindowSplitTree, currentPaneTree, focusReaderFromSplit, focusSplitPane,
  }, direction, target))

  // ⌃B arrows: the window in that direction, by where the frames actually are.
  const focusWindowInDirection = useStableEvent((direction: WindowDirection) => {
    if (visibleSplitPaneCount === 0) {
      showNotice('error', 'No split panes open (⌃B % to split)')
      return
    }
    const windows: Array<{ id: number | null; rect: { x: number; y: number; width: number; height: number } }> = []
    const reader = rectOf('transcript-reader')
    if (reader) windows.push({ id: null, rect: reader })
    for (let index = 0; index < visibleSplitPaneCount; index += 1) {
      const pane = rectOf(`split-pane:${index}`)
      if (pane) windows.push({ id: index, rect: pane })
    }
    // The reader goes in as -1: the helper answers null for "nothing that way".
    const found = windowInDirection(windows.map((window) => ({ id: window.id ?? -1, rect: window.rect })), splitFocusIndex ?? -1, direction)
    const next = found === -1 ? null : found
    if (found === null) {
      showNotice('info', `No window ${direction === 'up' ? 'above' : direction === 'down' ? 'below' : `to the ${direction}`}`)
      return
    }
    if (next === null) focusReaderFromSplit()
    else focusSplitPane(next)
  })

  // ⌃B ; — flip between the reader and the pane you were last in.
  const toggleSplitFocus = useStableEvent(() => {
    if (splitFocusIndex !== null) {
      focusReaderFromSplit()
      return
    }
    if (visibleSplitPaneCount === 0) {
      showNotice('error', 'No split panes open (⌃B % to split)')
      return
    }
    focusSplitPane(Math.min(lastFocusedSplitPaneRef.current, visibleSplitPaneCount - 1))
  })

  // Aim the composer at a pane's session. The override is explicit (not implied
  // by focus) so a send can never be misdirected by where the cursor happens to
  // be; it clears when the composer closes.
  const composeToSplitPaneSession = useStableEvent((target: Session) => {
    const retargeted = sessionKey(target) !== composerTargetSessionIdentity
    setComposerPaneTargetKey(sessionKey(target))
    setComposerActive(true)
    // Said only when it changes where the composer sends.
    if (retargeted) showNotice('info', `Composer → ${formatSessionTitle(target)}`)
  })

  // Session-scoped overlays, opened for a pane. Git is cwd-scoped and
  // diagnostics takes a target.
  const openSplitPaneOverlay = useStableEvent((kind: 'git' | 'diagnostics', target: Session | null) => {
    if (!target) return
    if (kind === 'git') { runPluginCommandId('git'); return }
    openDiagnostics(target)
  })

  // Promote the focused pane's session to the active tab. The pin reconciler
  // then hands that pane the session the reader just left, so the pair swaps
  // rather than both showing the same transcript.
  const openFocusedSplitPane = useStableEvent(() => {
    toggleWindowZoom(splitFocusIndex)
  })

  // Advance the FOCUSED pane (or the first, from the reader) to the next tab no
  // pane is already showing. Only that pane moves — the others keep their
  // pinned sessions, so cycling reads as "flip through the rest" instead of
  // scrambling every pane.
  const cycleSplitPaneSession = useStableEvent(() => runCycleSplitPaneSession({ isolatedView: engineeringLayout.active,
    checkpointWindowLayout, splitPaneCount, showNotice, splitCandidateSessions, splitFocusIndex,
    pinIndexOfWindow, setSplitPinnedKeys: action => {
      const next = typeof action === 'function' ? action(splitPinnedKeys) : action
      const pin = splitFocusIndex === null ? 0 : pinIndexOfWindow(splitFocusIndex)
      if (windowPresentation && next[pin] && next[pin] !== splitPinnedKeys[pin]) setWindowPresentation({ ...windowPresentation, target: next[pin]! })
      setSplitPinnedKeys(next)
    },
  }))

  const jumpToNextWindowAttention = useStableEvent(() => {
    const order = [...(selectedSessionKey ? [selectedSessionKey] : []), ...splitPinnedKeys]
    const target = nextWindowNeedingAttention(order, focusedWindowKey, (key) => Boolean(badgeForWindow(key)))
    if (!target) { showNotice('info', 'No windows need attention'); return }
    pickWindowTarget(target)
  })

  const pickWindowTarget = useStableEvent((key: string) => {
    const fallbackSessions = [...openTabSessions, ...(workspaceReaderSession ? [workspaceReaderSession] : [])]
    if (windowPresentation && (windowTargets.some(target => target.key === key) || fallbackSessions.some(session => sessionKey(session) === key))) setWindowPresentation({ ...windowPresentation, target: key })
    runPickWindowTarget({ isolatedView: engineeringLayout.active,
    windowTargets, fallbackSessions,
    showNotice, floatingKey, setWindowSwitcherOpen, setFocusedPane,
    setSplitFocusIndex, parkedWindowKeysRef, windowStackFor, activateWindowTab, pendingSurfaceFocusRef,
    popoverTabs, showPopoverTab, setWindowZoom: windowPresentation ? () => {} : setWindowZoom, setWindowSurfacePeek, setSurfacePanelFocused,
    windowItems, focusSplitPane, splitPinnedKeys, watchedCoordinator, splitPaneSessions,
    selectedSessionKey, checkpointWindowLayout, setSplitPinnedKeys, setWindowOrder,
    selectedSession, setOpenTabSessions, selectTabSession, focusReaderFromSplit,
  }, key)
  })
  const sendBroadcastPrompt = useStableEvent(async (session: Session, text: string, requestId: string): Promise<BroadcastDelivery> => {
    const tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get(), tuiCopilotPermissionModeByKey = tuiCopilotPermissionModeByKeyCell.get(), tuiModelOverride = tuiModelOverrideCell.get(), tuiEffort = tuiEffortCell.get(), tuiAddedDirsByKey = tuiAddedDirsByKeyCell.get(), tuiCodexModeByKey = tuiCodexModeByKeyCell.get(), tuiCodexApprovalByKey = tuiCodexApprovalByKeyCell.get(), tuiOpenCodeAgent = tuiOpenCodeAgentCell.get(), tuiCopilotMode = tuiCopilotModeCell.get(), tuiCopilotContextTierByKey = tuiCopilotContextTierByKeyCell.get()
    const key = sessionKey(session)
    const permissionMode = session.provider === 'claude' ? tuiPermissionModeByKey[key] ?? 'auto'
      : session.provider === 'copilot' ? tuiCopilotPermissionModeByKey[key] ?? 'off' : undefined
    const { sendWindowBroadcastPrompt } = await import('./windowBroadcastDelivery')
    return sendWindowBroadcastPrompt(session, text, requestId, {
      model: tuiModelOverride[key] || undefined,
      effort: tuiEffort === 'auto' ? undefined : tuiEffort,
      permissionMode,
      manualPermissions: session.provider === 'copilot' || (session.provider === 'claude' && permissionMode !== 'bypassPermissions' && permissionMode !== 'plan') ? true : undefined,
      additionalDirectories: session.provider === 'claude' ? tuiAddedDirsByKey[key] : undefined,
      collaborationMode: session.provider === 'codex' ? tuiCodexModeByKey[key] : undefined,
      approvalPolicy: session.provider === 'codex' && tuiCodexApprovalByKey[key] !== 'auto' ? tuiCodexApprovalByKey[key] : undefined,
      agent: session.provider === 'opencode' ? tuiOpenCodeAgent || undefined : undefined,
      mode: session.provider === 'copilot' ? tuiCopilotMode : undefined,
      contextTier: session.provider === 'copilot' && tuiCopilotContextTierByKey[key] !== 'default' ? tuiCopilotContextTierByKey[key] : undefined,
      fastMode: providerHasFastMode(session.provider) && composerSessions.get(key, 'fastMode', false) ? true : undefined,
    })
  })

  // ⌃B/⌃K help as a palette: running an entry types its chord. A chord already
  // pending (the self-revealed panel) takes the key now; otherwise the prefix is
  // armed and the key follows once that state has rendered.
  const rootKeyHandlerRef = useRef<((key: Parameters<Parameters<typeof useKeyboard>[0]>[0]) => void) | null>(null)
  const pendingChordKeyRef = useRef<ChordKeyEvent | null>(null)
  const dispatchChordKey = (event: ChordKeyEvent) => {
    rootKeyHandlerRef.current?.({ ...event, eventType: 'press', preventDefault() {}, stopPropagation() {} } as never)
  }
  // Clicks on hint keys, numbered tabs and menu rows are keystrokes. A synthetic
  // key takes the path a typed one does: the root's handler first, then —
  // unless it was handled — the focused renderable (the composer's textarea, a
  // search input), so a clicked "⏎ send" sends.
  useEffect(() => {
    registerRootKeyDispatch(event => {
      let prevented = false
      const key = {
        ...event, eventType: 'press', raw: event.sequence, number: false, source: 'raw',
        get defaultPrevented() { return prevented }, get propagationStopped() { return prevented },
        preventDefault() { prevented = true }, stopPropagation() { prevented = true },
      }
      rootKeyHandlerRef.current?.(key as never)
      if (prevented) return
      const focused = (renderer as unknown as { currentFocusedRenderable?: { handleKeyPress?: (key: unknown) => boolean } | null }).currentFocusedRenderable
      focused?.handleKeyPress?.(key)
    })
    return () => registerRootKeyDispatch(null)
  }, [renderer])
  const runChordHelpRow = useStableEvent((map: ChordMap, row: ChordHelpRow) => {
    const splitChordPending = splitChordPendingCell.get(), commandChordPending = commandChordPendingCell.get()
    const event = row.keys ? chordKeyEvent(row.keys) : null
    const split = map === SPLIT_CHORD_MAP
    setChordHelp(null)
    if (!event) { setSplitChordPending(false); setCommandChordPending(false); return }
    if (split ? splitChordPending : commandChordPending) { dispatchChordKey(event); return }
    pendingChordKeyRef.current = event
    if (split) { setCommandChordPending(false); setSplitChordPending(true) } else { setSplitChordPending(false); setCommandChordPending(true) }
  })
  useCellEffect([splitChordPendingCell, commandChordPendingCell], () => {
    const splitChordPending = splitChordPendingCell.get(), commandChordPending = commandChordPendingCell.get()
    const event = pendingChordKeyRef.current
    if (!event || !(splitChordPending || commandChordPending)) return
    pendingChordKeyRef.current = null
    dispatchChordKey(event)
  })
  const selectChordHelpIndex = useStableEvent((index: number) => setChordHelp(current => current ? { ...current, index } : current))
  const runChordHelpFromMouse = useStableEvent((row: ChordHelpRow) => { const chordHelp = chordHelpCell.get(); if (chordHelp) runChordHelpRow(chordHelp.map, row) })
  const closeChordHelpFromMouse = useStableEvent(() => { setChordHelp(null); setSplitChordPending(false); setCommandChordPending(false) })
  const chordHelpMouse = useMemo(() => ({ select: selectChordHelpIndex, run: runChordHelpFromMouse, close: closeChordHelpFromMouse }), [selectChordHelpIndex, runChordHelpFromMouse, closeChordHelpFromMouse])
  // Mouse on the palette: hover selects, a click runs, a press outside closes.
  const selectPaletteIndex = useStableEvent((index: number) => commandPalette.set(({ query }) => ({ query, index })))
  const runPaletteCommand = useStableEvent((id: string) => executeCommandPalette(id))
  const closePaletteFromMouse = useStableEvent(() => closeCommandPalette())
  const commandPaletteMouse = useMemo(() => ({ select: selectPaletteIndex, run: runPaletteCommand, close: closePaletteFromMouse }), [selectPaletteIndex, runPaletteCommand, closePaletteFromMouse])
  const executeCommandPalette = useStableEvent((id: string) => {
    const tuiCodexModeByKey = tuiCodexModeByKeyCell.get()
    const composerAgentOptions = composerAgentOptionsCell.get(), searchMatches = searchMatchesCell.get()
    const selectedWorktreeTask = selectedWorktreeTaskCell.get()
    if (id === 'engineering-view') { closeCommandPalette(); chooseTranscriptView('engineering'); return }
    if (id === 'view-studio-new') { closeCommandPalette(); openViewStudio(null, false); return }
    if (id === 'view-studio-edit') { closeCommandPalette(); openViewStudio(null, true); return }
    if (id === 'view-studio-clone') { closeCommandPalette(); openViewStudio(viewMenuItems.find((item) => item.key === viewMenuItemKey(transcriptView, customViewId)) ?? null, false); return }
    if (id.startsWith('view:')) {
      closeCommandPalette()
      const view = allCustomViews.find((candidate) => `view:${candidate.id}` === id)
      if (view) chooseCustomView(view)
      return
    }
    return runExecuteCommandPalette({
    isolatedView: engineeringLayout.active,
    surfaceToTab, openComposerTargetMenu, focusedWindowItem, composerTargetSession, closeCommandPalette, openPopoverWindow,
    runPrNextStep: sessionPr.runNextStep, togglePrWatch: sessionPr.toggleWatch,
    runPluginCommand, selectedSession, openNewSessionModal, openNewScratchSession, openProviderMenu,
    setAttentionOpen, jumpToNextAttention, setFocusedPane, setSessionSearchMode, setWorktreeDraft,
    setWorktreeModalOpen, selectedWorktreeTask, setWorktreeConfirm, showNotice,
    toggleSurfacePanelPlacement, setWindowPickerOpen, sessionDetailMtimeRef, loader,
    openSurfaceWindow, gitRepoCwd, toggleFloatingFocused, floatNewShell,
    openSelectedTranscriptInPager, cleanupCompletedCoordinatedRunWorktrees,
    stopActiveCoordinatedRun, fleetStripEnabled, setFleetStripEnabled, showToggleOutcome,
    fleetPageCount, setFleetPage, openThemeMenu, toggleLightweightWindows, stickyHeaders,
    setStickyHeaders, setError, density, setDensity, diffLayout, setDiffLayout, railVisible,
    setRailVisible, focusedPane, resizeSidebar, focusMode, setFocusMode, toggleFullscreenMode,
    setShowToolCalls, toggleVelocityScroll, composerAgentOptions, setTuiOpenCodeAgent,
    setTuiCopilotMode, tuiCodexModeByKey, setCodexCollaborationMode,
    cycleClaudeComposerPermissionMode, openModelPicker, openTranscriptViewMenu, transcriptWidth,
    setTranscriptWidth, effectiveFocus, sidebarView, moveCoordinatorSelection, moveSelection,
    moveAgentToolCursor, moveCursor, jumpToTranscriptIndex, jumpToTranscriptTail, moveViewport,
    tabFromRail, jumpToUnreadBoundary, jumpToResumeMarker, setSearchMode, searchMatches,
    jumpToSearchMatch, jumpToMatchingCard, toggleExpansion, openSelectedAsyncQuestionsOrFold,
    copySelectedMessage, replySelectedMessage, toggleBookmarkForCursor, jumpToBookmark,
    setTaskPanelOpen, setTaskPanelTab, setTaskPanelExpanded, resizeTaskPanel,
    setTabOrientation, setTabsEnabled, tabsEnabled, addSplitPane, rotateSplitOrientation,
    resizeSplitReader, jumpToNextWindowAttention, enterWindowControls, openWindowControlMenu,
    focusedControlKey, setRecentWindowsOnly, setWindowSwitcherOpen, setWindowBroadcastOpen,
    coordinatorWorkspaceRunId, checkpointWindowLayout, setCoordinatorWorkspace,
    setCoordinatorWorkspaceRunId, toggleWorkspaces, openSpaces, redoWindowLayout,
    reopenClosedWindow, openRecentWindows, focusPreviousWindow, undoWindowLayout, setChordHelp,
    closeSplitPane, toggleSplitPanes, cycleSplitFocus, focusReaderFromSplit, cycleSplitPaneSession,
    selectStripIndex, activeStripIndex, tabStripLength, shownPopoverTab, closePopoverTab,
    closeSessionTab, setComposerHidden, setComposerActive, openComposerWindow,
    pasteSystemClipboardToComposer, toggleComposerHidden, stashComposerPrompt, popComposerStash,
    openComposerStashList, setThinkingMode, setComposerEnableWorkflow, setFastMode, setPluginManagerOpen,
    setRenameSessionKey, setRenameDraft, copyCliCommand,
    toggleSidebarSort, sidebarSort,
    toggleHideScratch, toggleLiftAcrossSpaces, toggleSelectedSessionSettled, toggleShowSettled, setSidebarView: railSectionsOn ? cycleRailSection : setSidebarView,
    refreshSessions, provider, selectedSessionTarget, refreshSelectedSessionDetail, requestExit,
  }, id)
  })

  // Focus history is read by a command and by the open switcher. Recording
  // a visit should not schedule a second render of the entire workspace.
  const recentWindowsOnlyCell = useCell(false), setRecentWindowsOnly = recentWindowsOnlyCell.set
  const windowFocusTrail = useWorkspaceRef<string[]>('windowFocusTrail', [])
  const currentVisitKey = splitFocusIndex === null ? (shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : null) : splitFocusIndex === FLOATING_PANE_INDEX ? floatingKey : windowItems[splitFocusIndex] ? windowItemKey(windowItems[splitFocusIndex]!) : null
  useEffect(() => {
    if (!currentVisitKey) return
    const trail = windowFocusTrail.current
    if (trail[0] !== currentVisitKey) windowFocusTrail.current = [currentVisitKey, ...trail.filter(key => key !== currentVisitKey)].slice(0, 32)
    workspaceContext.controller.preferences.set<Array<{ workspaceId: string; target: string }>>('recentWindowVisits',
      (previous = []) => previous[0]?.workspaceId === workspaceId && previous[0]?.target === currentVisitKey ? previous : [{ workspaceId, target: currentVisitKey }, ...previous.filter(visit => visit.workspaceId !== workspaceId || visit.target !== currentVisitKey)].slice(0, 50))
  }, [currentVisitKey, workspaceId, windowFocusTrail, workspaceContext.controller])
  const focusPreviousWindow = useStableEvent(() => {
    const previous = windowFocusTrail.current.find(key => key !== currentVisitKey && controlWindowIndex(key) !== undefined)
    if (previous) focusControlWindow(previous)
    else showNotice('info', 'No previous visible pane')
  })
  const openRecentWindows = useStableEvent(() => { setRecentWindowsOnly(true); setWindowSwitcherOpen(true) })

  const overviewTargets = new Map(windowTargets.map(target => [target.key, target]))
  const describeOverviewWindow = (key: string, tab = false): OverviewWindow => {
    const target = overviewTargets.get(key)
    const mark = windowAttention.get(key)
    const visible = windowPresentation ? windowPresentation.target === key : shownPopoverTab && key === surfaceWindowKey(shownPopoverTab) ? windowZoom === null || windowZoom === 'reader'
      : key === floatingKey || (fittedWindowKeys.includes(key) && (windowZoom === null || fittedWindowKeys.indexOf(key) === windowZoom))
    return { key,
      title: target?.title ?? windowKeyTitle(key), detail: tab ? `tab · ${target?.detail ?? ''}` : target?.detail ?? 'window',
      hidden: !visible, badge: windowNeedsInputKeys.has(key) ? '?' : mark?.error ? '!' : mark?.unread ? '●' : undefined,
      tabs: tab ? undefined : liveWindowStacks.find(stack => stack.includes(key))?.map(member => describeOverviewWindow(member, true)),
    }
  }
  const overviewSignature = JSON.stringify([
    ...popoverTabs.map(id => describeOverviewWindow(surfaceWindowKey(id))),
    ...orderedWindowKeys.map(key => describeOverviewWindow(key)),
    ...(floatingKey ? [describeOverviewWindow(floatingKey)] : []),
  ])
  useEffect(() => { workspaceContext.runtime.set('windowOverviewWindows', JSON.parse(overviewSignature)) }, [workspaceContext.runtime, overviewSignature])
  const pickOverviewNode = useStableEvent((node: OverviewNode) => {
    setWindowSwitcherOpen(false)
    const space = workspaceContext.controller.getSnapshot().spaces.find(space => space.id === node.spaceId)
    const workspace = space?.workspaces.find(workspace => workspace.id === node.workspaceId)
    if (workspace && node.target) {
      if (node.shelved) {
        try { restoreShelvedWorkspaceWindow(workspaceContext.controller, workspace.id, node.target) }
        catch (error) { showNotice('error', error instanceof Error ? error.message : String(error)) }
      } else if (workspace.id === workspaceId) {
        // Resolve same-workspace picks immediately. The pending-target effect is
        // for workspace switches, where the destination's window tree must mount first.
        pickWindowTarget(node.target)
      } else workspaceContext.controller.runtime(workspace).set('windowOverviewPendingTarget', node.target)
    }
    workspaceContext.controller.activate(node.spaceId, node.workspaceId)
  })
  const shelfOverviewWindow = useStableEvent((node: OverviewNode) => {
    if (!node.workspaceId || !node.target) return
    try {
      shelveWorkspaceWindow(workspaceContext.controller, node.workspaceId, node.target)
      showNotice('info', `${node.title} · moved to shelf`)
    } catch (error) { showNotice('error', error instanceof Error ? error.message : String(error)) }
  })
  const shelfOverviewWindows = useStableEvent((nodes: OverviewNode[]) => {
    try {
      const targets = nodes.filter(node => node.workspaceId && node.target && !node.shelved)
      for (const node of targets) shelveWorkspaceWindow(workspaceContext.controller, node.workspaceId!, node.target!)
      if (targets.length) showNotice('info', `${targets.length} windows · moved to shelf`)
    } catch (error) { showNotice('error', error instanceof Error ? error.message : String(error)) }
  })
  const restoreOverviewWindows = useStableEvent((nodes: OverviewNode[]) => {
    try {
      const targets = nodes.filter(node => node.workspaceId && node.target && node.shelved)
      for (const node of targets) restoreShelvedWorkspaceWindow(workspaceContext.controller, node.workspaceId!, node.target!)
      if (targets.length) showNotice('info', `${targets.length} windows · restored from shelf`)
    } catch (error) { showNotice('error', error instanceof Error ? error.message : String(error)) }
  })
  const applyOverviewWindowAction = useStableEvent((action: 'tab' | 'float' | 'close' | 'move', nodes: OverviewNode[], destinationWorkspaceId?: string) => {
    const sourceId = nodes[0]?.workspaceId
    const targets = [...new Set(nodes.flatMap(node => node.target ? [node.target] : []))]
    if (!sourceId || targets.length === 0) return
    try {
      if (action === 'move') {
        if (!destinationWorkspaceId) throw new Error('Choose a destination workspace')
        for (const target of targets) {
          const result = moveWorkspaceWindow(workspaceContext.controller, sourceId, destinationWorkspaceId, target, true)
          for (const id of result.resourceIds) { reassignShell(id, sourceId, destinationWorkspaceId); reassignProcess(id, sourceId, destinationWorkspaceId) }
        }
      } else {
        applyWorkspaceWindowAction(workspaceContext.controller, sourceId, targets, action)
      }
      const destination = action === 'move' ? destinationWorkspaceId! : sourceId
      const space = workspaceContext.controller.getSnapshot().spaces.find(group => group.workspaces.some(item => item.id === destination))
      workspaceContext.controller.activate(space?.id ?? workspaceContext.space.id, destination)
      showNotice('info', `${targets.length} windows · ${action === 'move' ? 'moved together' : action === 'tab' ? 'grouped as tabs' : action === 'float' ? 'floated' : 'closed'}`)
    } catch (error) { showNotice('error', error instanceof Error ? error.message : String(error)) }
  })
  useEffect(() => {
    if (!overviewPendingTarget) return
    if (overviewTargets.has(overviewPendingTarget)) { pickWindowTarget(overviewPendingTarget); setOverviewPendingTarget(null) }
  }, [overviewPendingTarget, overviewSignature, workspaceId])
  const {
    openMoveWorkspaceMenu, splitFocusedWindow, resizeTreeWindow, dragTreeDivider,
    controlMenuTargetCell, setControlMenuTarget, windowControlsBlocked, endWindowResizeGroup,
    leaveWindowControls,
  } = useOpenMoveWorkspaceMenuGroup({
    width, setWindowSwitcherOpen, workspaceContext, showNotice, setContextMenu, splitFocusIndex,
    orderedWindowKeys, windowZoom, fullscreenMode, visibleSplitPaneCount, rectOf,
    splitCandidateSessions, parkedWindowKeysRef, windowSurfaces, popoverTabs, fittedWindows,
    readerAreaWidth, windowAreaHeight, splitOrientation, splitReaderLast, reconciledSplitTree,
    primaryLeaf, popoverHostSlot, splitTreeLimits, checkpointWindowLayout, setWindowSplitTree,
    setWindowOrder, splitPinnedSessions, splitPaneCount, setSplitPinnedKeys, setSplitPaneCount,
    setWindowSurfaces, pendingSurfaceFocusRef, setSurfacePanelFocused, setFocusedPane,
    setSplitFocusIndex, treeGeometry, treeDividerActivePathRef, treeDividerCheckpointedRef,
    pluginOverlay, attentionOpen,
    fileHistoryPath, gitRepoCwd, teammatesModalOpen, windowedPopoverKinds,
    pendingPermissions, contextMenuCell, windowPickerOpen, windowSwitcherOpenCell, windowBroadcastOpenCell,
    spacesMenuOpenCell, exitConfirmOpenCell, worktreeConfirm, worktreeModalOpen, remoteCoordinatorTargetCell, commandPaletteOpenCell, newSessionModalOpen, providerMenuOpenCell,
    modelPickerOpenCell, themeMenuOpen, transcriptViewMenuOpenCell, renameSessionKeyCell,
    composerHistoryOpenCell, composerStashOpenCell, searchMode, sessionSearchMode,
    folderPickerForNewSession, pluginManagerOpenCell, transcriptDiffDraftCell, chordHelpCell,
    windowResizeGroupRef, windowResizeCheckpointRef, setWindowControlMode,
  })
  useEffect(() => {
    if (windowControlsBlocked) {
      leaveWindowControls()
      setSplitChordPending(false)
      setCommandChordPending(false)
      if (pendingPermissions.length) { setContextMenu(null); setControlMenuTarget(null) }
    }
  }, [windowControlsBlocked, windowControlMode, pendingPermissions.length])
  useEffect(() => {
    leaveWindowControls()
    setControlMenuTarget(null)
    setContextMenu(null)
  }, [workspaceId])
  useEffect(() => {
    if (windowControlMode !== 'identify') return
    const timer = setTimeout(() => setWindowControlMode(null), 3000)
    return () => clearTimeout(timer)
  }, [windowControlMode])
  const {
    controlWindowIndex, focusedControlKey, readControlWindows, focusControlWindow,
    pickControlWindow, enterWindowControls, runWindowControlAction, openWindowControlMenu,
  } = useControlWindowIndexGroup({
    shownPopoverTab, floatingKey, windowItems, windowItemKey, splitFocusIndex, selectedSessionKey,
    focusedWindowItem, renderer, rectOf, width, height, popoverHostSlot, windowSurfaceTitle,
    visibleSplitPaneCount, windowNumberOffset, windowKeyTitle, floatingItem, windowPresentation,
    windowZoom, windowSurfacePeek, setSurfacePanelFocused, setFocusedPane, focusReaderFromSplit,
    focusSplitPane, endWindowResizeGroup, windowControlMode, leaveWindowControls,
    pendingPermissions, windowControlsBlocked, contextMenuCell, commandPaletteOpenCell, setContextMenu,
    setControlMenuTarget, setChordHelp, setSplitChordPending, setCommandChordPending,
    setWindowControlMode, windowResizeGroupRef, closePopoverTab, tabFocusedWindow, floatWindowKey,
    openPopoverTabMoveMenu, openMoveWorkspaceMenu, workspaceId, toggleFullscreenMode,
    toggleWindowZoom, resizeFocusedWindow, resizeSecondaryDivider, checkpointWindowLayout,
    reconciledSplitTree, setWindowSplitTree, setSplitReaderShare, setSplitSecondaryShare,
    setSplitBottomShare, setSplitWeights, splitArrangement, splitReaderLast, undoWindowLayout,
    swapWindowInDirection, breakOutWindowTab, toggleFloatingFocused, windowStackFor,
    closeWindowTab, closeFloatingWindow, closeSurfaceWindow, closeSplitPane, setWindowPickerOpen,
    splitFocusedWindow, selectedWindowIndex, selectedSession, treeGeometry, fittedWindows,
    showNotice, popoverTabToWindow, popoverTabToFullScreen, returnPopoverWindow, windowSurfaceMeta,
    returningPopoverRef, openPopoverTab, openPopoverInNewTab, setPopoverOpen, moveSurfaceToPanel,
    openSurfaceWindow,
    orderedWindowKeys, commitWindowKeys, rememberClosedWindow, clearClosedSession, lightweightWindows, setLightweightWindows,
  })
  // The window menu's own actions, for `agent-viewer terminal windows|window` (windowControlBridge.ts).
  useEffect(() => {
    registerWindowBridge({
      list: () => readControlWindows().map(({ number, key, title, focused }) => ({ number, key, title, focused })),
      act: (key, action) => controlWindowIndex(key) !== undefined && (runWindowControlAction(key, action), true),
      arrange: (arrangement) => applyWindowLayout(arrangement as WindowLayoutAction),
    })
    return () => registerWindowBridge(null)
  }, [readControlWindows, controlWindowIndex, runWindowControlAction, applyWindowLayout])
  useEffect(() => {
    const contextMenu = contextMenuCell.get()
    const controlMenuTarget = controlMenuTargetCell.get()
    if (!contextMenu) { if (controlMenuTarget) setControlMenuTarget(null); return }
    if (controlMenuTarget && controlWindowIndex(controlMenuTarget) === undefined) { setContextMenu(null); setControlMenuTarget(null) }
  })

  useKeyboard(rootKeyHandlerRef.current = (key) => {
    // A key that acts on the highlighted session needs it selected, and the handler that render makes.
    if (key.eventType !== 'release' && browsedKeyCell.get() && !isRailStep(key) && flushSync(railBrowse.settle)) { rootKeyHandlerRef.current?.(key); return }
    const sentHistory = sentHistoryCell.get()
    const interruptPressActive = interruptPressActiveCell.get()
    const commandChordPending = commandChordPendingCell.get(), splitChordPending = splitChordPendingCell.get(), livePromptSuggestion = livePromptSuggestionCell.get(), searchMatches = searchMatchesCell.get(), normalizedSearchQuery = normalizedSearchQueryCell.get()
    const renameSessionKey = renameSessionKeyCell.get(), sidebarSubagentCursor = sidebarSubagentCursorCell.get(), sidebarEntries = sidebarEntriesCell.get(), childrenByParentId = childrenByParentIdCell.get(), selectedSidebarEntryIndex = selectedSidebarEntryIndexCell.get()
    const composerMention = composerMentionCell.get(), composerHistoryOpen = composerHistoryOpenCell.get(), composerStashOpen = composerStashOpenCell.get(), composerMentionResults = composerMentionResultsCell.get(), composerRewindItems = composerRewindItemsCell.get(), composerStash = composerStashCell.get()
    const transcriptViewMenuOpen = transcriptViewMenuOpenCell.get(), spacesMenuOpen = spacesMenuOpenCell.get(), exitConfirmOpen = exitConfirmOpenCell.get(), remoteCoordinatorTarget = remoteCoordinatorTargetCell.get(), contextMenu = contextMenuCell.get(), windowSwitcherOpen = windowSwitcherOpenCell.get(), windowBroadcastOpen = windowBroadcastOpenCell.get(), pluginManagerOpen = pluginManagerOpenCell.get(), chordHelp = chordHelpCell.get(), providerMenuOpen = providerMenuOpenCell.get(), modelPickerOpen = modelPickerOpenCell.get(), commandPaletteOpen = commandPaletteOpenCell.get(), transcriptDiffDraft = transcriptDiffDraftCell.get(), taskPanelTab = taskPanelTabCell.get(), transcriptDiffHiddenHunkHeaderCardKeys = transcriptDiffHiddenHunkHeaderCardKeysCell.get(), transcriptDiffRowCursorByCardKey = transcriptDiffRowCursorByCardKeyCell.get(), transcriptDiffSelectionAnchorByCardKey = transcriptDiffSelectionAnchorByCardKeyCell.get(), transcriptDiffNotes = transcriptDiffNotesCell.get()
    const agentToolCursorByGroupKey = agentToolCursorByGroupKeyCell.get(), thinkingMode = thinkingModeCell.get(), permissionActionLoading = permissionActionLoadingCell.get(), questionFocusIndex = questionFocusIndexCell.get(), questionFreeformEditing = questionFreeformEditingCell.get(), questionOptionIndex = questionOptionIndexCell.get(), questionFreeformAnswers = questionFreeformAnswersCell.get(), permissionOptionIndex = permissionOptionIndexCell.get(), historyIndex = historyIndexCell.get()
    if (key.eventType === 'release') return
    const sequence = key.sequence || ''
    const isShifted = (char: string): boolean => isShiftedKey(key, char)
    const isCtrl = (char: string): boolean => isCtrlKey(key, char)
    const isCtrlShift = (char: string): boolean => isCtrlShiftKey(key, char)
    const isKeyRepeat = key.eventType === 'repeat' || key.repeated === true
    const isModelEffortShortcut = isAltKey(key, 'm') || sequence === 'µ'
    const handled = (action: () => void): void => {
      key.preventDefault()
      key.stopPropagation()
      action()
    }
    // The turn outline, drawn inside a window, owns every key while it is open.
    if (handleTurnOutlineKey(key)) { handled(() => {}); return }
    // A plugin settings overlay opened from the studio takes focus until it closes.
    if (viewDraft) {
      if (pluginOverlay) {
        const handler = pluginOverlayKeyHandlerRef.current
        if (handler) {
          if (handler(key) !== false) handled(() => {})
        } else if (key.name === 'escape') handled(closePluginOverlay)
        return
      }
      handled(() => {
        viewStudioKeyHandlerRef.current?.({ name: key.name, sequence: key.sequence, ctrl: key.ctrl, meta: key.meta, shift: key.shift })
      })
      return
    }
    if (transcriptViewMenuOpen && !key.ctrl && !key.meta && (key.sequence === 'n' || key.sequence === 'c' || key.sequence === 'e')) {
      if (handleViewMenuKey(key.sequence)) { handled(() => {}); return }
    }
    if (key.name === 'escape' && paneResize.cancel()) { handled(() => {}); return }
    const accessoryKey = composerAccessories.controller.handleKey(key, !pluginOverlay && !composerMention && !composerSlashOpen && !composerHistoryOpen && !composerStashOpen)
    if (accessoryKey === 'input') return
    if (accessoryKey) { handled(() => {}); return }
    if (!windowControlsBlocked) {
      const result = engineeringKeyRef.current?.(key)
      if (result === 'input') return
      if (result) { handled(() => {}); return }
    }
    if (handleWindowControlKeys({
      windowControlsBlocked, windowControlMode, handled, key, isCtrl, leaveWindowControls,
      sequence, readControlWindows, pickControlWindow, endWindowResizeGroup,
      runWindowControlAction, focusedControlKey, focusWindowInDirection, commandChordPending,
      setCommandChordPending, executeCommandPalette, setChordHelp, showNotice,
      setSplitChordPending, cancelPointerGesture, isCtrlShift, openPopoverKind, openPopoverWindow,
      pluginOverlay, gitRepoCwd, setPluginOverlay, openSurfaceWindow, focusedWindowSurfaceKind,
      focusedWindowSurface, popoverTabs, popoverTabToFullScreen, returnPopoverWindow,
      spacesMenuOpen, spacesKeyRef, workspacesEnabled, workspaceLaunched, setWorkspaceLaunched,
      setWindowPickerOpen, setWorkspaceHasSession, setFocusedPane, setNewSessionCwd, workspaceCwd,
      setNewSessionModalOpen, splitChordPending, composerActive, composerTargetSession,
      composerSendState, reattachedRunning, isKeyRepeat, backgroundComposerTasks,
      enterWindowControls, openWindowControlMenu, toggleWorkspaces, openSpaces, addSplitPane,
      rotateSplitOrientation, cycleWindowLayout, resizeFocusedWindow, resizeSplitReader, shownPopoverTab,
      splitFocusIndex, closePopoverTab, closeSurfaceWindow, closeSplitPane, undoWindowLayout,
      redoWindowLayout, reopenClosedWindow, openRecentWindows, jumpToNextWindowAttention,
      setRecentWindowsOnly, setWindowSwitcherOpen, setWindowBroadcastOpen, toggleSplitPanes,
      cycleSplitFocus, swapWindowInDirection, toggleWindowZoom, tabFocusedWindow, stepWindowTab,
      focusedWindowItem, breakOutWindowTab, windowItemKey, toggleFloatingFocused,
      resizeSecondaryDivider, focusPreviousWindow, primaryLeaf, focusReaderFromSplit,
      windowNumberOffset, windowItems, focusSplitPane, focusControlWindow, cycleSplitPaneSession,
      toggleVoice,
    })) return
    const cursorIndex = readCursorIndex()
    const selectedTranscriptCard = cursorIndex >= 0 ? visibleTranscriptCards[cursorIndex] : null
    // cardDisplayData is window-relative (preview cap while browsing, sliding
    // window while reading); shift the absolute cursor index into window space.
    const mountedOutput = selectedWindowHandleRef.current?.()?.mountedOutput() ?? { start: 0, cardDisplayData: [], scrollbackExpandedKeys: null }
    const selectedTranscriptCardDisplay = cursorIndex >= mountedOutput.start
      ? mountedOutput.cardDisplayData[cursorIndex - mountedOutput.start] ?? null
      : null
    const selectedAgentToolCards = groupedToolView
      && selectedTranscriptCard
      && resolvedExpandedKeys.has(selectedTranscriptCard.key)
      ? agentToolCardsFor(selectedTranscriptCard)
      : []
    const selectedAgentToolKey = selectedTranscriptCard
      ? agentToolCursorByGroupKey[selectedTranscriptCard.key] ?? null
      : null
    const selectedAgentToolCard = selectedAgentToolKey
      ? selectedAgentToolCards.find((toolCard) => toolCard.key === selectedAgentToolKey) ?? null
      : null
    const selectedAgentToolExpanded = selectedAgentToolCard
      ? agentToolCardIsExpanded(selectedAgentToolCard, expandedCardKeys, collapsedCardKeys)
      : false
    const selectedInteractiveTranscriptCard = selectedAgentToolCard ?? selectedTranscriptCard
    const selectedInteractiveTranscriptCardDisplay = selectedAgentToolCard
      ? nestedAgentToolDisplay(
          selectedAgentToolCard,
          selectedAgentToolCard.provider,
          selectedAgentToolExpanded,
          densityState.bodyLines,
          Boolean(syntaxStyle),
          thinkingMode,
        )
      : selectedTranscriptCardDisplay
    if (handleModalDialogKeys({
      exitConfirmOpen, key, handled, confirmExit, cancelExit, worktreeConfirm, worktreeModalOpen, worktreeKeyHandlerRef,
      remoteCoordinatorTarget, remoteCoordinatorKeyHandlerRef,
      teammatesModalOpen, teammatesKeyHandlerRef, searchMode, setSearchMode, sessionSearchMode,
      setSessionSearchMode, setSessionSearchQuery, fileHistoryPath, fileHistoryKeyHandlerRef,
      contextMenu, contextMenuKeyHandlerRef,
      windowSwitcherOpen, windowSwitcherKeyRef, windowBroadcastOpen, windowBroadcastKeyRef,
      windowPickerOpen, windowPickerKeyHandlerRef, pluginOverlay, pluginOverlayKeyHandlerRef,
      folderPickerForNewSession, folderPickerKeyHandlerRef,
    })) return
    if (handleOverlayAndMenuKeys({
      focusedWindowSurface, windowSurfaceCaptureRef, windowSurfaceKeysRef, pendingPermissions,
      focusedWindowSurfaceKind, splitChordPending, key, handled, focusReaderFromSplit,
      surfacePanel, surfacePanelVisible, surfacePanelFocused, surfacePluginKeyCaptureRef,
      surfacePluginKeyRef, sequence, setSurfacePanelExpanded, surfacePanelAtBottom,
      setSurfacePanelRows, surfacePanelMaxRows, setSurfacePanelWidth, surfacePanelMaxWidth,
      toggleSurfacePanelPlacement, isShifted, setSurfacePanelOpen, setSurfacePanelFocused,
      surfacePanelKeyHandlerRef, pluginManagerOpen, pluginManagerKeyHandlerRef,
      newSessionModalOpen, newSessionKeyHandlerRef,
      chordHelp, setChordHelp, runChordHelpRow,
      isCtrl, attentionOpen, attentionKeyHandlerRef,
      renameSessionKey, setRenameSessionKey, setRenameDraft, commitRename, providerMenuOpen,
      closeProviderMenu, requestExit, modelPickerOpen, isModelEffortShortcut, setModelPickerOpen,
      modelPicker, setTuiCopilotContextTierByKey,
      themeMenuOpen, themeMenuKeyHandlerRef, transcriptViewMenuOpen, closeTranscriptViewMenu,
      toggleLightweightWindows, commandPaletteOpen, closeCommandPalette,
      commandPalette, availablePaletteCommands, executeCommandPalette,
      transcriptDiffDraft, setTranscriptDiffDraft, setTranscriptDiffNotes, openModelPicker,
    })) return
    if (handleAskAndShortcutKeys({
      pendingPermissions, permissionActionLoading, questionFocusIndex, key,
      questionFreeformEditing, handled, questionOptionIndex, setQuestionFreeformEditing,
      setQuestionFreeformAnswers, setQuestionSelections, setQuestionOptionIndex,
      setQuestionFocusIndex, sequence, toggleTuiQuestionOption, questionFreeformAnswers,
      submitTuiQuestion, respondToTuiPermission, permissionOptionIndex, setPermissionOptionIndex,
      respondToTuiPlan, movePermissionOptionIndex, resolvePermissionOptionIndex,
      composerTargetSession, selectedSession, cycleClaudeComposerPermissionMode,
      executeCommandPalette, composerActive, isShifted, surfacePanelOpen, setSurfacePanelOpen,
      setSurfacePanelFocused, surfacePanelFocused, fullscreenMode, composerTextareaRef,
      composerDraft, toggleFullscreenMode,
    })) return
    if (handleComposerKeys({
      engageComposer, composerActive, isCtrl, handled, pasteSystemClipboardToComposer, key, composerMention,
      composerMentionResults, setComposerMentionDismissedStart, setComposerMention,
      setComposerMentionResults, composerSlashOpen: composerSlashCell.get().open, composerSlashCommands: composerSlashCell.get().commands,
      setComposerSlashDismissed, setComposerSlashIndex, composerHistoryOpen, cancelComposerHistory,
      composerStashOpen, setComposerStashOpen, setComposerStashIndex, composerRewindItems,
      setComposerRewindItems, composerSendState, reattachedRunning, rememberComposerCursor,
      setComposerWindowOpen, setComposerActive, composerWindowOpen, isKeyRepeat,
      interruptPressActive, cancelComposerSend, setInterruptPressActive, interruptPressTimeoutRef,
      toggleComposerWindow, activeQueuedComposerSends, clearQueuedComposerSends,
      popNewestQueuedComposerSend, canUseChannelBridge, routeComposerToBridge,
      toggleComposerBridgeRoute, searchComposerHistory, editComposerInExternalEditor,
      pluginOverlay, closePluginOverlay, runPluginCommandId, composerTargetSession,
      setComposerEnableWorkflow, showToggleOutcome, commitComposerHistory, moveComposerHistory,
      selectComposerHistoryEntry, sentHistory, toggleComposerHistoryScope, sequence, setComposerHistoryOpen,
      setComposerHistoryIndex, setHistoryIndex, composerRewindIndex, rewindToPrompt,
      setComposerRewindIndex, commitComposerStashEntry, selectComposerStashEntry,
      composerStashIndex, composerStash, composerMentionIndex, insertMentionAtCursor,
      setComposerMentionIndex, composerSlashIndex, insertSlashAtCursor, livePromptSuggestion,
      composerTextareaRef, setComposerDraft, setLivePromptSuggestion, composerDraft, historyIndex,
    })) return
    if (!windowControlsBlocked && windowPresentation && key.name === 'escape') { handled(restoreWindowPresentation); return }
    if (handleGlobalChordKeys({
      composerActive,
      commandChordPending, windowControlsBlocked, handled, setCommandChordPending, key, isCtrl,
      showNotice, sequence, executeCommandPalette, setChordHelp, setSplitChordPending, isShifted,
      toggleFullscreenMode, focusedWindowSurface, popoverTabFocused, focusReaderFromSplit,
      windowSurfaceKeysRef, focusedWindowItem, composeToSplitPaneSession, openComposerWindow,
      toggleTranscriptDetails: isScrollbackView && ['activity-log', 'compact-counts', 'command-previews', 'tree-previews'].includes(viewSpec.toolRows)
        ? (splitFocusIndex !== null
          ? splitPaneHandlesRef.current.get(splitFocusIndex)
          : selectedWindowHandleRef.current?.())?.toggleScrollbackAll
        : undefined,
      selectedSessionKey, selectedInteractiveTranscriptCard,
      selectedInteractiveTranscriptCardDisplay, splitFocusIndex, effectiveFocus,
      splitPaneHandlesRef, searchMatches, fleetStripVisible, fleetPageCount,
      transcriptViewportRows, hasPrimaryFrame, velocityScrollStep, jumpToSearchMatch,
      jumpToMatchingCard, jumpToBookmark, visibleTabSessions, selectStripIndex, activeStripIndex,
      tabStripLength, setSearchMode, jumpToUnreadBoundary, jumpToResumeMarker, copySelectedMessage, openSelectedAsyncQuestionsOrFold,
      replySelectedMessage, setThinkingMode, showToggleOutcome, openFocusedSplitPane,
      tabFromSplitPane, closeWindowSessionTab, openSplitPaneOverlay, openCoordinationBoard,
      splitPaneRunningKeys, requestExit, setComposerActive, pasteSystemClipboardToComposer,
      showRail, focusedPane, tabFromRail, setFocusedPane, isCtrlShift, 
      runPluginCommand, setAttentionOpen, jumpToNextAttention, fleetStripEnabled,
      setFleetStripEnabled, jumpToFleetEntry, setFleetPage, setWorktreeDraft,
      setWorktreeModalOpen, taskPanelOpen, setTaskPanelOpen, setTaskPanelTab,
      taskPanelTab, resizeTaskPanel, setTaskPanelExpanded, toggleComposerHidden,
      selectedSession, setRenameSessionKey, setRenameDraft, openEditorAt,
    })) return
    if (handleSidebarKeys({
      agentGroupKeys: viewSpec.toolGrouping === 'agents',
      toggleDateGroups: () => {
        // `e` folds the folder the cursor is in; with nothing selected, it folds every group.
        const selectedEntryKey = selectedSession ? `session:${sessionKey(selectedSession)}` : null
        const cursorHeader = sidebarSubagentCursor ? sidebarEntries.find(entry => entry.key === sidebarSubagentCursor && entry.type === 'project') : undefined
        const folderKey = cursorHeader?.key ?? (selectedEntryKey ? sidebarFolderBySessionRef.current.get(selectedEntryKey) : undefined)
        const folder = folderKey ? { key: folderKey } : undefined
        if (folder) { toggleDateGroup(folder.key); return }
        setCollapsedDateGroupKeys(() => {
          const headers = sidebarEntries.filter((entry): entry is Extract<SidebarEntry, { type: 'project' }> => entry.type === 'project')
          const foldAll = headers.some(entry => !entry.collapsed)
          // Each kept key flips its group's default, so folding all keeps a key only where the default is open.
          const next: string[] = []
          for (const entry of headers) {
            if (foldAll !== (entry.dateGroup ? isDateBucketCollapsedByDefault(entry.projectName) : isCollapsedByDefaultProject(entry.projectName))) next.push(entry.key)
          }
          return next
        })
      },
      effectiveFocus, sidebarSubagentCursor, key, handled, showNotice, setSidebarView: railSectionsOn ? cycleRailSection : setSidebarView,
      showToggleOutcome, sidebarView, moveCoordinatorSelection, jumpCoordinatorSelection,
      isShifted, openSelectedCoordinatorAgent, moveSelection, sidebarEntries, focusSidebarEntry,
      toggleHideScratch, toggleSelectedSessionSettled, toggleSidebarSort, sidebarSort,
    })) return
    if (handleWindowAndTabKeys({
      effectiveFocus, sequence, handled, jumpToBookmark, showRail, resizeSidebar, key,
      workspaceContext, sidebarView, selectedSession, childrenByParentId,
      setCollapsedSubagentParents, sidebarEntries, selectedSidebarEntryIndex,
      setSubagentTranscriptSelection, setPluginOverlay, promotePreviewToTab, revealInOtherWorkspace, setFocusedPane,
      showTabs, selectStripIndex, activeStripIndex, tabStripLength, shownPopoverTab,
      closePopoverTab, closeWindowSessionTab, sidebarSubagentCursor, toggleSidebarGroup: toggleDateGroup,
    })) return
    if (handleReaderKeys({
      effectiveFocus, key, handled, moveAgentToolCursor, moveCursor, velocityScrollStep,
      jumpToTranscriptIndex, isShifted, jumpToTranscriptTail, transcriptViewportRows, isCtrl,
      moveViewport, openSelectedAsyncQuestionsOrFold, toggleExpansion, agentGroupKeys: viewSpec.toolGrouping === 'agents',
      jumpToUnreadBoundary, selectedInteractiveTranscriptCard,
      selectedInteractiveTranscriptCardDisplay, jumpToResumeMarker, toggleBookmarkForCursor,
      replySelectedMessage, diffLayout, transcriptDiffHiddenHunkHeaderCardKeys,
      transcriptDiffRowCursorByCardKey, setTranscriptDiffSelectionAnchorByCardKey,
      setTranscriptDiffRowCursorForCard, committedSessionKey,
      transcriptDiffSelectionAnchorByCardKey, transcriptDiffNotes, toggleTranscriptDiffCardSet,
      setTranscriptDiffPlainCardKeys, clearTranscriptDiffSelectionForCard,
      setTranscriptDiffHiddenLineNumberCardKeys, setTranscriptDiffHiddenHunkHeaderCardKeys,
      showNotice, openTranscriptDiffNote, deleteTranscriptDiffNote,
      sendTranscriptDiffNoteToComposer, selectedAgentToolCard, selectedAgentToolExpanded,
      resolvedExpandedKeys, sequence, setSearchMode, setSessionSearchMode, copySelectedMessage,
      setDiffLayout, showToggleOutcome, setError, searchMatches, jumpToSearchMatch,
      jumpToMatchingCard,
    })) return
    if (handleLetterShortcutKeys({
      sequence, composerActive, handled, setComposerHidden, setComposerActive,
      normalizedSearchQuery, openNewSessionModal, setThinkingMode,
      showToggleOutcome, setShowToolCalls, setError, toggleVelocityScroll, commandPalette,
      setCommandPaletteOpen, key, openProviderMenu, openThemeMenu,
      stickyHeaders, setStickyHeaders, tabsEnabled, setTabsEnabled, railVisible, setRailVisible,
      focusedPane, setFocusedPane, focusMode, setFocusMode, density, setDensity, isShifted,
      transcriptWidth, setTranscriptWidth, openTranscriptViewMenu, refreshSessions, provider,
      selectedSessionTarget, refreshSelectedSessionDetail,
    })) return
  })
  const {
    readerContextMeta, previewBarText, providerOptions, providerAccent, composerPlaceholder,
    composerAttachmentLabel,
  } = useStatusLabelGroup({
    loadingSessions, followTail, pendingNewCountCell, selectedSession, readerModel,
    rightPaneWidth, providerInstances, disabledPlugins, provider, composerTargetSession,
    visibleComposerSending, composerExample, composerConfig, displayAttachments,
    composerDraft, composerMentionAttachments, composerPromptParts,
  })
  if (composerDraftShapeRef.current) composerDraftShapeRef.current.attachments = composerAttachmentLabel ?? ''
  const {
    composerStripCell, composerDockStatsFor, composerWindowMetaSegmentsCell, composerWindowDraftFor,
    composerBaseTextareaStyle, composerDockTextareaStyle, chatComposerFocused,
    composerDockBackground, composerChatTextareaStyle, composerDockTitleWidth, composerDockRouted,
    composerDockEmphasized, composerDockBorderTitle, composerWindowBorderTitle,
    composerDockFooterHint, composerDockSendingHintSegments, dockFooterCell, dockFooterStatsFor,
    composerWindowFooterHint, composerWindowSendingHintSegments, chatComposerStatusWidth,
    chatComposerStatsWidth, chatComposerHintFitted, chatComposerHintWidth,
    composerWindowFooterHintWidth, composerWindowFooterStatsWidth, pickSlashInsteadOfSubmit,
  } = useComposerDockStatsForGroup({
    embeddedComposer,
    composerFill: viewSpec.composerFill,
    stripSeparator: viewSpec.stripSeparator, stripOrder: viewSpec.stripOrder, stripHints: viewSpec.stripHints,
    buildComposerStatsSegments, composerVisualLineCount, composerDraft, composerKnobSegmentsCell,
    theme, composerLocationSegmentsCell, composerWindowVisualLineCount, composerAttachmentLabel,
    composerActive, composerFocusBlocked, fullscreenMode, composerAccentColor,
    routeComposerToBridge, routeComposerToIde, visibleComposerSending, reattachedRunning,
    composerDockTextareaWidth, composerWindowWidth, interruptPressActiveCell, composerConfig,
    composerTargetSession, visibleRunningToolCountCell, canUseChannelBridge, canUseIdeBridge,
    composerKeysTargetTurn, composerIdleFooterHint, statusBarInDock, commandChordPendingCell,
    splitChordPendingCell, attentionNeedsInputCount, footerSegmentsCell, rightPaneWidth, composerSlashHint,
    composerWindowContentWidth, composerRewindItemsCell, composerRewindIndex, setComposerRewindItems,
    rewindToPrompt, composerSlashCell,
    composerSlashIndex, insertSlashAtCursor,
  })
  // Codex /side: send the aside once the fork is the ready composer target.
  useEffect(() => {
    const pending = pendingForkSendRef.current
    if (!pending || composerTargetSessionIdentity !== pending.key || composerPreparingTargetKey) return
    pendingForkSendRef.current = null
    void sendComposerMessage(pending.text)
  }, [composerPreparingTargetKey, composerTargetSessionIdentity, sendComposerMessage])
  const {
    submitComposerFromDock, submitComposerFromWindow, renderComposerTextarea,
    renderComposerMentionPanel, renderComposerSlashPanel, renderComposerHistoryPanel,
    renderComposerRewindPanel, renderComposerStashPanel, renderComposerQueuePanel,
    readerHeaderChrome, readerFooterChrome,
  } = useSubmitComposerFromDockGroup({
    pickSlashInsteadOfSubmit, sendComposerMessage, composerTextareaRef, composerDraft,
    composerTargetSession, rememberComposerCursor, setComposerWindowOpen, composerActive,
    windowControlMode, composerPlaceholder, composerSyntaxStyle, theme,
    composerIcon: composerPromptIcon,
    handleComposerContentChange, composerChatTextareaStyle, composerBaseTextareaStyle,
    composerDockTextareaStyle, composerMentionCell,
    composerMentionResultsCell, composerMentionIndex, composerAccentColor, composerConfig,
    composerProvider, composerSlashCell,
    composerSlashIndex, composerHistoryOpenCell, sentHistoryCell,
    composerHistoryScopeLabelCell, composerHistoryIndex, composerRewindItemsCell, composerRewindIndex,
    composerStashOpenCell, composerStashCell, composerStashIndex,
    activeQueuedComposerSends, composerQueueDurableCell, composerWindowOpen, composerHidden,
    presentationHidesComposer, embeddedComposer, composerDockHeight, chatComposerFocused, stripStatRowCell, composerStripCell, runWidgetCommand: runPluginCommandId,
    setComposerActive, composerDockTextareaHeight, chatComposerStatusWidth, chatComposerStatsWidth,
    composerSlashHint, clickComposerStatus, composerDockStatsFor, composerDraftState,
    hoverComposerStatus, setComposerStatusHover, composerStatusHoverCell, chatComposerHintWidth,
    visibleComposerSending, composerDockSendingHintSegments, chatComposerHintFitted,
    presentationFocusMode, isStreamView, viewIdleTicker: viewSpec.idleTicker, contextUsageCell, selectedSession, contextUsageStatusCell,
    followTail, isScrollbackView, pendingNewCountCell, viewAppTabs, fleetStripVisible, errorCell,
    showToolCalls, toolCallsPinnedBy: viewSpec.showToolCalls === false ? (activeCustomView?.name ?? TRANSCRIPT_VIEW_LABELS[transcriptView] ?? transcriptView) : null,
    normalizedSearchQueryCell, providerAccent, showTabs, transcriptView, readerTitle,
    readerContextMeta, fleetStripSegmentsCell, setShowToolCalls, setError, searchQueryCell, searchMatchesCell,
    searchMatchIndexCell, visibleTranscriptCards, turnRunningForComposer, chatTurnStatusRows,
    densityState, composerSendStartedAt, composerWaitingStatusSeedCell, composerWaitingSuffixCell,
    workingAnimation: viewSpec.workingAnimation, composerWaitingOnUser, visibleAwaitingPersistedTurn, selectedSessionKey,
  })
  // A window drawing the selected transcript as a pane takes it from here.
  useTranscriptWindowChromeHost(readerHeaderChrome, readerFooterChrome)

  // The frame drawn outside the windows: a popover tab, when one is shown.
  const readerFrameNode = () => shownPopoverTab ? popoverTabFrameRef.current?.() ?? null : null

  // Zoom hides the other windows rather than unmounting them, so nothing
  // reloads on the way in or out: every window keeps its parent, and the
  // zoomed one (and its row or column) is given the whole area.
  const zooming = windowZoom !== null && !windowSurfacePeek
  const zoomedIndex = zooming && typeof windowZoom === 'number' ? windowZoom : null
  const windowHiddenByZoom = (index: number) => zooming && index !== zoomedIndex
  const zoomAware = (index: number, size: { width: number; height: number; boxHeight: number | undefined }) => (
    zoomedIndex === index ? { width: readerAreaWidth, height: windowAreaHeight, boxHeight: windowAreaHeight } : size
  )

  // A surface in the layout: the side panel's view of it, in a window frame.
  // `place` puts the frame in the surface layer (absolute, over its slot's
  // placeholder, which keeps the `split-pane:i` id) rather than in the flow.
  const renderSurfaceWindow = (surface: WindowSurfaceId, index: number, size: { width: number; height: number; boxHeight: number | undefined }, hidden = false, place?: { x: number; y: number; zIndex: number }) => runRenderSurfaceWindow({
    splitFocusIndex, moveFloatGesture, endFloatGesture, sessionDragHandlers, theme,
    windowSurfaceTitle, openSurfaceWindowMenu, surfacePanelFocused, setSurfacePanelFocused,
    focusSplitPane, renderer, startFloatGesture, surfaceTitleClicksRef, toggleWindowZoom,
    sessionDragImplRef, renderWindowTabs, openWindowControlMenu, moveSurfaceToPanel,
    openLayout: splitPaneActions.openLayout, closeSurfaceWindow, renderSurfaceBody, composerActive,
  }, surface, index, size, hidden, place)

  // A surface window in the flow is only its slot: the frame itself is drawn by
  // the surface layer, so moving it between rows, tabbing it or floating it
  // never remounts what it is showing.
  const renderWindowItem = (item: WindowItem, index: number, size: { width: number; height: number; boxHeight: number | undefined }, hidden = false) => (
    item.kind === 'session' ? renderSplitPane(item.session, index, size, hidden) : (
      <box key={`surface-slot:${item.surface}`} id={`split-pane:${index}`} visible={!hidden} width={size.width} height={size.boxHeight} flexShrink={0} />
    )
  )

  // Every surface the windows own, in one parent keyed by id: laid out over its
  // slot, hidden while it is a background tab or past what fits, or floating.
  // React keeps a child mounted while its key stays under the same parent, and
  // a mounted surface keeps its view — the file shown, the diff's cursor, the PR.
  const [, setSurfaceGeometryEpoch] = useDistinctState(0)
  // Only surface windows are placed from the laid-out frames; with none, a new geometry has nothing
  // to move, and re-rendering the root for it cost two renders on every workspace switch.
  const surfaceGeometryUsedRef = useRef(false)
  surfaceGeometryUsedRef.current = windowSurfaces.length > 0 || liveWindowStacks.length > 0 || Boolean(floatingKey)
  useLayoutEffect(() => {
    let signature = ''
    const measure = () => {
      const area = rectOf('window-area')
      const slots = Array.from({ length: visibleSplitPaneCount }, (_, index) => rectOf(`split-pane:${index}`))
      const next = JSON.stringify([area, slots])
      if (next === signature) return
      signature = next
      if (surfaceGeometryUsedRef.current) setSurfaceGeometryEpoch(epoch => epoch + 1)
    }
    renderer.root.on(LayoutEvents.LAYOUT_CHANGED, measure)
    return () => { renderer.root.off(LayoutEvents.LAYOUT_CHANGED, measure) }
  }, [renderer, visibleSplitPaneCount])
  const {
    renderSurfaceLayer, renderSplitPane, renderWindowTabs, resizeSurfacePanelBy, tabCloseHit,
    popoverTabAt, tabAt,
  } = useRenderSurfaceLayerGroup({
    readerAreaWidth, windowAreaHeight, treeGeometry, visibleSplitPaneCount, fittedWindows,
    splitOrientation, splitReaderLast, fittedWindowKeys, zoomedIndex, windowSurfaces,
    liveWindowStacks, floatingKey, windowSurfacePeek, renderSurfaceWindow, floatingWindow,
    fullscreenMode, windowStackFor, zooming, selectedSessionKey, chromeWindowIndex,
    windowNumberOffset, primaryLeaf, effectiveFocus, splitFocusIndex, composerActive,
    reportSelectedWindowCursor, setFollowTail, normalizedSearchQueryCell,
    visibleTranscriptCards, activeSearchKeyCell, registerSplitPaneHandle, theme, densityState,
    density, showToolCalls,
    // A split may contain Markdown even when the selected session has no
    // expanded prose. Reuse the style already built for the handoff brief.
    syntaxStyle: lightweightWindows && isChatLikeView ? handoffBriefSyntaxStyle : syntaxStyle,
    shouldEnableSyntaxHighlighting: shouldEnableSyntaxHighlighting || (lightweightWindows && isChatLikeView),
    transcriptDiffControls,
    agentToolCursorByGroupKeyCell, selectAgentTool, thinkingModeCell, diffLayout, imessageStyle,
    transcriptWidth, transcriptView, viewSpec, splitPaneLiveMessages, liveTranscriptBaselineRef,
    splitPaneRunningKeys, badgeForWindow, watchedCoordinator, reportWindowActivity,
    composerSendState, hasLiveText, composerActivitySessionKey, focusSplitPane,
    splitPaneActions, stickyHeaders, lightweightWindows, noteTranscriptLinkPress,
    openTranscriptLinkAt, openCardAsyncQuestions, floatGestureHandlers, sessionDragHandlers,
    splitPaneShouldYield, sessionDragImplRef, activateWindowTab, windowKeyTitle, closeWindowTab,
    setSurfacePanelExpanded, surfacePanelAtBottom, setSurfacePanelRows, surfacePanelExpanded,
    effectiveSurfacePanelRows, surfacePanelMaxRows, setSurfacePanelWidth,
    effectiveSurfacePanelWidth, surfacePanelMaxWidth, tabSelectRef, tabWidth, visibleTabSessions, pinnedRowCount,
    popoverTabs,
  })

  useLayoutEffect(() => runComposerDraftPersistEffect({
    composerTextareaRef, composerDraftRef, composerDraftStorageKeyRef, writeWorkspaceDraft,
    writeWorkspaceDraftParts, composerPromptPartsRef, setComposerDraft, surfacePluginKeyCaptureRef,
    windowSurfaceCaptureRef, composerSessions, workspaceContext,
  }))

  // One surface's content, for the side panel or a window in the layout.
  // `slot` is the window id when the surface is a window: its key handler and
  // capture are then that window's own, not the side panel's.
  const renderSurfaceBodyInner = (kind: WindowSurfaceKind, box: { width: number; height: number }, close: () => void, focused: boolean, slot?: WindowSurfaceId, panelCwd?: string) => kind === 'engineering-inspector' ? <EngineeringInspectorWindow width={box.width} height={box.height} /> : runRenderSurfaceBodyInner({
    windowSurfaceMeta, gitRepoCwd, popoverTabs, focusReaderFromSplit, windowSurfaceKeysRef,
    windowSurfaceCaptureRef, pluginSessionFor, pluginSelectedDetail, pluginLiveTranscript,
    pluginOpenRequests: pluginOpenRequestsCell.get(), density, showToolCalls, splitPaneShouldYield, gitSessionId,
    windowPluginServices, fileHistoryServices, pluginServicesFor, handoffBriefSyntaxStyle,
    fileHistoryPath, editorInitialPath: editorInitialPathCell.get(), editorInitialLine: editorInitialLineCell.get(), theme, composerAccentColor,
    surfacePluginKeyRef, surfacePluginCaptureChange, runCommandForPlugin, readPanelMessages,
    composerLiveTodos: composerLiveTodosCell.get(), selectedSession, visibleTranscriptCards, jumpToTranscriptIndex,
    attentionItems: attentionItemsCell.get(), attentionRespondingId: attentionRespondingIdCell.get(), respondToAttentionItem,
    openAttentionSession, dismissAttentionItem,
    showNotice, sessionDetail, pinnedSessionOf, bookmarkKeys: bookmarkKeysCell.get(),
    renderer, appendDiffCommentPromptToComposer,
  }, kind, box, close, focused, slot, panelCwd)

  // A single popover kind keeps the root's state namespace, so its window and its
  // full-screen form are one view (the editor's buffers survive either move).
  const renderSurfaceBody = (kind: WindowSurfaceKind, box: { width: number; height: number }, close: () => void, focused: boolean, slot?: WindowSurfaceId, panelId?: string, panelCwd?: string) => <WorkspaceViewContext.Provider key={`${kind}:${slot ?? panelId ?? 'panel'}`} value={isPopoverWindowKind(kind) && POPOVER_WINDOWS[kind].single ? 'root' : surfaceViewNamespace(kind, slot, panelId)}>{renderSurfaceBodyInner(kind, box, close, focused, slot, panelCwd)}</WorkspaceViewContext.Provider>

  // The popover tab in the reader's place, reached by readerFrameNode through a
  // ref: that function is declared before renderSurfaceBody exists.
  popoverTabFrameRef.current = () => {
    if (!shownPopoverTab) return null
        // A popover tab in the reader's place: the reader stays mounted, hidden.
        const kind = surfaceKindOf(shownPopoverTab)
        const tabWidthCells = Math.max(1, windowZoom === 'reader' ? readerAreaWidth : fittedWindows.reader.width)
        const tabHeightCells = Math.max(1, windowZoom === 'reader' ? windowAreaHeight : fittedWindows.reader.height)
        return (
          <SectionFrame id="popover-tab-frame" theme={theme} flexGrow={1} width={tabWidthCells} height={tabHeightCells} flexShrink={0} flexDirection="column"
            border borderStyle="single" borderColor={popoverTabFocused ? theme.cyan : theme.border}
            focused={popoverTabFocused}
            backgroundColor={theme.surface} title={` ${windowSurfaceTitle(shownPopoverTab)} `} titleColor={popoverTabFocused ? theme.cyan : theme.dim}
            onMouseDrag={(event) => sessionDragHandlers.move(event)}
            onMouseUp={(event) => sessionDragHandlers.release(event)}
            onMouseDown={(event) => {
              if (event.button === 2) { event.stopPropagation(); openWindowControlMenu('reader', event); return }
              if (event.button !== 0) return
              if (splitFocusIndex !== null) focusReaderFromSplit()
              setFocusedPane('messages')
              const frame = rectOf('transcript-reader')
              if (frame && event.y === frame.y) {
                if (isDoubleClick(readerTitleClickRef, event)) toggleWindowZoom(null)
                else sessionDragImplRef.current.pressSurface(shownPopoverTab, -1, event)
              }
            }}
          >
            {/* The reader's title controls: this tab holds the reader's place. */}
            <box id="popover-tab-controls" position="absolute" top={-1} right={1} height={1} flexDirection="row" zIndex={3}>
              <WindowButton id="popover-tab-menu" label=" ≡ " theme={theme} onPress={(point) => openWindowControlMenu('reader', point)} />
              <WindowButton id="popover-tab-layout" label=" ⊞ layout " theme={theme} onPress={splitPaneActions.openLayout} />
              <WindowButton id="popover-tab-fullscreen" label=" ⤢ " theme={theme} onPress={() => toggleWindowZoom(null)} />
              <WindowButton id="popover-tab-close" label=" × " theme={theme} tone="danger" onPress={() => closePopoverTab(shownPopoverTab)} />
            </box>
            <box flexGrow={1} overflow="hidden">
              {renderSurfaceBody(kind, { width: tabWidthCells - 2, height: tabHeightCells - 2 }, () => closePopoverTab(shownPopoverTab), popoverTabFocused && !composerActive, shownPopoverTab)}
            </box>
          </SectionFrame>
        )
  }

  // One element for both placements, so the panel keeps its state when it moves.
  const panelViewSignature = surfacePanel.surfaces.map(entry => `${entry.id}:${entry.kind}`).join('|')
  useLayoutEffect(() => { migratePanelViewState(workspaceContext.runtime, surfacePanel.surfaces, surfacePanel.activeId) }, [workspaceContext.runtime, panelViewSignature])
  const surfacePanelElement = runSurfacePanelElement({
    surfacePanelVisible, surfacePanel, theme, surfacePanelAtBottom, readerAreaWidth,
    effectiveSurfacePanelWidth, surfacePanelExpanded, surfacePanelPlacement,
    effectiveSurfacePanelRows, surfacePanelHeight, surfacePanelFocused, gitRepoCwd,
    speakingSubagentIds, setSurfacePanel, setSurfacePanelFocused, toggleSurfacePanelPlacement,
    openSurfaceWindow, setSurfacePanelExpanded, setSurfacePanelOpen, surfacePanelResizeFromRef,
    setSurfacePanelResizing, surfacePanelKeyHandlerRef, surfacePluginKeyRef, renderSurfaceBody, resizeSurfacePanelBy,
  })

  const paneResize = usePaneResize({
    blocked: windowControlsBlocked || accessoryModal, width: terminalWidth, height: terminalHeight, theme,
    bindings: {
      sidebar: {
        min: MIN_SIDEBAR_WIDTH, max: maxSidebarWidth, available: sidebarWidth + readerAreaWidth,
        apply: value => setSidebarWidthPreference(value),
        restore: () => setSidebarWidthPreference(sidebarWidthPreference),
        commit: value => { void writeTuiSidebarWidth(value).catch(error => setError(String(error))) },
      },
      composer: {
        min: embeddedComposer ? CHAT_COMPOSER_MIN_HEIGHT : COMPOSER_MIN_HEIGHT, max: Math.floor(height * .4), available: mainContentHeight + composerDockHeight,
        apply: setManualComposerHeight, restore: () => setManualComposerHeight(manualComposerHeight),
      },
      'surface-width': {
        min: SURFACE_PANEL_MIN_WIDTH, max: surfacePanelMaxWidth, available: effectiveSurfacePanelWidth + readerAreaWidth,
        apply: value => { setSurfacePanelExpanded(false); setSurfacePanelWidth(value) },
        restore: () => { setSurfacePanelWidth(surfacePanelWidth); setSurfacePanelExpanded(surfacePanelExpanded) },
      },
      'surface-rows': {
        min: SURFACE_PANEL_MIN_ROWS, max: surfacePanelMaxRows, available: effectiveSurfacePanelRows + mainContentHeight,
        apply: value => { setSurfacePanelExpanded(false); setSurfacePanelRows(value) },
        restore: () => { setSurfacePanelRows(surfacePanelRows); setSurfacePanelExpanded(surfacePanelExpanded) },
      },
      tasks: {
        min: TASK_PANEL_MIN_WIDTH, max: maxTaskPanelWidth, available: effectiveTaskPanelWidth + readerAreaWidth,
        apply: value => { setTaskPanelExpanded(false); setTaskPanelWidth(value) },
        restore: () => { setTaskPanelWidth(taskPanelWidth); setTaskPanelExpanded(taskPanelExpanded) },
      },
      ...(engineeringLayout.active ? {
        inspector: {
          min: 32, max: Math.max(32, terminalWidth - sidebarWidth - Math.max(48, MIN_READER_WIDTH) - rightPanelsWidth - verticalTabsWidth), available: engineeringLayout.inspectorWidth + readerAreaWidth,
          apply: (value: number) => engineeringLayout.setPreferences(previous => ({ ...previous, inspectorWidth: value })),
          restore: () => engineeringLayout.setPreferences(previous => ({ ...previous, inspectorWidth: engineeringLayout.preferences.inspectorWidth })),
        },
        drawer: {
          min: 8, max: terminalHeight - 20, available: terminalHeight - engineeringLayout.headerRows,
          apply: (value: number) => engineeringLayout.setPreferences(previous => ({ ...previous, drawerRows: value })),
          restore: () => engineeringLayout.setPreferences(previous => ({ ...previous, drawerRows: engineeringLayout.preferences.drawerRows })),
        },
        files: {
          min: 1, max: Math.max(1, engineeringLayout.height - 22), available: engineeringLayout.height - 10,
          apply: (value: number) => engineeringLayout.setPreferences(previous => ({ ...previous, fileListRows: value })),
          restore: () => engineeringLayout.setPreferences(previous => ({ ...previous, fileListRows: engineeringLayout.preferences.fileListRows })),
        },
      } : {}),
    },
  })

  const modalScrimOpen = useDerived([remoteCoordinatorTargetCell, pluginManagerOpenCell], () => Boolean(worktreeModalOpen || worktreeConfirm || (pluginOverlay && getPluginSurface(pluginOverlay).scrim) || teammatesModalOpen || remoteCoordinatorTargetCell.get() || (fileHistoryPath && gitRepoCwd) || windowPickerOpen || pluginManagerOpenCell.get()))
  // Left like this, a workspace is built again on return (KeptWorkspaces) rather than coming back with a menu open or half a reply.
  workspaceContext.runtime.passing = () => Boolean(modalScrimOpen || pluginOverlay || providerMenuOpenCell.get() || themeMenuOpen || transcriptViewMenuOpenCell.get()
    || commandPaletteOpenCell.get() || exitConfirmOpenCell.get() || newSessionModalOpen || spacesMenuOpenCell.get() || contextMenuCell.get() || windowSwitcherOpenCell.get() || windowBroadcastOpenCell.get()
    || attentionOpen || modelPickerOpenCell.get() || windowControlMode || sessionDragCell.get() || sessionPressingCell.get() || splitDividerDraggingCell.get() || treeDividerDragCell.get()
    || searchMode || sessionSearchMode || composerStashOpenCell.get() || composerHistoryOpenCell.get() || splitChordPendingCell.get() || commandChordPendingCell.get() || chordHelpCell.get()
    || viewDraft || renameDraftCell.get() || reattachedRunning || awaitingPersistedTurn || composerSendState !== 'idle' || liveTranscriptMessages.length)
  // Popovers that take the whole screen from its top row, which the spaces bars must not paint over.
  const fullScreenPopoverOpen = Boolean(pluginOverlay && getPluginSurface(pluginOverlay).fullScreen) || folderPickerForNewSession
  // Building the elements is part of the render: a cell read here would be drawn once and go stale.
  const workspace = (
    <TuiPopupIconSetContext.Provider value={popupIconSet}>
    <TuiIconSetContext.Provider value={viewSpec.windowIconSet ?? viewSpec.iconSet}>
    <BordersContext.Provider value={showBorders}>
    <PaneResizeProvider value={paneResize.context}>
    <LiveTurnProvider transcript={liveTranscriptStore} sessions={composerSessions} ownerKey={composerOwnerKey}>
    <box width={terminalWidth} height={terminalHeight} flexDirection="column" backgroundColor={theme.bg}>
    {/* The scrim lives in the workspace body and dims everything painted before it, but z-index only
        ranks siblings: at its own index this island painted after the body and stayed bright behind a modal.
        Below the body it is painted first, so it is dimmed (or covered by the Omni bar row) while one is up. */}
    <PluginWidgetHost slot="top-center" theme={theme} width={terminalWidth} height={terminalHeight} zIndex={modalScrimOpen ? -1 : TOP_CENTER_WIDGET_Z_INDEX}
      runCommand={runPaletteCommand} reserveRows={reserveTopCenter} onRowsChange={setTopCenterRows} />
    {topBarRows ? <TopBarWidgetHost widgets={topBarWidgets} theme={theme} width={terminalWidth} height={topBarLimit}
      services={topBarServices} onRowsChange={setTopBarHeight} /> : null}
    <EngineeringFrame
      inspectorWindowOpen={engineeringLayout.preferences.inspectorPlacement === 'window'}
      inspectorWindowExpanded={splitFocusIndex !== null && windowZoom === splitFocusIndex}
      onInspectorLeave={focusReaderFromSplit}
      inspectorWindowFocused={focusedWindowSurfaceKind === 'engineering-inspector' && !composerActive}
      onInspectorWindow={() => openSurfaceWindow('engineering-inspector')}
      onInspectorExpandWindow={() => toggleWindowZoom(splitFocusIndex)}
      onActivateEngineering={() => chooseTranscriptView('engineering')}
      layout={engineeringLayout} terminalWidth={terminalWidth} terminalHeight={shellHeight}
      theme={theme} cwd={gitRepoCwd || workspaceCwd || process.cwd()} workspaceId={workspaceId}
      coordination={watchedCoordinator} onOpenCoordinator={runId => { if (runId) setCoordBoardRunId(runId); runPluginCommandId('coord-board') }} onOpenCoordinatorAgent={openCoordinationAgentSession}
      sessions={sessions} sessionsLoading={loadingSessions} transcriptLoadingCell={loadingDetailCell} getSelectedMessageKey={() => selectedWindowHandleRef.current?.()?.getCursorCard()?.key ?? readTranscriptCursorKey()} composerContext={accessorySummary ?? undefined}
      onOpenSession={key => { const target = sessions.find(session => sessionKey(session) === key) ?? openTabByKey.get(key); if (!target) { showNotice('info', 'Session is not in the loaded catalog'); return false }; selectTabSession(target); return true }}
      session={selectedSession} cards={engineeringLayout.active ? transcriptCards : NO_PANEL_CARDS} messages={engineeringLayout.active ? readPanelMessages() : NO_PANEL_MESSAGES}
      attention={attentionItemsCell} running={runningSessionsCell} recent={recentlyWrittenKeysCell} blocked={windowControlsBlocked}
      registerKeys={handler => { engineeringKeyRef.current = handler }}
      onFocus={() => { setComposerActive(false); setSurfacePanelFocused(false); setFocusedPane('messages') }}
      onJump={key => { const index = visibleTranscriptCards.findIndex(card => card.key === key || agentToolCardsFor(card).some(tool => tool.key === key)); if (index >= 0) jumpToTranscriptIndex(index); else showNotice('info', 'Source is outside the loaded transcript') }}
      onAttention={item => { openAttentionSession(item); setAttentionOpen(true) }}
      onAcknowledge={dismissAttentionItem}
      onDiagnostics={() => runPluginCommandId('diagnostics')}
      onReview={() => runPluginCommandId('git')}
      onOpenFile={(path, line) => openEditorAt(path, line)}
      onAppend={text => { appendDiffCommentPromptToComposer(text); setComposerActive(true) }}
      onCopy={text => { void writeClipboard(text, renderer).then(() => showNotice('info', 'Handoff Markdown copied'), error => showNotice('error', String(error))) }}
      renderTerminal={(panelWidth, panelHeight, focused, register, capture) => <PluginSurfaceHost surfaceId="terminal" placement="panel" cwd={gitRepoCwd || workspaceCwd} provided={pluginServices} theme={theme} width={panelWidth} height={panelHeight} focused={focused} onClose={() => engineeringLayout.setPreferences(previous => ({ ...previous, drawerOpen: false }))} onCaptureChange={capture} onKeyHandlerReady={handler => register(key => { handler(key); return true })} />}
    >
    <box ref={workspaceBodyRef} width={width} height={height} flexDirection="column" backgroundColor={theme.bg}>
      <Drawn from={[spacesMenuOpenCell]}>{() => {
        const spacesMenuOpen = spacesMenuOpenCell.get()
        return spacesMenuOpen ? <Drawn from={[spacesMenuSelectionCell, spacesCloseIdCell, spacesQuickSwitchCell, spacesPickedFolderCell]}>{() => {
        const spacesMenuSelection = spacesMenuSelectionCell.get(), spacesCloseId = spacesCloseIdCell.get(), spacesQuickSwitch = spacesQuickSwitchCell.get(), spacesPickedFolder = spacesPickedFolderCell.get()
        return <SpacesManager controller={workspaceContext.controller} theme={theme} width={width} height={height} initialId={spacesMenuSelection} closeId={spacesCloseId} quickSwitch={spacesQuickSwitch} onClose={() => { setSpacesMenuOpen(false); setSpacesPickedFolder(undefined) }} onKeyHandlerReady={handler => { spacesKeyRef.current = handler }}
        initialFolder={spacesPickedFolder} onBrowseFolder={browseFolderForSpace} />
      }}</Drawn> : null
      }}</Drawn>
      {workspaceSwitcherVisible ? <WorkspaceTabs theme={theme} width={width} onManage={openSpaces} under={fullScreenPopoverOpen}
        style={viewSpec.workspaceTabStyle ?? viewSpec.tabStyle} iconSet={viewSpec.workspaceIconSet ?? viewSpec.iconSet} /> : null}
      <StripItemsFeed cwd={composerWorkingDirectory ?? ''} sessionKey={selectedSessionKey} services={STRIP_ITEM_SERVICES} active={viewSpec.stripPlugins} into={pluginStripItemsCell} />
      <ModAppPublisher snapshot={modAppSnapshot} sessions={modSessionsCell} actions={modAppActions} />
      <FloatingWindowLayer origin={bodyOrigin} presentationActive={Boolean(windowPresentation)} maximized={windowZoom === FLOATING_PANE_INDEX} floatingItem={floatingItem} floatingWindow={floatingWindow} fullscreenMode={fullscreenMode} windowSurfacePeek={windowSurfacePeek} readerAreaWidth={readerAreaWidth} windowAreaHeight={windowAreaHeight} windowAreaRef={windowAreaRef} sidebarWidth={sidebarWidth} verticalTabsWidth={verticalTabsWidth} tabsEnabled={tabsEnabled} theme={theme} rectOf={rectOf} startFloatGesture={startFloatGesture} moveFloatGesture={moveFloatGesture} endFloatGesture={endFloatGesture} renderSplitPane={renderSplitPane} dockFloatingWindow={dockFloatingWindow} />
          {windowPresentation ? <box id="presentation-restore" position="absolute" top={(windowAreaRef.current?.y ?? bodyOrigin.y) - bodyOrigin.y} right={rightPanelsWidth} height={1} zIndex={60} backgroundColor={theme.surface2}
            onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); restoreWindowPresentation() } }}>
            {fullscreenMode
              ? <WindowButton id="presentation-restore-button" label={FULLSCREEN_EXIT_LABEL} theme={theme} foreground={theme.cyan} background={theme.surface2} onPress={restoreWindowPresentation} />
              : <text fg={theme.cyan} selectable={false} wrapMode="none">{' ZOOM · Ctrl+B m restore '}</text>}
          </box> : null}
      <WorkspaceBody isolatedView={engineeringLayout.active}
        rail={<Drawn from={[sessionSearchQueryCell, explorerBadgesCell, railBadgesCell, sidebarCountLabelCell, sidebarFilterNoteCell, sidebarHeaderBaseTextCell, sidebarEntriesCell, sidebarRowElementsCell]}>{() => {
        const sessionSearchQuery = sessionSearchQueryCell.get(), explorerBadges = explorerBadgesCell.get(), railBadges = railBadgesCell.get(), sidebarCountLabel = sidebarCountLabelCell.get(), sidebarFilterNote = sidebarFilterNoteCell.get(), sidebarHeaderBaseText = sidebarHeaderBaseTextCell.get(), sidebarEntries = sidebarEntriesCell.get(), sidebarRowElements = sidebarRowElementsCell.get()
        return <SessionRail iconSet={railIconSet}
          onViewChange={view => { setSidebarView(view); setComposerActive(false); setFocusedPane('sessions') }}
          onFocus={() => { setComposerActive(false); setFocusedPane('sessions') }}
          controls={railFixed || (railSectionsOn && railSection === 'spaces') ? undefined : <SidebarFilters hideSearch={railSectionsOn && railSection !== 'search'} onOpenMenu={setContextMenu} idPrefix="sidebar" theme={railTheme} query={sessionSearchQuery} searchFocused={sessionSearchMode}
          iconSet={railIconSet}
          onSearchFocus={() => { setComposerActive(false); setFocusedPane('sessions'); setSessionSearchMode(true) }} onQuery={setSessionSearchQuery}
          onSubmit={() => { const sidebarEntries = sidebarEntriesCell.get(); const first = sidebarEntries.map(sidebarEntrySession).find(Boolean); if (first) setSelectedSessionKey(sessionKey(first)); setSessionSearchMode(false) }}
          scope={allProjects ? 'all' : 'repo'} activity={sidebarActivity} onScope={scope => setAllProjects(scope === 'all')} onActivity={setSidebarActivity}
          tags={sidebarTags} tag={sidebarTag} onTag={setSidebarTag} includeWorktrees={includeWorktrees} onIncludeWorktrees={setIncludeWorktrees}
          liftAcrossSpaces={liftAcrossSpaces} onLiftAcrossSpaces={workspacesEnabled ? setLiftAcrossSpaces : undefined}
          />}
          openSessions={railExplorer && !railSectionsOn ? <Drawn from={[explorerOpenCollapsedCell]}>{() => {
        const explorerOpenCollapsed = explorerOpenCollapsedCell.get()
        return <ExplorerOpenSessions sessions={openTabSessions} selectedKey={selectedSessionKey} titleOf={formatSessionTitle}
          collapsed={explorerOpenCollapsed} onToggle={() => setExplorerOpenCollapsed(value => !value)} width={sidebarInnerWidth} theme={railTheme} iconSet={railIconSet} badges={explorerBadges}
          onSelect={session => { selectTabSession(session); setFocusedPane('messages') }} onClose={closeSessionTab} />
      }}</Drawn> : null}
          explorer={railExplorer}
          sections={railSectionsOn ? {
          current: railSection, barEdge: viewSpec.railSections === 'top' ? 'top' : 'bottom',
          heading: <RailSectionHeading section={railSection} width={sidebarWidth} theme={railTheme} newIcon={tuiIcon(railIconSet, 'new-session', '+')} onNewSession={openNewSessionModal} />,
          bar: <RailActivityBar section={railSection} sections={availableRailSections(workspacesEnabled)} onSelect={selectRailSection} width={sidebarWidth - 2} theme={railTheme} iconSet={railIconSet}
            edge={viewSpec.railSections === 'top' ? 'top' : 'bottom'} badges={railBadges} />,
        } : undefined}
          status={<SidebarStatus theme={railTheme} iconSet={railIconSet} count={sidebarCountLabel} note={railFixed ? '' : sidebarFilterNote} onClearNote={() => { setSidebarTag(null); setSidebarActivity(null) }} />}
          coordinatorControls={<CoordinatorFilters theme={railTheme} iconSet={railIconSet} searchFocused={sessionSearchMode} onOpenMenu={setContextMenu}
          onSearchFocus={() => { setComposerActive(false); setFocusedPane('sessions'); setSessionSearchMode(true) }} onSubmit={() => setSessionSearchMode(false)} />}
          onNewSession={openNewSessionModal}
          onProviderPress={openProviderMenu}
          showRail={showRail}
          sidebarWidth={sidebarWidth}
          sidebarExtraRows={sidebarExtraRows}
          mainContentHeight={mainContentHeight}
          sidebarView={sidebarView}
          effectiveFocus={effectiveFocus}
          theme={railTheme}
          coordinatorSidebarHeader={coordinatorSidebarHeader}
          sidebarHeaderBaseText={sidebarHeaderBaseText}
          toggleSidebarSort={toggleSidebarSort}
          showToggleOutcome={showToggleOutcome}
          sidebarSort={sidebarSort}
          sidebarHeaderPrefixWidth={sidebarHeaderPrefixWidth}
          sidebarProviderBadgeText={sidebarProviderBadgeText}
          sidebarProviderAccent={sidebarProviderAccent}
          workspacesEnabled={workspacesEnabled}
          openSpaces={openSpaces}
          fullScreenPopoverOpen={fullScreenPopoverOpen}
          setAllProjects={setAllProjects}
          allProjects={allProjects}
          sidebarInnerWidth={sidebarInnerWidth}
          sidebarRowBudget={sidebarRowBudget}
          density={density}
          sidebarScrollbarOptions={sidebarScrollbarOptions}
          loadingSessions={loadingSessions}
          sessions={sessions}
          sidebarEntries={sidebarEntries}
          sidebarScrollRef={sidebarScrollRef}
          sidebarRowElements={sidebarRowElements}
          previewEnabled={effectiveFocus === 'sessions' && !windowControlsBlocked} />
      }}</Drawn>}
        onNewSession={openNewSessionModal}
        onOpenTabManager={tabManagerPluginOn ? openTabManagerFromStrip : undefined}
        surfacePanelAtBottom={surfacePanelAtBottom}
        mainContentHeight={mainContentHeight}
        theme={theme}
        workspacesEnabled={workspacesEnabled}
        fullScreenPopoverOpen={fullScreenPopoverOpen}
        sessions={sessions}
        showTabs={showTabs}
        verticalTabsWidth={verticalTabsWidth}
        tabOptions={tabOptions}
        activeStripIndex={activeStripIndex}
        runningTabKeys={runningTabKeys}
        visibleTabSessions={visibleTabSessions}
        closeSessionTab={closeSessionTab}
        popoverTabs={popoverTabs}
        closePopoverTab={closePopoverTab}
        setTabOrientation={setTabOrientation}
        setError={setError}
        splitPaneActions={splitPaneActions}
        openPopoverTabMenu={openPopoverTabMenu}
        sessionDragHandlers={sessionDragHandlers}
        selectStripIndex={selectStripIndex}
        readerAreaWidth={readerAreaWidth}
        showHorizontalTabs={showHorizontalTabs}
        pinnedRowCount={pinnedRowCount}
        TAB_BAR_HEIGHT={TAB_BAR_HEIGHT}
        tabSelectRef={tabSelectRef}
        tabWidth={tabWidth}
        popoverTabAt={popoverTabAt}
        tabCloseHit={tabCloseHit}
        showPopoverTab={showPopoverTab}
        tabAt={tabAt}
        selectTabSession={switchToTab}
        showPreviewBar={showPreviewBar}
        selectedSession={selectedSession}
        previewBarText={previewBarText}
        windowOverflowRows={windowOverflowRows}
        windowOverflowRef={windowOverflowRef}
        overflowWindowItems={overflowWindowItems}
        badgeForWindow={badgeForWindow}
        pickWindowTarget={pickWindowTarget}
        showNotice={showNotice}
        windowAreaRef={windowAreaRef}
        workspaceLaunched={workspaceLaunched}
        workspaceCwd={workspaceCwd}
        setWorkspaceLaunched={setWorkspaceLaunched}
        setWorkspaceHasSession={setWorkspaceHasSession}
        setFocusedPane={setFocusedPane}
        setNewSessionCwd={setNewSessionCwd}
        setNewSessionModalOpen={setNewSessionModalOpen}
        openSurfaceWindow={openSurfaceWindow}
        setWindowPickerOpen={setWindowPickerOpen}
        windowSurfacePeek={windowSurfacePeek}
        readerFrameNode={readerFrameNode}
        hasPrimaryFrame={hasPrimaryFrame}
        orderedWindowKeys={orderedWindowKeys}
        treeGeometry={treeGeometry}
        windowItems={windowItems}
        windowHiddenByZoom={windowHiddenByZoom}
        popoverHostSlot={popoverHostSlot}
        windowItemKey={windowItemKey}
        zoomedIndex={zoomedIndex}
        windowAreaHeight={windowAreaHeight}
        renderWindowItem={renderWindowItem}
        zoomAware={zoomAware}
        windowZoom={windowZoom}
        zooming={zooming}
        renderSurfaceLayer={renderSurfaceLayer}
        selectedWindowHandleRef={selectedWindowHandleRef}
        selectedSessionKey={selectedSessionKey}
        windowControlsBlocked={windowControlsBlocked}
        shownPopoverTab={shownPopoverTab}
        taskPanelVisible={taskPanelVisible}
        effectiveTaskPanelWidth={effectiveTaskPanelWidth}
        effectiveSurfacePanelWidth={effectiveSurfacePanelWidth}
        surfacePanelHeight={surfacePanelHeight}
        surfacePanelOnRight={surfacePanelOnRight}
        surfacePanelElement={surfacePanelElement}
        width={width}
        height={height}
        showBorders={showBorders}
        tabDisplay={tabDisplay}
        taskPanel={<Drawn from={[composerLiveTodosCell, taskPanelTabCell]}>{() => {
        const composerLiveTodos = composerLiveTodosCell.get(), taskPanelTab = taskPanelTabCell.get()
        return <TaskSidePanelFrame taskPanelVisible={taskPanelVisible} effectiveSurfacePanelWidth={effectiveSurfacePanelWidth} effectiveTaskPanelWidth={effectiveTaskPanelWidth} surfacePanelHeight={surfacePanelHeight} taskPanelMessages={taskPanelVisible ? readPanelMessages() : NO_PANEL_MESSAGES} composerLiveTodos={composerLiveTodos} selectedSession={selectedSession} theme={theme} visibleTranscriptCards={taskPanelVisible ? visibleTranscriptCards : NO_PANEL_CARDS} jumpToTranscriptIndex={jumpToTranscriptIndex} taskPanelTab={taskPanelTab} />
      }}</Drawn>}
        menus={<>
        <Drawn from={[providerMenuOpenCell]}>{() => {
        const providerMenuOpen = providerMenuOpenCell.get()
        return providerMenuOpen ? <ProviderMenuOverlay themeMode={themeMode} theme={theme} close={closeProviderMenu} presentationFocusMode={presentationFocusMode} options={providerOptions} selected={providerMenuIndex} choose={chooseProvider} width={width} /> : null
      }}</Drawn>
        <Drawn from={[modelPickerOpenCell]}>{() => {
        const modelPickerOpen = modelPickerOpenCell.get()
        return modelPickerOpen ? <Drawn from={[composerCopilotContextTierCell, tuiEffortCell, tuiPermissionModeByKeyCell, tuiCodexApprovalByKeyCell, tuiCopilotPermissionModeByKeyCell]}>{() => {
        const composerCopilotContextTier = composerCopilotContextTierCell.get(), tuiEffort = tuiEffortCell.get(), tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get(), tuiCodexApprovalByKey = tuiCodexApprovalByKeyCell.get(), tuiCopilotPermissionModeByKey = tuiCopilotPermissionModeByKeyCell.get()
        return <ModelPickerOverlay picker={modelPicker} themeMode={themeMode} theme={theme} width={width} height={height}
          accent={composerAccentColor} contextTier={composerCopilotContextTier} effort={tuiEffort}
          permissionModes={{ claude: tuiPermissionModeByKey, codex: tuiCodexApprovalByKey, copilot: tuiCopilotPermissionModeByKey }}
          applyModel={applyModelPickerOption} applyEffort={applyModelPickerEffort} applyPermission={applyModelPickerPermission} />
      }}</Drawn> : null
      }}</Drawn>
        <Drawn from={[transcriptViewMenuOpenCell, transcriptViewMenuIndexCell]}>{() => {
        const transcriptViewMenuOpen = transcriptViewMenuOpenCell.get(), transcriptViewMenuIndex = transcriptViewMenuIndexCell.get()
        return <TranscriptViewMenuOverlay transcriptViewMenuOpen={transcriptViewMenuOpen} width={width} height={height} viewMenuItems={viewMenuItems} editedBuiltinViews={editedBuiltinViews} viewMenuOriginKey={viewMenuOriginRef.current ? viewMenuItemKey(viewMenuOriginRef.current.view, viewMenuOriginRef.current.customId) : null} focusMode={focusMode} theme={theme} transcriptViewMenuIndex={transcriptViewMenuIndex} setTranscriptViewMenuIndex={setTranscriptViewMenuIndex} previewViewMenuItem={previewViewMenuItem} chooseViewMenuItem={chooseViewMenuItem} lightweightWindows={globalLightweightWindows} />
      }}</Drawn>
        </>}
      />
      {viewDraft ? (
        // The View Studio plugin is the editing panel; the root keeps the draft (the transcript draws with it) and the stored views.
        <PluginSurfaceHost
          surfaceId="view-studio"
          placement="overlay"
          scrim={false}
          provided={pluginServices}
          runCommand={runCommandForPlugin}
          theme={theme}
          width={width}
          height={height}
          focused
          onClose={discardViewDraft}
          onKeyHandlerReady={(handler) => { viewStudioKeyHandlerRef.current = handler }}
        />
      ) : null}

      {/* Under the reader the panel takes these rows in flow. The main row above
          keeps to its height (it would otherwise grow into them, and the
          reader's frame with it), and the panel must be laid out here rather
          than positioned out of the main row: a renderable outside its parent's
          bounds is painted but takes no mouse events. */}
      {surfacePanelAtBottom ? (
        <box
          id="surface-panel-frame"
          height={effectiveSurfacePanelRows}
          width={readerAreaWidth}
          marginLeft={sidebarWidth + verticalTabsWidth}
          flexShrink={0}
          overflow="hidden"
        >
          {surfacePanelElement}
        </box>
      ) : null}

      <Drawn from={[searchMatchIndexCell]}>{() => {
        const searchMatchIndex = searchMatchIndexCell.get()
        return <Drawn from={[searchMatchesCell, searchQueryCell]}>{() => {
        const searchMatches = searchMatchesCell.get(), searchQuery = searchQueryCell.get()
        return <TranscriptSearchBar searchMode={searchMode} width={width} theme={theme} searchMatches={searchMatches} searchMatchIndex={searchMatchIndex} searchQuery={searchQuery} setSearchQuery={setSearchQuery} jumpToTranscriptIndex={jumpToTranscriptIndex} setSearchMode={setSearchMode} />
      }}</Drawn>
      }}</Drawn>

      <Drawn from={[filteredSessionsForSidebarCell, sessionSearchQueryCell, sidebarEntriesCell]}>{() => {
        const filteredSessionsForSidebar = filteredSessionsForSidebarCell.get(), sessionSearchQuery = sessionSearchQueryCell.get(), sidebarEntries = sidebarEntriesCell.get()
        return <SessionSearchBar sessionSearchMode={sessionSearchMode && !(showRail && sidebarView === 'sessions')} width={width} theme={theme} filteredSessionsForSidebar={filteredSessionsForSidebar} sessions={sessions} sessionSearchQuery={sessionSearchQuery} setSessionSearchQuery={setSessionSearchQuery} sidebarEntries={sidebarEntries} setSelectedSessionKey={setSelectedSessionKey} setSessionSearchMode={setSessionSearchMode} />
      }}</Drawn>

      <Drawn from={[questionFocusIndexCell, questionSelectionsCell, questionOptionIndexCell, questionFreeformAnswersCell, questionFreeformEditingCell, permissionActionLoadingCell, permissionOptionIndexCell]}>{() => {
        const questionFocusIndex = questionFocusIndexCell.get(), questionSelections = questionSelectionsCell.get(), questionOptionIndex = questionOptionIndexCell.get(), questionFreeformAnswers = questionFreeformAnswersCell.get(), questionFreeformEditing = questionFreeformEditingCell.get(), permissionActionLoading = permissionActionLoadingCell.get(), permissionOptionIndex = permissionOptionIndexCell.get()
        return <QuestionPickerOverlay pendingPermissions={pendingPermissions} width={width} questionPickerPlan={questionPickerPlan()} questionFocusIndex={questionFocusIndex} theme={theme} questionSelections={questionSelections} questionOptionIndex={questionOptionIndex} questionFreeformAnswers={questionFreeformAnswers} questionFreeformEditing={questionFreeformEditing} permissionActionLoading={permissionActionLoading} permissionOptionIndex={permissionOptionIndex} resolvePermissionOptionIndex={resolvePermissionOptionIndex} />
      }}</Drawn>

      <ComposerAccessoryHost key={composerOwnerKey} turn={accessoryTurn} session={composerTargetSession ?? selectedSession}
        draft={composerDraft} disabled={composerSendState === 'sending'} visible={!composerWindowOpen && !composerHidden && !presentationHidesComposer}
        controller={composerAccessories.controller} isCurrent={composerAccessories.isCurrent} services={composerAccessoryServices}
        theme={theme} width={composerAreaWidth} viewportWidth={width} height={height} marginLeft={composerAreaOffset} />

      {/* Kept to the composer's column, or it paints over a rail running down beside it. */}
      <box marginLeft={composerAreaOffset} width={composerAreaWidth} flexShrink={0} flexDirection="column">
        <Drawn from={[liveStatusCell, livePromptSuggestionCell]}>{() => {
        const liveStatus = liveStatusCell.get(), livePromptSuggestion = livePromptSuggestionCell.get()
        return <Drawn from={[toolsRowActivitiesCell, visibleRunningToolCountCell, composerStatusMessageCell, visibleComposerErrorCell]}>{() => {
        const toolsRowActivities = toolsRowActivitiesCell.get(), visibleRunningToolCount = visibleRunningToolCountCell.get(), composerStatusMessage = composerStatusMessageCell.get(), visibleComposerError = visibleComposerErrorCell.get()
        return <Drawn from={[tuiEffortCell, composerWaitingStatusSeedCell]}>{() => {
        const tuiEffort = tuiEffortCell.get(), composerWaitingStatusSeed = composerWaitingStatusSeedCell.get()
        return <ComposerStatusStack
          presentationHidesComposer={presentationHidesComposer}
          liveStatus={liveStatus}
          visibleComposerSending={visibleComposerSending}
          theme={theme}
          width={composerAreaWidth}
          hasLiveReasoning={hasLiveReasoning}
          hideLiveReasoning={!viewSpec.liveReasoning}
          composerProvider={composerProvider}
          tuiEffort={tuiEffort}
          codexThinking={codexThinking}
          embeddedComposer={embeddedComposer}
          composerTurnStatusInBorder={composerTurnStatusInBorder}
          dotStatus={viewSpec.composerStatus === 'dot'}
          statusMarker={viewSpec.composerStatusMarker === 'auto' ? undefined : tuiGlyph(composerIconSet, viewSpec.composerStatusMarker)}
          hideLiveText={!viewSpec.liveText}
          densityState={densityState}
          composerSendStartedAt={composerSendStartedAt}
          composerWaitingStatusSeed={composerWaitingStatusSeed}
          composerWaitingSuffixCell={composerWaitingSuffixCell}
          workingAnimation={viewSpec.workingAnimation}
          composerWaitingOnUser={composerWaitingOnUser}
          reattachedRunning={reattachedRunning}
          visibleAwaitingPersistedTurn={visibleAwaitingPersistedTurn}
          composerTargetSession={composerTargetSession}
          externalWriter={sessionDetail?.externalWriter}
          visibleLiveToolActivities={toolsRowActivities}
          runningToolsOnly={viewSpec.toolsRow === 'running' || viewSpec.toolRows === 'activity-log' || viewSpec.toolRows === 'compact-counts'}
          toolsCount={viewSpec.toolsRow === 'count'}
          toolsLabel={viewSpec.toolsLabel}
          toolsMarks={viewSpec.toolsMarks}
          toolsSeparator={viewSpec.toolsSeparator}
          visibleRunningToolCount={visibleRunningToolCount}
          composerActivityVisible={composerActivityVisible}
          livePromptSuggestion={livePromptSuggestion}
          composerSendState={composerSendState}
          composerStatusMessage={composerStatusMessage}
          visibleLiveText={visibleLiveText}
          visibleComposerError={visibleComposerError}
          liveAssistantTextCardVisible={liveAssistantTextCardVisible}
          composerAccentColor={composerAccentColor}
        />
      }}</Drawn>
      }}</Drawn>
      }}</Drawn>
      </box>

      <box marginLeft={composerAreaOffset} width={composerAreaWidth} flexShrink={0} flexDirection="column">
        {!composerWindowOpen && !composerHidden && !presentationHidesComposer ? renderComposerMentionPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20)) : null}
        <Drawn from={[composerHistoryOpenCell, composerStashOpenCell]}>{() => {
        const composerHistoryOpen = composerHistoryOpenCell.get(), composerStashOpen = composerStashOpenCell.get()
        return !composerWindowOpen && !composerHidden && !presentationHidesComposer && !composerHistoryOpen && !composerStashOpen ? renderComposerSlashPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20)) : null
      }}</Drawn>
        {!composerWindowOpen && !composerHidden && !presentationHidesComposer ? renderComposerHistoryPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20)) : null}
        {!composerWindowOpen && !composerHidden && !presentationHidesComposer ? renderComposerStashPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20)) : null}
        {!composerWindowOpen && !composerHidden && !presentationHidesComposer ? renderComposerRewindPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20)) : null}
        <Drawn from={[composerHistoryOpenCell, composerStashOpenCell]}>{() => {
        const composerHistoryOpen = composerHistoryOpenCell.get(), composerStashOpen = composerStashOpenCell.get()
        return !composerWindowOpen && !composerHidden && !presentationHidesComposer && !composerHistoryOpen && !composerStashOpen ? renderComposerQueuePanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20)) : null
      }}</Drawn>
      </box>

      <Drawn from={[composerTerminalTargetsCell]}>{() => {
        const composerTerminalTargets = composerTerminalTargetsCell.get()
        return composerTerminalTargets.length > 0 && !composerWindowOpen && !composerHidden && !presentationHidesComposer ? <TerminalTargetStrip targets={composerTerminalTargets} theme={theme} left={composerAreaOffset} width={composerAreaWidth} bottom={composerDockHeight + composerAccessoryRows} /> : null
      }}</Drawn>
      <Drawn from={[voiceStatusCell, composerStatusHoverCell]}>{() => {
        const voiceStatus = voiceStatusCell.get(), composerStatusHover = composerStatusHoverCell.get()
        return <Drawn from={[composerTerminalTargetsCell, composerWaitingStatusSeedCell]}>{() => {
        const composerTerminalTargets = composerTerminalTargetsCell.get(), composerWaitingStatusSeed = composerWaitingStatusSeedCell.get()
        return <ComposerDock
        runWidgetCommand={runPluginCommandId}
        composerWindowOpen={composerWindowOpen}
        composerHidden={composerHidden}
        presentationHidesComposer={presentationHidesComposer}
        embeddedComposer={embeddedComposer}
        composerAreaOffset={composerAreaOffset}
        composerAreaWidth={composerAreaWidth}
        composerDockBackground={composerDockBackground}
        fullscreenMode={fullscreenMode}
        composerDockRouted={composerDockRouted}
        hideDockTitle={!viewSpec.composerTitle}
        stripStatRowCell={stripStatRowCell} composerStripCell={composerStripCell}
        dockBorderStyle={viewSpec.composerBorder === 'square' || viewSpec.composerBorder === 'rules' ? 'single' : viewSpec.composerBorder}
        dockBorderRules={viewSpec.composerBorder === 'rules'}
        stripLayout={viewSpec.stripLayout}
        composerDockEmphasized={composerDockEmphasized}
        composerAccentColor={composerAccentColor}
        theme={theme}
        composerTurnStatusInBorder={composerTurnStatusInBorder}
        onComposerTargetClick={openComposerTargetMenu}
        composerTargetMessage={composerTerminalTargets.length > 0 ? `To: ${composerTerminalTargets.length === 1 ? `terminal ${composerTerminalTargets[0]!.name}` : `${composerTerminalTargets.length} terminals · ${composerTerminalTargets.map(target => target.name).join(', ')}`}` : composerTargetMessage}
        composerDockTitleWidth={composerDockTitleWidth}
        composerDockBorderTitle={composerDockBorderTitle}
        composerDockHeight={composerDockHeight}
        surfacePanelFocused={surfacePanelFocused}
        setSurfacePanelFocused={setSurfacePanelFocused}
        composerActive={composerActive}
        setComposerActive={setComposerActive}
        composerTextareaRef={composerTextareaRef}
        composerDockTextareaWidth={composerDockTextareaWidth}
        composerSendStartedAt={composerSendStartedAt}
        composerWaitingStatusSeed={composerWaitingStatusSeed}
        composerWaitingSuffixCell={composerWaitingSuffixCell}
        workingAnimation={viewSpec.workingAnimation}
        composerWaitingOnUser={composerWaitingOnUser}
        renderComposerTextarea={renderComposerTextarea}
        submitComposerFromDock={submitComposerFromDock}
        composerDockTextareaHeight={composerDockTextareaHeight}
        voiceStatus={voiceStatus}
        composerSlashHint={composerSlashHint}
        clickComposerStatus={clickComposerStatus}
        dockFooterStatsFor={dockFooterStatsFor}
        composerDraftState={composerDraftState}
        hoverComposerStatus={hoverComposerStatus}
        setComposerStatusHover={setComposerStatusHover}
        composerStatusHover={composerStatusHover}
        dockFooterCell={dockFooterCell}
        selectedSession={selectedSession}
        visibleComposerSending={visibleComposerSending}
        composerDockSendingHintSegments={composerDockSendingHintSegments}
        composerDockFooterHint={composerDockFooterHint}
      />
      }}</Drawn>
      }}</Drawn>

      <ComposerAccessoryHost key={`footer:${composerOwnerKey}`} placement="footer" turn={accessoryTurn} session={composerTargetSession ?? selectedSession}
        draft={composerDraft} disabled={composerSendState === 'sending'} visible={!composerWindowOpen && !composerHidden && !presentationHidesComposer}
        controller={composerAccessories.controller} isCurrent={composerAccessories.isCurrent} services={composerAccessoryServices}
        theme={theme} width={composerAreaWidth} viewportWidth={width} height={height} marginLeft={composerAreaOffset} />

      <Drawn from={[footerSegmentsCell]}>{() => {
        const footerSegments = footerSegmentsCell.get()
        return !searchMode && !fullscreenMode && !statusBarInDock ? (
        <box backgroundColor={theme.surface2} marginLeft={composerAreaOffset} width={composerAreaWidth} paddingX={1} height={1} flexShrink={0} flexDirection="row" overflow="hidden">
          <box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
            <SpanText wrapMode="none" {...inlineSegmentPressProps(footerSegments, Math.max(composerAreaWidth - 2, 20))}>{renderInlineTextSegments(footerSegments, Math.max(composerAreaWidth - 2, 20), theme.dim)}</SpanText>
          </box>
          <TeammatesAttention inline theme={theme} width={Math.floor(composerAreaWidth / 3)} session={selectedSession} />
        </box>
      ) : null
      }}</Drawn>


      <TuiIconSetContext.Provider value={popupIconSet}>
      {folderPickerForNewSession ? (
        <Drawn from={[newSessionCwdCell]}>{() => {
        const newSessionCwd = newSessionCwdCell.get()
        return <PluginSurfaceHost
          surfaceId="files"
          placement="overlay"
          cwd={newSessionCwd || gitRepoCwd}
          provided={folderPickerServices}
          theme={theme}
          syntaxStyle={handoffBriefSyntaxStyle}
          width={width}
          height={height}
          focused
          onClose={closeFolderPickerFor}
          onKeyHandlerReady={registerFolderPickerKeys}
        />
      }}</Drawn>
      ) : null}

      {newSessionModalOpen && !folderPickerForNewSession ? (
        <box
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
          zIndex={51}
        />
      ) : null}

      {newSessionModalOpen && !folderPickerForNewSession ? (
        <Drawn from={[newSessionProviderCell, newSessionCwdCell, newSessionScratchCell, newSessionBusyCell]}>{() => {
        const newSessionProvider = newSessionProviderCell.get(), newSessionCwd = newSessionCwdCell.get(), newSessionScratch = newSessionScratchCell.get(), newSessionBusy = newSessionBusyCell.get()
        return <NewSessionModal
          theme={theme}
          width={width}
          height={height}
          provider={newSessionProvider}
          cwd={newSessionCwd}
          scratch={newSessionScratch}
          onToggleScratch={() => setNewSessionScratch((current) => !current)}
          busy={newSessionBusy}
          onCycleProvider={cycleNewSessionProvider}
          onBrowseFolder={openNewSessionFolderPicker}
          onCreate={submitNewSession}
          onClose={() => { setNewSessionModalOpen(false); setNewSessionScratch(false) }}
          onKeyHandlerReady={(handler) => { newSessionKeyHandlerRef.current = handler }}
        />
      }}</Drawn>
      ) : null}

      {pluginOverlay ? <Drawn from={[pluginOpenRequestsCell, scopedRepositoryOverlayCell, checkpointFocusPromptCell]}>{() => {
        const pluginOpenRequests = pluginOpenRequestsCell.get(), scopedRepositoryOverlay = scopedRepositoryOverlayCell.get(), checkpointFocusPrompt = checkpointFocusPromptCell.get()
        return <Drawn from={[editorInitialPathCell, editorInitialLineCell]}>{() => {
        const editorInitialPath = editorInitialPathCell.get(), editorInitialLine = editorInitialLineCell.get()
        return <PluginOverlayHost
        pluginOverlay={pluginOverlay}
        pluginSessionFor={pluginSessionFor}
        pluginSelectedDetail={pluginSelectedDetail}
        pluginLiveTranscript={pluginLiveTranscript}
        pluginOpenRequests={pluginOpenRequests}
        scopedRepository={scopedRepositoryOverlay}
        density={density}
        showToolCalls={showToolCalls}
        splitPaneShouldYield={splitPaneShouldYield}
        gitRepoCwd={gitRepoCwd}
        gitSessionId={gitSessionId}
        pluginServicesFor={pluginServicesFor}
        handoffBriefSyntaxStyle={handoffBriefSyntaxStyle}
        editorInitialPath={editorInitialPath}
        editorInitialLine={editorInitialLine}
        checkpointFocusPrompt={checkpointFocusPrompt}
        runCommandForPlugin={runCommandForPlugin}
        theme={theme}
        composerAccentColor={composerAccentColor}
        width={width}
        height={height}
        closePluginOverlay={closePluginOverlay}
        offerPopoverPlacement={viewDraft ? undefined : offerPopoverPlacement}
        registerPluginOverlayKeys={registerPluginOverlayKeys}
      />
      }}</Drawn>
      }}</Drawn> : null}

      {attentionOpen ? (
        <box
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
          zIndex={49}
        />
      ) : null}

      {attentionOpen ? (
        <Drawn from={[attentionRespondingIdCell]}>{() => {
        const attentionRespondingId = attentionRespondingIdCell.get()
        return <Drawn from={[attentionItemsCell]}>{() => {
        const attentionItems = attentionItemsCell.get()
        return <AttentionInboxPopover
          items={attentionItems}
          theme={theme}
          width={width}
          height={height}
          respondingId={attentionRespondingId}
          onRespond={(item, response) => { void respondToAttentionItem(item, response) }}
          onOpenSession={openAttentionSession}
          onDismiss={dismissAttentionItem}
          onClose={() => setAttentionOpen(false)}
          onKeyHandlerReady={(handler) => { attentionKeyHandlerRef.current = handler }}
          onDetach={() => offerPopoverPlacement('attention')}
        />
      }}</Drawn>
      }}</Drawn>
      ) : null}

      {fileHistoryPath && gitRepoCwd ? (
        <PluginSurfaceHost
          surfaceId="file-history"
          placement="overlay"
          cwd={gitRepoCwd}
          repositorySessionId={gitSessionId}
          path={fileHistoryPath}
          provided={fileHistoryServices}
          runCommand={runCommandForPlugin}
          theme={theme}
          accent={composerAccentColor}
          width={width}
          height={height}
          focused
          // Above whichever overlay opened it; the root's modal scrim dims what is beneath.
          zIndex={MODAL_CONTENT_Z_INDEX}
          scrim={false}
          onClose={closeFileHistory}
          onDetach={() => offerPopoverPlacement('file-history')}
          onKeyHandlerReady={registerFileHistoryKeys}
        />
      ) : null}



      <Drawn from={[composerBackdropHoleCell]}>{() => {
        const composerBackdropHole = composerBackdropHoleCell.get()
        return composerWindowOpen && !presentationHidesComposer ? rectsAround(width, height, bodyRect(composerBackdropHole)).map((rect, index) => (
        <box
          key={`composer-backdrop:${index}`}
          id={`composer-backdrop:${index}`}
          position="absolute"
          top={rect.y}
          left={rect.x}
          width={rect.width}
          height={rect.height}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
          zIndex={59}
        />
      )) : null
      }}</Drawn>

      <Drawn from={[composerHistoryOpenCell, composerStashOpenCell]}>{() => {
        const composerHistoryOpen = composerHistoryOpenCell.get(), composerStashOpen = composerStashOpenCell.get()
        return <ComposerWindow
        runWidgetCommand={runComposerWindowWidgetCommand}
        composerWindowOpen={composerWindowOpen}
        presentationHidesComposer={presentationHidesComposer}
        composerWindowTop={composerWindowTop}
        composerWindowLeft={composerWindowLeft}
        composerWindowWidth={composerWindowWidth}
        composerWindowHeight={composerWindowHeight}
        composerAccentColor={composerAccentColor}
        theme={theme}
        composerWindowBorderTitle={composerWindowBorderTitle}
        composerTextareaRef={composerTextareaRef}
        composerWindowHeaderHeight={composerWindowHeaderHeight}
        composerWindowMetaSegmentsCell={composerWindowMetaSegmentsCell}
        composerWindowContentWidth={composerWindowContentWidth}
        composerWindowEditorHeight={composerWindowEditorHeight}
        renderComposerTextarea={renderComposerTextarea}
        submitComposerFromWindow={submitComposerFromWindow}
        composerWindowTextareaWidth={composerWindowTextareaWidth}
        renderComposerMentionPanel={renderComposerMentionPanel}
        composerHistoryOpen={composerHistoryOpen}
        composerStashOpen={composerStashOpen}
        renderComposerSlashPanel={renderComposerSlashPanel}
        renderComposerHistoryPanel={renderComposerHistoryPanel}
        renderComposerStashPanel={renderComposerStashPanel}
        renderComposerRewindPanel={renderComposerRewindPanel}
        renderComposerQueuePanel={renderComposerQueuePanel}
        composerWindowFooterHeight={composerWindowFooterHeight}
        composerWindowFooterStatsWidth={composerWindowFooterStatsWidth}
        composerSlashHint={composerSlashHint}
        composerDraftState={composerDraftState}
        composerWindowDraftFor={composerWindowDraftFor}
        composerWindowFooterHintWidth={composerWindowFooterHintWidth}
        composerWindowSendingHintSegments={composerWindowSendingHintSegments}
        composerWindowFooterHint={composerWindowFooterHint}
      />
      }}</Drawn>


      <Drawn from={[secondaryDividerHoveredCell]}>{() => {
        const secondaryDividerHovered = secondaryDividerHoveredCell.get()
        return <Drawn from={[splitDividerDraggingCell]}>{() => {
        const splitDividerDragging = splitDividerDraggingCell.get()
        return <GridSecondDivider
        arrangedVisible={arrangedVisible}
        fullscreenMode={fullscreenMode}
        windowZoom={windowZoom}
        splitArrangement={splitArrangement}
        arrangedLayout={arrangedLayout!}
        rectOf={bodyRectOf}
        windowAreaRect={bodyWindowAreaRect}
        setSecondaryDividerHovered={setSecondaryDividerHovered}
        setSplitDividerDragging={setSplitDividerDragging}
        secondaryDividerHovered={secondaryDividerHovered}
        splitDividerDragging={splitDividerDragging}
        theme={theme}
      />
      }}</Drawn>
      }}</Drawn>

      {/* Every border between neighbouring panes: the frame before it, its
          right or bottom border, redrawn so it is hittable, and dragged. */}
      <Drawn from={[hoveredWindowBorderCell]}>{() => {
        const hoveredWindowBorder = hoveredWindowBorderCell.get()
        return <Drawn from={[splitDividerDraggingCell]}>{() => {
        const splitDividerDragging = splitDividerDraggingCell.get()
        return <WindowGroupDividers fullscreenMode={fullscreenMode} windowZoom={windowZoom} windowSurfacePeek={windowSurfacePeek} fittedWindows={fittedWindows} rectOf={bodyRectOf} hoveredWindowBorder={hoveredWindowBorder} splitDividerDragging={splitDividerDragging} setHoveredWindowBorder={setHoveredWindowBorder} setSplitDividerDragging={setSplitDividerDragging} theme={theme} />
      }}</Drawn>
      }}</Drawn>

      {treeGeometry && !fullscreenMode && windowZoom === null && !windowSurfacePeek ? treeGeometry.dividers.map(divider => {
        const area = bodyRectOf('window-area')
        if (!area) return null
        const vertical = divider.axis === 'x'
        return <box key={`tree-divider:${divider.path}`} id={`tree-divider:${divider.path}`} position="absolute"
          left={area.x + divider.rect.x + (vertical ? divider.firstExtent - 1 : 1)}
          top={area.y + divider.rect.y + (vertical ? 1 : divider.firstExtent - 1)}
          width={vertical ? 1 : Math.max(1, divider.rect.width - 2)} height={vertical ? Math.max(1, divider.rect.height - 2) : 1}
          zIndex={40} onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); treeDividerActivePathRef.current = divider.path; treeDividerCheckpointedRef.current = false; setTreeDividerDrag(divider.path) } }}
          onMouseDrag={event => { event.stopPropagation(); dragTreeDivider(divider.path, event) }}
          onMouseUp={event => { event.stopPropagation(); dragTreeDivider(divider.path, event); treeDividerActivePathRef.current = null; treeDividerCheckpointedRef.current = false; setTreeDividerDrag(null) }}>
          <Drawn from={[treeDividerDragCell]}>{() => {
        const treeDividerDrag = treeDividerDragCell.get()
        return <text fg={!showBorders ? theme.bg : treeDividerDrag === divider.path ? theme.cyan : theme.border} selectable={false} wrapMode="none">{vertical ? Array(Math.max(1, divider.rect.height - 2)).fill(showBorders ? '│' : ' ').join('\n') : (showBorders ? '─' : ' ').repeat(Math.max(1, divider.rect.width - 2))}</text>
      }}</Drawn>
        </box>
      }) : null}
      <Drawn from={[treeDividerDragCell]}>{() => {
        const treeDividerDrag = treeDividerDragCell.get()
        return treeDividerDrag !== null ? <box id="tree-divider-drag" position="absolute" left={0} top={0} width={width} height={height}
        backgroundColor={RGBA.fromValues(0, 0, 0, 0)} zIndex={58}
        onMouseDrag={event => { event.stopPropagation(); dragTreeDivider(treeDividerDrag, event) }}
        onMouseUp={event => { event.stopPropagation(); dragTreeDivider(treeDividerDrag, event); treeDividerActivePathRef.current = null; treeDividerCheckpointedRef.current = false; setTreeDividerDrag(null) }} /> : null
      }}</Drawn>
      <Drawn from={[treeDividerDragCell]}>{() => {
        const treeDividerDrag = treeDividerDragCell.get()
        return treeDividerDrag !== null ? (() => {
        const divider = treeGeometry?.dividers.find(entry => entry.path === treeDividerDrag)
        const area = bodyRectOf('window-area')
        if (!divider || !area) return null
        const vertical = divider.axis === 'x'
        const extent = vertical ? divider.rect.width : divider.rect.height
        return <ResizeReadout id="tree-divider-readout"
          left={Math.max(0, Math.min(width - 26, area.x + divider.rect.x + (vertical ? divider.firstExtent + 1 : 2)))}
          top={Math.max(0, Math.min(height - 1, area.y + divider.rect.y + (vertical ? 1 : divider.firstExtent)))}
          width={Math.min(26, width)} theme={theme} label={`${divider.firstExtent} / ${extent - divider.firstExtent} ${vertical ? 'cols' : 'rows'}`} />
      })() : null
      }}</Drawn>
      <Drawn from={[splitDividerDraggingCell]}>{() => {
        const splitDividerDragging = splitDividerDraggingCell.get()
        return splitDividerDragging ? (
        // The divider drag, held by a full-screen layer for the same reason as the panel's.
        <box
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          zIndex={1000}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
          onMouseDrag={(event: { x: number; y: number }) => dragSplitDivider(event)}
          onMouseUp={() => endSplitDividerDrag()}
        />
      ) : null
      }}</Drawn>

      <Drawn from={[floatGesturingCell]}>{() => {
        const floatGesturing = floatGesturingCell.get()
        return floatGesturing ? (
        <box
          id="float-gesture-layer"
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          zIndex={1000}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
          onMouseDrag={(event: { x: number; y: number }) => moveFloatGesture(event)}
          onMouseUp={(event: { x: number; y: number }) => endFloatGesture(event)}
        />
      ) : null
      }}</Drawn>
      <Drawn from={[sessionPressingCell]}>{() => {
        const sessionPressing = sessionPressingCell.get()
        return sessionPressing ? (
        // Takes the gesture from the press onward (see sessionPressing). Before
        // the first frame it exists, the row itself still gets the release.
        <box
          id="session-press-layer"
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          zIndex={1000}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
          onMouseDrag={(event: { x: number; y: number }) => sessionDragHandlers.move(event)}
          onMouseUp={(event: { x: number; y: number }) => sessionDragHandlers.release(event)}
        />
      ) : null
      }}</Drawn>

      <Drawn from={[sessionDragCell, windowLayoutPreviewCell, savedWindowLayoutsCell]}>{() => {
        const projectedWindowGeometry = readProjectedWindowGeometry()
        if (!projectedWindowGeometry) return null
        const area = bodyWindowAreaRect()
        if (!area) return null
        const top = area.y - windowOverflowRows + projectedWindowGeometry.overflowRows
        return projectedWindowGeometry.rects.map((rect, index) => (
          <box key={index} id={`window-preview:${index}`} position="absolute"
            left={area.x + rect.x} top={top + rect.y} width={rect.width} height={rect.height}
            zIndex={sessionDragCell.get() ? 899 : MODAL_CONTENT_Z_INDEX - 2}
            border borderStyle="double" borderColor={theme.cyan}
            title={` ${index + 1} `} titleColor={theme.cyan} />
        ))
      }}</Drawn>
      <Drawn from={[floatDockHintCell]}>{() => {
        const floatDockHint = floatDockHintCell.get()
        return floatDockHint ? (
        <>
          <box id="float-dock-zone" position="absolute" top={floatDockHint.rect.y - bodyOrigin.y} left={floatDockHint.rect.x - bodyOrigin.x} width={floatDockHint.rect.width} height={floatDockHint.rect.height} zIndex={900} border borderStyle="double" borderColor={theme.cyan} />
          <box id="float-dock-ghost" position="absolute" top={Math.min(Math.max(0, floatDockHint.y - bodyOrigin.y + 1), height - 1)} left={Math.min(Math.max(0, floatDockHint.x - bodyOrigin.x + 2), Math.max(0, width - floatDockHint.label.length - 5))} height={1} zIndex={901} backgroundColor={theme.surface3}>
            <text fg={theme.cyan} wrapMode="none" selectable={false}>{` ⠿ ${floatDockHint.label} `}</text>
          </box>
        </>
      ) : null
      }}</Drawn>
      <Drawn from={[sessionDragCell]}>{() => {
        const sessionDrag = sessionDragCell.get()
        return <SessionDragOverlay sessionDrag={sessionDrag && { ...sessionDrag, x: sessionDrag.x - bodyOrigin.x, y: sessionDrag.y - bodyOrigin.y }} rectOf={bodyRectOf} windowAreaRect={bodyWindowAreaRect} nestedDragPreview={readNestedDragPreview()} windowNumberOffset={windowNumberOffset} windowKeyTitle={windowKeyTitle} windowItems={windowItems} hasPrimaryFrame={hasPrimaryFrame} theme={theme} height={height} width={width} />
      }}</Drawn>
      <Drawn from={[splitDividerPointCell]}>{() => {
        const splitDividerPoint = splitDividerPointCell.get()
        return <Drawn from={[splitDividerDraggingCell]}>{() => {
        const splitDividerDragging = splitDividerDraggingCell.get()
        return <SplitDividerLabel splitDividerDragging={splitDividerDragging} splitDividerPoint={splitDividerPoint} width={width} theme={theme} fittedWindows={fittedWindows} splitSecondaryShare={splitSecondaryShare} arrangedLayout={arrangedLayout} splitReaderShare={splitReaderShare} rightPaneWidth={rightPaneWidth} readerRowBudget={readerRowBudget} />
      }}</Drawn>
      }}</Drawn>

      {windowControlMode && !windowControlsBlocked ? <WindowControlOverlay mode={windowControlMode} theme={theme} width={width} height={height}
        readWindows={readControlWindows} onPick={pickControlWindow} onMenu={openWindowControlMenu} /> : null}
      <Drawn from={[contextMenuCell]}>{() => {
        const contextMenu = contextMenuCell.get()
        return contextMenu ? (
        <box
          id="context-menu-backdrop"
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          zIndex={MODAL_CONTENT_Z_INDEX}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
          onMouseDown={() => setContextMenu(null)}
        />
      ) : null
      }}</Drawn>
      <Drawn from={[contextMenuCell]}>{() => {
        const contextMenu = contextMenuCell.get()
        return contextMenu ? (
        <Drawn from={[controlMenuTargetCell]}>{() => {
        const controlMenuTarget = controlMenuTargetCell.get()
        return <ContextMenu
          key={`${controlMenuTarget ?? ''}:${contextMenu.title}:${contextMenu.x}:${contextMenu.y}`}
          theme={theme}
          x={contextMenu.x - bodyOrigin.x}
          y={contextMenu.y - bodyOrigin.y}
          title={contextMenu.title}
          items={contextMenu.items}
          screenWidth={width}
          screenHeight={height}
          onClose={() => setContextMenu(null)}
          onKeyHandlerReady={(handler) => { contextMenuKeyHandlerRef.current = handler }}
        />
      }}</Drawn>
      ) : null
      }}</Drawn>

      <Drawn from={[windowSwitcherOpenCell, windowBroadcastOpenCell]}>{() => {
        const windowSwitcherOpen = windowSwitcherOpenCell.get(), windowBroadcastOpen = windowBroadcastOpenCell.get()
        return windowSwitcherOpen || windowBroadcastOpen ? (
        <box position="absolute" top={0} left={0} width={width} height={height} zIndex={MODAL_CONTENT_Z_INDEX - 1} backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)} />
      ) : null
      }}</Drawn>
      <Drawn from={[windowSwitcherOpenCell]}>{() => {
        const windowSwitcherOpen = windowSwitcherOpenCell.get()
        return windowSwitcherOpen ? (
        <Drawn from={[recentWindowsOnlyCell]}>{() => {
        const recentWindowsOnly = recentWindowsOnlyCell.get()
        return <WorkspaceOverview recentOnly={recentWindowsOnly} controller={workspaceContext.controller} theme={theme} width={width} height={height}
          onMove={node => { if (node.workspaceId && node.target) openMoveWorkspaceMenu(node.workspaceId, node.target, node.id.includes(':tab:')) }}
          onShelf={shelfOverviewWindow}
          onShelfMany={shelfOverviewWindows}
          onRestoreMany={restoreOverviewWindows}
          onBatchAction={applyOverviewWindowAction}
          onPick={pickOverviewNode} onClose={() => setWindowSwitcherOpen(false)}
          onKeyHandlerReady={(handler) => { windowSwitcherKeyRef.current = handler }} />
      }}</Drawn>
      ) : null
      }}</Drawn>
      <Drawn from={[windowBroadcastOpenCell]}>{() => {
        const windowBroadcastOpen = windowBroadcastOpenCell.get()
        return windowBroadcastOpen ? (
        <WindowBroadcastPopover targets={windowTargets.filter((target) => Boolean(target.session))} theme={theme} width={width} height={height}
          onSend={sendBroadcastPrompt} onClose={() => setWindowBroadcastOpen(false)}
          onKeyHandlerReady={(handler) => { windowBroadcastKeyRef.current = handler }} />
      ) : null
      }}</Drawn>
      {windowPickerOpen ? (
        // A click anywhere outside the menu closes it, as a menu does. At the
        // menu's own layer and before it in the tree: one layer down is the
        // scrim's, which is later in the tree and would take the click.
        <box
          id="window-layout-backdrop"
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          zIndex={MODAL_CONTENT_Z_INDEX}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
          onMouseDown={() => setWindowPickerOpen(false)}
        />
      ) : null}
      {windowPickerOpen ? <Drawn from={[savedWindowLayoutsCell, windowLayoutPreviewCell, sessionDragCell]}>{() => {
        const projectedWindowGeometry = readProjectedWindowGeometry()
        return <Drawn from={[savedWindowLayoutsCell]}>{() => {
        const savedWindowLayouts = savedWindowLayoutsCell.get()
        return <WindowLayoutPicker
          theme={theme}
          width={width}
          height={height}
          current={currentWindowLayoutAction}
          fullscreen={fullscreenMode}
          saved={savedWindowLayouts.map((entry) => ({ id: entry.id, name: entry.name, detail: describeSavedLayout(entry) }))}
          onSave={(name) => saveCurrentWindowLayout(name)}
          onRename={(id, name) => editSavedWindowLayout(id, name)}
          onUpdate={(id) => editSavedWindowLayout(id)}
          onPreview={setWindowLayoutPreview}
          previewLines={projectedWindowGeometry?.lines}
          previewDetail={projectedWindowGeometry?.detail}
          onRestore={(id) => restoreWindowLayout(id)}
          onDelete={(id) => deleteSavedWindowLayout(id)}
          onPick={(action) => applyWindowLayout(action)}
          onClose={() => { windowLayoutRestoreRequestRef.current += 1; setWindowPickerOpen(false) }}
          onKeyHandlerReady={setWindowPickerKeyHandler}
        />
      }}</Drawn>
      }}</Drawn> : null}

      <Drawn from={[surfacePanelResizingCell]}>{() => {
        const surfacePanelResizing = surfacePanelResizingCell.get()
        return <SurfacePanelResizeLayer surfacePanelResizing={surfacePanelResizing} width={width} height={height} surfacePanelResizeFromRef={surfacePanelResizeFromRef} surfacePanelAtBottom={surfacePanelAtBottom} resizeSurfacePanelBy={resizeSurfacePanelBy} setSurfacePanelResizing={setSurfacePanelResizing} />
      }}</Drawn>

      {/* Drawn at the root, over every piece of chrome: inside the main area they
          sat under the tab strip, the spaces bar and the window title buttons. */}
      <Drawn from={[commandPaletteOpenCell]}>{() => {
        const commandPaletteOpen = commandPaletteOpenCell.get()
        return <CommandPaletteOverlay commandPaletteOpen={commandPaletteOpen} width={width} height={height} palette={commandPalette} commands={availablePaletteCommands} top={presentationFocusMode ? 2 : 4} theme={theme} mouse={commandPaletteMouse} />
      }}</Drawn>
      <Drawn from={[chordHelpCell]}>{() => {
        const chordHelp = chordHelpCell.get()
        return <ChordHelpOverlay chordHelp={chordHelp} width={width} height={height} areaHeight={height} composerDockHeight={0} composerStatusBlockHeight={0} toasts={toasts} theme={theme} mouse={chordHelpMouse} />
      }}</Drawn>
      <Drawn from={[remoteCoordinatorTargetCell, contextMenuCell, windowSwitcherOpenCell]}>{() => {
        const remoteCoordinatorTarget = remoteCoordinatorTargetCell.get(), contextMenu = contextMenuCell.get(), windowSwitcherOpen = windowSwitcherOpenCell.get()
        return <PluginWidgetHost slot="viewport" theme={theme} width={width} height={height} zIndex={remoteCoordinatorTarget || contextMenu || windowSwitcherOpen || windowControlMode ? MODAL_SCRIM_Z_INDEX - 3 : 80} />
      }}</Drawn>

      {modalScrimOpen ? (
        <box
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          renderAfter={paintModalScrim}
          zIndex={MODAL_SCRIM_Z_INDEX}
        />
      ) : null}

      <Drawn from={[pluginManagerOpenCell]}>{() => {
        const pluginManagerOpen = pluginManagerOpenCell.get()
        return pluginManagerOpen ? (
        <PluginManagerPopover
          theme={theme}
          width={width}
          height={height}
          context={{ hasSession: Boolean(selectedSession), hasRepository: Boolean(gitRepoCwd), provider: selectedSession?.provider ?? (provider === 'all' ? undefined : provider) }}
          onOpenCommand={runPluginCommandId}
          onClose={() => setPluginManagerOpen(false)}
          onKeyHandlerReady={(handler) => { pluginManagerKeyHandlerRef.current = handler }}
          onNotice={showNotice}
        />
      ) : null
      }}</Drawn>

      {worktreeModalOpen || (worktreeConfirm && hasWorktreeTask) ? (
        // The worktree-tasks plugin draws the prompts; this host runs the git work and keeps what is open.
        <PluginSurfaceHost
          surfaceId={worktreeConfirm ? 'worktree-confirm' : 'worktree-new'}
          placement="overlay"
          zIndex={MODAL_CONTENT_Z_INDEX}
          scrim={false}
          provided={pluginServices}
          runCommand={runCommandForPlugin}
          theme={theme}
          width={width}
          height={height}
          focused
          onClose={() => { if (worktreeConfirm) setWorktreeConfirm(null); else { setWorktreeModalOpen(false); setWorktreeDraft('') } }}
          onKeyHandlerReady={(handler) => { worktreeKeyHandlerRef.current = handler }}
        />
      ) : null}

      {teammatesModalOpen ? (
        // Its state is the interactive coordinator store's: open while that is,
        // and closing it closes the panel, not the team.
        <PluginSurfaceHost
          surfaceId="teammates"
          placement="overlay"
          // It turns on the root's modal scrim, so its frame must sit above it, or the
          // whole panel is dimmed with what is behind it.
          zIndex={MODAL_CONTENT_Z_INDEX}
          scrim={false}
          provided={pluginServices}
          runCommand={runCommandForPlugin}
          theme={theme}
          width={width}
          height={height}
          focused
          onClose={closeInteractiveCoordinator}
          onDetach={offerTeammatesPlacement}
          onKeyHandlerReady={registerTeammatesKeys}
        />
      ) : null}

      {themeMenuOpen ? (
        // The theme-picker plugin: this host keeps whether the menu is open and the theme to restore.
        <PluginSurfaceHost
          surfaceId="theme-picker"
          placement="overlay"
          scrim={false}
          provided={pluginServices}
          runCommand={runCommandForPlugin}
          theme={theme}
          width={width}
          height={height}
          focused
          onClose={closeThemeMenu}
          onKeyHandlerReady={(handler) => { themeMenuKeyHandlerRef.current = handler }}
        />
      ) : null}

      <Drawn from={[remoteCoordinatorTargetCell]}>{() => {
        const remoteCoordinatorTarget = remoteCoordinatorTargetCell.get()
        return remoteCoordinatorTarget ? (
        <RemoteCoordinatorPopover
          key={JSON.stringify(remoteCoordinatorTarget)}
          target={remoteCoordinatorTarget}
          theme={theme}
          width={width}
          height={height}
          onClose={() => setRemoteCoordinatorTarget(null)}
          onKeyHandlerReady={(handler) => { remoteCoordinatorKeyHandlerRef.current = handler }}
        />
      ) : null
      }}</Drawn>

      {!fullscreenMode ? <PluginWidgetHost slot="corner" theme={theme} width={width} height={height} zIndex={48} /> : null}

      <Drawn from={[exitConfirmOpenCell]}>{() => {
        const exitConfirmOpen = exitConfirmOpenCell.get()
        return exitConfirmOpen ? (
        <box
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
          zIndex={89}
        />
      ) : null
      }}</Drawn>

      <Drawn from={[exitCleanupInProgressCell]}>{() => {
        const exitCleanupInProgress = exitCleanupInProgressCell.get()
        return <Drawn from={[exitConfirmOpenCell]}>{() => {
        const exitConfirmOpen = exitConfirmOpenCell.get()
        return <Drawn from={[runningSessionsCell]}>{() => {
        const runningSessions = runningSessionsCell.get()
        return <ExitConfirmOverlay exitConfirmOpen={exitConfirmOpen} width={width} composerSendState={composerSendState} runningSessions={runningSessions} exitCleanupInProgress={exitCleanupInProgress} height={height} theme={theme} />
      }}</Drawn>
      }}</Drawn>
      }}</Drawn>
      </TuiIconSetContext.Provider>
    </box>
    </EngineeringFrame>
    </box>
    {paneResize.layer}
    </LiveTurnProvider>
    </PaneResizeProvider>
    </BordersContext.Provider>
    </TuiIconSetContext.Provider>
    </TuiPopupIconSetContext.Provider>
  )
  markRootRender(false)
  return workspace
}

function scopeComposerHistory(
  all: ComposerDraftSnapshot[],
  scope: ComposerHistoryScope,
  targetKey: string | null,
  transcriptPrompts: string[] | null,
): { entries: ComposerDraftSnapshot[]; label: string } {
  if (scope === 'all') return { entries: all, label: 'all sessions · ⌃S this session' }
  const toAll = '⌃S all sessions'
  if (!targetKey) return { entries: all, label: `no session selected, showing all · ${toAll}` }
  // The transcript's prompts, oldest first, then anything recorded for this
  // session that the transcript does not show yet (a turn still persisting).
  // A recorded entry keeps its attachments, so it wins over the transcript's
  // copy of the same text.
  const recorded = all.filter((entry) => entry.sessionKey === targetKey)
  const recordedByText = new Map(recorded.map((entry) => [entry.text, entry]))
  const fromTranscript = (transcriptPrompts ?? []).map((text) => (
    recordedByText.get(text) ?? { text, attachments: [], promptParts: [], sessionKey: targetKey }
  ))
  const shown = new Set(transcriptPrompts ?? [])
  const entries = [...fromTranscript, ...recorded.filter((entry) => !shown.has(entry.text))]
  if (entries.length === 0) return { entries: all, label: `no prompts in this session yet, showing all · ${toAll}` }
  return { entries, label: `this session · ${toAll}` }
}

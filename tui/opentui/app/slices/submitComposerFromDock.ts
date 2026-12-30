/** @jsxImportSource @opentui/react */
import { drawn, type ReadableCell, type Cell, useDerived } from '../../cell'
import type { ComposerSlashMenu } from './composerWaitingStatusSeed'
import type { ViewWorkingAnimation } from '../../../viewSpec'
import type { AgentProvider } from '../../../../lib/types'
import type { RefObject } from 'react'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { SyntaxStyle } from '@opentui/core'
import type { TuiThemePalette } from '../../../theme'
import type { ProviderComposerConfig } from '../../../../lib/providerComposer'
import { type QuietWorkspaceState } from '../../workspaceContext'
import React from 'react'
import { type TextareaRenderable } from '@opentui/core'
import { type TuiTranscriptCard } from '../../../format'
import { type TuiTranscriptView } from '../../../theme'
import { type WindowChrome } from '../../windowChrome'
import { type ContextUsage, type SendAttachment, type Session } from '../../../../lib/types'
import { type RewindCandidate } from '../../rewindTargets'
import { type SlashCommandSuggestion } from '../../../../lib/slashCommands'
import { type ComposerPromptPart, type QueuedComposerSend, type ComposerDraftSnapshot, type TuiMentionResult } from '../types'
import { type InlineTextSegment } from '../inlineText'
import {
  runRenderComposerSlashPanel,
  runRenderComposerHistoryPanel,
  runRenderComposerStashPanel,
  runRenderComposerMentionPanel,
  runRenderComposerQueuePanel,
  runRenderComposerRewindPanel,
  runRenderComposerTextarea,
} from '../actions/composerPanels'
import { runReaderHeaderChrome, runEmbeddedComposerChrome, runReaderFooterChrome } from '../derived/readerChrome'

export type UseSubmitComposerFromDockGroupContext = {
  pickSlashInsteadOfSubmit: () => boolean
  sendComposerMessage: (
    draftOverride?: string,
    attachmentsOverride?: SendAttachment[],
    isRetry?: boolean,
    promptPartsOverride?: ComposerPromptPart[],
    retryTurnRequestId?: string,
  ) => Promise<void>
  composerTextareaRef: React.RefObject<TextareaRenderable | null>
  composerDraft: string
  composerTargetSession: Session | null
  rememberComposerCursor: () => void
  setComposerWindowOpen: React.Dispatch<React.SetStateAction<boolean>>
  composerActive: boolean
  windowControlMode: 'identify' | 'manage' | null
  composerPlaceholder: string
  composerIcon?: string
  composerSyntaxStyle: SyntaxStyle
  theme: TuiThemePalette
  handleComposerContentChange: () => void
  composerChatTextareaStyle: {
    backgroundColor: string
    focusedBackgroundColor: string
    flexGrow: number
    textColor: string
    focusedTextColor: string
    placeholderColor: string
  }
  composerBaseTextareaStyle: { backgroundColor: string; textColor: string; focusedBackgroundColor: string; focusedTextColor: string; placeholderColor: string }
  composerDockTextareaStyle: {
    backgroundColor: string
    focusedBackgroundColor: string
    flexGrow: number
    textColor: string
    focusedTextColor: string
    placeholderColor: string
  }
  composerMentionCell: Cell<{ start: number; query: string } | null>
  composerMentionResultsCell: Cell<TuiMentionResult[]>
  composerMentionIndex: Cell<number>
  composerAccentColor: string
  composerConfig: ProviderComposerConfig
  composerProvider: AgentProvider | null
  composerSlashCell: ReadableCell<ComposerSlashMenu>
  composerSlashIndex: Cell<number>
  composerHistoryOpenCell: Cell<boolean>
  sentHistoryCell: ReadableCell<ComposerDraftSnapshot[]>
  composerHistoryScopeLabelCell: ReadableCell<string>
  composerHistoryIndex: Cell<number>
  composerRewindItemsCell: Cell<RewindCandidate[] | null>
  composerRewindIndex: Cell<number>
  composerStashOpenCell: Cell<boolean>
  composerStashCell: Cell<ComposerDraftSnapshot[]>
  composerStashIndex: Cell<number>
  activeQueuedComposerSends: QueuedComposerSend[]
  composerQueueDurableCell: Cell<boolean>
  composerWindowOpen: boolean
  composerHidden: boolean
  presentationHidesComposer: boolean
  embeddedComposer: boolean
  composerDockHeight: number
  composerStripCell: ReadableCell<unknown>
  stripStatRowCell: ReadableCell<import('../inlineText').InlineTextSegment[] | null>
  chatComposerFocused: boolean
  setComposerActive: React.Dispatch<React.SetStateAction<boolean>>
  composerDockTextareaHeight: number
  chatComposerStatusWidth: number
  chatComposerStatsWidth: number
  composerSlashHint: string
  clickComposerStatus: (
    event: { button: number; x: number; y: number; currentTarget: { x: number } | null; stopPropagation: () => void },
    segments: InlineTextSegment[],
    width: number,
  ) => void
  composerDockStatsFor: (draftLength: number) => InlineTextSegment[]
  composerDraftState: QuietWorkspaceState
  hoverComposerStatus: (site: 'chat' | 'dock', event: { x: number; currentTarget: { x: number } | null }, segments: InlineTextSegment[], width: number) => void
  setComposerStatusHover: React.Dispatch<React.SetStateAction<{ site: 'chat' | 'dock'; index: number } | null>>
  composerStatusHoverCell: Cell<{ site: 'chat' | 'dock'; index: number } | null>
  runWidgetCommand?: (id: string) => void
  chatComposerHintWidth: number
  visibleComposerSending: boolean
  composerDockSendingHintSegments: InlineTextSegment[] | null
  chatComposerHintFitted: string
  presentationFocusMode: boolean
  isStreamView: boolean
  viewIdleTicker: boolean
  contextUsageCell: Cell<ContextUsage | null>
  selectedSession: Session | null
  contextUsageStatusCell: Cell<'idle' | 'loading' | 'unavailable' | 'ready'>
  followTail: boolean
  isScrollbackView: boolean
  pendingNewCountCell: Cell<number>
  viewAppTabs: boolean
  fleetStripVisible: boolean
  errorCell: Cell<string | null>
  showToolCalls: boolean
  toolCallsPinnedBy: string | null
  normalizedSearchQueryCell: ReadableCell<string>
  providerAccent: string
  showTabs: boolean
  transcriptView: TuiTranscriptView
  readerTitle: string
  readerContextMeta: string
  fleetStripSegmentsCell: ReadableCell<InlineTextSegment[]>
  setShowToolCalls: React.Dispatch<React.SetStateAction<boolean>>
  setError: React.Dispatch<React.SetStateAction<string | null>>
  searchQueryCell: Cell<string>
  searchMatchesCell: ReadableCell<number[]>
  searchMatchIndexCell: Cell<number>
  visibleTranscriptCards: TuiTranscriptCard[]
  turnRunningForComposer: boolean
  chatTurnStatusRows: 1 | 0
  densityState: { cardGap: number; bodyIndent: number; bodyLines: number; headerRows: number; bodyPad: number; streamGap: number; streamUserGap: number }
  composerSendStartedAt: number | null
  composerWaitingStatusSeedCell: ReadableCell<string>
  composerWaitingSuffixCell: ReadableCell<string | null>
  workingAnimation?: ViewWorkingAnimation
  composerWaitingOnUser: 'Waiting for your answer' | 'Waiting for your approval' | null
  visibleAwaitingPersistedTurn: boolean
  selectedSessionKey: string | null
}

export function useSubmitComposerFromDockGroup(ctx: UseSubmitComposerFromDockGroupContext) {
  const {
    pickSlashInsteadOfSubmit,
    sendComposerMessage,
    composerTextareaRef,
    composerDraft,
    composerTargetSession,
    rememberComposerCursor,
    setComposerWindowOpen,
    composerActive,
    windowControlMode,
    composerPlaceholder,
    composerSyntaxStyle,
    theme,
    handleComposerContentChange,
    composerChatTextareaStyle,
    composerBaseTextareaStyle,
    composerDockTextareaStyle,
    composerMentionCell,
    composerMentionResultsCell,
    composerMentionIndex,
    composerAccentColor,
    composerConfig,
    composerProvider,
    composerSlashCell,
    composerSlashIndex,
    composerHistoryOpenCell,
    sentHistoryCell,
    composerHistoryScopeLabelCell,
    composerHistoryIndex,
    composerRewindItemsCell,
    composerRewindIndex,
    composerStashOpenCell,
    composerStashCell,
    composerStashIndex,
    activeQueuedComposerSends,
    composerQueueDurableCell,
    composerWindowOpen,
    composerHidden,
    presentationHidesComposer,
    embeddedComposer,
    composerDockHeight,
    chatComposerFocused,
    stripStatRowCell,
    composerStripCell,
    setComposerActive,
    composerDockTextareaHeight,
    chatComposerStatusWidth,
    chatComposerStatsWidth,
    composerSlashHint,
    clickComposerStatus,
    composerDockStatsFor,
    composerDraftState,
    hoverComposerStatus,
    setComposerStatusHover,
    composerStatusHoverCell,
    chatComposerHintWidth,
    visibleComposerSending,
    composerDockSendingHintSegments,
    chatComposerHintFitted,
    presentationFocusMode,
    isStreamView,
    viewIdleTicker,
    contextUsageCell,
    selectedSession,
    contextUsageStatusCell,
    followTail,
    isScrollbackView,
    pendingNewCountCell,
    viewAppTabs,
    fleetStripVisible,
    errorCell,
    showToolCalls,
    toolCallsPinnedBy,
    normalizedSearchQueryCell,
    providerAccent,
    showTabs,
    transcriptView,
    readerTitle,
    readerContextMeta,
    fleetStripSegmentsCell,
    setShowToolCalls,
    setError,
    searchQueryCell,
    searchMatchesCell,
    searchMatchIndexCell,
    visibleTranscriptCards,
    turnRunningForComposer,
    chatTurnStatusRows,
    densityState,
    composerSendStartedAt,
    composerWaitingStatusSeedCell,
    composerWaitingSuffixCell,
    workingAnimation,
    composerWaitingOnUser,
    visibleAwaitingPersistedTurn,
    selectedSessionKey,
  } = ctx

  const submitComposerFromDock = () => {
    if (pickSlashInsteadOfSubmit()) return
    void sendComposerMessage(composerTextareaRef.current?.plainText ?? composerDraft)
  }
  const submitComposerFromWindow = () => {
    if (pickSlashInsteadOfSubmit()) return
    const draft = composerTextareaRef.current?.plainText ?? composerDraft
    if (draft.trim() && composerTargetSession) {
      rememberComposerCursor()
      setComposerWindowOpen(false)
    }
    void sendComposerMessage(draft)
  }
  // Same test the send path applies (`bangShell`).
  const composerShellDraft = composerDraft.startsWith('!')
  const renderComposerTextarea = (
    onSubmit: () => void,
    options?: { height?: number; width?: number; variant?: 'chat'; promptColor?: string; background?: string },
  ) =>
    runRenderComposerTextarea(
      {
        composerTextareaRef,
        composerActive,
        windowControlMode,
        composerPlaceholder,
        composerDraft,
        composerSyntaxStyle,
        composerShellDraft,
        theme,
        handleComposerContentChange,
        composerIcon: ctx.composerIcon,
        composerChatTextareaStyle,
        composerBaseTextareaStyle,
        composerDockTextareaStyle,
      },
      onSubmit,
      options,
    )
  const renderComposerMentionPanel = (panelWidth: number, rowWidth: number) =>
    drawn([composerMentionCell, composerMentionResultsCell], () =>
      runRenderComposerMentionPanel(
        {
          composerActive,
          composerMention: composerMentionCell.get(),
          composerMentionResults: composerMentionResultsCell.get(),
          composerMentionIndex,
          theme,
          composerAccentColor,
          composerConfig,
          composerProvider,
        },
        panelWidth,
        rowWidth,
      ),
    )
  const renderComposerSlashPanel = (panelWidth: number, rowWidth: number) =>
    drawn([composerSlashCell, composerMentionCell], () =>
      runRenderComposerSlashPanel(
        {
          composerActive,
          composerMention: composerMentionCell.get(),
          composerSlashCommands: composerSlashCell.get().commands,
          composerSlashIndex,
          theme,
          composerAccentColor,
          composerConfig,
        },
        panelWidth,
        rowWidth,
      ),
    )
  const renderComposerHistoryPanel = (panelWidth: number, rowWidth: number) =>
    drawn([composerHistoryOpenCell, composerMentionCell, sentHistoryCell, composerHistoryScopeLabelCell], () =>
      runRenderComposerHistoryPanel(
        {
          composerActive,
          composerHistoryOpen: composerHistoryOpenCell.get(),
          composerMention: composerMentionCell.get(),
          sentHistory: sentHistoryCell.get(),
          composerHistoryScopeLabel: composerHistoryScopeLabelCell.get(),
          composerHistoryIndex,
          theme,
          composerAccentColor,
        },
        panelWidth,
        rowWidth,
      ),
    )
  const renderComposerRewindPanel = (panelWidth: number, rowWidth: number) =>
    drawn([composerRewindItemsCell], () =>
      runRenderComposerRewindPanel(
        {
          composerActive,
          composerRewindItems: composerRewindItemsCell.get(),
          composerRewindIndex,
          theme,
          composerAccentColor,
        },
        panelWidth,
        rowWidth,
      ),
    )
  const renderComposerStashPanel = (panelWidth: number, rowWidth: number) =>
    drawn([composerStashOpenCell, composerMentionCell, composerStashCell], () =>
      runRenderComposerStashPanel(
        {
          composerActive,
          composerStashOpen: composerStashOpenCell.get(),
          composerMention: composerMentionCell.get(),
          composerStash: composerStashCell.get(),
          composerStashIndex,
          theme,
          composerAccentColor,
        },
        panelWidth,
        rowWidth,
      ),
    )
  // Always-visible queued-send list (no modal): shows what will fire after the
  // current turn, in order, with the ⌃Y edit / ⇧⌃Y clear hint.
  const renderComposerQueuePanel = (panelWidth: number, rowWidth: number) =>
    drawn([composerQueueDurableCell], () =>
      runRenderComposerQueuePanel(
        {
          composerActive,
          activeQueuedComposerSends,
          theme,
          composerQueueDurable: composerQueueDurableCell.get(),
          composerAccentColor,
        },
        panelWidth,
        rowWidth,
      ),
    )

  // The active transcript uses the same controls in a tiled or floating window,
  // independently of the tool tab displayed elsewhere in the layout.
  // Chat and Agents: the composer is the transcript window's own trailing child
  // — a full-width highlighted bar in the same style as a user message row,
  // inside the same border as the transcript, so it reads as the next line of
  // the conversation rather than a docked control.
  const embeddedComposerChrome: WindowChrome | null = runEmbeddedComposerChrome({
    composerWindowOpen,
    composerHidden,
    presentationHidesComposer,
    embeddedComposer,
    composerDockHeight,
    stripStatRowCell,
    composerStripCell,
    theme,
    chatComposerFocused,
    composerActive,
    setComposerActive,
    composerIcon: ctx.composerIcon,
    composerTextareaRef,
    renderComposerTextarea,
    submitComposerFromDock,
    composerDockTextareaHeight,
    chatComposerStatusWidth,
    chatComposerStatsWidth,
    composerSlashHint,
    clickComposerStatus,
    composerDockStatsFor,
    composerDraftState,
    hoverComposerStatus,
    setComposerStatusHover,
    composerAccentColor,
    composerStatusHoverCell,
    chatComposerHintWidth,
    visibleComposerSending,
    composerDockSendingHintSegments,
    chatComposerHintFitted,
    runWidgetCommand: ctx.runWidgetCommand,
  })
  // The reader's chrome above and below the transcript, as rows the window
  // holding the transcript gives up (counted from the conditions that draw it).
  const contextRowShown = useDerived(
    [contextUsageCell, contextUsageStatusCell],
    () =>
      !presentationFocusMode &&
      !isStreamView &&
      (Boolean(contextUsageCell.get()) ||
        (selectedSession?.provider === 'claude' && (contextUsageStatusCell.get() === 'loading' || contextUsageStatusCell.get() === 'unavailable'))),
  )
  const errorShown = useDerived([errorCell], () => Boolean(errorCell.get()))
  const tailBannerShown = useDerived([pendingNewCountCell], () => !followTail && (!isScrollbackView || pendingNewCountCell.get() > 0))
  const searching = useDerived([normalizedSearchQueryCell], () => normalizedSearchQueryCell.get().length > 0)
  const readerHeaderChrome: WindowChrome = runReaderHeaderChrome({
    presentationFocusMode,
    viewAppTabs,
    isStreamView,
    contextRowShown,
    fleetStripVisible,
    errorShown,
    errorCell,
    showToolCalls,
    toolCallsPinnedBy,
    tailBannerShown,
    searching,
    theme,
    providerAccent,
    showTabs,
    transcriptView,
    followTail,
    readerTitle,
    readerContextMeta,
    contextUsageCell,
    contextUsageStatusCell,
    fleetStripSegmentsCell,
    setShowToolCalls,
    setError,
    isScrollbackView,
    pendingNewCountCell,
    searchQueryCell,
    searchMatchesCell,
    searchMatchIndexCell,
  })
  const idleTickerShown = followTail && visibleTranscriptCards.length > 0 && !turnRunningForComposer && viewIdleTicker
  const readerFooterChrome: WindowChrome = runReaderFooterChrome({
    chatTurnStatusRows,
    idleTickerShown,
    embeddedComposerChrome,
    densityState,
    theme,
    visibleComposerSending,
    composerSendStartedAt,
    composerWaitingStatusSeedCell,
    composerWaitingSuffixCell,
    workingAnimation,
    composerWaitingOnUser,
    visibleAwaitingPersistedTurn,
    followTail,
    visibleTranscriptCards,
    turnRunningForComposer,
    embeddedComposer,
    idleTickerOff: !viewIdleTicker,
    selectedSessionKey,
  })

  return {
    submitComposerFromDock,
    submitComposerFromWindow,
    renderComposerTextarea,
    renderComposerMentionPanel,
    renderComposerSlashPanel,
    renderComposerHistoryPanel,
    renderComposerRewindPanel,
    renderComposerStashPanel,
    renderComposerQueuePanel,
    readerHeaderChrome,
    readerFooterChrome,
  }
}

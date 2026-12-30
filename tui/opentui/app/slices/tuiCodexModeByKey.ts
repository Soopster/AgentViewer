/** @jsxImportSource @opentui/react */
import { useCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import type { ComposerSessions } from '../../../../lib/composerSessions'
import React, { useCallback, useRef } from 'react'
import { useTranscriptWindowPositions } from '../../transcriptWindowState'
import { useTranscriptSessionLoader } from '../../useTranscriptSessionLoader'
import { type Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { useSessionCaches } from '../state/sessionCaches'
import { useSelectionRefs } from '../state/selectionRefs'
import { useModelState } from '../state/modelState'

export type UseTuiCodexModeByKeyGroupContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
}

export function useTuiCodexModeByKeyGroup(ctx: UseTuiCodexModeByKeyGroupContext) {
  const { composerSessions, composerOwnerKey } = ctx

  const tuiCodexModeByKeyCell = useCell<Record<string, 'plan' | 'default'>>({}),
    setTuiCodexModeByKey = tuiCodexModeByKeyCell.set
  const setCodexCollaborationMode = useCallback((target: Session, mode: 'plan' | 'default') => {
    setTuiCodexModeByKey((current) => ({ ...current, [sessionKey(target)]: mode }))
  }, [])
  const {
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
  } = useModelState()
  const tabReaderPositionsRef = useTranscriptWindowPositions()
  const {
    velocityScrollStateRef,
    tabSelectRef,
    syncingTabSelectionRef,
    sessionRequestRef,
    detailRequestRef,
    backgroundMetadataCursorRef,
    providerSwitchRef,
    readerStateWriteTimeoutRef,
    readerStatePersistSignatureRef,
    expandedKeysRevisionRef,
    collapsedKeysRevisionRef,
    previousTranscriptRef,
  } = useSelectionRefs()
  const loader = useTranscriptSessionLoader()
  const { sessionDetailCacheRef, sessionContextUsageCacheRef, sessionMetadataFetchedAtRef, sessionMetadataInFlightRef } = useSessionCaches()
  const composerAbortRef = composerSessions.ref<AbortController | null>(composerOwnerKey, 'composerAbortRef', null)
  const activeComposerSendCleanupRef = composerSessions.ref<Promise<void> | null>(composerOwnerKey, 'activeComposerSendCleanupRef', null)
  // Transient auto-retry bookkeeping (mirrors the web composer): only retry a
  // turn that streamed no output yet, bounded attempts, timer cleared on cancel.
  const composerTurnProducedOutputRef = composerSessions.ref(composerOwnerKey, 'composerTurnProducedOutputRef', false)
  const composerRetryCountRef = composerSessions.ref(composerOwnerKey, 'composerRetryCountRef', 0)
  const composerRetryTimerRef = composerSessions.ref<ReturnType<typeof setTimeout> | null>(composerOwnerKey, 'composerRetryTimerRef', null)

  return {
    tuiCodexModeByKeyCell,
    setCodexCollaborationMode,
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
    tabReaderPositionsRef,
    velocityScrollStateRef,
    tabSelectRef,
    syncingTabSelectionRef,
    sessionRequestRef,
    detailRequestRef,
    backgroundMetadataCursorRef,
    providerSwitchRef,
    readerStateWriteTimeoutRef,
    readerStatePersistSignatureRef,
    expandedKeysRevisionRef,
    collapsedKeysRevisionRef,
    previousTranscriptRef,
    loader,
    sessionDetailCacheRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    sessionMetadataInFlightRef,
    composerAbortRef,
    activeComposerSendCleanupRef,
    composerTurnProducedOutputRef,
    composerRetryCountRef,
    composerRetryTimerRef,
  }
}

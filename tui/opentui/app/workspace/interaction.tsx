/** @jsxImportSource @opentui/react */
// What is open and being typed: menus, overlays, the composer's draft and choices, bridges, the running turns.
import { useLoadingSessionsGroup } from '../slices/loadingSessions'
import React from 'react'
import { useLayoutEffect, useMemo, useEffect } from 'react'
import { useLastBridgeChatIdRefGroup } from '../slices/lastBridgeChatIdRef'
import { useBookmarkScrollState } from '../state/bookmarkScrollState'
import { type ReadableCell, createStoredCell, useDerived } from '../../cell'
import { useStableEvent } from '../../useStableEvent'
import { useComposerInputState } from '../state/composerInputState'
import { useComposerStashGroup } from '../slices/composerStash'
import { useReattachedRunningKeyRefGroup } from '../slices/reattachedRunningKeyRef'
import { useTuiCodexModeByKeyGroup } from '../slices/tuiCodexModeByKey'
import { useComposerAccessoryController } from '../../../../lib/plugins/useComposerAccessories'
import { useComposerInterruptPendingRefGroup } from '../slices/composerInterruptPendingRef'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { Later } from './later'

export type InteractionState = ReturnType<typeof useInteractionState>

export function useInteractionState({
  props,
  shell,
  selection,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  later: Later
}) {
  const { selectedSessionKey, composerPaneTargetKey } = props
  const {
    workspaceContext,
    workspaceCwd,
    spacesMenuOpenCell,
    transcriptDiffDraftCell,
    viewSpec,
    windowSwitcherOpenCell,
    windowBroadcastOpenCell,
    windowSurfaces,
    popoverTabs,
    windowStacks,
    floatingWindow,
  } = shell
  const { surfacePanelFocused, sessions } = selection

  const loadingSessionsGroup = useLoadingSessionsGroup({
    workspaceCwd,
    hasSessionList: workspaceContext.runtime.hasSessionList,
  })
  const {
    providerMenuOpenCell,
    themeMenuOpen,
    transcriptViewMenuOpenCell,
    commandPaletteOpenCell,
    exitConfirmOpenCell,
    newSessionModalOpen,
    pluginOverlay,
    pluginManagerOpenCell,
    routeComposerToBridge,
    routeComposerToBridgeRef,
    routeComposerToIde,
    routeComposerToIdeRef,
  } = loadingSessionsGroup
  useLayoutEffect(() => {
    routeComposerToBridgeRef.current = routeComposerToBridge
    routeComposerToIdeRef.current = routeComposerToIde
  }, [routeComposerToBridge, routeComposerToIde])
  const lastBridgeChatIdRefGroup = useLastBridgeChatIdRefGroup({
    composerPaneTargetKey,
    selectedSessionKey,
    sessions,
    workspaceContext,
  })
  const { fleetStripEnabled: globalFleetStripEnabled, composerSessions, composerOwnerKey, searchMode, sessionSearchMode } = lastBridgeChatIdRefGroup
  const fleetStripEnabled = viewSpec.fleetStrip ?? globalFleetStripEnabled
  const bookmarkScrollState = useBookmarkScrollState()
  const { renameSessionKeyCell, composerDraftState } = bookmarkScrollState
  const composerDraft = composerDraftState.read()
  const composerDraftCell = useMemo<ReadableCell<string>>(
    () => ({ get: composerDraftState.read, subscribe: composerDraftState.subscribe }),
    [composerDraftState.read, composerDraftState.subscribe],
  )
  const setComposerDraft = useStableEvent((action: React.SetStateAction<string>) => {
    const next = typeof action === 'function' ? action(composerDraftState.read()) : action
    composerDraftRef.current = next
    composerDraftState.write(next, true)
  })
  const composerInputState = useComposerInputState({
    composerSessions,
    composerOwnerKey,
  })
  const { composerMentionAttachments, composerPromptParts, composerMentionAttachmentsRef, composerPromptPartsRef } = composerInputState
  useEffect(() => {
    composerMentionAttachmentsRef.current = composerMentionAttachments
  }, [composerMentionAttachments])
  useEffect(() => {
    composerPromptPartsRef.current = composerPromptParts
  }, [composerPromptParts])
  const composerStashGroup = useComposerStashGroup({
    composerSessions,
    composerOwnerKey,
  })
  const { reattachedRunning, reattachedRunningRef } = composerStashGroup
  useEffect(() => {
    reattachedRunningRef.current = reattachedRunning
  }, [reattachedRunning])
  const reattachedRunningKeyRefGroup = useReattachedRunningKeyRefGroup({
    composerSessions,
    composerOwnerKey,
    workspaceContext,
  })
  const tuiCodexModeByKeyGroup = useTuiCodexModeByKeyGroup({
    composerSessions,
    composerOwnerKey,
  })
  const { modelPickerOpenCell, sentHistoryCell: allSentHistoryCell } = tuiCodexModeByKeyGroup
  useEffect(
    () => () => {
      for (const key of composerSessions.keys()) {
        composerSessions.peekRef<AbortController | null>(key, 'composerAbortRef')?.current?.abort()
        for (const name of ['composerRetryTimerRef', 'liveTextFlushTimerRef', 'interruptPressTimeoutRef']) {
          const timer = composerSessions.peekRef<ReturnType<typeof setTimeout> | null>(key, name)
          if (timer?.current) {
            clearTimeout(timer.current)
            timer.current = null
          }
        }
      }
    },
    [composerSessions],
  )
  const composerAccessories = useComposerAccessoryController('tui', composerOwnerKey)
  const accessorySnapshotCell = useMemo(
    () => createStoredCell(composerAccessories.controller.getSnapshot, () => {}, composerAccessories.controller.subscribe),
    [composerAccessories.controller],
  )
  const accessoryModal = useDerived([accessorySnapshotCell], () => accessorySnapshotCell.get().modal)
  const accessoryRows = useDerived([accessorySnapshotCell], () => accessorySnapshotCell.get().rows)
  const accessorySummary = useDerived([accessorySnapshotCell], () => accessorySnapshotCell.get().summary)
  const composerInterruptPendingRefGroup = useComposerInterruptPendingRefGroup({
    composerAccessoryModal: accessoryModal,
    composerSessions,
    composerOwnerKey,
    windowSurfaces,
    popoverTabs,
    windowStacks,
    floatingWindow,
    spacesMenuOpenCell,
    exitConfirmOpenCell,
    searchMode,
    sessionSearchMode,
    pluginOverlay,
    pluginManagerOpenCell,
    windowSwitcherOpenCell,
    windowBroadcastOpenCell,
    renameSessionKeyCell,
    surfacePanelFocused,
    newSessionModalOpen,
    providerMenuOpenCell,
    modelPickerOpenCell,
    themeMenuOpen,
    transcriptViewMenuOpenCell,
    commandPaletteOpenCell,
    transcriptDiffDraftCell,
  })
  const { composerDraftRef, foregroundLoadInFlightRef, pendingForegroundLoadRef } = composerInterruptPendingRefGroup
  later.foregroundLoadInFlightRef = foregroundLoadInFlightRef
  later.pendingForegroundLoadRef = pendingForegroundLoadRef

  return {
    ...loadingSessionsGroup,
    ...lastBridgeChatIdRefGroup,
    ...bookmarkScrollState,
    ...composerInputState,
    ...composerStashGroup,
    ...reattachedRunningKeyRefGroup,
    ...tuiCodexModeByKeyGroup,
    ...composerInterruptPendingRefGroup,
    fleetStripEnabled,
    composerDraft,
    composerDraftCell,
    setComposerDraft,
    allSentHistoryCell,
    composerAccessories,
    accessoryModal,
    accessoryRows,
    accessorySummary,
  } as const
}

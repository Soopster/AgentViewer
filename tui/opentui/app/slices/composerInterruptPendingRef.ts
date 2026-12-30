import type { LiveTurnBaseline } from '../types'
/** @jsxImportSource @opentui/react */
import { useCell, useDerived, type Cell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import type { ComposerSessions } from '../../../../lib/composerSessions'
import type { PluginSurfaceId } from '../../../../lib/plugins/catalog'
import React, { useRef, useSyncExternalStore } from 'react'
import { surfaceKindOf } from '../../windowSurfaceNames'
import { type FloatingRect, type WindowStack } from '../../windowTabs'
import { isSurfaceWindowKey, surfaceIdOfKey } from '../../windowOrder'
import { type TextareaRenderable } from '@opentui/core'
import { type ThreadedMessage } from '../../../../lib/threading'
import { type Session } from '../../../../lib/types'
import { type RemoteCoordinatorTarget } from '../../../../lib/tui/remoteCoordinator'
import { isInteractiveCoordinatorOpen, subscribeInteractiveCoordinator } from '../../interactiveCoordinatorStore'
import { type TranscriptDiffNoteDraft } from '../transcriptDiffSelection'
import { useNavigationRefs } from '../state/navigationRefs'

export type UseComposerInterruptPendingRefGroupContext = {
  composerAccessoryModal?: boolean
  composerSessions: ComposerSessions
  composerOwnerKey: string
  windowSurfaces: string[]
  popoverTabs: string[]
  windowStacks: WindowStack[]
  floatingWindow: { key: string; rect: FloatingRect; slot: number } | null
  spacesMenuOpenCell: Cell<boolean>
  exitConfirmOpenCell: Cell<boolean>
  searchMode: boolean
  sessionSearchMode: boolean
  pluginOverlay: PluginSurfaceId | null
  pluginManagerOpenCell: Cell<boolean>
  windowSwitcherOpenCell: Cell<boolean>
  windowBroadcastOpenCell: Cell<boolean>
  renameSessionKeyCell: Cell<string | null>
  surfacePanelFocused: boolean
  newSessionModalOpen: boolean
  providerMenuOpenCell: Cell<boolean>
  modelPickerOpenCell: Cell<boolean>
  themeMenuOpen: boolean
  transcriptViewMenuOpenCell: Cell<boolean>
  commandPaletteOpenCell: Cell<boolean>
  transcriptDiffDraftCell: Cell<TranscriptDiffNoteDraft | null>
}

export function useComposerInterruptPendingRefGroup(ctx: UseComposerInterruptPendingRefGroupContext) {
  const {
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
  } = ctx

  // Set by cancelComposerSend so the send's AbortError handler transitions into
  // the awaitingPersistedTurn 'Syncing…' reconcile (confirmed interrupt) rather
  // than discarding the interrupted turn's partial output outright.
  const composerInterruptPendingRef = composerSessions.ref(composerOwnerKey, 'composerInterruptPendingRef', false)
  const composerTextareaRef = useRef<TextareaRenderable | null>(null)
  const composerPastePartTypeIdRef = useRef<number | null>(null)
  const composerCursorOffsetRef = useRef<number | null>(null)
  const terminalSelectionRef = useRef<{ text: string; capturedAt: number } | null>(null)
  const liveToolIndexesRef = composerSessions.ref<Map<number, string>>(composerOwnerKey, 'liveToolIndexesRef', new Map())
  const liveTranscriptBaselineRef = useRef(new Map<string, LiveTurnBaseline>())
  const awaitingPersistedTurnRef = composerSessions.ref(composerOwnerKey, 'awaitingPersistedTurnRef', false)
  const liveTextFlushTimerRef = composerSessions.ref<ReturnType<typeof setTimeout> | null>(composerOwnerKey, 'liveTextFlushTimerRef', null)
  const pendingLiveTextRef = composerSessions.ref(composerOwnerKey, 'pendingLiveTextRef', '')
  const pendingLiveReasoningRef = composerSessions.ref(composerOwnerKey, 'pendingLiveReasoningRef', '')
  const liveTextTargetSessionRef = composerSessions.ref<Session | null>(composerOwnerKey, 'liveTextTargetSessionRef', null)
  const {
    loadingDetailRef,
    foregroundLoadInFlightRef,
    pendingForegroundLoadRef,
    navSelectStartRef,
    navPaintedKeyRef,
    navDetailSetAtRef,
    backgroundRefreshInFlightRef,
    sessionDetailMtimeRef,
    selectedSessionKeyRef,
    openTabSessionsRef,
    runningSessionsRef,
    tabsEnabledRef,
    themeMenuOriginRef,
    themeMenuKeyHandlerRef,
    worktreeKeyHandlerRef,
    transcriptViewMenuOriginRef,
    currentThemeRef,
    exitConfirmOpenRef,
    exitInProgressRef,
    densityRef,
    showToolCallsRef,
    composerActiveRef,
    composerDraftRef,
    searchModeRef,
    sessionSearchModeRef,
  } = useNavigationRefs()
  // Whether the session-scoped Teammates panel is up. The panel holds its own
  // state in interactiveCoordinatorStore, so this selector is the root's only
  // subscription to it: a coordinator refresh repaints the panel and never
  // reaches this component, and only opening or closing re-renders the root.
  const teammatesOpen = useSyncExternalStore(subscribeInteractiveCoordinator, isInteractiveCoordinatorOpen, () => false)
  const teammatesKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)
  // Popover kinds that are windows now (laid out, a background tab, or floating).
  // A store-backed popover stays "open" while it is a window — its feed must
  // run — so its modal is suppressed instead of closed.
  const windowedPopoverKinds = new Set(
    [
      ...windowSurfaces,
      ...popoverTabs,
      ...windowStacks.flat().filter(isSurfaceWindowKey).map(surfaceIdOfKey),
      ...(floatingWindow && isSurfaceWindowKey(floatingWindow.key) ? [surfaceIdOfKey(floatingWindow.key)] : []),
    ].map(surfaceKindOf),
  )
  const teammatesModalOpen = teammatesOpen && !windowedPopoverKinds.has('teammates')
  const remoteCoordinatorTargetCell = useCell<RemoteCoordinatorTarget | null>(null),
    setRemoteCoordinatorTarget = remoteCoordinatorTargetCell.set
  const remoteCoordinatorKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)

  const composerFocusBlocked = useDerived(
    [
      spacesMenuOpenCell,
      exitConfirmOpenCell,
      pluginManagerOpenCell,
      windowSwitcherOpenCell,
      windowBroadcastOpenCell,
      remoteCoordinatorTargetCell,
      providerMenuOpenCell,
      modelPickerOpenCell,
      transcriptViewMenuOpenCell,
      commandPaletteOpenCell,
      transcriptDiffDraftCell,
      renameSessionKeyCell,
    ],
    () =>
      Boolean(
        ctx.composerAccessoryModal ||
        spacesMenuOpenCell.get() ||
        exitConfirmOpenCell.get() ||
        searchMode ||
        sessionSearchMode ||
        pluginOverlay !== null ||
        pluginManagerOpenCell.get() ||
        windowSwitcherOpenCell.get() ||
        windowBroadcastOpenCell.get() ||
        teammatesModalOpen ||
        remoteCoordinatorTargetCell.get() ||
        renameSessionKeyCell.get() ||
        surfacePanelFocused ||
        newSessionModalOpen ||
        providerMenuOpenCell.get() ||
        modelPickerOpenCell.get() ||
        themeMenuOpen ||
        transcriptViewMenuOpenCell.get() ||
        commandPaletteOpenCell.get() ||
        transcriptDiffDraftCell.get(),
      ),
  )

  return {
    composerInterruptPendingRef,
    composerTextareaRef,
    composerPastePartTypeIdRef,
    composerCursorOffsetRef,
    terminalSelectionRef,
    liveToolIndexesRef,
    liveTranscriptBaselineRef,
    awaitingPersistedTurnRef,
    liveTextFlushTimerRef,
    pendingLiveTextRef,
    pendingLiveReasoningRef,
    liveTextTargetSessionRef,
    loadingDetailRef,
    foregroundLoadInFlightRef,
    pendingForegroundLoadRef,
    navSelectStartRef,
    navPaintedKeyRef,
    navDetailSetAtRef,
    backgroundRefreshInFlightRef,
    sessionDetailMtimeRef,
    selectedSessionKeyRef,
    openTabSessionsRef,
    runningSessionsRef,
    tabsEnabledRef,
    themeMenuOriginRef,
    themeMenuKeyHandlerRef,
    worktreeKeyHandlerRef,
    transcriptViewMenuOriginRef,
    currentThemeRef,
    exitConfirmOpenRef,
    exitInProgressRef,
    densityRef,
    showToolCallsRef,
    composerActiveRef,
    composerDraftRef,
    searchModeRef,
    sessionSearchModeRef,
    teammatesOpen,
    teammatesKeyHandlerRef,
    windowedPopoverKinds,
    teammatesModalOpen,
    remoteCoordinatorTargetCell,
    setRemoteCoordinatorTarget,
    remoteCoordinatorKeyHandlerRef,
    composerFocusBlocked,
  }
}

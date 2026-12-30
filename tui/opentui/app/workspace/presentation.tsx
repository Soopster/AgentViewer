/** @jsxImportSource @opentui/react */
// Links, the surface panel's placement, full screen and the composer window.
import { useStableEvent } from '../../useStableEvent'
import type { Session, SubagentActivity } from '../../../../lib/types'
import { isPluginEnabled } from '../../../../lib/plugins/enablement'
import { subagentName } from '../../../../lib/subagentActivity'
import { useEffect, useRef, useCallback } from 'react'
import { registerSubagentRowOpener } from '../windowCardActions'
import type { MouseEvent } from '@opentui/core'
import type { TuiTranscriptCard } from '../../../format'
import { parseTuiLinkTarget } from '../../../../lib/tuiLinkTargets'
import { openExternalUrl } from '../../terminalBrowser'
import { writeTuiSurfacePanelPlacement } from '../../../../lib/tui/service'
import { runSurfacePlacementEffect } from '../effects/app'
import { useWorkspaceRef } from '../../workspaceContext'
import type { PaneFocus } from '../types'
import { surfaceIdOfKey, isSurfaceWindowKey } from '../../windowOrder'
import { replaceWindowKey } from '../../windowTabs'
import { FLOATING_PANE_INDEX } from '../layoutConstants'
import { useInsertComposerPasteMarkerGroup } from '../slices/insertComposerPasteMarker'
import { useToggleVoiceGroup } from '../slices/toggleVoice'
import { useSelectionHandler, usePaste } from '@opentui/react'
import { IS_WINDOWS, NATIVE_OSC_ENABLED } from '../timing'
import { isWslRuntime, writeClipboard } from '../clipboard'
import { terminalSelectionCopyDestination } from '../terminalSelection'
import { isPluginSurfaceId } from '../../../../lib/plugins/catalog'
import { activeSurface } from '../../surfacePanelState'
import { isInteractiveCoordinatorOpen } from '../../interactiveCoordinatorStore'
import { pasteImageMimeType, inferPastedImageMimeType, pastedImageDisplayName } from '../composerInput'
import { useCopySelectedMessageGroup } from '../slices/copySelectedMessage'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { SessionActions } from './sessionActions'
import type { ReaderPosition } from './position'
import type { Later } from './later'

export type Presentation = ReturnType<typeof usePresentation>

export function usePresentation({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
  composer,
  geometry,
  reader,
  sessionActions,
  position,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  transcript: TranscriptModel
  rail: RailModel
  composer: ComposerModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  sessionActions: SessionActions
  position: ReaderPosition
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey } = props
  const {
    workspaceContext,
    setWorkspaceHasSession,
    spacesMenuOpenCell,
    writeWorkspaceDraft,
    renderer,
    windowPresentation,
    setWindowPresentation,
    fullscreenMode,
    presentationResolverRef,
    setFullscreenMode,
    splitPaneCount,
    setSplitPaneCount,
    splitPinnedKeys,
    setSplitPinnedKeys,
    splitOrientation,
    setSplitOrientation,
    splitReaderShare,
    setSplitReaderShare,
    splitArrangement,
    setSplitArrangement,
    splitReaderLast,
    setSplitReaderLast,
    setWindowSplitTree,
    coordinatorWorkspace,
    setCoordinatorWorkspace,
    coordinatorWorkspaceRunId,
    setCoordinatorWorkspaceRunId,
    windowPickerOpen,
    windowSwitcherOpenCell,
    windowBroadcastOpenCell,
    setWindowSurfacePeek,
    windowSurfaces,
    setWindowSurfaces,
    windowSurfaceMeta,
    setWindowSurfaceMeta,
    popoverTabs,
    setPopoverTabs,
    activePopoverTab,
    setActivePopoverTab,
    engineeringLayout,
    windowOrder,
    setWindowOrder,
    windowStacks,
    setWindowStacks,
    floatingWindow,
    setFloatingWindow,
    windowSurfaceKeysRef,
    windowSurfaceCaptureRef,
    windowControlMode,
    windowResizeGroupRef,
    windowResizeCheckpointRef,
    setWindowZoom,
    splitSecondaryShare,
    setSplitSecondaryShare,
    splitBottomShare,
    setSplitBottomShare,
    splitWeights,
    setSplitWeights,
    setSplitChordPending,
    setCommandChordPending,
    splitFocusIndex,
    setSplitFocusIndex,
  } = shell
  const {
    surfacePanelOpen,
    setSurfacePanelOpen,
    surfacePanelFocused,
    setSurfacePanelFocused,
    setSurfacePanelPlacement,
    surfacePanel,
    setSurfacePanel,
    surfacePluginKeyRef,
    surfacePluginKeyCaptureRef,
    surfacePanelPlacement,
    setSelectedSessionKey,
    sessionDetail,
  } = selection
  const {
    setError,
    focusedPane,
    setFocusedPane,
    setPluginOverlay,
    setRouteComposerToBridge,
    setRouteComposerToIde,
    setSessionSearchMode,
    readTranscriptCursorKey,
    bookmarkKeysCell,
    setBookmarkKeys,
    pendingBookmarkCursorRef,
    composerActive,
    setComposerActive,
    setComposerWindowOpen,
    composerHidden,
    setComposerHidden,
    composerDraft,
    setComposerDraft,
    composerDraftStorageKeyRef,
    setComposerMention,
    setComposerMentionResults,
    setComposerMentionDismissedStart,
    composerMentionAttachments,
    setComposerMentionAttachments,
    composerPromptParts,
    setComposerPromptParts,
    composerStashCell,
    setComposerStash,
    setComposerStashOpen,
    composerStashIndex,
    setComposerStashIndex,
    setComposerSlashIndex,
    setComposerSlashDismissed,
    setComposerHistoryOpen,
    setComposerHistoryIndex,
    setAsyncQuestionPrompt,
    pendingPermissions,
    questionFocusIndexCell,
    setQuestionSelections,
    setQuestionFreeformAnswers,
    questionFreeformEditingCell,
    openTabSessions,
    setOpenTabSessions,
    composerTextareaRef,
    composerCursorOffsetRef,
    terminalSelectionRef,
    selectedSessionKeyRef,
    composerActiveRef,
    teammatesKeyHandlerRef,
  } = interaction
  const { setWorkspaceReaderSession, selectedSession } = lifecycle
  const { selectedSessionTarget, composerTargetSession, canUseChannelBridge, canUseIdeBridge } = attention
  const { visibleTranscriptCards, transcriptIndexByKey, jumpToTranscriptIndex } = transcript
  const { readCursorIndex, readerTitle, setSubagentTranscriptSelection, revealInOtherWorkspace } = rail
  const {
    engageComposer,
    ensureComposerPastePartTypeId,
    makeComposerSnapshot,
    applyComposerSnapshot,
    prepareComposerSubmission,
    orderedWindowKeys,
    windowZoom,
  } = composer
  const {
    reconciledSplitTree,
    openTabByKey,
    laidOutWindowKeys,
    floatingKey,
    liveWindowStacks,
    windowStackFor,
    focusedWindowSurface,
    focusedWindowSurfaceKind,
  } = geometry
  const { toggleExpansion } = reader
  const { selectTabSession } = sessionActions
  const { showNotice } = position

  const openSubagentTranscript = useStableEvent((parent: Session, activity: SubagentActivity) => {
    if (!isPluginEnabled('subagents')) {
      showNotice('info', 'Sub-agents are off · turn them on in Plugins (⌃K palette)')
      return
    }
    setSubagentTranscriptSelection({
      parent,
      agent: {
        agentId: activity.threadId,
        taskDescription: subagentName(activity.path),
        messageCount: 0,
        usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
        provider: parent.provider ?? 'codex',
      },
    })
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
    setAsyncQuestionPrompt({
      id: `async:${card.key}`,
      sessionId: session.sessionId,
      provider: session.provider,
      providerInstanceId: session.providerInstanceId,
      asyncQuestion: true,
      title: 'Follow-up questions',
      questions: card.asyncQuestions,
    })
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
    later.openEditorAt(target.path, target.line ?? null)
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
      setAsyncQuestionPrompt({
        id: `async:${card.key}`,
        sessionId: selectedSession.sessionId,
        provider: selectedSession.provider,
        providerInstanceId: selectedSession.providerInstanceId,
        asyncQuestion: true,
        title: 'Follow-up questions',
        questions: card.asyncQuestions,
      })
    } else toggleExpansion('parent')
  })

  const toggleSurfacePanelPlacement = useStableEvent(() => {
    const next = surfacePanelPlacement === 'right' ? 'bottom' : 'right'
    setSurfacePanelPlacement(next)
    showNotice('info', next === 'bottom' ? 'Panel under the panes · | moves it back beside' : 'Panel beside the panes · | moves it under')
    if (!engineeringLayout.active) void writeTuiSurfacePanelPlacement(next).catch(() => {})
  })

  useEffect(
    () =>
      runSurfacePlacementEffect({
        workspaceContext,
        setSurfacePanelPlacement,
        setSplitArrangement,
        setSplitReaderLast,
        setSplitSecondaryShare,
        setSplitBottomShare,
        setSplitWeights,
      }),
    [],
  )

  const showToggleOutcome = useStableEvent((label: string, outcome: string | boolean) => {
    const state = typeof outcome === 'boolean' ? (outcome ? 'enabled' : 'disabled') : outcome
    showNotice('info', `${label} ${state}`, undefined, `toggle:${label}`)
  })
  later.showToggleOutcome = showToggleOutcome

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
        const active = stack?.find((key) => laidOutWindowKeys.has(key))
        if (active && active !== previous.key) later.commitWindowKeys(replaceWindowKey(later.shownFirstWindowKeys(), active, previous.key))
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
    if (!target) {
      showNotice('info', 'Focus a window first')
      return
    }
    if (!windowPresentation)
      presentationReturnFocus.current = {
        key: presentationResolverRef.current(),
        pane: focusedPane,
        composer: composerActive,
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
  const { attachComposerImage, insertCompactPastedText, pasteFilePathToComposer, insertComposerTextAtCursor, voiceStatusCell, setVoiceStatus, voiceJob } =
    useInsertComposerPasteMarkerGroup({
      composerTextareaRef,
      ensureComposerPastePartTypeId,
      setComposerDraft,
      composerDraftStorageKeyRef,
      writeWorkspaceDraft,
      setComposerHistoryOpen,
      setComposerHistoryIndex,
      composerPromptParts,
      setComposerMentionAttachments,
      setComposerPromptParts,
      showNotice,
      composerDraft,
      prepareComposerSubmission,
      composerMentionAttachments,
      composerTargetSession,
      selectedSession,
    })
  useEffect(
    () => () => {
      voiceJob.current?.controller.abort()
      voiceJob.current = null
      setVoiceStatus('')
    },
    [composerTargetSession?.provider, composerTargetSession?.sessionId],
  )
  const toggleVoiceGroup = useToggleVoiceGroup({
    voiceJob,
    setVoiceStatus,
    setComposerActive,
    insertComposerTextAtCursor,
    pasteFilePathToComposer,
    insertCompactPastedText,
    attachComposerImage,
    showNotice,
    composerTextareaRef,
    setComposerDraft,
    setComposerMentionAttachments,
    setComposerPromptParts,
    setComposerMention,
    setComposerMentionResults,
    setComposerMentionDismissedStart,
    setComposerSlashIndex,
    setComposerSlashDismissed,
    setComposerHistoryOpen,
    setComposerHistoryIndex,
    setComposerStashOpen,
    setComposerStashIndex,
    composerDraftStorageKeyRef,
    writeWorkspaceDraft,
    setComposerStash,
    makeComposerSnapshot,
    composerStashCell,
    applyComposerSnapshot,
    composerStashIndex,
  })
  const { pasteTextToComposer } = toggleVoiceGroup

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
      try {
        copied = renderer.copyToClipboardOSC52(text)
      } catch {}
      if (copied || !windowsClipboard) return
    }
    if (destination === 'host' || windowsClipboard) {
      // Keep the selection usable even if the automatic bridge fails: `y`
      // still retries through copySelectedMessage and reports the real error.
      void writeClipboard(text, renderer).catch(() => {})
    }
  })

  usePaste((event) => {
    const spacesMenuOpen = spacesMenuOpenCell.get(),
      windowSwitcherOpen = windowSwitcherOpenCell.get(),
      windowBroadcastOpen = windowBroadcastOpenCell.get()
    const questionFreeformEditing = questionFreeformEditingCell.get(),
      questionFocusIndex = questionFocusIndexCell.get()
    if (windowControlMode && pendingPermissions.length === 0) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (spacesMenuOpen || windowPickerOpen || windowSwitcherOpen || windowBroadcastOpen) return // the focused window input owns bracketed paste
    // A shell with the keyboard takes the paste too, bracketed if it asked.
    const pasteKey = { name: 'paste', ctrl: false, shift: false, sequence: Buffer.from(event.bytes).toString('utf8') }
    if (
      pendingPermissions.length === 0 &&
      focusedWindowSurface &&
      focusedWindowSurfaceKind &&
      isPluginSurfaceId(focusedWindowSurfaceKind) &&
      windowSurfaceCaptureRef.current.get(focusedWindowSurface) === 'terminal'
    ) {
      event.preventDefault()
      event.stopPropagation()
      windowSurfaceKeysRef.current.get(focusedWindowSurface)?.(pasteKey)
      return
    }
    const pastePanelKind = activeSurface(surfacePanel)?.kind
    if (
      pendingPermissions.length === 0 &&
      surfacePluginKeyCaptureRef.current === 'terminal' &&
      surfacePanelOpen &&
      surfacePanelFocused &&
      pastePanelKind &&
      isPluginSurfaceId(pastePanelKind)
    ) {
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
  const copySelectedMessageGroup = useCopySelectedMessageGroup({
    terminalSelectionRef,
    renderer,
    showNotice,
    readCursorIndex,
    visibleTranscriptCards,
    composerTextareaRef,
    composerDraft,
    applyComposerSnapshot,
    composerMentionAttachments,
    composerPromptParts,
    setComposerActive,
    selectedSessionTarget,
    bookmarkKeysCell,
    setBookmarkKeys,
    readerTitle,
    jumpToTranscriptIndex,
    canUseChannelBridge,
    setRouteComposerToBridge,
    canUseIdeBridge,
    setRouteComposerToIde,
    insertComposerTextAtCursor,
    selectedSessionKeyRef,
    transcriptIndexByKey,
    pendingBookmarkCursorRef,
    setFocusedPane,
    selectTabSession,
    revealInOtherWorkspace,
    selectedSession,
    sessionDetail,
    splitArrangement,
    splitOrientation,
    splitReaderLast,
    splitReaderShare,
    splitSecondaryShare,
    splitBottomShare,
    splitWeights,
    reconciledSplitTree,
    splitPaneCount,
    splitPinnedKeys,
    windowSurfaces,
    windowOrder,
    popoverTabs,
    activePopoverTab,
    windowStacks,
    floatingWindow,
    windowSurfaceMeta,
    selectedSessionKey,
    windowZoom,
    fullscreenMode,
    windowPresentation,
    coordinatorWorkspaceRunId,
    coordinatorWorkspace,
    openTabSessions,
    splitFocusIndex,
    surfacePanel,
    surfacePanelOpen,
    windowResizeGroupRef,
    windowResizeCheckpointRef,
    setCoordinatorWorkspace,
    setCoordinatorWorkspaceRunId,
    liveWindowStacks,
    floatingKey,
    workspaceContext,
    setWindowSurfacePeek,
    setOpenTabSessions,
    setWorkspaceHasSession,
    setWorkspaceReaderSession,
    setSelectedSessionKey,
    setSplitPinnedKeys,
    setSplitPaneCount,
    setWindowSplitTree,
    setSplitArrangement,
    setSplitOrientation,
    setSplitReaderLast,
    setSplitReaderShare,
    setSplitSecondaryShare,
    setSplitBottomShare,
    setSplitWeights,
    setWindowSurfaces,
    setWindowOrder,
    setPopoverTabs,
    setActivePopoverTab,
    setWindowStacks,
    setFloatingWindow,
    setWindowSurfaceMeta,
    setWindowZoom,
    setFullscreenMode,
    setSplitFocusIndex,
    setSurfacePanel,
    setSurfacePanelOpen,
    setSurfacePanelFocused,
    setError,
    setWindowPresentation,
  })
  const { openSessionAtMessage, checkpointWindowLayout } = copySelectedMessageGroup
  later.checkpointWindowLayout = checkpointWindowLayout

  return {
    ...toggleVoiceGroup,
    ...copySelectedMessageGroup,
    noteTranscriptLinkPress,
    openCardAsyncQuestions,
    openTranscriptLinkAt,
    openSelectedAsyncQuestionsOrFold,
    toggleSurfacePanelPlacement,
    showToggleOutcome,
    presentationReturnFocus,
    restoreWindowPresentation,
    presentWindow,
    toggleFullscreenMode,
    rememberComposerCursor,
    openComposerWindow,
    toggleComposerWindow,
    toggleComposerHidden,
    insertComposerTextAtCursor,
    voiceStatusCell,
  } as const
}

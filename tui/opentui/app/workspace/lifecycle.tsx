/** @jsxImportSource @opentui/react */
// Effects that follow the workspace, the theme it paints with, and the session its window reads.
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useCellEffect, useDerived } from '../../cell'
import { runMetricsGaugeEffect } from '../effects/app'
import { THEMES, subscribePluginThemes } from '../themes'
import { setActiveTheme } from '../../../theme'
import { sessionKey } from '../sessionList'
import { pruneSessionCaches } from '../collections'
import { useThemeGroup } from '../slices/theme'
import { useMouseHover } from '../../mouseHover'
import { railGlyphsOf } from '../railGlyphs'
import { railThemeFor } from '../derived/tabs'
import type { Session } from '../../../../lib/types'
import { useStableEvent } from '../../useStableEvent'
import { resolveSelectedSession } from '../../splitPaneState'
import { sessionProviderLabel } from '../pickers'
import { formatSessionTitle } from '../../../format'
import { toBmpSafe } from '../../bmp'
import { useTerminalTitle } from '../../terminalTitle'
import { setSpinnerFramesStyle } from '../chrome'
import { setToolColorMode } from '../transcriptStyle'
import { setStreamRefresh, setStreamReveal } from '../timing'
import { setBehavior } from '../behavior'
import { setWording, setPlaceholderMode, setChromeRail, setChromeText } from '../chromeText'
import { setMarkdownGlyphs, setMarkdownPanels } from '../../markdownGlyphs'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'

export type WorkspaceLifecycle = ReturnType<typeof useWorkspaceLifecycle>

export function useWorkspaceLifecycle({
  props,
  shell,
  selection,
  interaction,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
}) {
  const { selectedSessionKey } = props
  const {
    workspaceContext,
    workspaceHasSession,
    setWorkspaceHasSession,
    renderer,
    themeMode,
    terminalPaletteEpoch,
    setTerminalPaletteEpoch,
    density,
    setTranscriptDiffDraft,
    setHoveredTranscriptDiffAnchor,
    viewSpec,
    focusMode,
    fullscreenMode,
    railVisible,
    tabsEnabled,
    shownPopoverTab,
  } = shell
  const { setSurfacePanelFocused, sessions, sessionsRef, runningSessionsCell, showToolCalls, otherSpaceOpenSessions, sessionDetail } = selection
  const {
    loadingDetailCell,
    focusedPane,
    setFocusedPane,
    exitConfirmOpenCell,
    awaitingPersistedTurn,
    searchMode,
    sessionSearchMode,
    expandedCardKeys,
    collapsedCardKeys,
    setContextUsage,
    setContextUsageStatus,
    setRenameSessionKey,
    setRenameDraft,
    composerActive,
    composerWindowOpen,
    setComposerWindowOpen,
    composerDraft,
    tuiPermissionModeByKeyCell,
    tuiPermissionModeByKeyRef,
    openTabSessions,
    expandedKeysRevisionRef,
    collapsedKeysRevisionRef,
    loader,
    sessionDetailCacheRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    sessionMetadataInFlightRef,
    composerTextareaRef,
    composerCursorOffsetRef,
    liveToolIndexesRef,
    liveTranscriptBaselineRef,
    awaitingPersistedTurnRef,
    loadingDetailRef,
    backgroundRefreshInFlightRef,
    sessionDetailMtimeRef,
    selectedSessionKeyRef,
    openTabSessionsRef,
    runningSessionsRef,
    tabsEnabledRef,
    exitConfirmOpenRef,
    densityRef,
    showToolCallsRef,
    composerActiveRef,
    composerDraftRef,
    searchModeRef,
    sessionSearchModeRef,
    composerFocusBlocked,
  } = interaction

  useEffect(() => {
    densityRef.current = density
  }, [density])
  useEffect(() => {
    showToolCallsRef.current = showToolCalls
  }, [showToolCalls])
  useEffect(() => {
    composerActiveRef.current = composerActive
  }, [composerActive])
  useEffect(() => {
    composerDraftRef.current = composerDraft
  })
  useCellEffect([tuiPermissionModeByKeyCell], () => {
    const tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get()
    tuiPermissionModeByKeyRef.current = tuiPermissionModeByKey
  })
  useEffect(() => {
    searchModeRef.current = searchMode
  }, [searchMode])
  useEffect(() => {
    sessionSearchModeRef.current = sessionSearchMode
  }, [sessionSearchMode])
  useCellEffect([exitConfirmOpenCell], () => {
    const exitConfirmOpen = exitConfirmOpenCell.get()
    exitConfirmOpenRef.current = exitConfirmOpen
  })
  // No-op unless BRUMBY_TUI_METRICS=1: reports the sizes of the
  // session-keyed maps/sets most likely to grow unbounded, alongside the
  // process-level memory/GC/loop-delay samples in metricsLogger.ts.
  useEffect(
    () =>
      runMetricsGaugeEffect({
        sessions,
        runningSessionsRef,
        sessionDetail,
        sessionDetailCacheRef,
        loader,
        sessionContextUsageCacheRef,
        sessionMetadataFetchedAtRef,
        sessionMetadataInFlightRef,
        liveToolIndexesRef,
        liveTranscriptBaselineRef,
        backgroundRefreshInFlightRef,
        sessionDetailMtimeRef,
      }),
    [sessions.length, sessionDetail],
  )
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
  useEffect(() => {
    awaitingPersistedTurnRef.current = awaitingPersistedTurn
  }, [awaitingPersistedTurn])
  // A plugin turned on or off changes which palettes exist, and a stored theme may be waiting for its plugin.
  useEffect(() => subscribePluginThemes(() => setTerminalPaletteEpoch((epoch) => epoch + 1)), [setTerminalPaletteEpoch])
  const effectiveTheme = viewSpec.viewTheme && THEMES.includes(viewSpec.viewTheme) ? viewSpec.viewTheme : themeMode
  useEffect(() => {
    setActiveTheme(effectiveTheme)
  }, [effectiveTheme, terminalPaletteEpoch])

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
    const pinnedKeys = new Set([selectedSessionKey, ...openTabSessions.map((session) => sessionKey(session))].filter((key): key is string => Boolean(key)))
    pruneSessionCaches(sessionDetailCacheRef.current, sessionContextUsageCacheRef.current, sessionMetadataFetchedAtRef.current, pinnedKeys)
  }, [openTabSessions, selectedSessionKey])
  const themeGroup = useThemeGroup({
    terminalText: viewSpec.terminalText,
    neutralEmphasis: viewSpec.neutralEmphasis,
    terminalCode: viewSpec.terminalCode,
    themeMode: effectiveTheme,
    terminalPaletteEpoch,
    renderer,
    density,
    focusMode,
    fullscreenMode,
    railVisible,
    focusedPane,
    selectedSessionKey,
    sessions,
  })
  const { theme, selectedIndex, sessionsByKeyRef } = themeGroup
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
  const setWorkspaceReaderSession = useStableEvent((session: Session | null) => {
    workspaceContext.runtime.set('readerSession', session)
  })
  // The rail can retain its cursor after the active reader closes.
  const clearClosedSession = useStableEvent((key: string) => {
    if (key !== selectedSessionKey) return
    setWorkspaceHasSession(false)
    setWorkspaceReaderSession(null)
  })
  const selectedSession = useMemo<Session | null>(
    () =>
      !workspaceHasSession
        ? null
        : resolveSelectedSession(
            selectedSessionKey,
            selectedIndex,
            sessions,
            // A row lifted from another Space may be in neither the list nor this workspace's tabs.
            [
              ...openTabSessions,
              ...(workspaceReaderSession && sessionKey(workspaceReaderSession) === selectedSessionKey ? [workspaceReaderSession] : []),
              ...otherSpaceOpenSessions,
            ],
            sessionKey,
            (session) => Boolean(session.isPending),
          ),
    [openTabSessions, otherSpaceOpenSessions, selectedIndex, selectedSessionKey, sessions, workspaceHasSession, workspaceReaderSession],
  )
  useEffect(() => {
    if (selectedSession && selectedSession !== workspaceReaderSession) setWorkspaceReaderSession(selectedSession)
  }, [selectedSession])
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
  // Written as OSC 2 through the renderer's output (its own title call is off on Windows);
  // the hook animates the marker itself so a tick never re-renders this root.
  const selectedSessionBusy = useDerived([runningSessionsCell], () => {
    if (!selectedSession) return false
    const sid = selectedSession.sessionId
    const prov = selectedSession.provider ?? 'claude'
    return runningSessionsCell.get().some((running) => running.sessionId === sid && running.provider === prov)
  })
  const terminalTitle = useMemo(() => {
    if (!selectedSession) return 'brumby'
    const label = sessionProviderLabel(selectedSession)
    const name = formatSessionTitle(selectedSession).slice(0, 48)
    return toBmpSafe(`${name} · ${label} · brumby`)
  }, [selectedSession])
  useTerminalTitle(renderer, terminalTitle, selectedSessionBusy, viewSpec.activityMarker)
  useEffect(() => setSpinnerFramesStyle(viewSpec.spinnerFrames), [viewSpec.spinnerFrames])
  setToolColorMode(viewSpec.toolColors)
  setStreamRefresh(viewSpec.streamRefresh)
  setBehavior(viewSpec)
  setStreamReveal(viewSpec.streamReveal)
  setWording(viewSpec.wording)
  setPlaceholderMode(viewSpec.composerPlaceholder)
  setChromeRail(railGlyphsOf(viewSpec))
  setMarkdownGlyphs(viewSpec.taskMarkers, viewSpec.tableBorder, viewSpec.transcriptIconSet ?? viewSpec.iconSet, viewSpec.innerTables)
  setMarkdownPanels(viewSpec.codeBlocks, viewSpec.tableLayout, theme)
  setChromeText(viewSpec.railTitle, viewSpec.railSortLabels, viewSpec.queueMarker, viewSpec.taskFold, viewSpec.railIconSet ?? viewSpec.iconSet)

  return {
    ...themeGroup,
    railIconSet,
    railGlyphs,
    railTheme,
    workspaceReaderSession,
    setWorkspaceReaderSession,
    clearClosedSession,
    selectedSession,
    hasPrimaryFrame,
    selectedSessionIdentity,
  } as const
}

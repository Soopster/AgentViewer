/** @jsxImportSource @opentui/react */
// Transcript views, the View Studio, themes, exit, and the model picker.
import { useEffect, useMemo, useRef, useCallback } from 'react'
import { type TerminalReportedColors, setTerminalPaletteTheme, terminalPaletteTheme, type TuiTranscriptView } from '../../../theme'
import { TERMINAL_PALETTE_MODE } from '../themes'
import { useStableEvent } from '../../useStableEvent'
import {
  writeTuiThemeFollow,
  writeTuiBorders,
  writeTuiTranscriptView,
  writeTuiCustomViews,
  readTuiCustomViews,
  writeTuiLightweightWindows,
  writeTuiThemeSync,
  readTuiSessionMetadata,
  runTuiSessionAction,
} from '../../../../lib/tui/service'
import { setBorderTheme } from '../../borderThemes'
import { viewMenuItems as buildViewMenuItems, viewMenuItemKey, type ViewMenuItem } from '../overlays/TranscriptViewMenuOverlay'
import { type CustomView, newCustomViewId, VIEW_SPEC_BASES, CUSTOM_VIEW_NAME_MAX, builtinDraftId, isPluginViewId } from '../../../viewSpec'
import { TRANSCRIPT_VIEW_LABELS, COMMANDS } from '../commands'
import { RIGHT_PANEL_SURFACE_KINDS, type RightPanelSurfaceKind } from '../../../../lib/rightPanel'
import { openSurface as openSurfaceIn } from '../../surfacePanelState'
import { runConfirmExit } from '../actions/interaction'
import { openModelPicker as openModelPickerAction } from '../actions/modelPicker'
import { type ModelPickerOption, type TuiEffort, CLAUDE_PERMISSION_MODE_ORDER, type TuiPermissionMode, type PaletteCommand } from '../types'
import { modelPickerChoices } from '../modelPickerState'
import { sessionKey } from '../sessionList'
import { effortPickerOptions } from '../pickers'
import type { Session } from '../../../../lib/types'
import { providerHasFastMode, modelHasFastMode } from '../../../../lib/fastMode'
import { EMPTY_COMMAND_PALETTE } from '../commandPaletteState'
import { getPluginCommand } from '../../../../lib/plugins/catalog'
import { runExitConfirmOpenEffect, runExitDelayEffect } from '../effects/app'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { ReaderGeometry } from './reader'
import type { Later } from './later'

export type ViewSettings = ReturnType<typeof useViewSettings>

export function useViewSettings({
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  reader,
  later,
}: {
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  reader: ReaderGeometry
  later: Later
}) {
  const {
    workspaceContext,
    renderer,
    themeMode,
    setThemeFollowsTerminal,
    showBorders,
    setShowBorders,
    setTerminalPaletteEpoch,
    themeFollowsTerminalRef,
    transcriptView,
    setTranscriptView,
    customViews,
    allCustomViews,
    setCustomViews,
    customViewId,
    setCustomViewId,
    viewDraft,
    setViewDraft,
    activeCustomView,
    builtinViewEdits,
    setBuiltinViewEdits,
    viewSpec,
    globalLightweightWindows,
    setLightweightWindows,
    engineeringLayout,
  } = shell
  const { setSidebarView, setSurfacePanelOpen, setSurfacePanel } = selection
  const {
    setError,
    setTranscriptViewMenuOpen,
    transcriptViewMenuIndexCell,
    setTranscriptViewMenuIndex,
    setCommandPaletteOpen,
    commandPalette,
    setExitConfirmOpen,
    setExitCleanupInProgress,
    disabledPlugins,
    setTaskPanelOpen,
    composerSessions,
    setQueuedComposerSends,
    queuedComposerSendsRef,
    activeComposerTurnRequestIdRef,
    composerFastModeCell,
    setTuiEffort,
    setTuiCodexApprovalByKey,
    setTuiCopilotPermissionModeByKey,
    setTuiCopilotContextTierByKey,
    tuiModelOverrideCell,
    setTuiModelOverride,
    setModelPickerOpen,
    modelPicker,
    composerAbortRef,
    activeComposerSendCleanupRef,
    runningSessionsRef,
    transcriptViewMenuOriginRef,
    currentThemeRef,
    exitConfirmOpenRef,
    exitInProgressRef,
  } = interaction
  const { selectedSession } = lifecycle
  const { composerTargetSession, composerTargetSessionRef, canUseChannelBridge, canUseIdeBridge } = attention
  const { applyTerminalThemeMode } = reader

  useEffect(() => {
    const onThemeMode = (mode: 'light' | 'dark') => applyTerminalThemeMode(mode)
    renderer.on('theme_mode', onThemeMode)
    return () => {
      renderer.off('theme_mode', onThemeMode)
    }
  }, [renderer])

  // With a listener attached the renderer re-reads the palette itself when the
  // terminal's appearance changes, and reports only a palette that differs.
  useEffect(() => {
    const onPalette = (colors: TerminalReportedColors) => {
      setTerminalPaletteTheme(terminalPaletteTheme(colors))
      setTerminalPaletteEpoch((epoch) => epoch + 1)
    }
    renderer.on('palette', onPalette)
    return () => {
      renderer.off('palette', onPalette)
    }
  }, [renderer])

  // Asking costs a round of OSC queries, so it waits until the theme is used —
  // chosen, restored, or passed over while browsing the theme menu. OpenTUI
  // caches the answer, so coming back to the theme does not ask again.
  useEffect(() => {
    if (themeMode !== TERMINAL_PALETTE_MODE) return
    void renderer
      .getPalette({ size: 16 })
      .then((colors) => {
        const built = terminalPaletteTheme(colors)
        setTerminalPaletteTheme(built)
        setTerminalPaletteEpoch((epoch) => epoch + 1)
        if (!built) later.showNotice('info', 'This terminal did not report its colours; showing the dark theme instead')
      })
      .catch(() => {
        later.showNotice('info', 'This terminal did not report its colours; showing the dark theme instead')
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
      later.showNotice('info', 'This terminal has not reported a light or dark background; the theme stays as it is')
    }
  })

  // The view (or the View Studio's draft) chooses the border glyphs; 'none' is
  // carried by showBorders, so its boxes keep square glyphs painted as gutters.
  const viewBorderTheme = viewSpec.borderTheme === 'none' ? 'square' : viewSpec.borderTheme
  useEffect(() => {
    setBorderTheme(viewBorderTheme, renderer.root)
  }, [viewBorderTheme, renderer])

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
  const currentViewMenuIndex = () =>
    Math.max(
      viewMenuItems.findIndex((item) => item.key === viewMenuItemKey(transcriptView, customViewId)),
      0,
    )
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
  const viewStudioKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string; meta?: boolean }) => boolean | void) | null>(
    null,
  )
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
    const source =
      picked ?? (activeCustomView ? { kind: 'custom' as const, key: '', view: activeCustomView } : { kind: 'builtin' as const, key: '', view: transcriptView })
    const id = newCustomViewId(customViews)
    const editable = source.kind === 'builtin' && VIEW_SPEC_BASES.includes(source.view)
    const draft: CustomView =
      source.kind === 'custom'
        ? edit
          ? { ...source.view, overrides: { ...source.view.overrides } }
          : { id, name: `${source.view.name} copy`.slice(0, CUSTOM_VIEW_NAME_MAX), base: source.view.base, overrides: { ...source.view.overrides } }
        : edit && editable
          ? {
              id: builtinDraftId(source.view),
              name: TRANSCRIPT_VIEW_LABELS[source.view],
              base: source.view,
              overrides: { ...builtinViewEdits[source.view] },
              builtin: true,
            }
          : {
              id,
              name: picked ? `${TRANSCRIPT_VIEW_LABELS[source.view]} copy` : 'My view',
              base: editable ? source.view : 'stream',
              overrides: editable ? { ...builtinViewEdits[source.view] } : {},
            }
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
      later.showNotice('info', Object.keys(viewDraft.overrides).length ? `Saved ${viewDraft.name}` : `${viewDraft.name} is back to its defaults`, 2500)
      return
    }
    // A plugin's view is read-only: saving one always makes the user a copy of their own.
    const fromPlugin = isPluginViewId(viewDraft.id)
    const editing = viewDraft.builtin || fromPlugin || customViews.some((view) => view.id === viewDraft.id)
    const name = viewDraft.name.trim() || 'My view'
    const { builtin: _builtin, ...draftView } = viewDraft
    const saved: CustomView =
      (asNew || fromPlugin) && editing
        ? { ...draftView, id: newCustomViewId(customViews), name: `${name} copy`.slice(0, CUSTOM_VIEW_NAME_MAX) }
        : { ...draftView, name }
    const views = customViews.some((view) => view.id === saved.id) ? customViews.map((view) => (view.id === saved.id ? saved : view)) : [...customViews, saved]
    setCustomViews(views)
    closeViewStudio(saved.base, saved.id)
    void Promise.all([writeTuiCustomViews({ views, activeId: saved.id }), writeTuiTranscriptView(saved.base)]).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to store the view')
    })
    later.showNotice('info', `Saved view "${saved.name}"`, 2500)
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
      later.showNotice('info', `${viewDraft.name} is back to its defaults`, 2500)
      return
    }
    if (isPluginViewId(viewDraft.id)) {
      later.showNotice('info', `"${viewDraft.name}" comes from a plugin; disable the plugin to remove it`, 3500)
      return
    }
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
    later.showNotice('info', `Deleted view "${deleted.name}"`, 2500)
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
    if (sequence === 'c' || sequence === 'n') {
      openViewStudio(item && item.kind !== 'new' ? item : null, false)
      return true
    }
    if (sequence === 'e' && (item?.kind === 'custom' || (item?.kind === 'builtin' && VIEW_SPEC_BASES.includes(item.view)))) {
      openViewStudio(item, true)
      return true
    }
    return false
  })
  useEffect(() => {
    let cancelled = false
    void readTuiCustomViews()
      .then(({ views, activeId, builtins }) => {
        if (cancelled) return
        // Read again on every workspace mount; an unchanged answer keeps its identity, so it re-renders nothing.
        setCustomViews((current) => (JSON.stringify(current) === JSON.stringify(views) ? current : views))
        setCustomViewId(activeId)
        setBuiltinViewEdits((current) => (JSON.stringify(current) === JSON.stringify(builtins) ? current : builtins))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A view's "on entering" panel settings, applied when it is chosen (and while
  // the studio changes them, so the draft previews them too).
  const activeViewKey = viewDraft ? `draft:${viewDraft.id}` : (customViewId ?? transcriptView)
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
    later.showToggleOutcome('Lightweight windows', next)
    if (!engineeringLayout.active)
      void writeTuiLightweightWindows(next).catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to store lightweight windows')
      })
  })

  const persistTheme = useCallback(() => {
    try {
      writeTuiThemeSync(currentThemeRef.current, themeFollowsTerminalRef.current)
    } catch {
      /* best-effort */
    }
  }, [])

  const confirmExit = useStableEvent(() =>
    runConfirmExit({
      exitInProgressRef,
      setExitCleanupInProgress,
      setQueuedComposerSends,
      queuedComposerSendsRef,
      workspaceContext,
      activeComposerSendCleanupRef,
      composerAbortRef,
      activeComposerTurnRequestIdRef,
      composerTargetSessionRef,
      runningSessionsRef,
      composerSessions,
      persistTheme,
      renderer,
    }),
  )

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
  const openModelPicker = useStableEvent(async () =>
    openModelPickerAction({
      composerTargetSession,
      selectedSession,
      showNotice: later.showNotice,
      modelPicker,
      setModelPickerOpen,
      setTuiCopilotPermissionModeByKey,
      tuiModelOverride: tuiModelOverrideCell.get(),
      setTuiCopilotContextTierByKey,
    }),
  )

  const applyModelPickerOption = useStableEvent((selectedOption?: ModelPickerOption) => {
    const picker = modelPicker.get()
    const option = selectedOption ?? modelPickerChoices(picker).model
    const target = picker.target ?? composerTargetSession ?? selectedSession
    const value = typeof option?.value === 'string' ? option.value : ''
    if (!target || !value) return
    setTuiModelOverride((prev) => ({ ...prev, [sessionKey(target)]: value }))
    later.pushClaudeControl(target, { action: 'setModel', model: value })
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
    const found =
      listed.find((m) => m.value.toLowerCase() === needle || m.displayName?.toLowerCase() === needle) ??
      listed.find((m) => m.value.toLowerCase().includes(needle) || m.displayName?.toLowerCase().includes(needle))
    // Claude resolves its own aliases (haiku, opus[1m], …), as its CLI does.
    const value = found?.value ?? (target.provider === 'claude' ? requested : null)
    if (!value) {
      later.showNotice('error', `No model matches "${requested}" — /model lists them`, 6000)
      return
    }
    setTuiModelOverride((prev) => ({ ...prev, [sessionKey(target)]: value }))
    later.pushClaudeControl(target, { action: 'setModel', model: value })
    later.showNotice('info', `Model set to ${found?.displayName || value}`, 4000)
  })

  /** Undefined flips it. Refused only when the provider's list says this model has none. */
  const setFastMode = useStableEvent(async (requested?: boolean) => {
    const target = composerTargetSession
    if (!target || !providerHasFastMode(target.provider)) {
      later.showNotice('info', 'Fast mode is a Claude and Codex setting', 4000)
      return
    }
    const next = requested ?? !composerFastModeCell.get()
    if (next) {
      const metadata = await readTuiSessionMetadata(target).catch(() => null)
      const model = tuiModelOverrideCell.get()[sessionKey(target)] || metadata?.currentModel
      if (modelHasFastMode(metadata?.models ?? [], model) === false) {
        later.showNotice('info', `${model || 'This model'} has no fast mode. /model picks another`, 6000)
        return
      }
    }
    composerSessions.set(sessionKey(target), 'fastMode', false, next)
    later.showNotice('info', next ? 'Fast mode is on for this chat. It uses more of your plan or costs more per token' : 'Fast mode is off', 5000)
  })

  const applyModelPickerEffort = useStableEvent((value: string | undefined) => {
    if (value) setTuiEffort(value as TuiEffort)
    if (modelPicker.get().permissions.length > 0) modelPicker.set((picker) => ({ ...picker, focus: 'permissions' }))
    else setModelPickerOpen(false)
  })

  const applyModelPickerPermission = useStableEvent((value: string | undefined) => {
    const target = modelPicker.get().target ?? composerTargetSession ?? selectedSession
    if (!target || !value) return
    if (target.provider === 'claude' && CLAUDE_PERMISSION_MODE_ORDER.some((mode) => mode === value)) {
      later.setClaudeComposerPermissionMode(target, value as TuiPermissionMode)
    } else if (target.provider === 'codex' && (value === 'auto' || value === 'untrusted' || value === 'on-request' || value === 'never')) {
      setTuiCodexApprovalByKey((prev) => ({ ...prev, [sessionKey(target)]: value }))
    } else if (target.provider === 'copilot' && (value === 'off' || value === 'auto' || value === 'on')) {
      setTuiCopilotPermissionModeByKey((prev) => ({ ...prev, [sessionKey(target)]: value }))
      if (!target.isPending) {
        void runTuiSessionAction(target, {
          action: 'setPermissionMode',
          permissionMode: value,
        }).catch(() => {
          /* next send carries permissionMode */
        })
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
      ? withViews.filter((cmd) => {
          const plugin = getPluginCommand(cmd.id)?.pluginId
          return !plugin || !disabledPlugins.has(plugin)
        })
      : withViews
    const bridgeFiltered = canUseChannelBridge ? enabledCommands : enabledCommands.filter((cmd) => cmd.id !== 'channel-bridge')
    return canUseIdeBridge ? bridgeFiltered : bridgeFiltered.filter((cmd) => cmd.id !== 'ide-bridge')
  }, [canUseChannelBridge, canUseIdeBridge, disabledPlugins, allCustomViews])

  useEffect(
    () =>
      runExitConfirmOpenEffect({
        currentThemeRef,
        themeMode,
      }),
    [themeMode],
  )

  useEffect(
    () =>
      runExitDelayEffect({
        exitConfirmOpenRef,
        confirmExit,
        setExitConfirmOpen,
        persistTheme,
      }),
    [confirmExit, persistTheme],
  )

  return {
    toggleThemeFollowsTerminal,
    toggleBorders,
    viewMenuItems,
    editedBuiltinViews,
    viewMenuOriginRef,
    openTranscriptViewMenu,
    closeTranscriptViewMenu,
    chooseTranscriptView,
    chooseCustomView,
    previewViewMenuItem,
    viewStudioKeyHandlerRef,
    openViewStudio,
    changeViewDraft,
    saveViewDraft,
    discardViewDraft,
    deleteViewDraft,
    chooseViewMenuItem,
    handleViewMenuKey,
    toggleLightweightWindows,
    confirmExit,
    requestExit,
    cancelExit,
    openModelPicker,
    applyModelPickerOption,
    switchComposerModel,
    setFastMode,
    applyModelPickerEffort,
    applyModelPickerPermission,
    closeCommandPalette,
    availablePaletteCommands,
  } as const
}

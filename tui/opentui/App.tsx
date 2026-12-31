/** @jsxImportSource @opentui/react */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { useDistinctState } from './useDistinctState'
import { markStartupReady } from './shell/startupReady'
import { useMouseHover } from './mouseHover'
import { RIGHT_PANEL_SURFACE_KINDS, surfaceKindLabel } from '../../lib/rightPanel'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { applyPluginSettings } from '../../lib/plugins/enablement'
import { readPluginSettingsFile } from '../../lib/plugins/settingsFile'
import { startSpacesBackground } from './spacesBackground'
import { SpacesController } from './spacesStore'
import { useWorkspaceState } from './workspaceContext'
import { SpacesManager } from './SpacesNavigation'
import { LIGHT_THEME } from '../theme'
import { windowBadgeSnapshot, type WindowBadges, type WindowAttention } from './windowAttention'
import { registerExtraTreeSitterParsers } from './treeSitterParsers'
import { startTuiMetricsLogger } from './metricsLogger'
import { useKeyboard, useTerminalDimensions } from '@opentui/react'
import './slotRegistrations'
import { PERF_LOG, PERF_LOG_PATH } from './app/perf'
import { registerViewSidePanelSurfaces } from '../viewSpec'
import { useEngineeringWorkspaceState } from './engineering/state'
import { InspectionHost } from './inspection'
import { KeptWorkspaces } from './KeptWorkspaces'
import { useWorkspaceShell } from './app/workspace/shell'
import { useSessionSelection } from './app/workspace/selection'
import { useInteractionState } from './app/workspace/interaction'
import { useWorkspaceLifecycle } from './app/workspace/lifecycle'
import { useAttentionState } from './app/workspace/attention'
import { useTranscriptModel } from './app/workspace/transcript'
import { useRailModel } from './app/workspace/rail'
import { useComposerModel } from './app/workspace/composer'
import { useWindowGeometry } from './app/workspace/geometry'
import { useReaderGeometry } from './app/workspace/reader'
import { useViewSettings } from './app/workspace/views'
import { useSessionActions } from './app/workspace/sessionActions'
import { useSessionCreation } from './app/workspace/creation'
import { useSidebarRows } from './app/workspace/sidebarRows'
import { useComposerSending } from './app/workspace/sending'
import { useReaderPosition } from './app/workspace/position'
import { usePresentation } from './app/workspace/presentation'
import { useWindowLayouts } from './app/workspace/layouts'
import { useSurfaceWindows } from './app/workspace/surfaces'
import { usePluginHost } from './app/workspace/pluginCommands'
import { useShellOverview } from './app/workspace/overview'
import { usePluginServices } from './app/workspace/services'
import { useWindowMoves } from './app/workspace/arrangement'
import { useWindowFocus } from './app/workspace/focus'
import { useKeyRouting } from './app/workspace/keys'
import { useWindowOverview } from './app/workspace/windowOverview'
import { useWindowRendering } from './app/workspace/rendering'
import { useWorkspaceLayout } from './app/workspace/layout'
import type { WorkspaceProps } from './app/workspace/types'
import type { Later } from './app/workspace/later'

// The View Studio's side-panel choices: every surface the panel can open, plugins' included.
registerViewSidePanelSurfaces(RIGHT_PANEL_SURFACE_KINDS.map((kind) => ({ kind, label: surfaceKindLabel(kind) })))
export { readRootRenderCount } from './app/perf'
export { TAB_SPINNER_FRAMES, IDLE_TICKER_PHRASES } from './app/chrome'
export { buildSyntaxStyle } from './app/transcriptStyle'
export { terminalSelectionCopyDestination, type TerminalSelectionCopyDestination } from './app/terminalSelection'
export { isPlainMarkdownParagraph, selectTranscriptCardVariants, type TranscriptCardSelectionVariants } from './app/TranscriptCard'
export { inlineSegmentActionAt, inlineSegmentIndexAt, renderInlineMarkdownSpans } from './app/inlineText'

// The plugin choice of this workspace, before the first frame offers any command.
applyPluginSettings(readPluginSettingsFile())

registerExtraTreeSitterParsers()
startTuiMetricsLogger()

if (PERF_LOG) {
  try {
    mkdirSync(dirname(PERF_LOG_PATH), { recursive: true })
  } catch {
    /* logging is best-effort */
  }
}

export default function OpenTuiApp({ startupCommand }: { startupCommand?: string } = {}) {
  const pendingStartupCommand = useRef(startupCommand)
  const [controller] = useDistinctState(() => new SpacesController())
  useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  useEffect(() => startSpacesBackground(controller), [controller])
  const space = controller.activeSpace()
  const workspace = controller.activeWorkspace()
  useEffect(() => {
    const save = () => {
      try {
        controller.flush()
      } catch {
        /* leave previous generation intact */
      }
    }
    process.on('exit', save)
    return () => {
      process.off('exit', save)
      save()
    }
  }, [controller])
  const { width, height } = useTerminalDimensions()
  const welcomeKey = useRef<((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => boolean) | null>(null)
  useKeyboard((key) => {
    if (!workspace) {
      if (welcomeKey.current?.(key)) key.preventDefault()
      key.stopPropagation()
    }
  })
  const [view] = useState(() => <WorkspaceSelection pendingStartupCommand={pendingStartupCommand} />)
  const contextValue = useMemo(
    () => (space && workspace ? { controller, runtime: controller.runtime(workspace), space } : null),
    [controller, workspace, space],
  )
  if (!space || !workspace || !contextValue)
    return (
      <box width={width} height={height}>
        <WelcomeMouseHover />
        <SpacesManager
          controller={controller}
          theme={LIGHT_THEME}
          width={width}
          height={height}
          onClose={() => {}}
          onKeyHandlerReady={(handler) => {
            welcomeKey.current = handler
          }}
        />
      </box>
    )
  return (
    <InspectionHost>
      <KeptWorkspaces id={workspace.id} value={contextValue}>
        {view}
      </KeptWorkspaces>
    </InspectionHost>
  )
}

function WelcomeMouseHover() {
  useEffect(markStartupReady, [])
  useMouseHover(LIGHT_THEME.text)
  return null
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
  useLayoutEffect(() => {
    committed.current = badges
  }, [badges])
  return (
    <WorkspaceView
      pendingStartupCommand={pendingStartupCommand}
      selectedSessionKey={selectedSessionKey}
      setSelectedSessionKeyState={setSelectedSessionKeyState}
      composerPaneTargetKey={composerPaneTargetKey}
      setComposerPaneTargetKey={setComposerPaneTargetKey}
      windowAttention={badges}
      setWindowAttention={setWindowAttention}
    />
  )
}

const WorkspaceView = React.memo(OpenTuiWorkspace)

/**
 * The workspace, one section at a time. Each section is a hook that owns one area, takes the sections it reads and
 * returns what later ones need. They run in this order on every render, so a new one goes after all it reads.
 *
 * `later` is for a callback that needs something from a section below its own: it is set where that is declared, and
 * is new each render, so work that waits still sees the render it began in.
 */
function OpenTuiWorkspace(props: WorkspaceProps) {
  const later = {} as Later
  const shell = useWorkspaceShell({ later })
  const selection = useSessionSelection({ props, shell, later })
  const interaction = useInteractionState({ props, shell, selection, later })
  const lifecycle = useWorkspaceLifecycle({ props, shell, selection, interaction })
  const attention = useAttentionState({ props, shell, selection, interaction, lifecycle, later })
  const transcript = useTranscriptModel({ shell, selection, interaction, lifecycle, attention })
  const rail = useRailModel({ props, shell, selection, interaction, lifecycle, attention, transcript, later })
  const composer = useComposerModel({ props, shell, selection, interaction, lifecycle, attention, transcript, rail, later })
  const geometry = useWindowGeometry({ props, shell, selection, interaction, lifecycle, attention, transcript, rail, composer, later })
  const reader = useReaderGeometry({ props, shell, selection, interaction, lifecycle, attention, transcript, rail, composer, geometry, later })
  const views = useViewSettings({ shell, selection, interaction, lifecycle, attention, reader, later })
  const sessionActions = useSessionActions({ props, shell, selection, interaction, lifecycle, attention, transcript, rail, composer, geometry, reader, later })
  const creation = useSessionCreation({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    attention,
    rail,
    composer,
    geometry,
    reader,
    views,
    sessionActions,
    later,
  })
  const sidebarRows = useSidebarRows({ shell, selection, interaction, lifecycle, attention, rail, reader, later })
  const sending = useComposerSending({ props, shell, selection, interaction, lifecycle, attention, composer, reader, views, sessionActions, creation, later })
  const position = useReaderPosition({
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
    sidebarRows,
    later,
  })
  const presentation = usePresentation({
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
  })
  const layouts = useWindowLayouts({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    attention,
    rail,
    composer,
    geometry,
    views,
    sessionActions,
    creation,
    sidebarRows,
    position,
    presentation,
    later,
  })
  const surfaces = useSurfaceWindows({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    rail,
    geometry,
    reader,
    views,
    sessionActions,
    position,
    presentation,
    layouts,
    later,
  })
  const pluginCommands = usePluginHost({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    attention,
    rail,
    composer,
    geometry,
    reader,
    sessionActions,
    creation,
    sending,
    position,
    presentation,
    layouts,
    later,
  })
  const overview = useShellOverview({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    attention,
    transcript,
    rail,
    composer,
    views,
    sessionActions,
    creation,
    position,
    presentation,
    pluginCommands,
    later,
  })
  const services = usePluginServices({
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
    views,
    sessionActions,
    creation,
    sidebarRows,
    position,
    presentation,
    layouts,
    surfaces,
    pluginCommands,
    overview,
    later,
  })
  const arrangement = useWindowMoves({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    rail,
    composer,
    geometry,
    reader,
    sessionActions,
    position,
    presentation,
    layouts,
    surfaces,
    services,
    later,
  })
  const focus = useWindowFocus({
    props,
    shell,
    selection,
    interaction,
    lifecycle,
    attention,
    composer,
    geometry,
    sessionActions,
    position,
    presentation,
    layouts,
    surfaces,
    pluginCommands,
    arrangement,
    later,
  })
  const keys = useKeyRouting({
    shell,
    selection,
    interaction,
    lifecycle,
    attention,
    transcript,
    rail,
    geometry,
    reader,
    views,
    sessionActions,
    creation,
    sending,
    position,
    presentation,
    layouts,
    surfaces,
    pluginCommands,
    arrangement,
    focus,
    later,
  })
  const windowOverview = useWindowOverview({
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
    views,
    sessionActions,
    creation,
    sidebarRows,
    sending,
    position,
    presentation,
    layouts,
    surfaces,
    pluginCommands,
    services,
    arrangement,
    focus,
    keys,
    later,
  })
  const rendering = useWindowRendering({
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
    presentation,
    layouts,
    surfaces,
    pluginCommands,
    services,
    arrangement,
    focus,
    windowOverview,
    later,
  })
  return useWorkspaceLayout({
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
    views,
    sessionActions,
    creation,
    sidebarRows,
    sending,
    position,
    presentation,
    layouts,
    surfaces,
    pluginCommands,
    overview,
    services,
    arrangement,
    focus,
    keys,
    windowOverview,
    rendering,
  })
}

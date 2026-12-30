/** @jsxImportSource @opentui/react */
import type { SyntaxStyle } from '@opentui/core'
import type { TuiThemePalette } from '../../../theme'
import { PluginSurfaceHost } from '../../shell/PluginSurfaceHost'
import { type TuiProvidedPluginServices } from '../../shell/pluginTypes'
import { getPluginSurface, type PluginSurfaceId } from '../../../../lib/plugins/catalog'
import { MODAL_CONTENT_Z_INDEX } from '../../layers'
import { type WindowSurfaceKind } from '../../windowSurfaceNames'
import { type ThreadedMessage } from '../../../../lib/threading'
import { type TuiDensity } from '../../../theme'
import { type TuiSessionDetail } from '../../../../lib/tui/service'
import { type Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { type WindowSurfaceId } from '../SplitTranscriptPane'

type PluginOverlayHostProps = {
  pluginOverlay: PluginSurfaceId | null
  pluginSessionFor: (surfaceId: PluginSurfaceId, slot?: WindowSurfaceId) => Session | null
  pluginSelectedDetail: { key: string | null; read: () => TuiSessionDetail | null }
  pluginLiveTranscript: { key: string | null; messages: ThreadedMessage[] }
  pluginOpenRequests: Partial<Record<PluginSurfaceId, { count: number; session: Session | null }>>
  density: TuiDensity
  showToolCalls: boolean
  splitPaneShouldYield: () => boolean
  scopedRepository?: { surface: PluginSurfaceId; cwd: string; launch?: import('../../../../lib/plugins/runLaunch').PluginRunLaunchService } | null
  gitRepoCwd: string
  gitSessionId: string | null
  pluginServicesFor: (surfaceId: PluginSurfaceId) => TuiProvidedPluginServices
  handoffBriefSyntaxStyle: SyntaxStyle
  editorInitialPath: string | null
  editorInitialLine: number | null
  checkpointFocusPrompt: { sessionId: string; text: string; timestamp?: string } | null
  runCommandForPlugin: (id: string) => boolean
  theme: TuiThemePalette
  composerAccentColor: string
  width: number
  height: number
  closePluginOverlay: () => void
  offerPopoverPlacement?: (kind: WindowSurfaceKind) => void
  registerPluginOverlayKeys: (handler: (key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean | void) => void
}

export function PluginOverlayHost(props: PluginOverlayHostProps) {
  const {
    pluginOverlay,
    pluginSessionFor,
    pluginSelectedDetail,
    pluginLiveTranscript,
    pluginOpenRequests,
    density,
    showToolCalls,
    splitPaneShouldYield,
    gitRepoCwd,
    gitSessionId,
    pluginServicesFor,
    handoffBriefSyntaxStyle,
    editorInitialPath,
    editorInitialLine,
    checkpointFocusPrompt,
    runCommandForPlugin,
    theme,
    composerAccentColor,
    width,
    height,
    closePluginOverlay,
    offerPopoverPlacement,
    registerPluginOverlayKeys,
  } = props
  if (!pluginOverlay) return null
  const scoped = props.scopedRepository?.surface === pluginOverlay ? props.scopedRepository : null
  const session = pluginSessionFor(pluginOverlay)
  const scrim = getPluginSurface(pluginOverlay).scrim
  const provided = pluginServicesFor(pluginOverlay)
  return (
    <PluginSurfaceHost
      surfaceId={pluginOverlay}
      placement="overlay"
      session={session}
      sessionKey={session ? sessionKey(session) : null}
      selected={pluginSelectedDetail}
      live={pluginLiveTranscript}
      request={pluginOpenRequests[pluginOverlay]?.count}
      density={density}
      showToolCalls={showToolCalls}
      shouldYield={splitPaneShouldYield}
      cwd={scoped?.cwd ?? gitRepoCwd}
      repositorySessionId={scoped ? null : gitSessionId}
      provided={scoped?.launch ? { ...provided, 'run-launch': scoped.launch } : provided}
      syntaxStyle={handoffBriefSyntaxStyle}
      path={editorInitialPath}
      line={editorInitialLine}
      turn={pluginOverlay === 'checkpoints' ? checkpointFocusPrompt : null}
      runCommand={runCommandForPlugin}
      theme={theme}
      accent={composerAccentColor}
      width={width}
      height={height}
      focused
      // A modal surface (`scrim` in its manifest) turns on the root's modal scrim, so it
      // must be mounted above that scrim, or the panel is dimmed with everything behind it.
      // It then needs no dimming layer of its own.
      zIndex={scrim ? MODAL_CONTENT_Z_INDEX : undefined}
      scrim={!scrim}
      onClose={closePluginOverlay}
      onDetach={!scoped && offerPopoverPlacement ? () => offerPopoverPlacement(pluginOverlay) : undefined}
      onKeyHandlerReady={registerPluginOverlayKeys}
    />
  )
}

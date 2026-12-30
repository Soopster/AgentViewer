/** @jsxImportSource @opentui/react */
import { steady } from '../../../lib/plugins/steady'
import { useOfferedServices } from './liveServices'
import { tuiInstructionsManager } from './instructionsManagerService'
import { TuiIconSetContext, useTuiPopupIconSet } from '../iconContext'
// Presents one plugin surface in an overlay or a window. The host owns what a
// plugin must not: loading its module, resolving its declared services for the
// target it was opened on, holding its scoped state, routing its keys, and
// containing its failures. A view that throws, or a module that fails to load,
// leaves a local Retry/Close view; the transcript and composer keep working.
import { tuiProjectMemory } from './projectMemoryService'
import { tuiCodeGraph } from './codeGraphService'
import { tuiCorrections } from './correctionsService'
import { tuiSkillsManager } from './skillsManagerService'
import { tuiAdaptiveUi } from './adaptiveUiService'
import { tuiPlanReview } from './planReviewService'
import { tuiTimeMachine } from './timeMachineService'
import { tuiProof } from './proofService'
import { tuiModelRuns } from './modelRunsService'
import { tuiSecondOpinion } from './secondOpinionService'
import { tuiAdvisor } from './advisorService'
import { tuiFocus } from './focusService'
import { tuiIde } from './ideService'
import { recordModDiagnostic } from '../../../lib/plugins/modDiagnostics'
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useScopedNotifications } from '../../../lib/plugins/useScopedNotifications'
import { RGBA } from '@opentui/core'
import type { Session } from '../../../lib/types'
import type { TuiSessionDetail } from '../../../lib/tui/service'
import { resolvePluginServices } from '../../../lib/plugins/activation'
import type { ThreadedMessage } from '../../../lib/threading'
import { getPluginSurface, type PluginSurfaceId } from '../../../lib/plugins/catalog'
import { pluginState, useScopedPluginState, type PluginStateStore } from '../../../lib/plugins/scopedState'
import { useDisabledPlugins } from '../../../lib/plugins/useDisabledPlugins'
import type { PluginPlacement, PluginServiceId, PluginTarget } from '../../../lib/plugins/types'
import type { TuiDensity, TuiThemePalette } from '../../theme'
import { usePinnedSessionDetail } from '../usePinnedSessionDetail'
import type { SyntaxStyle } from '@opentui/core'
import type { TuiPluginCapture, TuiPluginKeyHandler, TuiProvidedPluginServices, TuiPluginServices, TuiPluginView, TuiPluginViewProps } from './pluginTypes'
import { WorkspaceViewContext, WorkspaceVisitContext, useWorkspaceContext } from '../workspaceContext'
import { workspacePluginState } from '../windowViewState'
import { tuiPluginViews } from './pluginViews'
import { PopoverDetachButton } from '../dockedPopover'
import { dispatchRootKey, KeyDispatchProvider, KeyHints, type SyntheticKey } from '../mouseKeys'
import { AUTO_DETACH_BUTTON_ID, readOverlayDetachAnchor, type DetachAnchor } from './overlayDetach'

type KeyHandler = TuiPluginKeyHandler

// The layer overlay views draw at (popoverRootProps' zIndex), with their scrim
// just beneath. Below the root modal scrim, which dims for a blocking modal.
export const PLUGIN_OVERLAY_Z_INDEX = 50

const NO_SELECTION = { key: null, read: () => null } as const
const NO_LIVE_MESSAGES: readonly ThreadedMessage[] = []
const NEVER_YIELD = () => false

export type PluginSurfaceHostProps = {
  surfaceId: PluginSurfaceId
  placement: PluginPlacement
  /** The session the surface was opened for, resolved by the root. */
  session?: Session | null
  sessionKey?: string | null
  /** The root's loaded detail for the selected session, reused rather than re-read. */
  selected?: { key: string | null; read: () => TuiSessionDetail | null }
  /** The selected session's in-flight turn, which the transcript does not hold yet. */
  live?: { key: string | null; messages: readonly ThreadedMessage[] }
  /** Counts the root's requests to open this surface (PluginTarget.request). */
  request?: number
  density?: TuiDensity
  showToolCalls?: boolean
  shouldYield?: () => boolean
  /** The repository a `pin: 'cwd'` surface was opened on, and the session scoping it. */
  cwd?: string | null
  repositorySessionId?: string | null
  repositoryLabel?: string
  /** A file the surface opens on, 1-based line or null (its target). */
  path?: string | null
  line?: number | null
  /** An agent turn the surface opens on (its target). */
  turn?: PluginTarget['turn']
  /** An overlay's dimming layer; off when the host draws its own modal scrim. */
  scrim?: boolean
  /** Service values the host offers; a view receives the ones its surface declares. */
  provided?: TuiProvidedPluginServices
  theme: TuiThemePalette
  /** Accent for titles and selection; the theme's cyan when absent. */
  accent?: string
  syntaxStyle?: SyntaxStyle | null
  width: number
  height: number
  focused: boolean
  /** An overlay's layer, for one opened above another overlay. */
  zIndex?: number
  onClose: () => void
  onDetach?: () => void
  onKeyHandlerReady: (handler: KeyHandler) => void
  onCaptureChange?: (capture: TuiPluginCapture) => void
  runCommand?: (commandId: string) => boolean
  /** Test seams. */
  registry?: Pick<typeof tuiPluginViews, 'load' | 'peek'>
  store?: PluginStateStore
}

/** One instance per pin: an overlay and the window it becomes share state. */
export function pluginInstanceId(surfaceId: string, sessionKey: string | null, cwd: string | null = null, path: string | null = null): string {
  const pin = getPluginSurface(surfaceId as PluginSurfaceId).pin
  if (pin === 'session' && sessionKey) return `${surfaceId}:${sessionKey}`
  if (pin === 'cwd' && cwd) return `${surfaceId}:${cwd}`
  if (pin === 'path' && path) return `${surfaceId}:${cwd ?? ''}:${path}`
  return surfaceId
}

class PluginErrorBoundary extends React.Component<{ onError: (error: Error) => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    this.props.onError(error)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function PluginSurface(props: PluginSurfaceHostProps) {
  const visit = useContext(WorkspaceVisitContext)
  const disabled = useDisabledPlugins().has(getPluginSurface(props.surfaceId).pluginId)
  const popupIcons = useTuiPopupIconSet()
  // Keyed by surface: an overlay host handed a different surface (one view's
  // command opening another's) must load that view, not keep the last one. So must one whose workspace was away.
  return (
    <TuiIconSetContext.Provider value={popupIcons}>
      {disabled ? <DisabledPluginSurface {...props} /> : <ActivePluginSurface key={`${props.surfaceId}:${visit}`} {...props} />}
    </TuiIconSetContext.Provider>
  )
}

/** Mounted by the root and by every window, whose callbacks are new on each of their renders: without this an
 *  open view was rendered whole whenever anything else in the app changed. */
export const PluginSurfaceHost = steady(PluginSurface, ['onClose', 'onDetach', 'onKeyHandlerReady', 'onCaptureChange', 'runCommand', 'shouldYield'])

// A window, panel tab or saved layout can outlive the choice to turn its plugin
// off; it says so, and loads nothing.
function DisabledPluginSurface({ surfaceId, theme, onClose, onKeyHandlerReady }: PluginSurfaceHostProps) {
  const surface = getPluginSurface(surfaceId)
  useEffect(() => {
    onKeyHandlerReady((key) => {
      if (key.name === 'escape' || key.sequence === 'q') onClose()
      return true
    })
  }, [onKeyHandlerReady, onClose])
  return (
    <box id={`plugin-disabled:${surfaceId}`} flexDirection="column" paddingX={1}>
      <text fg={theme.muted}>{surface.title.slice(2)} is turned off.</text>
      <box flexDirection="row">
        <text fg={theme.dim} wrapMode="none">
          {'Turn it on from Plugins in the ⌃K palette · '}
        </text>
        <KeyHints hint="esc close" theme={theme} />
      </box>
    </box>
  )
}

function ActivePluginSurface(props: PluginSurfaceHostProps) {
  const { surfaceId, placement, theme, width, height, onClose, onKeyHandlerReady } = props
  const session = props.session ?? null
  const sessionKey = props.sessionKey ?? null
  const selected = props.selected ?? NO_SELECTION
  const registry = props.registry ?? tuiPluginViews
  const workspace = useWorkspaceContext()
  const owner = useContext(WorkspaceViewContext)
  const store = props.store ?? (workspace ? workspacePluginState(workspace.runtime) : pluginState)
  const surface = getPluginSurface(surfaceId)
  const cwd = props.cwd ?? null
  const pinnedId = pluginInstanceId(surfaceId, sessionKey, cwd, props.path ?? null)
  const instanceId = workspace ? `${owner}:${pinnedId}` : pinnedId
  const zIndex = props.zIndex ?? PLUGIN_OVERLAY_Z_INDEX

  const [attempt, setAttempt] = useState(0)
  const [loadFailure, setFailure] = useState<Error | null>(null)
  const [View, setView] = useState<TuiPluginView | null>(() => registry.peek(surface.pluginId)?.views[surfaceId] ?? null)

  useEffect(() => store.hold(surface.pluginId, instanceId), [store, surface.pluginId, instanceId])

  // Services are resolved for the target, never for whatever is selected now.
  const wantsTranscript = surface.services.includes('session-transcript')
  const selectedDetail = wantsTranscript && sessionKey && sessionKey === selected.key ? selected.read() : null
  const pinned = usePinnedSessionDetail(
    wantsTranscript && !loadFailure && !selectedDetail ? session : null,
    props.density ?? 'balanced',
    props.showToolCalls ?? true,
    props.shouldYield ?? NEVER_YIELD,
  )
  const transcript = selectedDetail ?? pinned.detail
  const transcriptStatus = selectedDetail ? 'ready' : pinned.status
  const wants = (service: PluginServiceId) => surface.services.includes(service) || (surface.optionalServices?.includes(service) ?? false)
  const repositoryCwd = cwd ?? process.cwd()
  const { repositorySessionId = null, repositoryLabel, provided } = props
  // Only a surface that declares them follows these, so a streaming turn or a
  // selection change does not re-render every other open view.
  const targetSession = wants('session') ? session : null
  const liveMessages = wants('live-transcript') && sessionKey && props.live?.key === sessionKey ? props.live.messages : NO_LIVE_MESSAGES
  const notifications = useScopedNotifications('tui', instanceId)
  const offered = useOfferedServices(provided, (id) => wants(id as PluginServiceId))
  const resolved = useMemo(() => {
    return resolvePluginServices<TuiPluginServices>(surface, {
      notifications,
      'time-machine': tuiTimeMachine,
      'instructions-manager': tuiInstructionsManager,
      'project-memory': tuiProjectMemory,
      'code-graph': tuiCodeGraph,
      corrections: tuiCorrections,
      'skills-manager': tuiSkillsManager,
      'adaptive-ui': tuiAdaptiveUi,
      'plan-review': tuiPlanReview,
      proof: tuiProof,
      'model-runs': tuiModelRuns,
      'second-opinion': tuiSecondOpinion,
      advisor: tuiAdvisor,
      'focus-mode': tuiFocus,
      'open-in-ide': tuiIde,
      ...offered,
      ...(wantsTranscript ? { 'session-transcript': { detail: transcript, status: transcriptStatus } } : {}),
      ...(wants('repository')
        ? { repository: { cwd: repositoryCwd, sessionId: repositorySessionId, ...(repositoryLabel ? { label: repositoryLabel } : {}) } }
        : {}),
      ...(wants('session') ? { session: { session: targetSession } } : {}),
      ...(wants('live-transcript') ? { 'live-transcript': { messages: liveMessages } } : {}),
    })
    // `wants` reads only the surface, which `surfaceId` names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    surfaceId,
    wantsTranscript,
    transcript,
    transcriptStatus,
    repositoryCwd,
    repositorySessionId,
    repositoryLabel,
    offered,
    targetSession,
    liveMessages,
    notifications,
  ])

  const { services } = resolved
  const failure = loadFailure ?? resolved.error
  useEffect(() => {
    if (failure) recordModDiagnostic(surface.pluginId, `surface:${surfaceId}`, failure)
  }, [failure, surface.pluginId, surfaceId])
  useEffect(() => {
    if (View || resolved.error) return undefined
    let live = true
    registry.load(surface.pluginId).then(
      (module) => {
        if (live) setView(() => module.views[surfaceId]!)
      },
      (error: unknown) => {
        if (live) setFailure(error instanceof Error ? error : new Error(String(error)))
      },
    )
    return () => {
      live = false
    }
  }, [View, attempt, registry, surface.pluginId, surfaceId, resolved.error])
  const viewKeys = useRef<KeyHandler | null>(null)
  const retry = useCallback(() => {
    setFailure(null)
    setView(null)
    setAttempt((value) => value + 1)
  }, [])
  const failed = useRef(false)
  useLayoutEffect(() => {
    failed.current = failure !== null
  }, [failure])
  const hostKeys = useCallback(
    (key: Parameters<KeyHandler>[0]) => {
      if (failed.current) {
        if (key.name === 'escape' || key.sequence === 'q') onClose()
        else if (key.sequence === 'r') retry()
        return true
      }
      if (key.name === 'escape' && !viewKeys.current) {
        onClose()
        return true
      }
      return viewKeys.current?.(key)
    },
    [onClose, retry],
  )
  useEffect(() => {
    onKeyHandlerReady(hostKeys)
  }, [onKeyHandlerReady, hostKeys])
  // A click on a hint or tab in this view is that view's keystroke, even in an unfocused window.
  const dispatchKey = useCallback(
    (key: SyntheticKey) => {
      // A key the view declines is the host's, as a typed one would be (only a window's reaches the root).
      if (hostKeys(key as Parameters<KeyHandler>[0]) === false && placement !== 'overlay') dispatchRootKey(key)
    },
    [hostKeys, placement],
  )
  // A failed or unmounted view holds no input.
  const { onCaptureChange } = props
  const setCapture = useCallback(
    (capture: TuiPluginCapture) => {
      onCaptureChange?.(capture)
    },
    [onCaptureChange],
  )
  useEffect(() => {
    if (failure) onCaptureChange?.(false)
  }, [failure, onCaptureChange])
  useEffect(
    () => () => {
      onCaptureChange?.(false)
    },
    [onCaptureChange],
  )
  const { runCommand: hostRunCommand } = props
  const runCommand = useCallback((commandId: string) => hostRunCommand?.(commandId) ?? false, [hostRunCommand])

  const filePath = props.path ?? null
  const fileLine = props.line ?? null
  const request = props.request ?? 0
  const turn = props.turn ?? null
  const target = useMemo<PluginTarget>(
    () => ({ sessionKey, cwd: surface.pin === 'cwd' ? repositoryCwd : null, path: filePath, line: fileLine, request, turn }),
    [sessionKey, surface.pin, repositoryCwd, filePath, fileLine, request, turn],
  )
  const useState_ = useCallback(
    <T,>(name: string, initial: T) =>
      // Called from the view's render as a hook; the identity is stable per instance.
      // eslint-disable-next-line react-hooks/rules-of-hooks
      useScopedPluginState(store, surface.pluginId, instanceId, name, initial),
    [store, surface.pluginId, instanceId],
  )
  const onDispose = useCallback((cleanup: () => void) => store.onDispose(surface.pluginId, instanceId, cleanup), [store, surface.pluginId, instanceId])
  const registerKeys = useCallback((handler: KeyHandler | null) => {
    viewKeys.current = handler
  }, [])

  const overlay = placement === 'overlay'
  const { onDetach } = props
  // Every popover can become a window. A view that draws its own `⧉ window` button keeps it; any other
  // gets one on its top border, found from where it laid itself out, so a new plugin needs no code for it.
  const offersWindow = overlay && Boolean(onDetach) && surface.placements.includes('window') && !services['directory-picker']
  const frame = useRef<unknown>(null)
  const [anchor, setAnchor] = useState<DetachAnchor | null>(null)
  useEffect(() => {
    if (!offersWindow) {
      setAnchor(null)
      return
    }
    const read = () =>
      setAnchor((previous) => {
        const next = readOverlayDetachAnchor(frame.current)
        return previous?.left === next?.left && previous?.top === next?.top && previous?.width === next?.width ? previous : next
      })
    const first = setTimeout(read, 0)
    const timer = setInterval(read, 400)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [offersWindow, width, height, attempt])
  const scrim =
    overlay && props.scrim !== false ? (
      <box position="absolute" top={0} left={0} width={width} height={height} backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)} zIndex={zIndex - 1} />
    ) : null

  if (failure) {
    const boxWidth = overlay ? Math.min(width - 4, 72) : width
    return (
      <>
        {scrim}
        <box
          {...(overlay
            ? {
                position: 'absolute' as const,
                top: Math.max(1, Math.floor(height / 3)),
                left: Math.max(0, Math.floor((width - boxWidth) / 2)),
                zIndex,
                border: true,
                borderColor: theme.red,
                title: ` ${surface.title} `,
              }
            : {})}
          id={`plugin-failure:${surfaceId}`}
          width={boxWidth}
          flexDirection="column"
          paddingX={1}
          backgroundColor={theme.bg}
        >
          <text fg={theme.red} wrapMode="word">
            {surface.title.slice(2)} stopped: {failure.message}
          </text>
          <KeyHints hint="r retry · esc close" theme={theme} fg={theme.muted} onKey={dispatchKey} />
        </box>
      </>
    )
  }
  if (!View) return scrim
  // OpenTUI's JSX yields ReactNode; React renders any function component.
  const Component = steady(View as unknown as (props: TuiPluginViewProps) => React.ReactElement | null, ['close', 'detach'])
  const viewProps: TuiPluginViewProps = {
    pluginId: surface.pluginId,
    surfaceId,
    instanceId,
    placement,
    target,
    services,
    theme,
    accent: props.accent ?? theme.cyan,
    syntaxStyle: props.syntaxStyle ?? null,
    width,
    height,
    focused: props.focused,
    zIndex,
    useState: useState_,
    onDispose,
    registerKeys,
    setCapture,
    runCommand,
    close: onClose,
    ...(offersWindow && onDetach ? { detach: onDetach } : {}),
  }
  const detach =
    offersWindow && anchor && onDetach ? (
      <box position="absolute" top={anchor.top} left={anchor.left} width={anchor.width} height={1} zIndex={zIndex + 1}>
        <PopoverDetachButton id={AUTO_DETACH_BUTTON_ID} theme={theme} inside onPress={onDetach} />
      </box>
    ) : null
  return (
    <>
      {scrim}
      {offersWindow ? (
        // Same origin and layer as before; only here so the view's frame can be measured.
        <box ref={frame as never} id={`plugin-overlay-frame:${surfaceId}`} position="absolute" top={0} left={0} width={width} height={height} zIndex={zIndex}>
          <KeyDispatchProvider dispatch={dispatchKey}>
            <PluginErrorBoundary key={attempt} onError={setFailure}>
              <Component {...viewProps} />
            </PluginErrorBoundary>
          </KeyDispatchProvider>
          {detach}
        </box>
      ) : (
        <KeyDispatchProvider dispatch={dispatchKey}>
          <PluginErrorBoundary key={attempt} onError={setFailure}>
            <Component {...viewProps} />
          </PluginErrorBoundary>
        </KeyDispatchProvider>
      )}
    </>
  )
}

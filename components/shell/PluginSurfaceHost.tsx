'use client'
import { steady } from '../../lib/plugins/steady'
import { webInstructionsManager } from './instructionsManagerService'

import { trackModSurface, focusModSurface } from '../../lib/plugins/modSurfaces'
import { recordModDiagnostic } from '../../lib/plugins/modDiagnostics'
import { useScopedNotifications } from '../../lib/plugins/useScopedNotifications'
import { webRunLaunch } from './runLaunchService'
import { webPlaybooks } from './playbooksService'
import { webDailySummary } from './dailySummaryService'
import { webLineCost } from './lineCostService'
import { webArchive, webSessionExport } from './archiveService'
import { webPanels } from './panelService'
import { webComprehension } from './comprehensionService'
import { webMultiplayer } from './multiplayerService'
import { webWhatsNew } from './whatsNewService'
import { webHandoff } from './handoffService'
import { webProjectMemory } from './projectMemoryService'
import { webCodeGraph } from './codeGraphService'
import { webCorrections } from './correctionsService'
import { webSkillsManager } from './skillsManagerService'
import { webAdaptiveUi } from './adaptiveUiService'
import { webPlanReview } from './planReviewService'
import { webProof } from './proofService'
import { webModelRuns } from './modelRunsService'
import { webSecondOpinion } from './secondOpinionService'
import { webAdvisor } from './advisorService'
import { webFocus } from './focusService'
import { webIde } from './ideService'
import { webTimeMachine } from './timeMachineService'
import { webCheckpoints } from './checkpointsService'
import { webSessionInsights } from './sessionInsightsService'
import { webSubagentTranscripts } from './subagentsService'
import { webBookmarks } from './bookmarksService'
import { webSchedules } from './schedulesService'
import { webBeads } from './beadsService'
import { webProjects } from './projectsService'
import { webChiefOfStaff } from './chiefOfStaffService'
import { webPstack } from './pstackService'
import { webMattSkills } from './mattSkillsService'
import { webSpecKit } from './specKitService'
import { webCompound } from './compoundService'

// Presents one plugin surface on the web. Loads the plugin's chunk on first
// open, holds its scoped state, and contains its failures: a plugin that fails
// to load or throws while rendering shows a local Retry/Close card, and the
// transcript and composer around it keep working.
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { resolvePluginServices } from '@/lib/plugins/activation'
import { getPluginSurface, type PluginSurfaceId } from '@/lib/plugins/catalog'
import { pluginState, useScopedPluginState, type PluginStateStore } from '@/lib/plugins/scopedState'
import { useDisabledPlugins } from '@/lib/plugins/useDisabledPlugins'
import type { PluginPlacement } from '@/lib/plugins/types'
import type { WebPluginServices, WebPluginView, WebPluginViewProps } from './pluginTypes'
import { webMessaging } from './messagingService'
import { webSessionDiagnostics } from './sessionDiagnostics'
import { webPluginViews } from './pluginViews'

type Props = {
  ownerId?: string
  surfaceId: PluginSurfaceId
  placement: PluginPlacement
  sessionKey: string | null
  /** The repository a `pin: 'cwd'` surface was opened on. */
  cwd?: string | null
  /** The file a `pin: 'path'` surface was opened on. */
  path?: string | null
  services: WebPluginServices
  onClose: () => void
  registry?: Pick<typeof webPluginViews, 'load' | 'peek'>
  store?: PluginStateStore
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

export default function PluginSurfaceHost(props: Props) {
  const localOwner = useId()
  useEffect(() => trackModSurface(localOwner, props.surfaceId, props.placement), [localOwner, props.surfaceId, props.placement])
  const surface = getPluginSurface(props.surfaceId)
  if (useDisabledPlugins().has(surface.pluginId)) {
    // A panel tab or layout can outlive the choice to turn its plugin off; it says so and loads nothing.
    return (
      <div data-plugin-disabled={props.surfaceId} style={{ padding: 16, fontSize: 13, color: 'var(--text-2)' }}>
        {surface.title.slice(2)} is turned off. Turn it on from Plugins in the command palette.{' '}
        <button
          type="button"
          onClick={props.onClose}
          style={{ textDecoration: 'underline', background: 'none', border: 0, color: 'inherit', cursor: 'pointer' }}
        >
          Close
        </button>
      </div>
    )
  }
  return (
    <div style={{ display: 'contents' }} onFocusCapture={() => focusModSurface(props.surfaceId)} onPointerDownCapture={() => focusModSurface(props.surfaceId)}>
      <ActivePluginSurface key={props.surfaceId} {...props} ownerId={props.ownerId ?? localOwner} />
    </div>
  )
}

function ActivePluginSurface({
  ownerId,
  surfaceId,
  placement,
  sessionKey,
  cwd,
  path,
  services: offered,
  onClose,
  registry = webPluginViews,
  store = pluginState,
}: Props) {
  const surface = getPluginSurface(surfaceId)
  const targetId =
    surface.pin === 'session' && sessionKey
      ? `${surfaceId}:${sessionKey}`
      : surface.pin === 'cwd' && cwd
        ? `${surfaceId}:${cwd}`
        : surface.pin === 'path' && path
          ? `${surfaceId}:${path}`
          : surfaceId
  const instanceId = `${ownerId}:${targetId}`
  const [attempt, setAttempt] = useState(0)
  const [loadFailure, setFailure] = useState<Error | null>(null)
  const [View, setView] = useState<WebPluginView | null>(() => registry.peek(surface.pluginId)?.views[surfaceId] ?? null)
  const notifications = useScopedNotifications('web', instanceId)
  const resolved = useMemo(
    () =>
      resolvePluginServices(surface, {
        notifications,
        projects: webProjects,
        pstack: webPstack,
        'matt-skills': webMattSkills,
        'spec-kit': webSpecKit,
        compound: webCompound,
        'run-launch': webRunLaunch,
        playbooks: webPlaybooks,
        'daily-summary': webDailySummary,
        'line-cost': webLineCost,
        archive: webArchive,
        panels: webPanels,
        'session-export': webSessionExport,
        comprehension: webComprehension,
        multiplayer: webMultiplayer,
        'whats-new': webWhatsNew,
        handoff: webHandoff,
        'instructions-manager': webInstructionsManager,
        'project-memory': webProjectMemory,
        'code-graph': webCodeGraph,
        corrections: webCorrections,
        'skills-manager': webSkillsManager,
        'adaptive-ui': webAdaptiveUi,
        'plan-review': webPlanReview,
        proof: webProof,
        'model-runs': webModelRuns,
        'second-opinion': webSecondOpinion,
        advisor: webAdvisor,
        'focus-mode': webFocus,
        'open-in-ide': webIde,
        'time-machine': webTimeMachine,
        checkpoints: webCheckpoints,
        'session-insights': webSessionInsights,
        'subagent-transcript': webSubagentTranscripts,
        bookmarks: webBookmarks,
        schedules: webSchedules,
        'chief-of-staff': webChiefOfStaff,
        beads: webBeads,
        messaging: webMessaging,
        'session-diagnostics': webSessionDiagnostics,
        ...offered,
      }),
    [surface, offered, notifications],
  )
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
  useEffect(() => store.hold(surface.pluginId, instanceId), [store, surface.pluginId, instanceId])

  const target = useMemo(() => ({ sessionKey, cwd: cwd ?? null, path: path ?? null }), [sessionKey, cwd, path])
  const useState_ = useCallback(
    <T,>(name: string, initial: T) =>
      // eslint-disable-next-line react-hooks/rules-of-hooks
      useScopedPluginState(store, surface.pluginId, instanceId, name, initial),
    [store, surface.pluginId, instanceId],
  )
  const onDispose = useCallback((cleanup: () => void) => store.onDispose(surface.pluginId, instanceId, cleanup), [store, surface.pluginId, instanceId])
  const retry = () => {
    setFailure(null)
    setView(null)
    setAttempt((value) => value + 1)
  }

  if (failure) {
    return (
      <div
        role="alertdialog"
        aria-label={`${surface.title.slice(2)} failed`}
        data-plugin-failure={surfaceId}
        style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.35)' }}
      >
        <div
          style={{
            background: 'var(--bg-2, var(--bg))',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '16px 18px',
            maxWidth: 420,
            color: 'var(--text)',
            fontSize: 13,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 6 }}>{surface.title.slice(2)} stopped</div>
          <div style={{ color: 'var(--text-2)', marginBottom: 12, wordBreak: 'break-word' }}>{failure.message}</div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose}>
              Close
            </button>
            <button type="button" onClick={retry}>
              Retry
            </button>
          </div>
        </div>
      </div>
    )
  }
  if (!View) return null
  const props: WebPluginViewProps = {
    pluginId: surface.pluginId,
    surfaceId,
    instanceId,
    placement,
    target,
    services,
    useState: useState_,
    onDispose,
    close: onClose,
  }
  const Component = steady(View, ['close'])
  return (
    <PluginErrorBoundary key={attempt} onError={setFailure}>
      <Component {...props} />
    </PluginErrorBoundary>
  )
}

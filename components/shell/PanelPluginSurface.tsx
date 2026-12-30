import dynamic from 'next/dynamic'
import { useCallback, useMemo } from 'react'
import { getPluginSurface, isPluginPanelSurfaceId, type PluginPanelSurfaceId } from '@/lib/plugins/catalog'
import { useObservedTranscripts } from '@/lib/plugins/observedTranscripts'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { type RightPanelSurface } from '@/lib/rightPanel'
import type { SessionMessage } from '@/lib/types'
import type { WebPluginServices } from './pluginTypes'

const PluginSurfaceHost = dynamic(() => import('./PluginSurfaceHost'), { ssr: false })

type Props = {
  surface: RightPanelSurface
  repositoryServices: WebPluginServices | null
  contextServices: WebPluginServices
  coordinationServices: WebPluginServices
  sessionMessages: SessionMessage[]
  unavailableHint?: string
  onClose: (id: string) => void
  onBrowserNavigate: (id: string, url: string) => void
}

/** The panel adapter supplies capabilities; the shared host owns plugin state,
 * loading, failure boundaries, focus, and window treatment. */
export function PanelPluginSurface({
  surface,
  repositoryServices,
  contextServices,
  coordinationServices,
  sessionMessages,
  unavailableHint,
  onClose,
  onBrowserNavigate,
}: Props) {
  const close = useCallback(() => onClose(surface.id), [onClose, surface.id])
  const services = useMemo(
    () => ({
      ...repositoryServices,
      ...contextServices,
      composer: { ...repositoryServices?.composer, ...contextServices.composer },
    }),
    [repositoryServices, contextServices],
  )
  if (unavailableHint) return <p style={{ padding: 16, color: 'var(--text-2)' }}>{unavailableHint}</p>
  switch (surface.kind) {
    case 'browser':
      return (
        <PluginSurfaceHost
          surfaceId="browser"
          placement="panel"
          sessionKey={null}
          onClose={close}
          services={{
            ...contextServices,
            'browser-location': { url: surface.url ?? null, navigate: (url) => onBrowserNavigate(surface.id, url) },
          }}
        />
      )
    case 'terminal':
      return <PluginSurfaceHost surfaceId="terminal" placement="panel" sessionKey={null} services={contextServices} onClose={close} />
    case 'agents':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0, overflow: 'auto' }}>
          <PluginSurfaceHost surfaceId="coordination" placement="panel" sessionKey={null} services={coordinationServices} onClose={close} />
        </div>
      )
  }
  if (!isPluginPanelSurfaceId(surface.kind)) return null
  const spec = getPluginSurface(surface.kind)
  const session = services.session?.session
  const sessionKey = session ? sessionIdentityKey(session) : null
  const target = { surfaceId: surface.kind, sessionKey, cwd: services.repository?.cwd, services, onClose: close }
  if (sessionKey && (spec.services.includes('session-transcript') || spec.optionalServices?.includes('session-transcript'))) {
    return <TranscriptPanelSurface {...target} sessionKey={sessionKey} messages={sessionMessages} />
  }
  return <PluginSurfaceHost {...target} placement="panel" />
}

function TranscriptPanelSurface({
  messages,
  ...target
}: {
  surfaceId: PluginPanelSurfaceId
  sessionKey: string
  cwd?: string
  services: WebPluginServices
  onClose: () => void
  messages: SessionMessage[]
}) {
  const observed = useObservedTranscripts('web').find((entry) => sessionIdentityKey(entry.target) === target.sessionKey)
  const persisted = observed?.persisted
  const live = observed?.live
  const services = useMemo(
    () => ({
      ...target.services,
      'session-transcript': { info: null, rawMessages: messages, threadedMessages: persisted ? [...persisted] : [] },
      'live-transcript': live,
    }),
    [target.services, messages, persisted, live],
  )
  return <PluginSurfaceHost {...target} placement="panel" services={services} />
}

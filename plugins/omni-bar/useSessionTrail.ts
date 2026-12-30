import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { PluginShellOverview } from '../../lib/plugins/shellOverview'
import type { OmniLayout } from './layout'
import type { OmniNavState } from './model'
import { sessionTrail, TRAIL_SETTLE_MS } from './navigation'

/** The bar records visits (even with its arrows off, so turning them on has somewhere to go) and says which way it can step. */
export function useSessionTrail(overview: PluginShellOverview | undefined, layout: OmniLayout): OmniNavState {
  useSyncExternalStore(sessionTrail.subscribe, sessionTrail.version, sessionTrail.version)
  const currentKey = overview?.snapshot.sessionKey ?? null
  // Read at fire time: a running turn rebuilds the overview often, which must not restart the clock.
  const read = useRef(overview?.currentSession)
  read.current = overview?.currentSession
  const known = Boolean(overview?.currentSession)
  useEffect(() => {
    if (!currentKey || !known) return undefined
    const timer = setTimeout(() => {
      const session = read.current?.()
      if (session?.key === currentKey) sessionTrail.visit(session)
    }, TRAIL_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [currentKey, known])
  if (!layout.some((item) => item.id === 'history' && item.enabled)) return { back: false, forward: false }
  return { back: sessionTrail.can(-1, currentKey), forward: sessionTrail.can(1, currentKey) }
}

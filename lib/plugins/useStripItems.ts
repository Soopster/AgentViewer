// The enabled plugins' strip readings, for a composer strip. Readings are
// compared before they are stored, so a source that re-emits the same text does
// not re-render its host.
import { useEffect, useMemo, useRef } from 'react'
import { useSteadyState } from './steady'
import { allPluginManifests } from './catalog'
import { useDisabledPlugins } from './useDisabledPlugins'
import { watchBundled, type BarItemContext, type BarItemReading } from './barItems'
import { stripItemPlugins } from './stripItemLoaders'
import { buildStripItemEntries, listStripItemSpecs, sameReading, stripItemKey, type StripItemEntry, type StripItemSpecRef } from './stripItems'
import type { PluginRenderer } from './types'

const NONE: StripItemEntry[] = []

export function useStripItems(
  renderer: PluginRenderer,
  cwd: string,
  sessionKey: string | null,
  services: BarItemContext['services'],
  active: boolean,
): StripItemEntry[] {
  const disabled = useDisabledPlugins()
  const specs = useMemo(() => listStripItemSpecs(allPluginManifests(), renderer, disabled), [renderer, disabled])
  const groups = useMemo(
    () => ({
      app: specs.filter((spec) => spec.scope === 'app'),
      session: specs.filter((spec) => spec.scope !== 'app'),
    }),
    [specs],
  )
  const app = useReadings(groups.app, '', null, services, active)
  const session = useReadings(groups.session, cwd, sessionKey, services, active)
  return useMemo(() => (active && specs.length ? buildStripItemEntries(specs, { ...app, ...session }) : NONE), [active, specs, app, session])
}

// Keep independent cleanup and readings so changing session never clears
// an app-wide countdown or restarts its service request.
function useReadings(specs: StripItemSpecRef[], cwd: string, sessionKey: string | null, services: BarItemContext['services'], active: boolean) {
  const latest = useRef(services)
  latest.current = services
  const [readings, setReadings] = useSteadyState<Record<string, BarItemReading | undefined>>({})
  useEffect(() => {
    if (!active || specs.length === 0) return
    const stops = specs.map((spec) => {
      const key = stripItemKey(spec.pluginId, spec.id)
      return watchBundled(
        stripItemPlugins,
        spec.pluginId,
        spec.id,
        () => ({
          cwd,
          sessionKey,
          get services() {
            return latest.current
          },
        }),
        (reading) => {
          setReadings((current) => {
            if (sameReading(current[key], reading ?? undefined)) return current
            const next = { ...current }
            if (reading) next[key] = reading
            else delete next[key]
            return next
          })
        },
      )
    })
    return () => {
      for (const stop of stops) stop()
      setReadings((current) => (Object.keys(current).length ? {} : current))
    }
  }, [specs, cwd, sessionKey, active])
  return readings
}

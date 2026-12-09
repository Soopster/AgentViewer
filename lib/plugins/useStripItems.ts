// The enabled plugins' strip readings, for a composer strip. Readings are
// compared before they are stored, so a source that re-emits the same text does
// not re-render its host.
import { useEffect, useMemo, useRef, useState } from 'react'
import { allPluginManifests } from './catalog'
import { useDisabledPlugins } from './useDisabledPlugins'
import { watchBundled, type BarItemContext, type BarItemReading } from './barItems'
import { stripItemPlugins } from './stripItemLoaders'
import { buildStripItemEntries, listStripItemSpecs, sameReading, stripItemKey, type StripItemEntry } from './stripItems'
import type { PluginRenderer } from './types'

const NONE: StripItemEntry[] = []

export function useStripItems(renderer: PluginRenderer, cwd: string, sessionKey: string | null, services: BarItemContext['services'], active: boolean): StripItemEntry[] {
  const disabled = useDisabledPlugins()
  const specs = useMemo(() => listStripItemSpecs(allPluginManifests(), renderer, disabled), [renderer, disabled])
  const latest = useRef(services)
  latest.current = services
  const [readings, setReadings] = useState<Record<string, BarItemReading | undefined>>({})
  useEffect(() => {
    if (!active || specs.length === 0) return
    const stops = specs.map(spec => {
      const key = stripItemKey(spec.pluginId, spec.id)
      return watchBundled(stripItemPlugins, spec.pluginId, spec.id, () => ({ cwd, sessionKey, get services() { return latest.current } }), reading => {
        setReadings(current => {
          if (sameReading(current[key], reading ?? undefined)) return current
          const next = { ...current }
          if (reading) next[key] = reading
          else delete next[key]
          return next
        })
      })
    })
    return () => { for (const stop of stops) stop(); setReadings(current => Object.keys(current).length ? {} : current) }
  }, [specs, cwd, sessionKey, active])
  return useMemo(() => active && specs.length ? buildStripItemEntries(specs, readings) : NONE, [active, specs, readings])
}

// The enabled plugins' and mods' bar items, for a host's shell overview.
import { useMemo, useRef, useSyncExternalStore } from 'react'
import { allPluginManifests, localPluginsVersion, subscribeLocalPlugins } from './catalog'
import { useDisabledPlugins } from './useDisabledPlugins'
import { listBarItems, type BarItemContext, type ShellOverviewBarItem } from './barItems'
import { barItemPlugins } from './barItemLoaders'
import type { PluginRenderer } from './types'

export function useBarItems(renderer: PluginRenderer, cwd: string, sessionKey: string | null, services: BarItemContext['services'], runCommand: (id: string) => void): ShellOverviewBarItem[] {
  const disabled = useDisabledPlugins()
  const mods = useSyncExternalStore(subscribeLocalPlugins, localPluginsVersion, localPluginsVersion)
  // A host may rebuild these each render; the items read the latest.
  const latest = useRef({ services, runCommand })
  latest.current = { services, runCommand }
  return useMemo(() => listBarItems({
    renderer, manifests: allPluginManifests(), disabled, registry: barItemPlugins,
    context: { cwd, sessionKey, get services() { return latest.current.services } },
    runCommand: id => latest.current.runCommand(id),
  }), [renderer, cwd, sessionKey, disabled, mods])
}

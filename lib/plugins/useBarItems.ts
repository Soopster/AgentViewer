// The enabled plugins' and mods' bar items, for a host's shell overview.
import { useMemo, useState, useSyncExternalStore } from 'react'
import { allPluginManifests, localPluginsVersion, subscribeLocalPlugins } from './catalog'
import { useDisabledPlugins } from './useDisabledPlugins'
import { listBarItems, type BarItemContext, type ShellOverviewBarItem } from './barItems'
import { barItemPlugins } from './barItemLoaders'
import type { PluginRenderer } from './types'

/**
 * What the items call, always the host's latest: a host may rebuild its services and command each render.
 *
 * A class, because the items must not be made in the scope of a render. One made there holds that
 * render's command, which holds the host's render, which holds the items before it, and so on: every
 * session passed stayed in memory. A plain function does not do, since the Web build's minifier
 * moves it, and the hook around it, back into the host.
 */
export class BarItemHost {
  services: BarItemContext['services'] = {}
  command: (id: string) => void = () => {}

  list(renderer: PluginRenderer, cwd: string, sessionKey: string | null, disabled: ReadonlySet<string>): ShellOverviewBarItem[] {
    const host = this
    return listBarItems({
      renderer,
      manifests: allPluginManifests(),
      disabled,
      registry: barItemPlugins,
      context: {
        cwd,
        sessionKey,
        get services() {
          return host.services
        },
      },
      runCommand: (id) => host.command(id),
    })
  }
}

export function useBarItems(
  renderer: PluginRenderer,
  cwd: string,
  sessionKey: string | null,
  services: BarItemContext['services'],
  runCommand: (id: string) => void,
): ShellOverviewBarItem[] {
  const disabled = useDisabledPlugins()
  const mods = useSyncExternalStore(subscribeLocalPlugins, localPluginsVersion, localPluginsVersion)
  const [host] = useState(() => new BarItemHost())
  host.services = services
  host.command = runCommand
  return useMemo(() => host.list(renderer, cwd, sessionKey, disabled), [host, renderer, cwd, sessionKey, disabled, mods])
}

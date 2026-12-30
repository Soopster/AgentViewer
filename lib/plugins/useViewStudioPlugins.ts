import { useMemo } from 'react'
import { listPluginCommands } from './catalog'
import type { PluginRenderer } from './types'
import { useDisabledPlugins } from './useDisabledPlugins'

export function useViewStudioPlugins(renderer: PluginRenderer) {
  const disabled = useDisabledPlugins()
  return useMemo(
    () =>
      listPluginCommands(renderer)
        .flatMap((command) => (command.viewStudio && !disabled.has(command.pluginId) ? [{ id: command.id, ...command.viewStudio }] : []))
        .sort((left, right) => left.label.localeCompare(right.label)),
    [renderer, disabled],
  )
}

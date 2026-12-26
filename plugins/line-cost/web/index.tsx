'use client'

// Web entry for the Cost of code plugin: its own chunk, loaded on first open.
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { LineCostView } from './LineCostView'

function LineCostSurface({ services, placement, close }: WebPluginViewProps) {
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  return <LineCostView service={services['line-cost']!} cwd={cwd} docked={placement !== 'overlay'} onClose={close} />
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'line-cost',
  views: { 'line-cost': LineCostSurface },
}

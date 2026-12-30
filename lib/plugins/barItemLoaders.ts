// The bar item loaders, shared by both renderers: a source is plain data and
// holds no view code. Static specifiers, one chunk per plugin.
import { PLUGIN_MANIFESTS } from './catalog'
import { createBarItemRegistry } from './barItems'

export const barItemPlugins = createBarItemRegistry(
  {
    'focus-mode': async () => (await import('../../plugins/focus-mode/barItems')).barItems,
    beads: async () => (await import('../../plugins/beads/barItems')).barItems,
    schedules: async () => (await import('../../plugins/schedules/barItems')).barItems,
  },
  PLUGIN_MANIFESTS,
)

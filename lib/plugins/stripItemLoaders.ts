// The strip item loaders, shared by both renderers: a source is plain data and
// holds no view code. Static specifiers, one chunk per plugin.
import { PLUGIN_MANIFESTS } from './catalog'
import { createBarItemRegistry } from './barItems'

export const stripItemPlugins = createBarItemRegistry({
  'focus-mode': async () => (await import('../../plugins/focus-mode/stripItems')).stripItems,
}, PLUGIN_MANIFESTS, 'stripItems')

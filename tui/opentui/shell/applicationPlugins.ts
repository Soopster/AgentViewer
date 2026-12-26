import type { PluginApplicationLoaders } from '../../../lib/plugins/applicationHost'

// Application code is separate from views: enabling observation never imports its UI.
export const tuiApplicationPlugins: PluginApplicationLoaders = {
  'dynamic-island': async () => (await import('../../../plugins/dynamic-island/observer')).application,
  'session-alerts': async () => (await import('../../../plugins/session-alerts/tui/application')).application,
  'focus-mode': async () => (await import('../../../plugins/focus-mode/application')).application,
  'open-in-ide': async () => (await import('../../../plugins/open-in-ide/application')).tuiApplication,
  comprehension: async () => (await import('../../../plugins/comprehension/application.tui')).tuiApplication,
  multiplayer: async () => (await import('../../../plugins/multiplayer/application.tui')).tuiApplication,
}

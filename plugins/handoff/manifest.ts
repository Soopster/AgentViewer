import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Handoff brief: a markdown note for whoever picks a session up next — what it
// was asked, what it changed, where the checkout stands and what is
// bookmarked. Built from the session's transcript plus the `handoff` service
// (git state, bookmarks), which each host reads its own way.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'handoff',
  title: 'Handoff brief',
  description: 'Continue a conversation across providers and accounts, or prepare a copyable handoff brief.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  behavior: { hooks: ['beforeTurn'], order: 110 },
  surfaces: [
    {
      // The id predates the plugin: it is a window id in saved layouts.
      id: 'handoff',
      title: '⇢ Handoff brief',
      pin: 'session',
      single: false,
      keys: 'window',
      placements: ['overlay', 'window'],
      windowLabel: 'Handoff brief in a window',
      services: ['session', 'session-transcript', 'handoff'],
      optionalServices: ['clipboard', 'notices'],
      scrim: true,
    },
    {
      id: 'switch-provider',
      title: 'Switch provider',
      pin: 'session',
      single: true,
      keys: 'window',
      placements: ['overlay'],
      windowLabel: 'Switch provider',
      scrim: true,
      services: ['session', 'handoff', 'session-navigation'],
    },
  ],
  commands: [
    {
      id: 'switch-provider',
      label: 'Switch provider in this conversation',
      category: 'Session',
      opens: 'switch-provider',
      sessionMenu: true,
      requires: 'session',
      renderers: ['web', 'tui'],
      keywords: ['continue', 'handoff', 'account', 'conversation', 'switch provider'],
    },
    {
      id: 'switch-provider-slash',
      label: 'Choose a provider for this conversation',
      category: 'Session',
      handler: 'switch',
      services: ['commands'],
      scope: 'session',
      requires: 'session',
      renderers: ['web', 'tui'],
      composerSlash: { name: 'switch-provider', description: 'Continue this conversation with another account or provider' },
      keywords: ['switch provider'],
    },
    {
      id: 'handoff-brief',
      label: 'Handoff brief',
      category: 'Session',
      opens: 'handoff',
      requires: 'session',
      renderers: ['web', 'tui'],
      tuiKey: { name: 'h', shift: true },
      tuiKeyLabel: '⇧H',
      tuiKeyContext: 'navigation',
      keywords: ['handoff', 'brief', 'summary', 'pick up', 'notes'],
    },
  ],
} as const satisfies PluginManifest

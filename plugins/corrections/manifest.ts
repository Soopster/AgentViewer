import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'
// Correction Memory. Detection is lexical and free (the hooks below); turning candidates into rules is a model
// call made only on request or by the declared schedule, which ships disabled. Inline: a manifest imports only lib/plugins/types.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'corrections',
  title: 'Correction Memory',
  description:
    'Learns rules from the times you pushed back on an agent, shows them to every provider before it repeats the mistake, and counts whether they work.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'corrections',
      title: 'Correction Memory',
      pin: 'cwd',
      single: false,
      keys: 'window',
      placements: ['overlay', 'window', 'panel'],
      panelOrder: 225,
      windowLabel: 'Correction Memory in a window',
      services: ['repository', 'corrections'],
      optionalServices: ['session-navigation'],
    },
  ],
  commands: [
    {
      id: 'corrections',
      label: 'Correction Memory',
      category: 'Session',
      opens: 'corrections',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      keywords: ['corrections', 'pushback', 'rules', 'learned', 'mistakes', 'feedback', 'memory'],
    },
  ],
  behavior: { hooks: ['beforeTurn', 'afterTurn', 'beforeSteer'], order: 55 },
  schedules: [
    {
      id: 'mine',
      name: "Correction Memory: learn from today's corrections",
      trigger: { kind: 'cron', expression: '30 18 * * *' },
      action: { kind: 'plugin-command', command: 'corrections:mine' },
      prompt: 'Examine prompts that read like pushback and fold the real corrections into rules.',
    },
  ],
  blocks: [
    { kind: 'learned', pattern: '<[a-z_]{4,14}_corrections>[\\s\\S]{0,4000}?</[a-z_]{4,14}_corrections>', title: 'Learned corrections shown', tone: 'info' },
  ],
} as const satisfies PluginManifest

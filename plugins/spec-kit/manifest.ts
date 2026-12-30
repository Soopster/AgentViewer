import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// GitHub Spec Kit (MIT) run natively: its command prompts and templates are vendored under ./vendor,
// and what its CLI and scripts do is done in lib/specKit on the same .specify/ and specs/ layout.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'spec-kit',
  title: 'Spec Kit',
  description:
    'Spec-driven development: specify, plan, tasks and implement, with a composer strip, a gated pipeline and a team run. Type /speckit <what to build>.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  behavior: { hooks: ['beforeTurn', 'afterTurn'], order: 42 },
  promptSlash: [
    {
      name: 'speckit',
      description: 'Spec Kit: /speckit <feature>, /speckit /plan, /speckit /run <feature>, /speckit /next',
      argumentHint: '<feature | /stage>',
    },
  ],
  surfaces: [
    {
      id: 'spec-kit',
      title: '▤ Spec Kit',
      pin: 'cwd',
      single: true,
      keys: 'capture',
      placements: ['overlay', 'window', 'panel'],
      panelOrder: 215,
      windowLabel: 'Spec Kit in a window',
      services: ['repository', 'spec-kit'],
      optionalServices: ['session', 'composer', 'notices', 'playbooks', 'run-launch'],
    },
  ],
  composer: [{ id: 'spec-kit-strip', title: 'Spec Kit', maxRows: 2, services: ['composer'] }],
  commands: [
    {
      id: 'spec-kit-open',
      label: 'Spec Kit — features, spec, plan and tasks',
      category: 'Coordination',
      opens: 'spec-kit',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      webComposerLabel: 'Spec Kit',
      webComposerGlyph: '▤',
      keywords: ['spec', 'speckit', 'spec-driven', 'sdd', 'plan', 'tasks', 'constitution', 'requirements', 'checklist'],
    },
  ],
  // Mirrored in lib/specKit/block.ts for the transcript worker (specKitSmoke compares them).
  blocks: [
    {
      kind: 'context',
      pattern: '<spec_kit_context stage="([a-z]{1,20})" feature="([^"]{0,100})"[^>]{0,100}>[\\s\\S]{0,6000}?</spec_kit_context>',
      title: 'Spec Kit · {1} {2}',
      tone: 'info',
    },
  ],
} as const satisfies PluginManifest

import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// EveryInc/compound-engineering-plugin (MIT) run natively: its skills are vendored under ./vendor without
// their scripts, the helpers that matter are ported into lib/compound, and the pipeline is run by hooks.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'compound-engineering',
  title: 'Compound Engineering',
  description: 'Brainstorm, plan, work, review and compound: plans and learnings in your repository, a gated pipeline and a team run. Type /ce <idea>.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  behavior: { hooks: ['beforeTurn', 'afterTurn'], order: 43 },
  promptSlash: [
    {
      name: 'ce',
      description: 'Compound Engineering: /ce <idea>, /ce /plan, /ce /code-review, /ce /compound, /ce /run <idea>',
      argumentHint: '<idea | /skill>',
    },
  ],
  surfaces: [
    {
      id: 'compound-engineering',
      title: '∞ Compound Engineering',
      pin: 'cwd',
      single: true,
      keys: 'capture',
      placements: ['overlay', 'window', 'panel'],
      panelOrder: 215,
      windowLabel: 'Compound Engineering in a window',
      services: ['repository', 'compound'],
      optionalServices: ['session', 'composer', 'notices', 'playbooks', 'run-launch'],
    },
  ],
  composer: [{ id: 'compound-strip', title: 'Compound Engineering', maxRows: 2, services: ['composer'] }],
  commands: [
    {
      id: 'compound-open',
      label: 'Compound Engineering — plans, learnings and pipeline',
      category: 'Coordination',
      opens: 'compound-engineering',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      webComposerLabel: 'Compound Engineering',
      webComposerGlyph: '∞',
      keywords: ['compound', 'ce', 'brainstorm', 'ideate', 'plan', 'learnings', 'solutions', 'strategy', 'code review'],
    },
  ],
  // Mirrored in lib/compound/block.ts for the transcript worker (compoundSmoke compares them).
  blocks: [
    {
      kind: 'context',
      pattern: '<compound_context skill="([a-z0-9-]{1,40})"[^>]{0,100}>[\\s\\S]{0,6000}?</compound_context>',
      title: 'Compound Engineering · {1}',
      tone: 'info',
    },
  ],
} as const satisfies PluginManifest

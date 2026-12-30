import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// A dependency-aware issue tracker for agents, native to Brumby and modelled on
// gastownhall/beads. Agents in any program use the tools below through the MCP bridge;
// in-app sessions are briefed by beforeTurn and use `brumby beads`.
const project = {
  t: 'string',
  min: 1,
  max: 4096,
  optional: true,
  description: 'Absolute path of the repository, when it is not the directory you were started in',
} as const
const id = { t: 'string', min: 1, max: 80, description: 'Issue id, such as bd-a1b2 or bd-a1b2.3' } as const
const as = { t: 'string', max: 60, optional: true, description: 'Your name, recorded on the change' } as const
const TOOLS: PluginManifest['tools'] = [
  {
    name: 'ready',
    scope: 'read',
    description: 'List the Beads issues in this repository that can be started now (no open blockers), most urgent first. Call it when looking for work.',
    fields: { limit: { t: 'number', int: true, min: 1, max: 50, optional: true }, project },
  },
  {
    name: 'list',
    scope: 'read',
    description: "List or search this repository's Beads issues with their state and blockers.",
    fields: { query: { t: 'string', max: 200, optional: true }, all: { t: 'boolean', optional: true, description: 'Include closed issues' }, project },
  },
  { name: 'show', scope: 'read', description: 'One issue in full: description, dependencies, children and comments.', fields: { id, project } },
  {
    name: 'create',
    scope: 'write',
    description: 'File an issue: planned work, or a bug or follow-up you discovered while doing something else (set discovered_from).',
    fields: {
      title: { t: 'string', min: 1, max: 200 },
      description: { t: 'string', max: 4000, optional: true },
      type: { t: 'enum', values: ['task', 'bug', 'feature', 'epic', 'chore'], optional: true },
      priority: { t: 'number', int: true, min: 0, max: 4, optional: true, description: '0 critical to 4 backlog; default 2' },
      parent: { t: 'string', max: 80, optional: true },
      blocked_by: { t: 'string', max: 600, optional: true, description: 'Comma-separated ids that must close first' },
      discovered_from: { t: 'string', max: 80, optional: true },
      as,
      project,
    },
  },
  {
    name: 'claim',
    scope: 'write',
    description: 'Take an issue before working on it. Fails if it is blocked or someone else has it.',
    fields: { id, as, project },
  },
  {
    name: 'close',
    scope: 'write',
    description: 'Close a finished issue, saying what was done and how you verified it. Reports what it unblocked.',
    fields: { id, reason: { t: 'string', min: 1, max: 2000 }, failed: { t: 'boolean', optional: true, description: 'It could not be done' }, as, project },
  },
  {
    name: 'comment',
    scope: 'write',
    description: 'Add a progress note or finding to an issue.',
    fields: { id, text: { t: 'string', min: 1, max: 4000 }, as, project },
  },
  {
    name: 'depend',
    scope: 'write',
    description: 'Record that an issue depends on another. Cycles are refused.',
    fields: {
      id,
      on: { t: 'string', min: 1, max: 80, description: 'The issue it depends on' },
      kind: {
        t: 'enum',
        values: ['blocks', 'waits-for', 'conditional-blocks', 'related', 'discovered-from', 'duplicates', 'supersedes'],
        optional: true,
        description: 'Default blocks',
      },
      as,
      project,
    },
  },
  { name: 'release', scope: 'write', description: 'Give back a claimed issue you will not finish.', fields: { id, as, project } },
  {
    name: 'pour',
    scope: 'write',
    description: 'Create a molecule (an epic with dependent steps) from a formula such as feature, bugfix or release.',
    fields: {
      formula: { t: 'string', min: 1, max: 41 },
      name: { t: 'string', max: 160, optional: true, description: "The formula's name or version variable" },
      wisp: { t: 'boolean', optional: true, description: 'Temporary steps, squashed or burned later' },
      as,
      project,
    },
  },
]

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'beads',
  title: 'Beads',
  group: 'Agents & coordination',
  description: 'Dependency-aware issues for you and your agents: ready work, a board, a dependency graph, epics, molecules and gates.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'beads',
      title: '◈ Beads',
      pin: 'cwd',
      single: false,
      keys: 'window',
      placements: ['overlay', 'window', 'panel'],
      panelOrder: 215,
      windowLabel: 'Beads in a window',
      summary: 'Issues, dependency graph and epics for this repository',
      services: ['repository', 'beads'],
      optionalServices: ['session', 'session-navigation'],
    },
  ],
  commands: [
    {
      id: 'beads',
      label: 'Beads: issues and dependency graph',
      category: 'Coordination',
      opens: 'beads',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      webToolbarLabel: 'Beads',
      tuiChord: { key: 'j', short: 'beads', hint: false },
      keywords: ['beads', 'issues', 'tasks', 'dependencies', 'graph', 'kanban', 'board', 'epic', 'ready', 'bd'],
    },
    {
      id: 'beads-slash',
      label: 'Beads (slash)',
      category: 'Coordination',
      handler: 'open',
      scope: 'session',
      requires: 'session',
      renderers: ['web', 'tui'],
      services: ['commands'],
      composerSlash: { name: 'beads', description: 'Open Beads, or start an issue with the text after it', argumentHint: '[new issue title]' },
      keywords: ['beads'],
    },
    {
      id: 'beads-from-reply',
      label: 'Beads: new issue from the last reply',
      category: 'Coordination',
      handler: 'fromReply',
      scope: 'session',
      requires: 'session',
      renderers: ['web', 'tui'],
      services: ['commands', 'transcript', 'notices'],
      keywords: ['beads', 'issue', 'file', 'reply'],
    },
  ],
  barItems: [{ id: 'ready', label: 'Beads ready work', glyph: '◈', command: 'beads' }],
  behavior: { hooks: ['beforeTurn', 'afterTurn'], order: 55 },
  inAppTools: true,
  tools: TOOLS,
  blocks: [{ kind: 'primed', pattern: '<[a-z_]{4,14}_beads>[\\s\\S]{0,12000}?</[a-z_]{4,14}_beads>', title: 'Beads briefing', tone: 'info' }],
} as const satisfies PluginManifest

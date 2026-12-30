import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// A local code graph (tree-sitter symbols and links in SQLite) so agents ask "who calls this" instead of
// grepping and reading. Modelled on colbymchenry/codegraph, built natively. Handlers: ./server.ts.
const project = {
  t: 'string',
  min: 1,
  max: 4096,
  optional: true,
  description: 'Absolute path of the project, when it is not the directory you were started in',
} as const
const symbol = { t: 'string', min: 1, max: 300, description: 'Qualified name (Ns.Type.Member, Class.method), a plain name, or a file path' } as const
const TOOLS: PluginManifest['tools'] = [
  {
    name: 'explore',
    scope: 'read',
    timeoutMs: 120_000,
    description:
      "START HERE for any question about how code is organised: where something is defined, what calls it, what it calls, what a change would affect. Takes a question or a few symbol names and returns the matching symbols' source with line numbers, their callers and callees, and the size of the blast radius, in one result. Prefer it to grep and file reads. A link marked ~ was matched by name only.",
    fields: {
      query: {
        t: 'string',
        min: 1,
        max: 1000,
        description: 'A question, or class/function/method names, e.g. "how does createWindowPump handle reconnects" or "OrderService PlaceOrder"',
      },
      limit: { t: 'number', int: true, min: 1, max: 12, optional: true, description: 'Most symbols to return (default 6)' },
      project,
    },
  },
  {
    name: 'node',
    scope: 'read',
    timeoutMs: 60_000,
    description: "One symbol's source and members, or a file's outline when given a path. Use after explore when you need the whole of something.",
    fields: { symbol, project },
  },
  {
    name: 'search',
    scope: 'read',
    timeoutMs: 60_000,
    description: 'Find symbols by name or words in the name (locations only, no source).',
    fields: {
      query: { t: 'string', min: 1, max: 300 },
      kind: {
        t: 'enum',
        values: ['class', 'interface', 'struct', 'record', 'enum', 'function', 'method', 'constructor', 'property', 'field', 'constant', 'type_alias'],
        optional: true,
      },
      project,
    },
  },
  {
    name: 'callers',
    scope: 'read',
    timeoutMs: 60_000,
    description:
      'Who calls or constructs this symbol. Links marked ~ are name-only guesses; files that could not be indexed are named, because callers inside them are unknown rather than absent.',
    fields: { symbol, project },
  },
  { name: 'callees', scope: 'read', timeoutMs: 60_000, description: 'What this symbol calls or constructs.', fields: { symbol, project } },
  {
    name: 'impact',
    scope: 'read',
    timeoutMs: 60_000,
    description:
      "Everything a change to this symbol can reach through callers, subclasses and implementers, by distance. For a type it includes its members' callers.",
    fields: { symbol, depth: { t: 'number', int: true, min: 1, max: 6, optional: true, description: 'How many hops (default 3)' }, project },
  },
  {
    name: 'path',
    scope: 'read',
    timeoutMs: 60_000,
    description:
      'The shortest chain of calls, extends or implements links between two symbols, in either direction, with the weakest link named. Use it to answer "how does A end up reaching B".',
    fields: { from: symbol, to: symbol, project },
  },
  {
    name: 'changes',
    scope: 'read',
    timeoutMs: 90_000,
    description:
      'The symbols the current git diff touches, what each can reach, and which test files reach them. Run it before finishing a change to see what you may have affected. base defaults to HEAD.',
    fields: { base: { t: 'string', min: 1, max: 100, optional: true }, project },
  },
  {
    name: 'subsystems',
    scope: 'read',
    timeoutMs: 90_000,
    description:
      "The codebase's natural parts: groups of files that call each other far more than anything else, each with its core symbols. Use it to orient in an unfamiliar repository before exploring.",
    fields: { project },
  },
  {
    name: 'status',
    scope: 'read',
    timeoutMs: 120_000,
    description: 'Size of the index, languages, and files that could not be indexed. Syncs first when the index is stale.',
    fields: { project },
  },
]
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'code-graph',
  title: 'Code Graph',
  description: 'A local graph of symbols and who calls whom, for agents to query instead of grepping. TypeScript, JavaScript, C#, Python, Go and Rust.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'code-graph',
      title: 'Code Graph',
      scrim: true,
      pin: 'cwd',
      single: true,
      keys: 'window',
      placements: ['overlay', 'window'],
      windowLabel: 'Code Graph in a window',
      services: ['repository', 'code-graph'],
      optionalServices: ['open-file', 'notices'],
    },
  ],
  commands: [
    {
      id: 'open-code-graph',
      label: 'Code Graph — symbols, callers and hot spots',
      category: 'View',
      opens: 'code-graph',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      keywords: ['code', 'graph', 'symbols', 'callers', 'callees', 'impact', 'blast radius', 'index', 'who calls', 'hot spots', 'tree-sitter'],
    },
  ],
  behavior: { hooks: ['beforeTurn'], order: 60 },
  tools: TOOLS,
  inAppTools: true,
  blocks: [
    { kind: 'code-graph-note', pattern: '<[a-z_]{4,14}_code_graph>[\\s\\S]{0,3000}?</[a-z_]{4,14}_code_graph>', title: 'Code graph available', tone: 'info' },
  ],
} as const satisfies PluginManifest

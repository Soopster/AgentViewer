import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Projects: one coordinator conversation and the threads it hands work to, modelled on Claude
// Projects but local and for every provider. In-app Claude sessions get the tools below; other
// agents are told to use `brumby project`.
const project = { t: 'string', max: 80, optional: true, description: 'Project id or name; leave out when your session belongs to one' } as const
const thread = { t: 'string', min: 1, max: 120, description: 'Thread id, such as a1b2c3' } as const
const title = { t: 'string', min: 1, max: 120 } as const
const task = { t: 'string', min: 1, max: 20000, description: 'A task that stands alone: the outcome, constraints and how to verify it' } as const
const TOOLS: PluginManifest['tools'] = [
  {
    name: 'start_thread',
    scope: 'write',
    description:
      'Start a project thread: a separate session with its own worktree that does one piece of work and reports back. Coordinator only. Returns at once; end your turn rather than waiting.',
    fields: {
      title,
      task,
      provider: { t: 'enum', values: ['claude', 'codex', 'opencode', 'copilot', 'pi'], optional: true },
      model: { t: 'string', max: 120, optional: true },
      effort: { t: 'string', max: 20, optional: true },
      repository: { t: 'string', max: 4096, optional: true, description: "One of the project's repositories, by path or folder name; the first by default" },
      worktree: { t: 'boolean', optional: true, description: 'False works in the repository itself; true by default' },
      base: { t: 'string', max: 200, optional: true, description: 'Branch to start from; the default branch if left out' },
      project,
    },
  },
  {
    name: 'message_thread',
    scope: 'write',
    description: 'Send a project thread more work or an answer. If it is mid-turn, the message is delivered when that turn ends. Reopens a resolved thread.',
    fields: { thread, text: { t: 'string', min: 1, max: 40000 }, project },
  },
  {
    name: 'read_thread',
    scope: 'read',
    description: "Read a project thread's task and recent messages, when its report is not enough.",
    fields: { thread, project },
  },
  { name: 'list_threads', scope: 'read', description: "List the project's threads with their state, branch and pull request.", fields: { project } },
  { name: 'stop_thread', scope: 'write', description: 'Interrupt a running project thread and drop its undelivered messages.', fields: { thread, project } },
  { name: 'resolve_thread', scope: 'write', description: 'Mark a project thread finished. It can be reopened.', fields: { thread, project } },
  { name: 'reopen_thread', scope: 'write', description: 'Reopen a resolved project thread.', fields: { thread, project } },
  {
    name: 'suggest_thread',
    scope: 'write',
    description: 'Offer the user a thread they can start with one press, instead of starting unrequested work.',
    fields: { title, task, project },
  },
  {
    name: 'remember',
    scope: 'write',
    description: 'Save a decision or fact to project memory for every later thread. Remembering the same title again replaces it.',
    fields: { title, text: { t: 'string', min: 1, max: 20000 }, project },
  },
  {
    name: 'recall',
    scope: 'read',
    description: 'Read project memory, all of it or the notes containing every word of a query.',
    fields: { query: { t: 'string', max: 200, optional: true }, project },
  },
  {
    name: 'forget',
    scope: 'write',
    description: 'Delete a note from project memory.',
    fields: { note: { t: 'string', min: 1, max: 90, description: "The note's file name" }, project },
  },
  {
    name: 'schedule',
    scope: 'write',
    description: "Propose a recurring prompt for this project's coordinator. It stays off until the user turns it on.",
    fields: {
      name: { t: 'string', min: 1, max: 120 },
      when: { t: 'string', min: 1, max: 200, description: 'Such as "every weekday at 9am", "every 2h" or a five-field cron' },
      text: { t: 'string', min: 1, max: 8000, description: 'The prompt to send' },
      project,
    },
  },
  {
    name: 'recommend_setup',
    scope: 'write',
    description:
      'Recommend one addition to the project itself: a repository, a schedule or instructions. The user applies or drops recommendations; nothing changes until then. Call it once per addition.',
    fields: {
      kind: { t: 'enum', values: ['repository', 'schedule', 'instructions'] },
      path: { t: 'string', max: 4096, optional: true, description: 'For a repository: its absolute path' },
      name: { t: 'string', max: 120, optional: true, description: 'For a schedule' },
      when: { t: 'string', max: 200, optional: true, description: 'For a schedule, such as "every weekday at 9am"' },
      text: { t: 'string', max: 8000, optional: true, description: "A schedule's prompt, or the instructions to add" },
      why: { t: 'string', max: 300, optional: true, description: 'Why it is worth having, in a sentence' },
      project,
    },
  },
  {
    name: 'update_project',
    scope: 'write',
    description: 'Change the project when the user asked for it: replace its goal or instructions, or add or remove a repository. Coordinator only.',
    fields: {
      goal: { t: 'string', max: 2000, optional: true },
      instructions: { t: 'string', max: 16000, optional: true, description: 'Replaces all of the project instructions' },
      add_repository: { t: 'string', max: 4096, optional: true, description: 'Absolute path' },
      remove_repository: { t: 'string', max: 4096, optional: true },
      project,
    },
  },
  {
    name: 'deliver',
    scope: 'write',
    description:
      "Hand the user a file you made, such as a report. It is copied into the project's files, where other threads can read it. Delivering it again replaces your earlier copy.",
    fields: { path: { t: 'string', min: 1, max: 4096, description: 'A file in your working directory' }, project },
  },
  {
    name: 'watch_pull_request',
    scope: 'write',
    description: "Follow this thread's pull request, waking the thread for failing checks and reviews, or stop following it.",
    fields: {
      watch: { t: 'boolean', optional: true, description: 'False stops; true by default' },
      thread: { ...thread, optional: true, description: 'For the coordinator: which thread' },
      project,
    },
  },
  {
    name: 'add_repository',
    scope: 'write',
    description:
      "For a thread whose task turns out to need another repository: makes your own worktree of it on your own branch, for this thread only, and says where. One the project does not have needs the user's approval.",
    fields: {
      repository: { t: 'string', min: 1, max: 4096, description: "One of the project's repositories by folder name, or the absolute path of another" },
      thread: { ...thread, optional: true, description: 'For a person or the coordinator: which thread' },
      project,
    },
  },
]

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'projects',
  title: 'Projects',
  group: 'Agents & coordination',
  description: 'One ongoing conversation that splits work into threads, each a full session on its own branch, and tracks what needs you.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'projects',
      title: '▦ Projects',
      pin: null,
      single: true,
      keys: 'window',
      placements: ['overlay', 'window', 'panel'],
      panelOrder: 212,
      windowLabel: 'Projects in a window',
      summary: 'Coordinator, threads, memory, schedules and usage per project',
      services: ['projects', 'repository'],
      optionalServices: ['session', 'session-navigation', 'open-file', 'notices'],
    },
  ],
  commands: [
    {
      id: 'projects',
      label: 'Projects',
      category: 'Coordination',
      opens: 'projects',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      webToolbarLabel: 'Projects',
      keywords: ['projects', 'threads', 'coordinator', 'delegate'],
    },
    {
      id: 'projects-slash',
      label: 'Projects: write to the coordinator',
      category: 'Coordination',
      handler: 'open',
      scope: 'session',
      requires: 'session',
      renderers: ['web', 'tui'],
      services: ['commands'],
      composerSlash: { name: 'project', description: 'Open Projects, or send the text after it to the selected project', argumentHint: '[message]' },
      keywords: ['project'],
    },
    {
      id: 'projects-from-session',
      label: 'Projects: bring this session into a project',
      category: 'Coordination',
      handler: 'fromSession',
      scope: 'session',
      requires: 'session',
      sessionMenu: true,
      renderers: ['web', 'tui'],
      services: ['commands'],
      keywords: ['project', 'thread', 'session', 'move', 'start'],
    },
  ],
  stripItems: [{ id: 'waiting', scope: 'app', label: 'Project threads waiting on you', glyph: '▦', group: 'location', order: 15, command: 'projects' }],
  behavior: { hooks: ['beforeTurn', 'afterTurn', 'permission'], order: 52, permissionMode: 'policy' },
  inAppTools: true,
  tools: TOOLS,
  blocks: [
    {
      kind: 'context',
      pattern: '<[a-z_]{4,14}_project role="([a-z]{1,20})" project="([^"]{0,80})">[\\s\\S]{0,60000}?</[a-z_]{4,14}_project>',
      title: 'Project {2} · {1} briefing',
      tone: 'info',
    },
  ],
} as const satisfies PluginManifest

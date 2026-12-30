import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Advisor: one model keeps the work and asks a second, stronger one when a decision matters, after repeated
// failures, or before it says it is done. Adapted from pi-advisor (philipbrembeck/pi-advisor). Every
// consultation sends transcript, diff and rules text to another model, so the plugin is off until chosen.
// Handlers and hooks: ./server.ts. Inline specs: a manifest imports only lib/plugins/types.
const TOOLS: PluginManifest['tools'] = [
  {
    name: 'ask',
    scope: 'read',
    // A consultation is a model call, not a lookup: it outlasts the ten seconds an ordinary tool gets.
    timeoutMs: 180_000,
    description:
      'Ask a second, stronger model for an opinion. Use it before a consequential decision (architecture, data loss, security), when you are stuck or repeating yourself, and before you tell the user you are done. You keep the work: the advisor only advises, cannot run tools, and may be wrong. With no arguments it reviews where things stand. It costs model usage and has a per-session limit, so do not call it for routine steps.',
    fields: {
      question: { t: 'string', min: 1, max: 4000, optional: true, description: 'The specific decision or doubt, in a few sentences' },
      draft: {
        t: 'string',
        min: 1,
        max: 8192,
        optional: true,
        description: 'Your candidate plan or summary, kept short. The advisor treats it as a claim, not evidence',
      },
      git_context: {
        t: 'enum',
        values: ['none', 'summary', 'patch'],
        optional: true,
        description: "How much of the working tree to show. The person's setting is the ceiling",
      },
      follow_up_to: {
        t: 'string',
        min: 1,
        max: 64,
        optional: true,
        description: 'The advice id of a recent answer; with a new question, continues that consultation',
      },
    },
  },
  {
    name: 'record_outcome',
    scope: 'write',
    description:
      'After acting on advice from ask, record whether you adopted it and whether your final validation passed. Does nothing unless the person turned outcome logging on.',
    fields: {
      advice_id: { t: 'string', min: 1, max: 64, description: 'The advice id from the answer' },
      adopted: { t: 'boolean', description: 'Whether you followed the advice' },
      validation_passed: { t: 'boolean', optional: true, description: 'Whether tests or checks passed afterwards' },
    },
  },
  {
    name: 'config',
    scope: 'read',
    description:
      'Read the Advisor settings in force (advisor model, limits, gates, what is disclosed). Settings are changed only by the person, in the Advisor panel; use suggest_setting to propose one.',
    fields: {},
  },
  {
    name: 'suggest_setting',
    scope: 'write',
    description:
      'Suggest a change to one Advisor setting (the advisor model, the call limit, or a gate). It changes nothing: the person sees the suggestion in the Advisor panel and may accept or dismiss it. Use it only when the current setting clearly gets in the way. Settings that control what is sent to the advisor cannot be suggested.',
    fields: {
      setting: { t: 'enum', values: ['advisor', 'maxCallsPerSession', 'planGate', 'failureGate', 'completionGate', 'loopGate'], description: 'Which setting' },
      value: { t: 'string', min: 1, max: 20, description: 'advisor: auto|claude|codex|pi|copilot. maxCallsPerSession: 1-50 or unlimited. Gates: on|off' },
      reason: { t: 'string', min: 1, max: 240, description: 'Why, in one sentence the person will read' },
    },
  },
]

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'advisor',
  title: 'Advisor',
  description: 'The working agent asks a stronger second model for advice at decisive moments. Sends transcript and diff text to the advisor model.',
  enabledByDefault: false,
  stateVersion: 1,
  renderers: ['web', 'tui'],
  surfaces: [
    {
      id: 'advisor',
      title: '◆ Advisor',
      pin: 'cwd',
      single: true,
      keys: 'window',
      placements: ['overlay', 'window'],
      windowLabel: 'Advisor in a window',
      services: ['repository', 'advisor'],
      optionalServices: ['session', 'composer', 'notices'],
    },
  ],
  commands: [
    {
      id: 'advisor',
      label: 'Advisor — settings, history and ask a second model',
      category: 'Session',
      opens: 'advisor',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      sessionMenu: true,
      keywords: ['advisor', 'second opinion', 'ask', 'review', 'stronger model', 'consult'],
    },
  ],
  // The briefing in-app Claude is given, drawn as a card instead of raw text.
  blocks: [{ kind: 'briefing', pattern: '<advisor_context>[\\s\\S]{0,2000}?</advisor_context>', title: 'Advisor available', tone: 'info' }],
  behavior: { hooks: ['beforeTurn', 'afterTurn', 'permission'], order: 60, permissionMode: 'policy' },
  tools: TOOLS,
  inAppTools: true,
} as const satisfies PluginManifest

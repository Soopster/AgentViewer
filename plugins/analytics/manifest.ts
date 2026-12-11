import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Analytics: one session's token, tool, timing and health views, and reports over
// every session from the archive. Computations stay in lib/analytics*.ts,
// lib/healthScore.ts and lib/archive, which both renderers' views share.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'analytics',
  title: 'Analytics',
  description: 'Token, tool, timing and health views of one session, and reports over every session: dashboard, usage and cost, activity, quality, recent edits and leaked secrets.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  behavior: { hooks: [] },
  surfaces: [{
    id: 'analytics',
    title: '◔ Analytics',
    pin: 'session',
    single: false,
    keys: 'window',
    placements: ['overlay', 'window'],
    windowLabel: 'Analytics in a window',
    services: ['session-transcript'],
    optionalServices: ['archive', 'session', 'repository', 'session-navigation', 'clipboard', 'composer', 'notices'],
  }, {
    id: 'analytics-reports',
    title: '◔ All sessions',
    pin: null,
    single: true,
    keys: 'window',
    placements: ['overlay', 'window'],
    windowLabel: 'Analytics of all sessions in a window',
    services: ['archive'],
    optionalServices: ['session', 'repository', 'session-navigation', 'clipboard', 'composer', 'notices'],
    scrim: true,
  }],
  commands: [{
    id: 'analytics',
    label: 'Session analytics',
    category: 'Session',
    opens: 'analytics',
    requires: 'session',
    renderers: ['web', 'tui'],
    // Raw Ctrl+A is analytics; it must never be guessed to mean Ctrl+Shift+A on
    // terminals that cannot tell them apart.
    tuiKey: { name: 'a', ctrl: true },
    tuiKeyLabel: '⌃A',
    webToolbarLabel: 'Session stats',
    keywords: ['stats', 'tokens', 'cost', 'tools', 'health', 'timeline'],
  }, {
    id: 'analytics-reports',
    label: 'Analytics: all sessions',
    category: 'Session',
    opens: 'analytics-reports',
    requires: null,
    scope: 'application',
    renderers: ['web', 'tui'],
    tuiChord: { key: 'u', short: 'analytics', label: 'Analytics of all sessions', hint: false },
    tuiKeyLabel: '⌃K u',
    keywords: ['usage', 'cost', 'spend', 'tokens', 'cache', 'dashboard', 'activity', 'quality', 'friction', 'recent edits', 'secrets'],
  }],
  tools: [{
    name: 'usage_report',
    scope: 'read',
    description: 'Token usage and estimated cost across every agent session on this machine: totals, daily trend, and cost by project, model, agent or session.',
    fields: {
      view: { t: 'string', max: 40, optional: true, description: 'One of: overview, coverage' },
      group: { t: 'enum', values: ['project', 'model', 'agent'], optional: true, description: 'How the cost is split; default project' },
      range: { t: 'enum', values: ['1d', '7d', '30d', '90d', '1y', 'all'], optional: true, description: 'Default 30d' },
      project: { t: 'string', max: 4096, optional: true, description: 'Absolute path of one project; every project when omitted' },
    },
  }, {
    name: 'dashboard_report',
    scope: 'read',
    description: 'Aggregate analytics over past agent sessions on this machine: volume, projects, session shape, velocity, tool and skill use, agent comparison and git outcomes.',
    fields: {
      view: { t: 'string', max: 40, optional: true, description: 'One of: overview, shape, tools, agents, outcomes' },
      range: { t: 'enum', values: ['1d', '7d', '30d', '90d', '1y', 'all'], optional: true, description: 'Default 30d' },
      project: { t: 'string', max: 4096, optional: true, description: 'Absolute path of one project; every project when omitted' },
    },
  }, {
    name: 'activity_report',
    scope: 'read',
    description: 'When agents ran on this machine: peak concurrency, active and agent time, message counts, and the busiest projects, models and sessions.',
    fields: {
      view: { t: 'string', max: 40, optional: true, description: 'One of: overview' },
      range: { t: 'enum', values: ['1d', '7d', '30d', '90d', '1y', 'all'], optional: true, description: 'Default 30d' },
      project: { t: 'string', max: 4096, optional: true, description: 'Absolute path of one project; every project when omitted' },
    },
  }, {
    name: 'quality_report',
    scope: 'read',
    description: 'Quality across past sessions: health grades, outcomes, a daily log of corrections, interruptions and repeated tool failures, and recommendations.',
    fields: {
      view: { t: 'string', max: 40, optional: true, description: 'One of: health, patterns, friction, insights' },
      range: { t: 'enum', values: ['1d', '7d', '30d', '90d', '1y', 'all'], optional: true, description: 'Default 30d' },
      project: { t: 'string', max: 4096, optional: true, description: 'Absolute path of one project; every project when omitted' },
    },
  }, {
    name: 'session_health',
    scope: 'read',
    description: 'Health score, penalties, friction findings and tool-failure sequences of one past session.',
    fields: {
      sessionId: { t: 'string', max: 200, description: 'The session to report on' },
      provider: { t: 'string', max: 40, description: 'Its provider, for example claude or codex' },
    },
  }, {
    name: 'recent_edits',
    scope: 'read',
    description: 'The files agents changed most recently across all sessions, with the session that changed each.',
    fields: {
      view: { t: 'string', max: 40, optional: true, description: 'One of: files, edits' },
      range: { t: 'enum', values: ['1d', '7d', '30d', '90d', 'all'], optional: true, description: 'Default 30d' },
      project: { t: 'string', max: 4096, optional: true, description: 'Absolute path of one project; every project when omitted' },
    },
  }, {
    name: 'secret_findings',
    scope: 'read',
    description: 'Credentials found in past transcripts, redacted. Report them to the user so they can be rotated; never try to recover a value.',
    fields: {
      view: { t: 'string', max: 40, optional: true, description: 'One of: definite, all' },
      range: { t: 'enum', values: ['1d', '7d', '30d', '90d', 'all'], optional: true, description: 'Default 30d' },
      project: { t: 'string', max: 4096, optional: true, description: 'Absolute path of one project; every project when omitted' },
    },
  }],
} as const satisfies PluginManifest

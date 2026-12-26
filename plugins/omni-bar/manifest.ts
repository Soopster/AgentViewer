import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'omni-bar',
  title: 'Omni bar',
  description: 'Workspace and session context, attention, and shortcuts to files, terminal, search and new sessions.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  widgets: [{ id: 'overview', slot: 'top-bar' }],
  surfaces: [{
    id: 'omni-bar-actions', title: 'Omni bar actions', pin: null, single: true,
    windowLabel: 'Omni bar actions',
    keys: 'capture', placements: ['overlay'], services: ['shell-overview'],
  }, {
    id: 'omni-bar-settings', title: 'Customize omni bar', pin: null, single: true,
    windowLabel: 'Omni bar settings',
    keys: 'capture', placements: ['overlay'], services: ['shell-overview'],
  }, {
    id: 'omni-bar-search', title: 'Search sessions', pin: null, single: true,
    windowLabel: 'Session search',
    keys: 'capture', placements: ['overlay'], services: ['shell-overview'],
  }, {
    id: 'omni-bar-waiting', title: 'Sessions that need you', pin: null, single: true,
    windowLabel: 'Needs you',
    keys: 'capture', placements: ['overlay'], services: ['shell-overview'],
  }, {
    id: 'omni-bar-git', title: 'Git actions', pin: null, single: true,
    windowLabel: 'Git actions',
    keys: 'capture', placements: ['overlay'], services: ['shell-overview'],
  }, {
    id: 'omni-bar-pin', title: 'Pin a command', pin: null, single: true,
    windowLabel: 'Pin a command',
    keys: 'capture', placements: ['overlay'], services: ['shell-overview'],
  }],
  commands: [{
    id: 'omni-bar-git', label: 'Git actions', category: 'View',
    scope: 'application', requires: null, opens: 'omni-bar-git',
    renderers: ['web', 'tui'], keywords: ['omni', 'git', 'branch', 'copy', 'commit', 'changes', 'stash'],
  }, {
    id: 'omni-bar-pin', label: 'Pin a command to the omni bar', category: 'View',
    scope: 'application', requires: null, opens: 'omni-bar-pin',
    renderers: ['web', 'tui'], keywords: ['omni', 'bar', 'pin', 'unpin', 'shortcut', 'favourite'],
  }, {
    id: 'omni-bar-waiting', label: 'Sessions that need you', category: 'View',
    scope: 'application', requires: null, opens: 'omni-bar-waiting',
    renderers: ['web', 'tui'], keywords: ['omni', 'attention', 'waiting', 'needs input', 'approval', 'jump'],
  }, {
    id: 'omni-bar-search', label: 'Search sessions by title', category: 'View',
    scope: 'application', requires: null, opens: 'omni-bar-search',
    renderers: ['web', 'tui'], keywords: ['omni', 'find', 'jump', 'session', 'quick open'],
  }, {
    id: 'omni-bar-actions', label: 'Omni bar actions', category: 'View',
    scope: 'application', requires: null, opens: 'omni-bar-actions',
    renderers: ['web', 'tui'], keywords: ['omni', 'workspace', 'attention', 'activity', 'files', 'terminal', 'search', 'new'],
  }, {
    id: 'omni-bar-settings', label: 'Customize omni bar', category: 'View',
    scope: 'application', requires: null, opens: 'omni-bar-settings',
    viewStudio: { label: 'Omni Bar', description: 'Customize the bar’s appearance, item order, visibility, and pins.' },
    renderers: ['web', 'tui'], keywords: ['omni', 'bar', 'customize', 'order', 'enable', 'disable', 'shortcuts', 'settings'],
  }],
} as const satisfies PluginManifest

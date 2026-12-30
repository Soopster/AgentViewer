import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Session export: one session as Markdown or HTML to the clipboard, a file or a
// secret gist, with credentials redacted (lib/archive/export.ts).
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'session-export',
  title: 'Session export',
  description: 'Export a session as Markdown or HTML: copy it, save it, or publish a secret gist. Credentials are redacted.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'session-export',
      title: '⇪ Export session',
      pin: 'session',
      single: true,
      keys: 'window',
      windowLabel: 'Export session in a window',
      placements: ['overlay'],
      services: ['session-export', 'session'],
      optionalServices: ['clipboard', 'notices', 'repository'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'session-export',
      label: 'Export session (Markdown, HTML, gist)',
      category: 'Session',
      opens: 'session-export',
      requires: 'session',
      renderers: ['web', 'tui'],
      keywords: ['export', 'share', 'gist', 'markdown', 'html', 'download', 'publish', 'copy conversation'],
    },
  ],
} as const satisfies PluginManifest

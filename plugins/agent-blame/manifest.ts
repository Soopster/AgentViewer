import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Agent blame in your editor: `brumby lsp` serves which agent session
// wrote a line, the prompt behind it and the file's cost as hovers and code
// lenses in any LSP editor, read from the running daemon. The server is
// bin/brumby-lsp.mjs; this plugin is the setup guide for each editor.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'agent-blame',
  title: 'Agent blame in your editor',
  description: 'Hovers and code lenses in Neovim, Helix, Sublime or JetBrains saying which agent wrote a line, why, and what it cost.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'agent-blame',
      title: '◆ Agent blame in your editor',
      pin: null,
      single: true,
      keys: 'window',
      windowLabel: 'Agent blame setup in a window',
      services: [],
      optionalServices: ['clipboard', 'notices'],
      placements: ['overlay', 'window'],
    },
  ],
  commands: [
    {
      id: 'open-agent-blame',
      label: 'Agent blame in your editor — set up hovers and lenses',
      category: 'View',
      opens: 'agent-blame',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['lsp', 'language server', 'neovim', 'vim', 'helix', 'sublime', 'jetbrains', 'editor', 'hover', 'code lens', 'blame', 'provenance'],
    },
  ],
} as const satisfies PluginManifest

import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// The terminal's View Studio: a panel for composing a transcript view from every
// choice a built-in view makes. The transcript behind it draws with the draft, so
// the host keeps the draft and the stored views; this plugin is the editing UI.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'view-studio',
  title: 'View Studio',
  description: 'Compose, edit and reset transcript views in the terminal, with a live specimen and the open conversation as the preview.',
  group: 'Interface',
  renderers: ['tui'],
  stateVersion: 1,
  surfaces: [{
    id: 'view-studio', title: '◫ View Studio', pin: null, single: true, windowLabel: 'View Studio',
    // It owns every key while open, as the editor does.
    keys: 'capture', placements: ['overlay'], services: ['view-studio'],
  }],
  commands: [],
  transcriptViews: [
    { id: 'nerd-font', name: 'Nerd Font', base: 'scrollback', overrides: { iconSet: 'nerd-font', tabStyle: 'pills' } },
    { id: 'powerline', name: 'Powerline', base: 'scrollback', overrides: { iconSet: 'powerline', tabStyle: 'powerline', tabAccent: 'active' } },
    // After Oh My Posh's segment families: atomic/bubbles, blue-owl, slimfat, nu4a.
    { id: 'diamond', name: 'Diamond', base: 'scrollback', overrides: { iconSet: 'diamond', tabStyle: 'bubbles', tabAccent: 'active' } },
    { id: 'slanted', name: 'Slanted', base: 'scrollback', overrides: { iconSet: 'slant', tabStyle: 'slant', tabAccent: 'active' } },
    { id: 'pixelated', name: 'Pixelated', base: 'scrollback', overrides: { iconSet: 'pixel', tabStyle: 'pixel', tabAccent: 'active' } },
    { id: 'flame', name: 'Flame', base: 'scrollback', overrides: { iconSet: 'flame', tabStyle: 'flame', tabAccent: 'active' } },
    { id: 'activity-log', name: 'Activity Log', base: 'scrollback', overrides: {
      promptMarker: '>', promptBand: 'plain', promptRule: false, turnBoundaries: 'gaps',
      toolRows: 'activity-log', thinking: 'compact', showToolCalls: true, diffPreview: false, timeMarkers: false,
      density: 'dense', transcriptWidth: 'full', textWidth: 'full', lightweight: false,
      scrollbar: 'plain', stickyHeaders: false, composerSize: 'compact',
      stripBadge: 'text', stripColor: 'muted', liveReasoning: true,
    } },
    { id: 'my-default', name: 'My Default', base: 'scrollback', overrides: {
      idleTicker: true, readerHeader: true, promptNavigation: true, scrollMarkerJump: true, appTabs: true,
      turnBoundaries: 'rules', diffLayout: 'split', liveReasoning: true, liveText: true,
      composerTitle: true, composerWidth: 'reader', composerFill: 'deep',
      stripSeparator: '/', stripContextStyle: 'bar', stripFolderStyle: 'parent',
      stripTokens: true, stripLines: true, stripDuration: true, stripRows: 'two',
      borderTheme: 'rounded', workspaceTabStyle: 'slant', tabWidth: 'fit', tabHover: 'pill',
      tabStyle: 'bubbles', tabStripFill: 'deep', iconSet: 'slant',
      showThinking: false, messageLayout: 'continuous', promptBand: 'continuous', textWidth: 'full',
      sidebarView: 'sessions', showToolCalls: true, transcriptFill: 'deep',
      railSections: 'top', scrollbar: 'plain', railStyle: 'explorer',
    } },
  ],
} as const satisfies PluginManifest

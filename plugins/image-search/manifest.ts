import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'image-search',
  title: 'Image text search',
  description: 'Search the text inside images in your sessions, read locally.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'image-search',
      title: '▣ Text in images',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Image text search in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'image-search',
      label: 'Search text in session images',
      category: 'Session',
      opens: 'image-search',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['image', 'screenshot', 'ocr', 'find'],
    },
  ],
} as const satisfies PluginManifest

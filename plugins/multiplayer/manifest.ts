import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Multiplayer sessions: every client on this machine and every paired device
// is present on the session it has open; the panel shows who else is here and a
// comment thread anyone can add to, and the application module says when
// someone opens your session or comments. Turns and approvals are already
// shared by the daemon, so anyone present can steer or answer.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'multiplayer',
  title: 'Pair on a session',
  description: 'See who else has a session open — in a terminal, a browser or a paired phone — and leave comments on it.',
  renderers: ['web', 'tui'],
  application: { events: ['sessionActivity'], services: ['notifications'] },
  stateVersion: 1,
  surfaces: [
    {
      id: 'multiplayer',
      title: '⇄ Pair on this session',
      pin: null,
      single: true,
      // Typing a comment owns the letters.
      keys: 'capture',
      windowLabel: 'Pair on this session in a window',
      services: ['multiplayer'],
      optionalServices: ['session', 'notices'],
      placements: ['overlay', 'window'],
    },
  ],
  commands: [
    {
      id: 'open-multiplayer',
      label: 'Pair on this session — who is here, and comments',
      category: 'Session',
      opens: 'multiplayer',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['multiplayer', 'pair', 'presence', 'who', 'teammate', 'comment', 'share', 'together', 'collaborate'],
    },
  ],
} as const satisfies PluginManifest

import os from 'node:os'
import type { PluginMultiplayerService } from '../plugins/multiplayer'

// In process: the TUI writes the same files the daemon serves, so a terminal
// and a browser or phone on that daemon see each other. One identity per process.
let name = (() => {
  try {
    return os.userInfo().username
  } catch {
    return 'terminal'
  }
})()
const clientId = `tui-${os.hostname()}-${process.pid}`

export const tuiMultiplayer: PluginMultiplayerService = {
  self: () => ({ clientId, name, kind: 'tui' }),
  setName: (next) => {
    if (next.trim()) name = next.trim().slice(0, 60)
  },
  async heartbeat(sessionKey, leaving) {
    const { heartbeat } = await import('./store')
    return heartbeat({ clientId, name, kind: 'tui', device: null, sessionKey }, leaving)
  },
  async presence(signal) {
    signal?.throwIfAborted()
    const { readPresence } = await import('./store')
    return readPresence()
  },
  async comments(sessionKey, signal) {
    signal?.throwIfAborted()
    const { readComments } = await import('./store')
    return readComments(sessionKey)
  },
  async comment(sessionKey, text, messageUuid) {
    const { addComment } = await import('./store')
    return addComment({ sessionKey, text, messageUuid: messageUuid ?? null, author: name, clientId, device: null })
  },
}

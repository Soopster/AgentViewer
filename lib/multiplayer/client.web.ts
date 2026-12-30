import type { Presence, SessionComment } from './model'
import type { PluginMultiplayerService } from '../plugins/multiplayer'

// One identity per browser tab (sessionStorage), under a name kept per browser.
const NAME_KEY = 'brumby:multiplayerName'

function clientId(): string {
  if (typeof window === 'undefined') return 'web-server'
  let id = window.sessionStorage.getItem('brumby:multiplayerClient')
  if (!id) {
    id = `web-${Math.random().toString(36).slice(2, 10)}`
    window.sessionStorage.setItem('brumby:multiplayerClient', id)
  }
  return id
}

function defaultName(): string {
  if (typeof navigator === 'undefined') return 'Browser'
  const platform = /iPhone|iPad/.test(navigator.userAgent)
    ? 'iPhone'
    : /Android/.test(navigator.userAgent)
      ? 'Android'
      : /Mac/.test(navigator.userAgent)
        ? 'Mac'
        : /Windows/.test(navigator.userAgent)
          ? 'Windows'
          : 'Browser'
  return platform
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.error) throw new Error(body.error || `HTTP ${response.status}`)
  return body as T
}

async function sendHeartbeat(sessionKey: string | null, leaving?: boolean, includeComments = false) {
  const self = webMultiplayer.self()
  return json<{ presence: Presence[]; comments?: SessionComment[] }>('/api/multiplayer/presence', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...self, sessionKey, leaving, includeComments }),
    keepalive: Boolean(leaving),
  })
}

export const webMultiplayer: PluginMultiplayerService = {
  self: () => ({ clientId: clientId(), name: (typeof window !== 'undefined' && window.localStorage.getItem(NAME_KEY)) || defaultName(), kind: 'web' }),
  setName: (next) => {
    if (next.trim()) window.localStorage.setItem(NAME_KEY, next.trim().slice(0, 60))
  },
  async heartbeat(sessionKey, leaving) {
    return (await sendHeartbeat(sessionKey, leaving)).presence
  },
  async observe(sessionKey) {
    const { presence, comments } = await sendHeartbeat(sessionKey, false, Boolean(sessionKey))
    return { presence, comments: comments ?? (sessionKey ? await webMultiplayer.comments(sessionKey) : []) }
  },
  async presence(signal) {
    return (await json<{ presence: Presence[] }>('/api/multiplayer/presence', { signal })).presence
  },
  async comments(sessionKey, signal) {
    return (await json<{ comments: SessionComment[] }>(`/api/multiplayer/comments?sessionKey=${encodeURIComponent(sessionKey)}`, { signal })).comments
  },
  async comment(sessionKey, text, messageUuid) {
    const self = webMultiplayer.self()
    return (
      await json<{ comment: SessionComment }>('/api/multiplayer/comments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionKey, text, messageUuid: messageUuid ?? null, author: self.name, clientId: self.clientId }),
      })
    ).comment
  },
}

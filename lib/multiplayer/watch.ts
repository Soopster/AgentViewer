// The ambient half of multiplayer, run by each renderer's application module:
// heartbeat the selected session, and say when someone opens it or comments on
// it. The first look at a session is a baseline, so opening one never replays
// who was already there or what was already said. Browser-safe.
import type { PluginMultiplayerService } from '../plugins/multiplayer'
import { commentNotice, othersOn, PRESENCE_HEARTBEAT_MS, presenceLabel } from './model'

export function watchMultiplayer(service: PluginMultiplayerService, notify: (text: string) => void, intervalMs = PRESENCE_HEARTBEAT_MS) {
  let selected: string | null = null
  let baselineFor: string | null = null
  let present = new Set<string>()
  let seenComments = new Set<string>()
  let stopped = false
  let inFlight: Promise<void> | null = null

  // One beat at a time; a caller arriving mid-beat waits for it rather than skipping it.
  const tick = (): Promise<void> => {
    if (stopped) return Promise.resolve()
    inFlight ??= beat().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  const beat = async () => {
    try {
      const key = selected
      const self = service.self()
      const observed = await service.observe?.(key)
      const presence = observed?.presence ?? (await service.heartbeat(key))
      if (!key || key !== selected) return
      const others = othersOn(presence, key, self.clientId)
      const comments = (observed?.comments ?? (await service.comments(key))).filter((comment) => comment.clientId !== self.clientId)
      if (key !== selected || stopped) return
      if (baselineFor !== key) {
        baselineFor = key
        present = new Set(others.map((entry) => entry.clientId))
        seenComments = new Set(comments.map((comment) => comment.id))
        return
      }
      for (const entry of others) if (!present.has(entry.clientId)) notify(`${presenceLabel(entry)} opened this session`)
      present = new Set(others.map((entry) => entry.clientId))
      for (const comment of comments)
        if (!seenComments.has(comment.id)) {
          seenComments.add(comment.id)
          notify(commentNotice(comment))
        }
    } catch {
      // Presence is best effort: a failed beat is the next one's job.
    }
  }

  const timer = setInterval(() => {
    void tick()
  }, intervalMs)
  return {
    select(key: string | null) {
      if (key === selected) return
      selected = key
      void tick()
    },
    async stop() {
      stopped = true
      clearInterval(timer)
      await service.heartbeat(null, true).catch(() => [])
    },
    /** For tests: run one beat now. */
    tick,
  }
}

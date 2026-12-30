// Omni bar item: this session's claimed issue, or how much work is ready.
import { startPoll } from '../../lib/web/poll'
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBarItemModule } from '../../lib/plugins/barItems'
import { indexBeads, readyBeads } from '../../lib/beads/model'

const POLL_MS = 15_000

export const barItems: PluginBarItemModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'beads',
  items: {
    ready: ({ services, cwd, sessionKey }, emit) => {
      const service = services.beads
      if (!service || !cwd) return () => {}
      const controller = new AbortController()
      const load = () =>
        service
          .read(cwd, controller.signal)
          .then((snapshot) => {
            if (controller.signal.aborted) return
            if (!snapshot.exists) return emit(null)
            const index = indexBeads(snapshot.board.issues)
            const mine = sessionKey
              ? snapshot.board.issues.find((bead) => index.state.get(bead.id) === 'active' && bead.sessions.some((item) => sessionKey.includes(item.sessionId)))
              : undefined
            emit(
              mine
                ? { tone: 'good', text: `${mine.id} ${mine.title}`, detail: mine.title }
                : { text: `${readyBeads(snapshot.board.issues, index).length} ready` },
            )
          })
          .catch(() => {
            /* the last reading stays */
          })
      const stop = startPoll(load, POLL_MS)
      return () => {
        controller.abort()
        stop()
      }
    },
  },
}

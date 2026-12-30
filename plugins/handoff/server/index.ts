import { PLUGIN_API_VERSION } from '../../../lib/plugins/types'
import type { PluginBehaviorModule } from '../../../lib/plugins/behavior'
import { latest, partFor, segments } from '../../../lib/conversations/store'
import { historyContext } from '../../../lib/conversations/history'

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'handoff',
  async beforeTurn({ target, body }) {
    const part = await partFor(target)
    if (!part || !latest(part) || !part.thread.needsHistory) return
    const message = String(body.message ?? '')
    if (!message.trim() || /^\s*[!/]/.test(message)) {
      return { action: 'block', reason: 'Send a normal message first to continue this conversation.' }
    }
    const history = await segments(part)
    return {
      action: 'patch',
      body: {
        message: historyContext(history, part.thread.id) + message,
        cwd: part.thread.cwd,
        isPendingSession: part.thread.pending,
      },
    }
  },
}

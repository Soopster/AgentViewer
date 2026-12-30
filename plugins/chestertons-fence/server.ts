import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule } from '../../lib/plugins/behavior'

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'chestertons-fence',
  // A hold is a deny with the reason as its message: every provider delivers that to the model,
  // and the agent's retry of the same edit is not held again.
  async permission({ target, request }) {
    if (request.kind !== 'file' || !request.toolName || !request.input) return
    const { checkFenceForEdit } = await import('../../lib/fence/service')
    const warning = await checkFenceForEdit({
      actor: { provider: target.provider, sessionId: target.sessionId },
      toolName: request.toolName,
      toolInput: request.input as Record<string, unknown>,
    })
    if (warning) return { decision: 'deny', reason: warning }
  },
  async afterTurn({ target, readMessages }) {
    const { findTurnReverts } = await import('../../lib/fence/service')
    const reports = await findTurnReverts({ actor: { provider: target.provider, sessionId: target.sessionId }, messages: await readMessages(80) })
    if (reports.length === 0) return
    const { postBrumbyAttention } = await import('../../lib/brumbyAttention')
    for (const report of reports) {
      postBrumbyAttention({
        sessionId: target.sessionId,
        provider: target.provider,
        providerInstanceId: target.providerInstanceId,
        title: report.title,
        detail: report.detail,
      })
    }
  },
}

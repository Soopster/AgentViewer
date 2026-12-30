import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule, PluginTurnTarget } from '../../lib/plugins/behavior'
import { contextPipelineId, isSpecKitMessage, SPEC_CONTEXT_TAG } from '../../lib/specKit/command'
import { specKitSessionKey } from '../../lib/specKit/types'

/** An unattended follow-up carries no directory, and a provider must resume where the session lives. */
async function sessionCwd(target: PluginTurnTarget): Promise<string | null> {
  const { readViewSessionInfo } = await import('../../lib/sessionReads')
  return (await readViewSessionInfo(target.sessionId, target.provider).catch(() => null))?.cwd ?? null
}

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'spec-kit',
  // Only a message that starts with /speckit is touched.
  async beforeTurn({ target, body }) {
    const message = body.message
    if (typeof message !== 'string' || !isSpecKitMessage(message) || message.includes(`<${SPEC_CONTEXT_TAG}`)) return
    const session = specKitSessionKey(target)
    let cwd = typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : null
    if (!cwd) {
      const { readStore } = await import('../../lib/specKit/store')
      const store = await readStore()
      cwd = store.pipelines.find((item) => item.session === session && item.status !== 'stopped')?.cwd ?? (await sessionCwd(target))
    }
    // Spec Kit writes files, so it never guesses a directory.
    if (!cwd) return { action: 'block', reason: "Spec Kit does not know this session's directory." }
    const { expandSpecCommand } = await import('../../lib/specKit/service')
    try {
      const expanded = await expandSpecCommand({ message, cwd, session })
      return expanded ? { action: 'patch', body: { message: expanded, cwd } } : undefined
    } catch (error) {
      return { action: 'block', reason: error instanceof Error ? error.message : 'Spec Kit could not start that stage' }
    }
  },
  async afterTurn({ target, readMessages }) {
    const { readStore } = await import('../../lib/specKit/store')
    if (!(await readStore()).pipelines.some((item) => item.status === 'running' || item.status === 'paused')) return
    // The pipeline id travels in the prompt, so it survives a new session getting its real id.
    let id: string | null = null
    for (const message of await readMessages(200))
      if (message.type === 'user') id = contextPipelineId(JSON.stringify(message.message).replace(/\\"/g, '"')) ?? id
    if (!id) return
    const { settleSpecPipeline } = await import('../../lib/specKit/service')
    const result = await settleSpecPipeline(id, specKitSessionKey(target))
    if (!result) return
    if (result.follow) return { action: 'follow-up', message: '/speckit /continue' }
    const { postBrumbyAttention } = await import('../../lib/brumbyAttention')
    const { status, stage, reason, feature } = result.pipeline
    postBrumbyAttention({
      sessionId: target.sessionId,
      provider: target.provider,
      providerInstanceId: target.providerInstanceId,
      title: `Spec Kit ${status === 'done' ? 'finished' : status === 'gate' ? `gate: ${stage}` : `paused at ${stage}`} · ${feature}`,
      detail: reason,
    })
  },
}

import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule, PluginTurnTarget } from '../../lib/plugins/behavior'
import { CE_CONTEXT_TAG, contextPipelineId, isCeMessage } from '../../lib/compound/command'
import { ceSessionKey } from '../../lib/compound/types'

/** An unattended follow-up carries no directory, and a provider must resume where the session lives. */
async function sessionCwd(target: PluginTurnTarget): Promise<string | null> {
  const { readViewSessionInfo } = await import('../../lib/sessionReads')
  return (await readViewSessionInfo(target.sessionId, target.provider).catch(() => null))?.cwd ?? null
}

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'compound-engineering',
  // Only a message that starts with /ce is touched.
  async beforeTurn({ target, body }) {
    const message = body.message
    if (typeof message !== 'string' || !isCeMessage(message) || message.includes(`<${CE_CONTEXT_TAG}`)) return
    const session = ceSessionKey(target)
    let cwd = typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : null
    if (!cwd) {
      const { readStore } = await import('../../lib/compound/store')
      cwd = (await readStore()).pipelines.find((item) => item.session === session && item.status !== 'stopped')?.cwd ?? (await sessionCwd(target))
    }
    // Skills write files, so it never guesses a directory.
    if (!cwd) return { action: 'block', reason: "Compound Engineering does not know this session's directory." }
    try {
      const { expandCeCommand } = await import('../../lib/compound/service')
      const expanded = await expandCeCommand({ message, cwd, session })
      return expanded ? { action: 'patch', body: { message: expanded, cwd } } : undefined
    } catch (error) {
      return { action: 'block', reason: error instanceof Error ? error.message : 'Compound Engineering could not start that' }
    }
  },
  async afterTurn({ target, readMessages }) {
    const { readStore } = await import('../../lib/compound/store')
    if (!(await readStore()).pipelines.some((item) => item.status === 'running' || item.status === 'paused')) return
    // The pipeline id travels in the prompt, so it survives a new session getting its real id.
    let id: string | null = null
    for (const message of await readMessages(200))
      if (message.type === 'user') id = contextPipelineId(JSON.stringify(message.message).replace(/\\"/g, '"')) ?? id
    if (!id) return
    const { settleCePipeline } = await import('../../lib/compound/service')
    const result = await settleCePipeline(id, ceSessionKey(target))
    if (!result) return
    if (result.follow) return { action: 'follow-up', message: '/ce /continue' }
    const { postBrumbyAttention } = await import('../../lib/brumbyAttention')
    const { status, stage, reason, idea } = result.pipeline
    postBrumbyAttention({
      sessionId: target.sessionId,
      provider: target.provider,
      providerInstanceId: target.providerInstanceId,
      title: `Compound Engineering ${status === 'done' ? 'finished' : status === 'gate' ? `gate: ${stage}` : `paused at ${stage}`} · ${idea.slice(0, 60)}`,
      detail: reason,
    })
  },
}

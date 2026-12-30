import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule, PluginToolHandler } from '../../lib/plugins/behavior'

/** How an agent runs the CLI from its shell. */
const advisorCommand = (env: NodeJS.ProcessEnv = process.env) => {
  const entry = env.BRUMBY_BIN
  return entry ? `node ${/^[\w./:-]+$/.test(entry) ? entry : JSON.stringify(entry)} advisor` : 'brumby advisor'
}

const advisor = () => import('../../lib/advisor/service').then((module) => module.nativeAdvisor())

const tools: Record<string, PluginToolHandler> = {
  async ask(args, { signal, cwd, session }) {
    const result = await (
      await advisor()
    ).ask(
      {
        ...(typeof args.question === 'string' ? { question: args.question } : {}),
        ...(typeof args.draft === 'string' ? { draft: args.draft } : {}),
        ...(typeof args.git_context === 'string' ? { gitContext: args.git_context } : {}),
        ...(typeof args.follow_up_to === 'string' ? { followUpTo: args.follow_up_to } : {}),
      },
      { cwd, session },
      signal,
    )
    return result.text
  },
  async record_outcome(args) {
    return (await advisor()).recordOutcome(
      String(args.advice_id),
      args.adopted === true,
      typeof args.validation_passed === 'boolean' ? args.validation_passed : undefined,
    )
  },
  async suggest_setting(args, ctx) {
    const session = ctx.session
    const { addProposal } = await import('../../lib/advisor/proposals')
    const { readAdvisorConfig, defaultAdvisorDirectory } = await import('../../lib/advisor/config')
    return addProposal(
      defaultAdvisorDirectory(),
      {
        setting: String(args.setting),
        value: String(args.value),
        reason: String(args.reason),
        ...(session ? { session: `${session.provider}:${session.sessionId}` } : {}),
      },
      await readAdvisorConfig(),
    )
  },
  async config() {
    const { readAdvisorConfig } = await import('../../lib/advisor/config')
    return JSON.stringify(await readAdvisorConfig(), null, 2)
  },
}

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'advisor',
  // A new message from the person ends any follow-up window, and tells the session how to reach the advisor:
  // the tool for in-app Claude, the shell command for every other in-app provider.
  async beforeTurn({ target, body }) {
    const service = await advisor()
    service.noteUserTurn(`${target.provider}:${target.sessionId}`)
    const message = typeof body.message === 'string' ? body.message : ''
    if (!message || message.startsWith('/') || message.includes('<advisor_context>') || message.includes('<advisor_review')) return
    const { readAdvisorConfig } = await import('../../lib/advisor/config')
    const config = await readAdvisorConfig().catch(() => null)
    if (!config) return
    const left = service.budget.remaining(`${target.provider}:${target.sessionId}`, config.simpleMode ? null : config.maxCallsPerSession)
    const how =
      target.provider === 'claude'
        ? 'with the advisor_ask tool'
        : `from your shell with \`${advisorCommand()} ask --question "…" --draft "what you did and what worries you"\` (it cannot see this conversation, so say what matters)`
    const note = `<advisor_context>\nYou can ask a stronger second model for advice ${how}: before a consequential decision, when you are stuck or repeating yourself, and before you say you are done. It only advises; you keep the work and decide what to adopt. ${target.provider !== 'claude' ? "Calls are limited by the person's settings." : left === null ? 'There is no call limit.' : `${left} advisor call${left === 1 ? '' : 's'} left this session.`} Do not call it for routine steps.\n</advisor_context>`
    return { action: 'patch', body: { message: `${message}\n\n${note}` } }
  },
  // Gates and loop detection: advice, never a veto. A failed gate fails open.
  async afterTurn({ target, readMessages, followUps, signal }) {
    const service = await advisor()
    const hit = await service.pendingGate(() => readMessages(60), followUps).catch(() => null)
    if (!hit) return
    try {
      const result = await service.ask(
        { question: hit.question, draft: hit.draft },
        { session: { provider: target.provider, sessionId: target.sessionId } },
        signal,
        hit.trigger,
      )
      if (result.skipped) return
      return {
        action: 'follow-up' as const,
        message: `<advisor_review trigger="${hit.trigger}">\n${result.text}\n</advisor_review>\nAn independent advisor reviewed your last ${hit.trigger === 'plan' ? 'plan' : hit.trigger === 'failure' ? 'failing attempts' : 'claim of completion'}. Weigh it, adopt what is right and say what you are not adopting and why. Do not call the advisor again for this.`,
      }
    } catch {
      return
    }
  },
  async permission({ target, request }) {
    if (!request.toolName) return
    const service = await advisor()
    const reason = await service
      .checkLoop(`${target.provider}:${target.sessionId}`, request.toolName, request.input ?? request.command ?? request.paths ?? null)
      .catch(() => null)
    if (reason) return { decision: 'deny' as const, reason }
  },
  tools,
}

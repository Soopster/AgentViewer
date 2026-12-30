import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule, PluginToolHandler } from '../../lib/plugins/behavior'
import { codeGraphNote } from '../../lib/codeGraph/recall'
import { runCodeGraphTool } from '../../lib/codeGraph/tools'
import { resolveTurnCwd } from '../../lib/project-memory/service'

const projectFor = (args: Record<string, unknown>, cwd?: string) => {
  const project = typeof args.project === 'string' ? args.project : cwd
  if (!project) throw new Error('No project directory is known for this call: pass "project" as an absolute path')
  return project
}

const handler =
  (name: string): PluginToolHandler =>
  (args, { cwd }) =>
    runCodeGraphTool(name, args, projectFor(args, cwd))
const tools: Record<string, PluginToolHandler> = Object.fromEntries(
  ['explore', 'node', 'search', 'callers', 'callees', 'impact', 'status', 'path', 'changes', 'subsystems'].map((name) => [name, handler(name)]),
)

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'code-graph',
  async beforeTurn(context) {
    const message = context.body.message
    if (typeof message !== 'string') return
    const cwd = await resolveTurnCwd(context.target, context.body.cwd)
    context.signal.throwIfAborted()
    const { provider, providerInstanceId, sessionId } = context.target
    const patched = await codeGraphNote(message, `${provider}:${providerInstanceId ?? ''}:${sessionId}`, cwd).catch(() => null)
    if (patched) return { action: 'patch', body: { message: patched } }
  },
  tools,
}

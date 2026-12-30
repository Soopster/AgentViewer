import path from 'node:path'
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule, PluginToolHandler } from '../../lib/plugins/behavior'
import { ASKED_TOOLS, PROJECT_TOOLS, runProjectTool } from '../../lib/projects/agentTools'
import { unwrapCodexShellCommand } from '../../lib/codexMapper'
import { projectCommandWords } from '../../lib/projects/context'
import { beginProjectTurn, settleSession } from '../../lib/projects/host'
import { projectForSession } from '../../lib/projects/store'

/** Tools that change files, across providers. */
const EDIT_TOOLS = /^(edit|write|multiedit|notebookedit|apply_patch|patch|str_replace\w*|create\w*file|write_file|edit_file)$/i
const UNASKED = PROJECT_TOOLS.filter((name) => !ASKED_TOOLS.includes(name))
const OWN_TOOLS = new Set(UNASKED.map((name) => `mcp__brumby-projects__projects_${name}`))
const ADD_REPOSITORY = 'mcp__brumby-projects__projects_add_repository'
const VERBS = UNASKED.map((name) => name.replace(/_/g, '-'))
export const COORDINATOR_EDIT_DENIAL = 'A project coordinator does not edit files. Start or message a thread for this.'

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'projects',
  // A session outside every project passes through untouched.
  async beforeTurn({ target, body }) {
    const message = typeof body.message === 'string' ? body.message : ''
    const begun = await beginProjectTurn(target, message)
    if (!begun) return
    if ('block' in begun) return { action: 'block', reason: begun.block }
    if (begun.context) return { action: 'patch', body: { message: `${message}\n\n${begun.context}` } }
  },
  afterTurn: ({ target, readMessages }) => settleSession(target, readMessages),
  // Only as strong as the asking: a coordinator in a mode that never asks is held by its instructions alone.
  async permission({ target, request }) {
    const edits = request.toolName ? EDIT_TOOLS.test(request.toolName) : request.kind === 'file'
    const command = request.command ? unwrapCodexShellCommand(request.command) : ''
    const words = projectCommandWords(command, target, VERBS)
    // The project's own operations are judged by the caller's role when they run, so asking adds nothing.
    const own = OWN_TOOLS.has(request.toolName ?? '') || words !== null
    if (!edits && !own) return
    const found = await projectForSession(target.sessionId)
    const adding = request.toolName === ADD_REPOSITORY ? String(request.input?.repository ?? '') : words?.[0] === 'add-repository' ? (words[1] ?? '') : null
    // A repository the person never gave the project is theirs to allow.
    if (found && adding !== null && !found.project.repositories.some((item) => item === adding || path.basename(item) === adding)) return
    if (found && own) return { decision: 'allow' }
    if (found && !found.thread) return { decision: 'deny', reason: COORDINATOR_EDIT_DENIAL }
  },
  tools: Object.fromEntries(
    PROJECT_TOOLS.map((name) => [name, ((args, { session }) => runProjectTool(name, args, { sessionId: session?.sessionId })) satisfies PluginToolHandler]),
  ),
}

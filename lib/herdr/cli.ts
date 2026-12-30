import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { basename, isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { herdrStates, type HerdrAgent, type HerdrTarget } from './types'

const exec = promisify(execFile)
const text = z.string()
const sessionListing = z.object({
  sessions: z.array(
    z.object({
      name: text,
      default: z.boolean(),
      running: z.boolean(),
      socket_path: text,
    }),
  ),
})
const identity = z.object({ pane_id: text, terminal_id: text })
const agentSchema = identity.extend({
  workspace_id: text,
  name: text.optional(),
  title: text.optional(),
  display_agent: text.optional(),
  agent: text.optional(),
  cwd: text.optional(),
  foreground_cwd: text.optional(),
  agent_status: text,
  agent_session: z.object({ kind: text, agent: text, value: text }).optional(),
})
type Agent = z.infer<typeof agentSchema>

export function endpointId(socket: string): string {
  return createHash('sha256').update(socket).digest('hex').slice(0, 24)
}

function terminalText(value: string) {
  // Herdr supplies text. Remove remaining terminal control characters before rendering it.
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
}

export function createHerdrCli(binary = process.env.HERDR_BIN_PATH || 'herdr') {
  async function call(args: string[], socket?: string, signal?: AbortSignal, plain = false): Promise<unknown> {
    const env = { ...process.env }
    delete env.HERDR_SOCKET_PATH
    delete env.HERDR_SOCKET
    delete env.HERDR_SESSION
    if (socket) env.HERDR_SOCKET_PATH = socket
    let output: string
    try {
      output = (await exec(binary, args, { env, signal, timeout: 3500, maxBuffer: 2 * 1024 * 1024 })).stdout
      if (plain) return output
    } catch (error) {
      signal?.throwIfAborted()
      const failure = error as { code?: string; stdout?: string; stderr?: string }
      if (failure.code === 'ENOENT') throw new Error('Install Herdr 0.9.5 or later to connect.')
      const json = [failure.stdout, failure.stderr].find((value) => value?.trim().startsWith('{'))
      if (!json) throw new Error('Herdr did not respond. Check the selected session and Herdr version.')
      output = json
    }
    if (!output.trim()) throw new Error('Herdr returned an empty response.')
    const parsed = JSON.parse(output)
    if (parsed.error)
      throw new Error(
        parsed.error.code === 'server_not_running'
          ? 'Start the selected Herdr session to connect.'
          : `Herdr request failed (${parsed.error.code ?? 'unknown error'}).`,
      )
    return parsed.result ?? parsed
  }

  async function discover(signal?: AbortSignal) {
    const listing = sessionListing.parse(await call(['session', 'list', '--json'], undefined, signal))
    return listing.sessions
      .filter((entry) => isAbsolute(entry.socket_path))
      .map((entry) => ({
        endpoint: endpointId(entry.socket_path),
        name: entry.name,
        running: entry.running,
        socket: entry.socket_path,
      }))
  }
  async function connection(endpoint: string, signal?: AbortSignal) {
    const entry = (await discover(signal)).find((session) => session.endpoint === endpoint)
    if (!entry) throw new Error('The selected Herdr session is unavailable.')
    if (!entry.running) throw new Error('Start the selected Herdr session to connect.')
    return entry.socket
  }
  function mapAgent(endpoint: string, agent: Agent, workspace = agent.workspace_id): HerdrAgent {
    const cwd = agent.foreground_cwd ?? agent.cwd
    const state = herdrStates.find((value) => value === agent.agent_status) ?? 'unknown'
    return {
      endpoint,
      pane: agent.pane_id,
      terminal: agent.terminal_id,
      workspace: terminalText(workspace),
      state,
      title: terminalText(agent.name || agent.title || agent.display_agent || agent.agent || (cwd ? basename(cwd) : agent.pane_id)),
      kind: agent.agent,
      cwd,
      session: agent.agent_session,
    }
  }
  async function resolve(target: HerdrTarget, socket: string, signal?: AbortSignal) {
    const { agent } = z.object({ agent: agentSchema }).parse(await call(['agent', 'get', target.pane], socket, signal))
    if (agent.pane_id !== target.pane || agent.terminal_id !== target.terminal) throw new Error('This pane changed. Refresh and select its current agent.')
    return mapAgent(target.endpoint, agent)
  }
  return {
    async sessions(signal?: AbortSignal) {
      return (await discover(signal)).map(({ endpoint, name, running }) => ({ endpoint, name, running }))
    },
    async agents(endpoint: string, signal?: AbortSignal) {
      const socket = await connection(endpoint, signal)
      const [agents, workspaces] = await Promise.all([
        call(['agent', 'list'], socket, signal).then((value) => z.object({ agents: z.array(agentSchema) }).parse(value).agents),
        call(['workspace', 'list'], socket, signal).then(
          (value) => z.object({ workspaces: z.array(z.object({ workspace_id: text, label: text })) }).parse(value).workspaces,
        ),
      ])
      const labels = new Map(workspaces.map((workspace) => [workspace.workspace_id, workspace.label]))
      return agents.map((agent) => mapAgent(endpoint, agent, labels.get(agent.workspace_id)))
    },
    async resolve(target: HerdrTarget, signal?: AbortSignal) {
      return resolve(target, await connection(target.endpoint, signal), signal)
    },
    async preview(target: HerdrTarget, signal?: AbortSignal) {
      const socket = await connection(target.endpoint, signal)
      await resolve(target, socket, signal)
      const result = await call(['pane', 'read', target.pane, '--source', 'recent', '--lines', '120', '--format', 'text'], socket, signal, true)
      await resolve(target, socket, signal)
      return terminalText(String(result)).slice(-32_000)
    },
    async focus(target: HerdrTarget) {
      const socket = await connection(target.endpoint)
      await resolve(target, socket)
      const { agent } = z.object({ agent: identity }).parse(await call(['agent', 'focus', target.pane], socket))
      if (agent.pane_id !== target.pane || agent.terminal_id !== target.terminal) throw new Error('The Herdr pane changed during focus.')
    },
  }
}

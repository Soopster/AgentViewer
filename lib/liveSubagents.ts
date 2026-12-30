// Which sub-agents each Claude session has at work, and what each is doing now.
//
// Fed by both places that read a live Claude query (the pool's pump and a session's first turn),
// because background agents go on reporting after the turn that started them has ended. Read by the
// runtime activity poll, so this module must stay free of the send path.

import type { LiveSubagent, LiveSubagentSession, StoredSubagent } from './subagentActivity'

type Entry = LiveSubagent & { background: boolean }
type SessionAgents = { sessionId: string; instance: string; agents: Map<string, Entry> }

declare global {
  // Next development reloads re-evaluate this module while sessions stay alive.
  // eslint-disable-next-line no-var
  var __brumbyLiveSubagents: Map<string, SessionAgents> | undefined
  // eslint-disable-next-line no-var
  var __brumbySubagentHosts: Map<string, number> | undefined
}
const sessions = (globalThis.__brumbyLiveSubagents ??= new Map())
/** Sessions run here: 0 while their process lives, then when it ended. */
const hosts = (globalThis.__brumbySubagentHosts ??= new Map())
const MAX_HOSTS = 500

const keyOf = (sessionId: string, instance: string) => `${instance}:${sessionId}`
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim() : '')

export function noteClaudeSubagentMessage(sessionId: string, instance: string, message: unknown): void {
  const frame = message as Record<string, unknown>
  const key = keyOf(sessionId, instance)
  if (hosts.get(key) !== 0) hosts.set(key, 0)
  if (frame.type !== 'system') return
  const agents = sessions.get(key)?.agents ?? new Map<string, Entry>()
  const id = text(frame.task_id)
  const isAgent = (task: Record<string, unknown>) => task.task_type === 'local_agent' && task.ambient !== true && task.subagent_type !== 'main-session'
  const add = (taskId: string, task: Record<string, unknown>, background: boolean) =>
    agents.set(taskId, {
      id: taskId,
      type: text(task.subagent_type) || 'agent',
      activity: text(task.description),
      background,
    })

  switch (frame.subtype) {
    case 'task_started':
      if (!id || !isAgent(frame)) return
      add(id, frame, frame.is_backgrounded === true)
      break
    case 'task_progress': {
      const agent = agents.get(id)
      if (!agent) return
      // The description repeats the task; only the summary says what is happening now.
      agents.set(id, { ...agent, activity: text(frame.summary) || agent.activity })
      break
    }
    case 'task_updated': {
      const agent = agents.get(id)
      const patch = frame.patch as Record<string, unknown> | undefined
      if (!agent || !patch) return
      if (patch.status !== undefined && patch.status !== 'running' && patch.status !== 'pending') agents.delete(id)
      else if (typeof patch.is_backgrounded === 'boolean') agents.set(id, { ...agent, background: patch.is_backgrounded })
      break
    }
    case 'task_notification':
      agents.delete(id)
      break
    case 'background_tasks_changed': {
      // The whole background set: it corrects a start or an end that was missed.
      if (!Array.isArray(frame.tasks)) return
      const live = new Map((frame.tasks as Record<string, unknown>[]).filter(isAgent).map((task) => [text(task.task_id), task]))
      for (const agent of [...agents.values()]) if (agent.background && !live.has(agent.id)) agents.delete(agent.id)
      for (const [taskId, task] of live) {
        const known = agents.get(taskId)
        if (known) agents.set(taskId, { ...known, background: true })
        else if (taskId) add(taskId, task, true)
      }
      break
    }
    default:
      return
  }
  if (agents.size) sessions.set(key, { sessionId, instance, agents })
  else sessions.delete(key)
}

/** The process running the session has gone, and its agents with it. */
export function clearClaudeSubagents(sessionId: string, instance: string): void {
  const key = keyOf(sessionId, instance)
  sessions.delete(key)
  hosts.delete(key)
  hosts.set(key, Date.now())
  if (hosts.size > MAX_HOSTS)
    for (const [old, endedAt] of hosts)
      if (endedAt) {
        hosts.delete(old)
        break
      }
}

/**
 * What a saved transcript says of a session's agents, where that is worth anything: nothing while this process runs
 * the session and hears from them itself, and nothing of agents that ended with a process of ours.
 */
export async function subagentsOfExternalSession(sessionId: string, instance: string, read: () => Promise<StoredSubagent[]>): Promise<LiveSubagent[]> {
  const key = keyOf(sessionId, instance)
  if (hosts.get(key) === 0) return []
  const agents = await read()
  const endedAt = hosts.get(key)
  if (endedAt === 0) return []
  return agents.filter((agent) => !endedAt || agent.lastAt > endedAt).map(({ lastAt: _lastAt, ...agent }) => agent)
}

export function listLiveSubagents(): LiveSubagentSession[] {
  return [...sessions.values()].map(({ sessionId, instance, agents }) => ({
    sessionId,
    provider: 'claude',
    ...(instance !== 'claude' ? { providerInstanceId: instance } : {}),
    agents: [...agents.values()].map(({ background: _background, ...agent }) => agent),
  }))
}

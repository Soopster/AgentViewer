// The sub-agents at work in a Claude session run by another program, such as `claude` in a terminal.
//
// Only that program receives their live progress, but each agent's transcript is saved as it works and the
// SDK reads it: a finished agent's last message says its turn ended, and a working one's last tool call says
// what it is doing.
import { getSessionMessages, getSubagentMessages, listSubagents } from '@anthropic-ai/claude-agent-sdk'
import { claudeSessionOptions } from './claudeSessionFolder'
import { mapConcurrent } from './adapters/shared'
import { subagentActivityOfTool, type StoredSubagent } from './subagentActivity'

/** A killed program leaves its agents mid-task for good. Longer than one shell command may take. */
const QUIET_MS = 12 * 60_000
/** A finished agent can be sent another message, so it is looked at again, only not every time. */
const FINISHED_RECHECK_MS = 60_000
/** A read waits this many times what the last one cost, which bounds the share of a core a long session takes. */
const COST_FACTOR = 25
const MAX_SESSIONS = 20

type Row = { type: string; timestamp?: string; message?: { stop_reason?: string | null; content?: unknown } }
type Block = { type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown }
type Task = { type: string; description: string }
type Known = {
  finishedAt: Map<string, number>
  tasks: Map<string, Task>
  answer: StoredSubagent[]
  nextReadAt: number
  reading?: Promise<StoredSubagent[]>
}
const known = new Map<string, Known>()

const blocksOf = (row: Row | undefined): Block[] => {
  const content = row?.message?.content
  return typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content as Block[] : []
}
const textOf = (row: Row | undefined) => blocksOf(row).map(block => block.text ?? '').join('')

/** Whether an agent whose transcript is `rows` is still at work, and on what. */
export function readWorkingSubagent(rows: readonly unknown[], now: number): { lastAt: number; activity: string } | null {
  const last = rows.at(-1) as Row | undefined
  const lastAt = Date.parse(last?.timestamp ?? '')
  if (!last || !(now - lastAt < QUIET_MS)) return null
  if (last.type === 'assistant') {
    const reason = last.message?.stop_reason
    if (reason && reason !== 'tool_use' && reason !== 'pause_turn') return null
  } else if (textOf(last).startsWith('[Request interrupted')) return null
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index] as Row
    const tool = row.type === 'assistant' ? blocksOf(row).findLast(block => block.type === 'tool_use') : undefined
    if (tool?.name) return { lastAt, activity: subagentActivityOfTool(tool.name, tool.input ?? {}) }
  }
  return { lastAt, activity: '' }
}

/**
 * The task each agent was given. A background launch answers with the agent's id at once. A foreground call has no
 * answer yet, so it is matched on the prompt the agent starts with, which a compaction of the agent removes.
 */
async function readTasks(sessionId: string, prompts: ReadonlyMap<string, string>, tasks: Map<string, Task>) {
  const blocks = (await getSessionMessages(sessionId, claudeSessionOptions(sessionId)) as Row[]).flatMap(blocksOf)
  const calls = blocks.filter(block => block.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task'))
  const callIds = new Set(calls.map(call => call.id))
  const launches = new Map<string, string>()
  for (const { type, tool_use_id: callId, content } of blocks) {
    if (type !== 'tool_result' || !callId || !callIds.has(callId)) continue
    const agentId = /agentId: ([\w-]+)/.exec(typeof content === 'string' ? content : JSON.stringify(content))?.[1]
    if (agentId) launches.set(agentId, callId)
  }
  for (const [id, prompt] of prompts) {
    const input = calls.findLast(call => launches.has(id) ? call.id === launches.get(id) : typeof call.input?.prompt === 'string' && call.input.prompt.trim() === prompt.trim())?.input
    // One that another agent started is not in this transcript.
    tasks.set(id, { type: String(input?.subagent_type ?? (input ? 'general-purpose' : 'agent')), description: String(input?.description ?? '') })
  }
}

async function read(sessionId: string, entry: Known): Promise<StoredSubagent[]> {
  const now = Date.now()
  const ids = await listSubagents(sessionId, claudeSessionOptions(sessionId)).catch(() => [] as string[])
  const candidates = ids.filter(id => !(now - (entry.finishedAt.get(id) ?? 0) < FINISHED_RECHECK_MS))
  const prompts = new Map<string, string>()
  const working = (await mapConcurrent(candidates, 4, async id => {
    const rows = await getSubagentMessages(sessionId, id, claudeSessionOptions(sessionId)).catch(() => null)
    const state = rows && readWorkingSubagent(rows, now)
    if (!state) { if (rows?.length) entry.finishedAt.set(id, now); return null }
    entry.finishedAt.delete(id)
    if (!entry.tasks.has(id)) prompts.set(id, textOf(rows[0] as Row))
    return { id, startedAt: (rows[0] as Row).timestamp ?? '', ...state }
  })).filter(agent => agent !== null)
  if (prompts.size) await readTasks(sessionId, prompts, entry.tasks)
  return working.sort((a, b) => a.startedAt.localeCompare(b.startedAt)).map(({ id, lastAt, activity }) => {
    const task = entry.tasks.get(id)
    return { id, type: task?.type ?? 'agent', activity: activity || task?.description || '', lastAt }
  })
}

/** `scope` keeps accounts apart: session ids are only unique within one store. */
export async function readClaudeWorkingSubagents(sessionId: string, scope: string): Promise<StoredSubagent[]> {
  const key = `${scope}:${sessionId}`
  const entry: Known = known.get(key) ?? { finishedAt: new Map(), tasks: new Map(), answer: [], nextReadAt: 0 }
  known.delete(key)
  known.set(key, entry)
  if (known.size > MAX_SESSIONS) known.delete(known.keys().next().value!)
  if (entry.reading) return entry.reading
  if (performance.now() < entry.nextReadAt) return entry.answer
  const startedAt = performance.now()
  entry.reading = read(sessionId, entry).then(answer => entry.answer = answer).finally(() => {
    entry.reading = undefined
    entry.nextReadAt = performance.now() + (performance.now() - startedAt) * COST_FACTOR
  })
  return entry.reading
}

// The Claude reads that hold a whole transcript in memory, however little of it they answer with.
//
// The SDK reads a session's file from its start: 245MB of it for the last few hundred messages. An
// engine that has grown to do that once stays large, so the terminal app does these in a helper
// process that ends (tui/opentui/bulkReadClient.ts). Nothing here keeps state, takes a function or
// answers with one, so that each can run on either side. Without a runner they run where they are asked.
import { getSessionMessages, getSubagentMessages, importSessionToStore, type SessionStore } from '@anthropic-ai/claude-agent-sdk'
import { claudeBulkReadsHandedOver, runClaudeBulkRead } from './claudeBulkRunner'
import { claudeSessionOptions } from './claudeSessionFolder'

type Entry = Record<string, unknown>
type Target = { sessionId: string; dir?: string }
type Row = { type: string; timestamp?: string; message?: { stop_reason?: string | null; content?: unknown } }
type Block = { type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown }

export type AgentCall = { id?: string; prompt: string; type: string; description: string; agentId?: string }

const contentOf = (row: Entry | Row): Block[] => {
  const content = (row.message as { content?: unknown } | undefined)?.content
  return Array.isArray(content) ? content as Block[] : []
}

/** What a shell command's report needs to be matched to its call: not the output beside it. */
export function shellReport(entry: Entry): Entry | null {
  const report = entry.toolUseResult as { bashEditDiff?: unknown } | undefined
  if (!report || typeof report !== 'object' || !report.bashEditDiff) return null
  const content = contentOf(entry).filter(block => block?.type === 'tool_result').map(({ type, tool_use_id }) => ({ type, tool_use_id }))
  return { toolUseResult: { bashEditDiff: report.bashEditDiff }, message: { content } }
}

// The SDK cuts the chain on the subtype, so restoring the parent is not enough.
export function joinCompactions<T extends Entry>(entries: T[]): T[] {
  return entries.map(entry => entry.subtype === 'compact_boundary' && entry.logicalParentUuid
    ? { ...entry, subtype: 'earlier_compaction', parentUuid: entry.logicalParentUuid }
    : entry)
}

const at = ({ dir }: Target) => dir ? { dir } : {}

export const CLAUDE_BULK_READS = {
  messages: (target: Target) => getSessionMessages(target.sessionId, { includeSystemMessages: true, ...at(target) }),

  /** Null for one that could not be read. */
  subagents: ({ ids, ...target }: Target & { ids: string[] }) =>
    Promise.all(ids.map(id => getSubagentMessages(target.sessionId, id, at(target)).catch(() => null))),

  async shellReports({ includeSubagents, ...target }: Target & { includeSubagents: boolean }) {
    const reports: Entry[] = []
    await importSessionToStore(target.sessionId, {
      append: async (_key, batch) => {
        for (const entry of batch) { const report = shellReport(entry as unknown as Entry); if (report) reports.push(report) }
      },
      load: async () => null,
    }, { includeSubagents, ...at(target) })
    return reports
  },

  async earlier(target: Target) {
    const entries: Entry[] = []
    await importSessionToStore(target.sessionId, {
      append: async (key, batch) => { if (!key.subpath) for (const entry of batch) entries.push(entry as unknown as Entry) },
      load: async () => null,
    }, { includeSubagents: false, ...at(target) })
    const store: SessionStore = { append: async () => {}, load: async () => entries.length ? joinCompactions(entries) as never : null }
    return getSessionMessages(target.sessionId, { sessionStore: store })
  },

  async agentCalls(target: Target) { return agentCallsOf(await getSessionMessages(target.sessionId, at(target)) as Row[]) },
}

/** The calls that launched an agent, each with the id its answer names. */
export function agentCallsOf(rows: Row[]): AgentCall[] {
  const calls: AgentCall[] = [], byId = new Map<string, AgentCall>()
  const blocks = rows.flatMap(contentOf)
  for (const { type, name, id, input } of blocks) {
    if (type !== 'tool_use' || (name !== 'Agent' && name !== 'Task')) continue
    const call = { id, prompt: typeof input?.prompt === 'string' ? input.prompt : '', type: String(input?.subagent_type ?? 'general-purpose'), description: String(input?.description ?? '') }
    calls.push(call)
    if (id) byId.set(id, call)
  }
  for (const { type, tool_use_id, content } of blocks) {
    const call = type === 'tool_result' && tool_use_id ? byId.get(tool_use_id) : undefined
    const agentId = call && /agentId: ([\w-]+)/.exec(typeof content === 'string' ? content : JSON.stringify(content))?.[1]
    if (agentId) call.agentId = agentId
  }
  return calls
}

type Reads = typeof CLAUDE_BULK_READS
export type BulkReadName = keyof Reads
type Input<K extends BulkReadName> = Parameters<Reads[K]>[0]
type Output<K extends BulkReadName> = Awaited<ReturnType<Reads[K]>>
/** `bytes`: the transcript's size where it is known. Not for a session kept in a configured store. */
export async function claudeBulkRead<K extends BulkReadName>(name: K, input: Omit<Input<K>, 'dir'>, bytes = Infinity): Promise<Output<K>> {
  const whole = { ...input, dir: claudeSessionOptions(input.sessionId).dir } as Input<K>
  const answer = claudeBulkReadsHandedOver(bytes) ? await runClaudeBulkRead(name, whole) : undefined
  return (answer ? answer.value : await (CLAUDE_BULK_READS[name] as (input: Input<K>) => unknown)(whole)) as Output<K>
}

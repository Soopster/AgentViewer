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
/** `streamed`: row by row (messagesStreamed). */
type Target = { sessionId: string; dir?: string; streamed?: boolean }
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

const SHOWN_ROWS = new Set(['user', 'assistant', 'system', 'attachment', 'progress'])
/** A row without what getSessionMessages leaves out: two thirds of a long session, held only to be dropped. */
function shownPart(entry: Entry): Entry | null {
  if (!SHOWN_ROWS.has(String(entry.type))) return null
  if (entry.toolUseResult === undefined) return entry
  const { toolUseResult: _, ...rest } = entry
  return rest
}

/** A session's rows from `back` compactions before the newest one on, as they go by: a long session has dozens, and all of them at once are 85MB. */
export function compactionsBack(back: number) {
  const parts: Entry[][] = [[]]
  let more = false
  return {
    add(whole: Entry) {
      const entry = shownPart(whole)
      if (!entry) return
      if (entry.type === 'system' && entry.subtype === 'compact_boundary' && !entry.isSidechain) {
        parts.push([])
        if (parts.length > back + 1) { parts.shift(); more = true }
      }
      parts.at(-1)!.push(entry)
    },
    rows: () => joinCompactions(parts.flat()),
    more: () => more,
  }
}

type Compaction = { preservedMessages?: { uuids?: unknown }; preservedSegment?: unknown }

/** Keeps what the SDK shows of a session as its rows go by: from the newest compaction on, and what that one carried over. */
export function sinceCompaction() {
  let rows: Entry[] = []
  return {
    add(whole: Entry) {
      const entry = shownPart(whole)
      if (!entry) return
      if (entry.type === 'system' && entry.subtype === 'compact_boundary' && !entry.isSidechain) {
        const { preservedMessages, preservedSegment } = (entry.compactMetadata ?? {}) as Compaction
        if (Array.isArray(preservedMessages?.uuids)) {
          const carried = new Set(preservedMessages.uuids)
          rows = rows.filter(row => carried.has(row.uuid))
        } else if (!preservedSegment) rows = []
      }
      rows.push(entry)
    },
    rows: () => rows,
  }
}

const at = ({ dir }: Target) => dir ? { dir } : {}

/** What getSessionMessages gives, one row at a time: more CPU, and a tenth of the memory for a session of 270MB. */
async function streamMessages(target: Target, options: { includeSystemMessages?: boolean }) {
  const kept = sinceCompaction()
  await importSessionToStore(target.sessionId, {
    append: async (key, batch) => { if (!key.subpath) for (const entry of batch) kept.add(entry as unknown as Entry) },
    load: async () => null,
  }, { includeSubagents: false, ...at(target) })
  return getSessionMessages(target.sessionId, { ...options, sessionStore: { append: async () => {}, load: async key => key.subpath ? null : kept.rows() as never } })
}
let watch: (() => () => void) | undefined
let streamAll = false
/** For a process that can end instead of holding a whole file: `start` runs before such a read and returns what ends the watch. */
export function watchWholeFileReads(start: () => () => void): void { watch = start }
export function streamEveryRead(on: boolean): void { streamAll = on }

/** The SDK holds the whole file for this at every read until ~1MB follows a compaction: 400MB for one of 270MB. */
async function sessionMessages(target: Target, options: { includeSystemMessages?: boolean } = {}) {
  if (target.streamed || streamAll) return streamMessages(target, options)
  const done = watch?.()
  try { return await getSessionMessages(target.sessionId, { ...options, ...at(target) }) }
  finally { done?.() }
}

export const CLAUDE_BULK_READS = {
  messages: (target: Target) => sessionMessages(target, { includeSystemMessages: true }),

  /** `wholeFile`: the SDK had to hold all of it, as it does until ~1MB follows a compaction. */
  async messagesCosted({ bytes, ...target }: Target & { bytes: number }) {
    const before = process.memoryUsage.rss()
    const messages = await CLAUDE_BULK_READS.messages(target)
    return { messages, wholeFile: process.memoryUsage.rss() - before > bytes / 2 }
  },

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

  async earlier({ back, ...target }: Target & { back: number }) {
    const kept = compactionsBack(back)
    await importSessionToStore(target.sessionId, {
      append: async (key, batch) => { if (!key.subpath) for (const entry of batch) kept.add(entry as unknown as Entry) },
      load: async () => null,
    }, { includeSubagents: false, ...at(target) })
    const store: SessionStore = { append: async () => {}, load: async () => kept.rows() as never }
    return { messages: await getSessionMessages(target.sessionId, { sessionStore: store }), more: kept.more() }
  },

  async agentCalls(target: Target) { return agentCallsOf(await sessionMessages(target) as Row[]) },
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
  const answer = claudeBulkReadsHandedOver(bytes) ? await runClaudeBulkRead(name, whole, bytes) : undefined
  return (answer ? answer.value : await (CLAUDE_BULK_READS[name] as (input: Input<K>) => unknown)(whole)) as Output<K>
}

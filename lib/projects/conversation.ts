// A project conversation as short text: who said what, which threads it started, and what it is doing
// now. The views, the coordinator's `read_thread` and a session brought into a project all read it.
import type { SessionMessage } from '../types'
import { REPORTS_MESSAGE } from './context'
import type { ProjectConversation, ProjectEntry, ProjectSessionRef, ProjectTask } from './model'

/** Blocks plugins add to a message for the agent, ours included. */
const BRIEFING = /<(brumby_[a-z_]+|[a-z_]+_context|system-reminder)\b[^>]*>[\s\S]*?<\/\1>/g
/** What the project's own operations answer, so a tool call reads as what happened. */
const EVENTS: readonly [RegExp, NonNullable<ProjectEntry['event']>][] = [
  [/^Starting thread \[([a-z0-9]+)\] (.+?) on [a-z-]+(?:\.|$)/m, 'started'],
  [/^Sent to \[([a-z0-9]+)\] (.+?)(?:; it is delivered|$)/m, 'messaged'],
  [/^Remembered as ()(\S+\.md)$/m, 'remembered'],
  [/^Delivered ()(.+) to the project's files$/m, 'delivered'],
]
const ENTRY_MAX = 6_000
/** What a provider writes in the user's place when a turn is cut off. */
const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/

/** Notes an agent saved in its reply, taken out of what it said. One quoted in code is only an example. */
function takeMemories(text: string): { text: string; notes: { title: string; body: string }[] } {
  const notes: { title: string; body: string }[] = []
  const said = text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/)
    .map((part, at) =>
      at % 2
        ? part
        : part
            .replace(/<memory\b([^>]*)>([\s\S]*?)<\/memory>/g, (_all, attributes: string, body: string) => {
              notes.push({ title: attributes.match(/title="([^"]*)"/)?.[1] ?? 'Note', body: body.trim() })
              return ''
            })
            .replace(/<forget\b[^>]*\/>/g, ''),
    )
    .join('')
  return { text: notes.length || said !== text ? said.replace(/\n{3,}/g, '\n\n').trim() : text, notes }
}

export async function readSessionMessages(session: ProjectSessionRef, limit: number): Promise<SessionMessage[]> {
  const { listViewSessionMessages } = await import('../sessionReads')
  const read = () => listViewSessionMessages(session.sessionId, { limit, offset: 0, tail: true }, session.provider)
  return session.providerInstanceId ? (await import('../providerInstances')).withProviderInstance(session.providerInstanceId, session.provider, read) : read()
}

type Block = { type?: string; id?: string; tool_use_id?: string; text?: unknown; name?: unknown; input?: unknown; content?: unknown }
const blocks = (message: SessionMessage): Block[] => {
  const content = message.message?.content
  return typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? (content as Block[]) : []
}
const flat = (value: unknown): string =>
  typeof value === 'string' ? value : Array.isArray(value) ? value.map((item) => flat((item as Block)?.text ?? (item as Block)?.content)).join('\n') : ''

function describeTool(block: Block): string {
  const input = (block.input ?? {}) as Record<string, unknown>
  const about = [input.description, input.command, input.file_path, input.path, input.pattern, input.title].find(
    (item) => typeof item === 'string' && item.trim(),
  )
  const name = String(block.name ?? 'tool').replace(/^mcp__.+?__/, '')
  return about ? `${name}: ${String(about).replace(/\s+/g, ' ').slice(0, 140)}` : name
}

export function conversationEntries(messages: readonly SessionMessage[], running: boolean): Omit<ProjectConversation, 'cut' | 'tasks'> {
  const entries: ProjectEntry[] = [],
    inputs = new Map<string, Record<string, unknown>>()
  let doing: string | null = null,
    joins = false
  const add = (entry: ProjectEntry) => {
    entries.push(entry)
    joins = entry.who === 'agent'
  }
  for (const [index, message] of messages.entries()) {
    if (message.type !== 'user' && message.type !== 'assistant') continue
    const id = message.uuid || String(index),
      at = message.timestamp ? Date.parse(String(message.timestamp)) : NaN
    const when = Number.isFinite(at) ? { at } : {}
    const parts = blocks(message)
    const written = parts
      .filter((part) => part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('\n')
      .replace(BRIEFING, '')
      .trim()
    if (message.type === 'assistant') {
      const { text, notes } = takeMemories(written)
      // A provider writes one reply as several messages; they read as one.
      const previous = entries.at(-1)
      if (text && joins && previous) previous.text = `${previous.text}\n\n${text}`.slice(0, ENTRY_MAX)
      else if (text) add({ id, who: 'agent', text: text.slice(0, ENTRY_MAX), ...when })
      for (const [at, note] of notes.entries())
        add({ id: `${id}:m${at}`, who: 'event', event: 'remembered', text: note.title, detail: `${note.title}\n\n${note.body}`.slice(0, ENTRY_MAX), ...when })
      for (const part of parts) if (part.type === 'tool_use' && part.id) inputs.set(part.id, (part.input ?? {}) as Record<string, unknown>)
      const tool = parts.findLast((part) => part.type === 'tool_use')
      doing = tool ? describeTool(tool) : text ? 'Writing' : doing
    } else if (written.startsWith(REPORTS_MESSAGE)) joins = false
    else if (INTERRUPTED.test(written)) {
      if (entries.at(-1)?.event !== 'stopped') add({ id, who: 'event', event: 'stopped', text: '', ...when })
      doing = null
    } else if (written) {
      add({ id, who: 'user', text: written.slice(0, ENTRY_MAX), ...when })
      doing = null
    }
    for (const [at, part] of parts.entries()) {
      if (part.type !== 'tool_result') continue
      const answer = flat(part.content).slice(0, 2_000)
      for (const [pattern, event] of EVENTS) {
        const found = answer.match(pattern)
        if (!found) continue
        const input = inputs.get(part.tool_use_id ?? '')
        const detail = typeof input?.text === 'string' ? `${typeof input.title === 'string' ? `${input.title}\n\n` : ''}${input.text}` : undefined
        add({
          id: `${id}:${at}`,
          who: 'event',
          event,
          text: found[2]!,
          ...(found[1] ? { thread: found[1] } : {}),
          ...(detail ? { detail: detail.slice(0, ENTRY_MAX) } : {}),
          ...when,
        })
        break
      }
    }
  }
  return { entries, doing: running ? doing : null }
}

async function checklist(messages: SessionMessage[]): Promise<ProjectTask[]> {
  const [{ buildThreadedMessages }, { buildTaskRegistry }] = await Promise.all([import('../threading'), import('../taskRegistry')])
  // Background commands and subagents are tasks to the provider too; only what the agent wrote down is its plan.
  return [...buildTaskRegistry(buildThreadedMessages(messages)).values()]
    .filter((task) => task.subject && !task.taskType && !task.subagentType && !task.command && !task.workflowName)
    .slice(-30)
    .map((task) => ({
      text: task.status === 'in_progress' && task.activeForm ? task.activeForm : task.subject,
      state: task.status === 'completed' ? 'done' : task.status === 'in_progress' ? 'doing' : 'open',
    }))
}

export async function readConversation(session: ProjectSessionRef, running: boolean, limit = 160): Promise<ProjectConversation> {
  const messages = await readSessionMessages(session, limit)
  const read = conversationEntries(messages, running),
    tasks = await checklist(messages).catch(() => [])
  // The step it says it is on means more than the last command it ran.
  return { ...read, doing: running ? (tasks.find((task) => task.state === 'doing')?.text ?? read.doing) : null, tasks, cut: messages.length >= limit }
}

/** The newest part of a conversation, oldest first, within a budget. For an agent to read. */
export async function conversationText(session: ProjectSessionRef, budget = 12_000, read = readSessionMessages): Promise<string> {
  const { entries } = conversationEntries(await read(session, 80), false)
  const lines: string[] = []
  for (const entry of [...entries].reverse()) {
    if (entry.who === 'event') continue
    const line = `${entry.who === 'user' ? 'User' : 'Agent'}: ${entry.text.length > 3_000 ? `${entry.text.slice(0, 3_000)}…` : entry.text}`
    if (line.length > budget) {
      lines.push('…earlier messages omitted')
      break
    }
    budget -= line.length
    lines.push(line)
  }
  return lines.reverse().join('\n\n')
}

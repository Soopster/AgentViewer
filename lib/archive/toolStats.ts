// Tool-level facts of one session: categories, empty/repeat/recovery rates, the
// observed error sequences and where the time went. Pure.
import type { ApiMessage, SessionMessage } from '../types'
import type { ArchiveSequence, ArchiveToolUse, ArchiveVitals, ToolCategory } from './types'

const MAX_SEQUENCES = 20
const MAX_STEPS = 8
const EMPTY_RESULTS = /^(?:no (?:matches|files) found\.?|\(no output\)|\[\]|\{\})?$/i

export function toolCategory(name: string): ToolCategory {
  if (/^(Read|read|read_file|view)$/.test(name)) return 'Read'
  if (/^(Edit|MultiEdit|NotebookEdit|apply_patch|edit|file_change|str_replace_editor)$/.test(name)) return 'Edit'
  if (/^(Write|write|write_file|create_file)$/.test(name)) return 'Write'
  if (/^(Bash|bash|shell|exec_command|local_shell|powershell|BashOutput|KillShell)$/.test(name)) return 'Bash'
  if (/^(Grep|grep|search|rg)$/.test(name)) return 'Grep'
  if (/^(Glob|glob|ls|LS|list_dir)$/.test(name)) return 'Glob'
  if (/^(Task|Agent|spawn_agent|task|subagent)$/.test(name)) return 'Task'
  if (name.startsWith('mcp__') || name === 'Skill' || name === 'ToolSearch') return 'Tool'
  return 'Other'
}

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (typeof (part as { text?: unknown })?.text === 'string' ? (part as { text: string }).text : '')).join('\n')
      : ''

type Call = { name: string; input: string; uuid: string; at: number; message: number; result: string | null; isError: boolean; endAt: number }

export function toolFacts(messages: SessionMessage[]): { tools: Record<string, ArchiveToolUse>; sequences: ArchiveSequence[]; vitals: ArchiveVitals } {
  const calls: Call[] = []
  const byId = new Map<string, Call>()
  for (const [index, message] of messages.entries()) {
    const content = (message.message as Partial<ApiMessage> | undefined)?.content
    if (!Array.isArray(content)) continue
    const at = message.timestamp ? Date.parse(message.timestamp) || 0 : 0
    for (const block of content as unknown as Record<string, unknown>[]) {
      if (block?.type === 'tool_use' && typeof block.name === 'string') {
        const call: Call = {
          name: block.name,
          input: JSON.stringify(block.input ?? {}),
          uuid: message.uuid,
          at,
          message: index,
          result: null,
          isError: false,
          endAt: at,
        }
        calls.push(call)
        if (typeof block.id === 'string') byId.set(block.id, call)
      } else if (block?.type === 'tool_result') {
        const call = byId.get(String(block.tool_use_id))
        if (!call) continue
        call.result = textOf(block.content)
        call.isError = block.is_error === true
        call.endAt = at
      }
    }
  }

  const tools: Record<string, ArchiveToolUse> = {}
  const sequences: ArchiveSequence[] = []
  const vitals: ArchiveVitals = { toolMs: 0, slowest: null, subagents: 0 }
  let open: { sequence: ArchiveSequence; message: number } | null = null
  const finish = (ending: ArchiveSequence['ending']) => {
    if (!open) return
    open.sequence.ending = ending
    const owner = tools[open.sequence.tool]
    if (owner && ending === 'recovered') owner.recovered += 1
    if (owner && ending === 'abandoned') owner.abandoned += 1
    if (sequences.length < MAX_SEQUENCES) sequences.push(open.sequence)
    open = null
  }

  let previous: Call | null = null
  for (const call of calls) {
    const entry = (tools[call.name] ??= { calls: 0, errors: 0, empty: 0, repeats: 0, recovered: 0, abandoned: 0 })
    entry.calls += 1
    const empty = call.result !== null && !call.isError && EMPTY_RESULTS.test(call.result.trim())
    if (call.isError) entry.errors += 1
    if (empty) entry.empty += 1
    // Calls made in one message are parallel, not repeats of each other.
    if (previous && previous.message !== call.message && previous.name === call.name && previous.input === call.input) entry.repeats += 1
    previous = call
    if (toolCategory(call.name) === 'Task') vitals.subagents += 1
    const ms = call.at && call.endAt > call.at ? call.endAt - call.at : 0
    vitals.toolMs += ms
    if (ms && ms > (vitals.slowest?.ms ?? 0)) vitals.slowest = { name: call.name, ms, uuid: call.uuid }

    const status = call.result === null ? 'open' : call.isError ? 'error' : empty ? 'empty' : 'ok'
    const step = { tool: call.name, status, uuid: call.uuid, input: call.input.slice(0, 160), ms } as const
    if (open && call.message !== open.message) {
      if (open.sequence.steps.length < MAX_STEPS) open.sequence.steps.push(step)
      if (status === 'ok') finish('recovered')
      else open.message = call.message
    } else if (!open && (status === 'error' || status === 'empty')) {
      open = { sequence: { tool: call.name, steps: [step], ending: 'unknown' }, message: call.message }
    }
  }
  if (open) {
    const last = (open as { sequence: ArchiveSequence }).sequence.steps.at(-1)!.status
    finish(last === 'open' ? 'open' : 'abandoned')
  }
  if (calls.at(-1)?.result === null) vitals.orphan = true
  return { tools, sequences, vitals }
}

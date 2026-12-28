// The transcript as rows for a native list. No Nitro imports: the smoke runs it under Bun.
import { readableContextText } from '../../../lib/composerContext'
import { buildThreadedMessages, type ThreadedBlock } from '../../../lib/threading'
import type { SessionMessage } from '../../../lib/types'

/** `at` is when its message was written, when the agent records that. */
export type Row = { key: string; at?: number } & (
  | { kind: 'user' | 'text' | 'heading' | 'thinking'; text: string }
  | { kind: 'code'; text: string; language: string }
  | { kind: 'tool'; name: string; summary: string; /** What a shell call ran. */ command?: string; state: 'running' | 'done' | 'failed'; input: string; output: string }
  /** A notice comes from background work, not from the conversation. */
  | { kind: 'note'; text: string; notice?: true }
)

const MAX_DETAIL = 4000
const clip = (text: string) => text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL)}\n… ${text.length - MAX_DETAIL} more characters. Open this session on your computer to read them.` : text
/** What Brumby adds to a message for the agent. The person did not write it. */
const ADDED = /<[a-z_]{4,14}_project_memory>[\s\S]*?<\/[a-z_]{4,14}_project_memory>/g
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const SUMMARY_FIELDS = ['description', 'command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt', 'title']

function toolSummary(input: Record<string, unknown>): string {
  for (const field of SUMMARY_FIELDS) {
    const value = input[field]
    if (typeof value === 'string' && value.trim()) return oneLine(value).slice(0, 160)
    if (Array.isArray(value) && value.every(part => typeof part === 'string') && value.length) return oneLine(value.join(' ')).slice(0, 160)
  }
  return ''
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((block: { type?: string; text?: unknown }) =>
    typeof block?.text === 'string' ? block.text : block?.type === 'image' ? '[Image]' : '').filter(Boolean).join('\n')
}

/** A label cannot style part of its text, so inline marks are dropped rather than shown as symbols. */
export function plainInline(text: string): string {
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(^|[^\w`])`([^`\n]+)`/g, '$1$2')
    .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, (_, label: string, url: string) => label === url ? url : `${label} (${url})`)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*]\s+/gm, '$1• ')
}

/** Lines that are only a heading, or only bold, get a row of their own: a label has one weight. */
export function splitHeadings(text: string): Array<{ heading: boolean; text: string }> {
  const parts: Array<{ heading: boolean; text: string }> = []
  let lines: string[] = []
  const flush = () => {
    const joined = lines.join('\n').trim()
    if (joined) parts.push({ heading: false, text: joined })
    lines = []
  }
  for (const line of text.split('\n')) {
    if (/^#{1,6}\s+\S/.test(line) || /^\*\*[^*]+\*\*:?\s*$/.test(line)) { flush(); parts.push({ heading: true, text: line.trim() }) } else lines.push(line)
  }
  flush()
  return parts
}

export function splitCode(text: string): Array<{ code: boolean; text: string; language: string }> {
  const parts: Array<{ code: boolean; text: string; language: string }> = []
  let lines: string[] = []
  let fence: { mark: string; language: string } | null = null
  const flush = (code: boolean, language = '') => {
    const joined = lines.join('\n')
    if (joined.trim()) parts.push({ code, text: code ? joined : joined.trim(), language })
    lines = []
  }
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(line)
    if (!fence && mark) {
      flush(false)
      fence = { mark: mark[1]!, language: mark[2] ?? '' }
    } else if (fence && mark && mark[1]!.startsWith(fence.mark) && !mark[2]) {
      flush(true, fence.language)
      fence = null
    } else lines.push(line)
  }
  flush(fence !== null, fence?.language)
  return parts
}

function noteFor(block: ThreadedBlock): string | null {
  switch (block.type) {
    case 'image': return 'Image'
    case 'task_notification': return `${('summary' in block && block.summary) || 'Background task'} · ${'status' in block ? String(block.status) : ''}`
    case 'bash_input': return `! ${'command' in block ? String(block.command) : ''}`
    case 'bash_output': return 'stdout' in block ? clip([block.stdout, block.stderr].filter(Boolean).join('\n')) : null
    case 'local_command_stdout': return 'stdout' in block ? clip(String(block.stdout)) : null
    case 'slash_command': return 'command' in block ? `${String(block.command)} ${'args' in block ? String(block.args) : ''}`.trim() : null
    case 'coordinator_mail': return 'Messages from teammates'
    default: return null
  }
}

export function buildRows(messages: SessionMessage[]): Row[] {
  const rows: Row[] = []
  for (const message of buildThreadedMessages(messages)) {
    const time = message.timestamp ? Date.parse(message.timestamp) : NaN
    const first = rows.length
    message.blocks.forEach((block, index) => {
      const key = `${message.uuid}:${index}`
      if (block.type === 'text') {
        const written = (block as { text: string }).text
        const text = message.role === 'user' ? readableContextText(written).replace(ADDED, '') : written
        if (!text.trim()) return
        if (message.role === 'user') { rows.push({ kind: 'user', key, text: text.trim() }); return }
        splitCode(text).forEach((part, at) => {
          if (part.code) rows.push({ kind: 'code', key: `${key}:${at}`, text: part.text, language: part.language })
          else splitHeadings(part.text).forEach((piece, line) => rows.push({ kind: piece.heading ? 'heading' : 'text', key: `${key}:${at}:${line}`, text: plainInline(piece.text) }))
        })
      } else if (block.type === 'tool_thread') {
        const { toolUse, result } = block as Extract<ThreadedBlock, { type: 'tool_thread' }>
        rows.push({
          kind: 'tool', key: `tool:${toolUse.id}:${key}`,
          name: toolUse.mcp ? `${toolUse.mcp.server} · ${toolUse.mcp.tool}` : toolUse.name,
          summary: toolSummary(toolUse.input ?? {}),
          ...(typeof toolUse.input?.command === 'string' ? { command: oneLine(toolUse.input.command).slice(0, 300) } : {}),
          // Whether a call without a result is running is only known with the turn, which the screen has.
          state: !result ? 'running' : result.is_error ? 'failed' : 'done',
          input: clip(JSON.stringify(toolUse.input ?? {}, null, 2)),
          output: result ? clip(contentText(result.content)) : '',
        })
      } else if (block.type === 'thinking') {
        const text = plainInline((block as { thinking?: string }).thinking ?? '').trim()
        if (text) rows.push({ kind: 'thinking', key, text: clip(text) })
      } else {
        const note = noteFor(block)
        if (note?.trim()) rows.push({ kind: 'note', key, text: note.trim(), ...(block.type === 'task_notification' || block.type === 'coordinator_mail' ? { notice: true } : {}) })
      }
    })
    if (Number.isFinite(time)) for (const row of rows.slice(first)) row.at = time
  }
  return rows
}

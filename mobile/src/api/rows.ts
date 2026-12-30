// The transcript as rows for a native list. No Nitro imports: the smoke runs it under Bun.
import { readableContextText } from '../../../lib/composerContext'
import { buildThreadedMessages, type ThreadedBlock } from '../../../lib/threading'
import type { SessionMessage } from '../../../lib/types'
import { editsOf, type DiffLines } from './diff'
import { tableAt, type Table } from './markdown'

/** `at` is when its message was written, when the agent records that. */
export type Row = { key: string; at?: number } & (
  | { kind: 'user' | 'thinking'; text: string }
  /** `source` is as it was written, with its marks; `text` is what a person copies or hears. */
  | { kind: 'text' | 'heading'; text: string; source: string }
  | { kind: 'table'; text: string; table: Table }
  | { kind: 'code'; text: string; language: string }
  | {
      kind: 'tool'
      name: string
      summary: string
      /** What a shell call ran. */ command?: string
      state: 'running' | 'done' | 'failed'
      input: string
      output: string
      /** What it does to a file, when it edits one. */ change?: { path: string; diff: DiffLines }
      /** The sub-agent this call started, once its result names it. */ agent?: string
    }
  /** `path` is where its computer serves it. */
  | { kind: 'image'; path: string }
  /** A notice comes from background work, not from the conversation. */
  | { kind: 'note'; text: string; notice?: true }
)

const MAX_DETAIL = 4000
const clip = (text: string) =>
  text.length > MAX_DETAIL
    ? `${text.slice(0, MAX_DETAIL)}\n… ${text.length - MAX_DETAIL} more characters. Open this session on your computer to read them.`
    : text
/** What Brumby adds to a message for the agent. The person did not write it. */
const ADDED = /<[a-z_]{4,14}_project_memory>[\s\S]*?<\/[a-z_]{4,14}_project_memory>/g
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const SUMMARY_FIELDS = ['description', 'command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt', 'title']

function toolSummary(input: Record<string, unknown>): string {
  for (const field of SUMMARY_FIELDS) {
    const value = input[field]
    if (typeof value === 'string' && value.trim()) return oneLine(value).slice(0, 160)
    if (Array.isArray(value) && value.every((part) => typeof part === 'string') && value.length) return oneLine(value.join(' ')).slice(0, 160)
  }
  return ''
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block: { type?: string; text?: unknown }) => (typeof block?.text === 'string' ? block.text : block?.type === 'image' ? '[Image]' : ''))
    .filter(Boolean)
    .join('\n')
}

/** Markdown read as plain text: for copying, reading aloud, and where nothing can style part of a text. */
export function plainInline(text: string): string {
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(^|[^\w`])`([^`\n]+)`/g, '$1$2')
    .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, (_, label: string, url: string) => (label === url ? url : `${label} (${url})`))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*]\s+/gm, '$1• ')
}

type Piece = { heading: boolean; text: string; table?: Table }
/** Headings, lines that are only bold, and tables get a row of their own. */
export function splitHeadings(text: string): Piece[] {
  const parts: Piece[] = []
  let held: string[] = []
  const flush = () => {
    const joined = held.join('\n').replace(/^\s*\n|\s+$/g, '')
    if (joined.trim()) parts.push({ heading: false, text: joined })
    held = []
  }
  const lines = text.split('\n')
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    const found = tableAt(lines, at)
    if (found) {
      flush()
      parts.push({ heading: false, text: lines.slice(at, at + found.lines).join('\n'), table: found.table })
      at += found.lines - 1
      continue
    }
    if (/^#{1,6}\s+\S/.test(line) || /^\*\*[^*]+\*\*:?\s*$/.test(line)) {
      flush()
      parts.push({ heading: true, text: line.trim() })
    } else held.push(line)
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

const STARTS_AGENT = /^(agent|task)$/i

/** The pictures in some content. Only ones the computer sends by reference: see `media` in lib/web/wireMessages.ts. */
function picturesIn(content: unknown): string[] {
  if (!Array.isArray(content)) return []
  return content.flatMap((block: { type?: string; source?: { type?: string; url?: unknown } }) =>
    block?.type === 'image' && block.source?.type === 'url' && typeof block.source.url === 'string' && block.source.url.startsWith('/api/')
      ? [block.source.url]
      : [],
  )
}

function noteFor(block: ThreadedBlock): string | null {
  switch (block.type) {
    case 'image':
      return 'Image'
    case 'task_notification':
      return `${('summary' in block && block.summary) || 'Background task'} · ${'status' in block ? String(block.status) : ''}`
    case 'bash_input':
      return `! ${'command' in block ? String(block.command) : ''}`
    case 'bash_output':
      return 'stdout' in block ? clip([block.stdout, block.stderr].filter(Boolean).join('\n')) : null
    case 'local_command_stdout':
      return 'stdout' in block ? clip(String(block.stdout)) : null
    case 'slash_command':
      return 'command' in block ? `${String(block.command)} ${'args' in block ? String(block.args) : ''}`.trim() : null
    case 'coordinator_mail':
      return 'Messages from teammates'
    default:
      return null
  }
}

/** What the agent last read before answering, which is what its context held. Null when it does not say. */
export function contextTokens(messages: readonly SessionMessage[]): number | null {
  for (let at = messages.length - 1; at >= 0; at--) {
    const usage = (messages[at]!.message as { usage?: Record<string, unknown> } | undefined)?.usage
    if (!usage) continue
    const count = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].reduce(
      (sum, name) => sum + (typeof usage[name] === 'number' ? usage[name] : 0),
      0,
    )
    if (count > 0) return count
  }
  return null
}

/** The model that wrote the latest reply. Claude's list of models does not say which one a session uses. */
export function latestModel(messages: readonly SessionMessage[]): string | null {
  for (let at = messages.length - 1; at >= 0; at--) {
    const held = messages[at]!
    const model = held.type === 'assistant' && !held.parent_tool_use_id ? (held.message as { model?: unknown } | undefined)?.model : null
    if (typeof model === 'string' && model && model !== '<synthetic>') return model
  }
  return null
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
        if (message.role === 'user') {
          rows.push({ kind: 'user', key, text: text.trim() })
          return
        }
        splitCode(text).forEach((part, at) => {
          if (part.code) rows.push({ kind: 'code', key: `${key}:${at}`, text: part.text, language: part.language })
          else
            splitHeadings(part.text).forEach((piece, line) =>
              rows.push(
                piece.table
                  ? { kind: 'table', key: `${key}:${at}:${line}`, text: piece.text, table: piece.table }
                  : { kind: piece.heading ? 'heading' : 'text', key: `${key}:${at}:${line}`, text: plainInline(piece.text), source: piece.text },
              ),
            )
        })
      } else if (block.type === 'tool_thread') {
        const { toolUse, result } = block as Extract<ThreadedBlock, { type: 'tool_thread' }>
        const answer = result ? contentText(result.content) : ''
        const change = editsOf(toolUse.input ?? {})
        const agent = STARTS_AGENT.test(toolUse.name) ? /\bagentId: ([\w-]+)/.exec(answer)?.[1] : undefined
        rows.push({
          kind: 'tool',
          key: `tool:${toolUse.id}:${key}`,
          name: toolUse.mcp ? `${toolUse.mcp.server} · ${toolUse.mcp.tool}` : toolUse.name,
          summary: toolSummary(toolUse.input ?? {}),
          ...(typeof toolUse.input?.command === 'string' ? { command: oneLine(toolUse.input.command).slice(0, 300) } : {}),
          // Whether a call without a result is running is only known with the turn, which the screen has.
          state: !result ? 'running' : result.is_error ? 'failed' : 'done',
          input: clip(JSON.stringify(toolUse.input ?? {}, null, 2)),
          output: clip(answer),
          ...(change ? { change } : {}),
          ...(agent ? { agent } : {}),
        })
        if (result) picturesIn(result.content).forEach((path, at) => rows.push({ kind: 'image', key: `${key}:image:${at}`, path }))
      } else if (block.type === 'thinking') {
        const text = plainInline((block as { thinking?: string }).thinking ?? '').trim()
        if (text) rows.push({ kind: 'thinking', key, text: clip(text) })
      } else if (picturesIn([block]).length) {
        rows.push({ kind: 'image', key, path: picturesIn([block])[0]! })
      } else {
        const note = noteFor(block)
        if (note?.trim())
          rows.push({
            kind: 'note',
            key,
            text: note.trim(),
            ...(block.type === 'task_notification' || block.type === 'coordinator_mail' ? { notice: true } : {}),
          })
      }
    })
    if (Number.isFinite(time)) for (const row of rows.slice(first)) row.at = time
  }
  return rows
}

// Other agents' history files (JSON, JSON Lines, aider Markdown), read by shape:
// anything with a speaker and text is a message. The app's own providers are
// still read only through their SDKs; this is a one-off import.
import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import type { ImportedChat, ImportedMessage } from './chatImport'

type Json = Record<string, any>
const USER = new Set(['user', 'human', 'user_message', 'usermessage', 'prompt', 'userprompt'])
const ASSISTANT = new Set(['assistant', 'model', 'gemini', 'ai', 'agent', 'bot', 'assistant_message', 'agentmessage', 'qwen', 'planner_response'])
const SKIP = new Set(['node_modules', '.git', 'extensions', 'cache'])
const MAX_FILE = 100 * 1024 * 1024
const MAX_FILES = 20_000

function textOf(value: unknown, depth = 0): string {
  if (typeof value === 'string') return value
  if (!value || depth > 4) return ''
  if (Array.isArray(value)) return value.map((part) => textOf(part, depth + 1)).filter(Boolean).join('\n')
  const part = value as Json
  if (part.type && /tool|thinking|reasoning|image/i.test(String(part.type))) return ''
  for (const key of ['text', 'Text', 'content', 'Content', 'parts', 'message', 'data', 'value', 'prompt', 'query', 'Prompt', 'Response']) {
    const found = textOf(part[key], depth + 1)
    if (found) return found
  }
  return ''
}

function speaker(node: Json): 'user' | 'assistant' | null {
  const names = [node.User ? 'user' : node.Agent ? 'agent' : null, node.variant, node.role, node.sender, node.author?.role ?? node.author, node.message?.role, node.payload?.role, node.data?.role, node.type, node.kind, node.source]
  for (const name of names) {
    if (typeof name !== 'string') continue
    const key = name.toLowerCase().replace(/[.:-]/g, '_')
    if (USER.has(key)) return 'user'
    if (ASSISTANT.has(key)) return 'assistant'
  }
  return null
}

const time = (node: Json) => {
  const value = node.timestampMs ?? node.timestamp ?? node.created_at ?? node.createdAt ?? node.ts ?? node.time ?? node.message?.timestamp
  const at = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(String(value))
  return Number.isFinite(at) ? at : 0
}

type Found = ImportedMessage & { session: string }

/** Formats that name no speaker: the event itself says who spoke. */
function special(node: Json): Omit<Found, 'session' | 'at'>[] | null {
  const said = (role: 'user' | 'assistant', value: unknown) => { const text = textOf(value).trim(); return text ? [{ role, text }] : [] }
  // Cline, Roo and Kilo: the first thing "said" is the task, then feedback.
  if (node.type === 'say' && typeof node.say === 'string') return node.say === 'user_feedback' || node.say === 'task' ? said('user', node.text) : node.say === 'text' || node.say === 'completion_result' ? said('assistant', node.text) : []
  if (node.kind === 'UserPromptEvent') return said('user', node.presentablePrompt ?? node.prompt)
  if (node.kind === 'MarkdownBlockUpdatedEvent' || node.kind === 'ResultBlockUpdatedEvent') return said('assistant', node.text ?? node.result)
  if (node.type === 'TurnBegin') return said('user', node.payload?.user_input)
  if (node.type === 'ContentPart') return node.payload?.type === 'text' ? said('assistant', node.payload.text) : []
  if (node.type === 'session.input') return said('user', node.session_input?.prompt)
  if (node.type === 'assistant_message.end') return said('assistant', node.assistant_message_end?.assistant_message)
  // Warp: what was asked; its replies are not stored locally.
  if (typeof node.Query?.text === 'string') return said('user', node.Query.text)
  // Kiro's database: one history entry holds both sides.
  if (node.user?.content?.Prompt || node.assistant?.Response || node.assistant?.ToolUse) return [...said('user', node.user?.content?.Prompt?.prompt), ...said('assistant', node.assistant?.Response?.content ?? node.assistant?.ToolUse?.content)]
  // Cursor's database: a bubble's type is 1 for the person, 2 for the agent.
  if ((node.type === 1 || node.type === 2) && typeof node.text === 'string' && ('bubbleId' in node || '_v' in node)) return said(node.type === 1 ? 'user' : 'assistant', node.text)
  // VS Code and Positron chat: one request holds the prompt and the reply.
  if (typeof node.message?.text === 'string' && Array.isArray(node.response)) {
    const reply = node.response.map((part: Json) => typeof part?.value === 'string' ? part.value : '').join('')
    return [...said('user', node.message.text), ...said('assistant', reply)]
  }
  return null
}

const parsed = (value: string): unknown => { try { return JSON.parse(value) } catch { return null } }

function walk(value: unknown, session: string, found: Found[], depth: number) {
  if (!value || typeof value !== 'object' || depth > 8) return
  if (Array.isArray(value)) { for (const item of value) walk(item, session, found, depth + 1); return }
  const node = value as Json
  const own = typeof node.sessionId === 'string' ? node.sessionId : typeof node.session_id === 'string' ? node.session_id : session
  const events = special(node)
  if (events) { for (const event of events) found.push({ ...event, at: time(node), session: own }); return }
  const role = speaker(node)
  const text = role ? textOf(node.User?.content || node.Agent?.content || node.content || node.Content || node.blocks || (node.parts ?? node.text ?? node.message ?? node.payload ?? node.data)).trim() : ''
  if (role && text) { found.push({ role, text, at: time(node), session: own }); return }
  for (const [key, child] of Object.entries(node)) {
    // Some stores keep a record as a JSON string inside another record.
    if (typeof child === 'string' && key.endsWith('_json') && child.startsWith('{')) walk(parsed(child), own, found, depth + 1)
    else walk(child, own, found, depth + 1)
  }
}

function aider(markdown: string): Found[] {
  const found: Found[] = []
  let session = '0'
  for (const line of markdown.split('\n')) {
    if (line.startsWith('# aider chat started at ')) { session = line.slice(24).trim(); continue }
    const role = line.startsWith('#### ') ? 'user' : line.startsWith('> ') ? null : 'assistant'
    const body = role === 'user' ? line.slice(5) : line
    if (!role || !body.trim()) continue
    const last = found.at(-1)
    if (last && last.role === role && last.session === session) last.text += `\n${body}`
    else found.push({ role, text: body, at: Date.parse(session) || 0, session })
  }
  return found
}

export function parseHistoryFile(name: string, content: string): Found[] {
  if (name.endsWith('.md')) return /^# aider chat started at /m.test(content) ? aider(content) : []
  const found: Found[] = []
  try {
    walk(JSON.parse(content), '', found, 0)
  } catch {
    for (const line of content.split('\n')) {
      if (!line.startsWith('{')) continue
      try { walk(JSON.parse(line), '', found, 0) } catch { /* a torn line */ }
    }
  }
  // Cline-style UI logs open with the task, said without saying who.
  if (name.endsWith('ui_messages.json') && found[0]) found[0].role = 'user'
  return found
}

const DATABASE = /\.(sqlite3?|db|vscdb)$/i
const WANTED = /\.(json|jsonl|ndjson|chat|md|sqlite3?|db|vscdb)$/i
const MAX_ROWS = 100_000
const SESSION_COLUMNS = ['session_id', 'conversation_id', 'thread_id', 'chat_id']
const BODY_COLUMNS = ['content', 'parts', 'content_json', 'llm_data', 'user_data', 'text', 'message', 'data', 'value', 'input', 'conversation_data']

type Database = { all: (sql: string) => Json[]; close: () => void }

async function openReadOnly(file: string): Promise<Database> {
  if (process.versions.bun) {
    const { Database } = await (0, eval)('import("bun:sqlite")')
    const db = new Database(file, { readonly: true })
    return { all: (sql) => db.query(sql).all(), close: () => db.close() }
  }
  const { DatabaseSync } = await (0, eval)('import("node:sqlite")')
  const db = new DatabaseSync(file, { readOnly: true })
  return { all: (sql) => db.prepare(sql).all(), close: () => db.close() }
}

/** A column's value as text: Zed and others store their JSON compressed. */
function columnText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!(value instanceof Uint8Array)) return ''
  const bytes = Buffer.from(value)
  const zstd = bytes.length > 4 && bytes.readUInt32LE(0) === 0xfd2fb528
  try {
    return (zstd ? zstdDecompressSync(bytes, { maxOutputLength: MAX_FILE }) : bytes).toString('utf8')
  } catch {
    return ''
  }
}

/** Agent databases (Crush, Goose, Zed, Cursor, Shelley, Warp, Kiro): any table
 * whose rows name a speaker, or hold JSON that does. */
export async function parseDatabase(file: string): Promise<Found[]> {
  const db = await openReadOnly(file)
  const found: Found[] = []
  try {
    for (const { name } of db.all("SELECT name FROM sqlite_master WHERE type = 'table'")) {
      const table = `"${String(name).replaceAll('"', '""')}"`
      const columns = db.all(`PRAGMA table_info(${table})`).map((column) => String(column.name))
      const bodies = BODY_COLUMNS.filter((column) => columns.includes(column))
      if (!bodies.length) continue
      const session = SESSION_COLUMNS.find((column) => columns.includes(column))
      for (const row of db.all(`SELECT * FROM ${table} LIMIT ${MAX_ROWS}`)) {
        const own = String(row[session ?? 'id'] ?? row.key ?? name)
        const values = bodies.map((column) => { const text = columnText(row[column]); return /^\s*[[{]/.test(text) ? parsed(text) : text }).filter(Boolean)
        const role = speaker({ role: row.role, type: row.type, sender: row.sender })
        const at = time({ timestamp: row.created_at ?? row.timestamp ?? row.start_ts ?? row.updated_at })
        const before = found.length
        if (role) {
          const text = values.map((value) => textOf(value)).find((value) => value.trim())?.trim()
          if (text) found.push({ role, text, at, session: own })
        } else for (const value of values) if (typeof value === 'object') walk(value, own, found, 0)
        for (let index = before; index < found.length; index += 1) found[index].at ||= at
      }
    }
  } catch {
    // Not a database we can read.
  } finally {
    db.close()
  }
  return found
}

async function filesUnder(target: string): Promise<string[]> {
  if ((await stat(target)).isFile()) return [target]
  const files: string[] = []
  const visit = async (directory: string, depth: number) => {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      if (files.length >= MAX_FILES) return
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) { if (depth < 8 && !SKIP.has(entry.name)) await visit(full, depth + 1) }
      else if (entry.isFile() && WANTED.test(entry.name)) files.push(full)
    }
  }
  await visit(target, 0)
  return files
}

export async function readHistory(target: string): Promise<ImportedChat[]> {
  const chats: ImportedChat[] = []
  // The agent's own folder name (".gemini") is the most useful label there is.
  const source = target.split(path.sep).reverse().find((part) => /^\.[a-z]/i.test(part))?.slice(1) ?? path.basename(target)
  for (const file of await filesUnder(target)) {
    const info = await stat(file).catch(() => null)
    if (!info || info.size > (DATABASE.test(file) ? 4 * MAX_FILE : MAX_FILE)) continue
    const messages = DATABASE.test(file) ? await parseDatabase(file).catch(() => []) : parseHistoryFile(file, await readFile(file, 'utf8').catch(() => ''))
    const sessions = new Map<string, Found[]>()
    for (const message of messages) sessions.set(message.session, [...sessions.get(message.session) ?? [], message])
    for (const [session, rows] of sessions) {
      if (!rows.some((row) => row.role === 'user')) continue
      chats.push({
        id: createHash('sha1').update(`history:${file}:${session}`).digest('hex').slice(0, 20),
        source, title: rows.find((row) => row.role === 'user')!.text.replace(/\s+/g, ' ').slice(0, 80),
        updatedAt: Math.max(...rows.map((row) => row.at)) || info.mtimeMs,
        messages: rows.map(({ role, text, at }) => ({ role, text, at })),
      })
    }
  }
  return chats
}

// Other agents' history files (JSON, JSON Lines, aider Markdown), read by shape:
// anything with a speaker and text is a message. The app's own providers are
// still read only through their SDKs; this is a one-off import.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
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
  if (Array.isArray(value))
    return value
      .map((part) => textOf(part, depth + 1))
      .filter(Boolean)
      .join('\n')
  const part = value as Json
  if (part.type && /tool|thinking|reasoning|image/i.test(String(part.type))) return ''
  for (const key of ['text', 'Text', 'content', 'Content', 'parts', 'message', 'data', 'value', 'prompt', 'query', 'Prompt', 'Response']) {
    const found = textOf(part[key], depth + 1)
    if (found) return found
  }
  return ''
}

function speaker(node: Json): 'user' | 'assistant' | null {
  const names = [
    node.User ? 'user' : node.Agent ? 'agent' : null,
    node.variant,
    node.role,
    node.sender,
    node.author?.role ?? node.author,
    node.message?.role,
    node.payload?.role,
    node.data?.role,
    node.type,
    node.kind,
    node.source,
  ]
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
  const said = (role: 'user' | 'assistant', value: unknown) => {
    const text = textOf(value).trim()
    return text ? [{ role, text }] : []
  }
  // Cline, Roo and Kilo: the first thing "said" is the task, then feedback.
  if (node.type === 'say' && typeof node.say === 'string')
    return node.say === 'user_feedback' || node.say === 'task'
      ? said('user', node.text)
      : node.say === 'text' || node.say === 'completion_result'
        ? said('assistant', node.text)
        : []
  if (node.kind === 'UserPromptEvent') return said('user', node.presentablePrompt ?? node.prompt)
  if (node.kind === 'MarkdownBlockUpdatedEvent' || node.kind === 'ResultBlockUpdatedEvent') return said('assistant', node.text ?? node.result)
  if (node.type === 'TurnBegin') return said('user', node.payload?.user_input)
  if (node.type === 'ContentPart') return node.payload?.type === 'text' ? said('assistant', node.payload.text) : []
  if (node.type === 'session.input') return said('user', node.session_input?.prompt)
  if (node.type === 'assistant_message.end') return said('assistant', node.assistant_message_end?.assistant_message)
  // fx events and Muse's session log.
  if (typeof node.user?.text === 'string') return said('user', node.user.text)
  if (typeof node.assistant?.text === 'string') return said('assistant', node.assistant.text)
  if (typeof node.intent?.prompt === 'string') return said('user', node.intent.prompt)
  if (node.kind === 'assistant_message_committed') return said('assistant', node.text)
  // Visual Studio traces carry each turn's messages as a JSON string attribute.
  if ((node.key === 'gen_ai.input.messages' || node.key === 'gen_ai.output.messages') && typeof node.value?.stringValue === 'string') {
    const list = parsed(node.value.stringValue)
    const spoken = Array.isArray(list)
      ? list.flatMap((item: Json) => (item.role === 'user' ? said('user', item.parts) : item.role === 'assistant' ? said('assistant', item.parts) : []))
      : []
    // Each request repeats what came before; keep the latest of each.
    return node.key === 'gen_ai.input.messages' ? spoken.filter((message) => message.role === 'user').slice(-1) : spoken
  }
  // Warp: what was asked; its replies are not stored locally.
  if (typeof node.Query?.text === 'string') return said('user', node.Query.text)
  // Kiro's database: one history entry holds both sides.
  if (node.user?.content?.Prompt || node.assistant?.Response || node.assistant?.ToolUse)
    return [...said('user', node.user?.content?.Prompt?.prompt), ...said('assistant', node.assistant?.Response?.content ?? node.assistant?.ToolUse?.content)]
  // Cursor's database: a bubble's type is 1 for the person, 2 for the agent.
  if ((node.type === 1 || node.type === 2) && typeof node.text === 'string' && ('bubbleId' in node || '_v' in node))
    return said(node.type === 1 ? 'user' : 'assistant', node.text)
  // VS Code and Positron chat: one request holds the prompt and the reply.
  if (typeof node.message?.text === 'string' && Array.isArray(node.response)) {
    const reply = node.response.map((part: Json) => (typeof part?.value === 'string' ? part.value : '')).join('')
    return [...said('user', node.message.text), ...said('assistant', reply)]
  }
  return null
}

const parsed = (value: string): unknown => {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function walk(value: unknown, session: string, found: Found[], depth: number) {
  if (!value || typeof value !== 'object' || depth > 8) return
  if (Array.isArray(value)) {
    for (const item of value) walk(item, session, found, depth + 1)
    return
  }
  const node = value as Json
  const traced = Array.isArray(node.attributes) ? node.attributes.find((entry: Json) => entry?.key === 'gen_ai.conversation.id')?.value?.stringValue : undefined
  const own = traced ?? (typeof node.sessionId === 'string' ? node.sessionId : typeof node.session_id === 'string' ? node.session_id : session)
  const events = special(node)
  if (events) {
    for (const event of events) found.push({ ...event, at: time(node), session: own })
    return
  }
  const role = speaker(node)
  const text = role
    ? textOf(
        node.User?.content ||
          node.Agent?.content ||
          node.content ||
          node.Content ||
          node.blocks ||
          (node.parts ?? node.text ?? node.message ?? node.payload ?? node.data),
      ).trim()
    : ''
  if (role && text) {
    found.push({ role, text, at: time(node), session: own })
    return
  }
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
    if (line.startsWith('# aider chat started at ')) {
      session = line.slice(24).trim()
      continue
    }
    const role = line.startsWith('#### ') ? 'user' : line.startsWith('> ') ? null : 'assistant'
    const body = role === 'user' ? line.slice(5) : line
    if (!role || !body.trim()) continue
    const last = found.at(-1)
    if (last && last.role === role && last.session === session) last.text += `\n${body}`
    else found.push({ role, text: body, at: Date.parse(session) || 0, session })
  }
  return found
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', emsp: ' ', '#39': "'" }
const unmarked = (html: string) =>
  html
    .replace(/<(br|\/p|\/li|\/pre|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#39|\w+);/g, (all, name) => ENTITIES[name] ?? all)

/** Google Takeout's "My Activity" page for Gemini Apps: prompt, date, reply. */
function geminiApps(html: string): Found[] {
  return html
    .split('<div class="outer-cell')
    .slice(1)
    .flatMap((cell, at): Found[] => {
      const body = /mdl-typography--body-1">Prompted(?:&nbsp;|\s)([\s\S]*?)<\/div>/.exec(cell)?.[1]
      if (!body) return []
      const [, prompt, date, reply] = /^([\s\S]*?)<br>\s*((?:[A-Z][a-z]{2} \d{1,2}, \d{4}|\d{1,2} [A-Z][a-z]{2} \d{4}),[^<]*)<br>([\s\S]*)$/.exec(body) ?? [
        ,
        body,
        '',
        '',
      ]
      const when = Date.parse(String(date).replace(/\s+/g, ' ')) || 0
      const session = String(at)
      return [
        { role: 'user' as const, text: unmarked(prompt!).trim(), at: when, session },
        { role: 'assistant' as const, text: unmarked(reply!).trim(), at: when, session },
      ].filter((message) => message.text)
    })
}

export function parseHistoryFile(name: string, content: string): Found[] {
  if (name.endsWith('.html')) return content.includes('Gemini Apps') ? geminiApps(content) : []
  if (name.endsWith('.md')) return /^# aider chat started at /m.test(content) ? aider(content) : []
  const found: Found[] = []
  try {
    walk(JSON.parse(content), '', found, 0)
  } catch {
    for (const line of content.split('\n')) {
      if (!line.startsWith('{')) continue
      try {
        walk(JSON.parse(line), '', found, 0)
      } catch {
        /* a torn line */
      }
    }
  }
  // Cline-style UI logs open with the task, said without saying who.
  if (name.endsWith('ui_messages.json') && found[0]) found[0].role = 'user'
  return found
}

const DATABASE = /\.(sqlite3?|db|vscdb)$/i
const WANTED = /\.(json|jsonl|ndjson|chat|md|html|sqlite3?|db|vscdb)$/i
const MAX_ROWS = 100_000
const SESSION_COLUMNS = ['session_id', 'conversation_id', 'thread_id', 'chat_id']
const BODY_COLUMNS = ['content', 'parts', 'content_json', 'llm_data', 'user_data', 'text', 'message', 'data', 'value', 'input', 'conversation_data']

type Database = { all: (sql: string) => Json[]; close: () => void }

async function openReadOnly(file: string): Promise<Database> {
  if (process.versions.bun) {
    const { Database } = await (0, eval)('import("bun:sqlite")')
    let db = new Database(file, { readonly: true })
    try {
      db.query('SELECT 1 FROM sqlite_master LIMIT 1').all()
    } catch (error) {
      // A cleanly closed WAL database has no side files, and Bun cannot open it read-only without them.
      // With no log beside it nothing is writing, so it can be read as an unchanging file.
      db.close()
      if (existsSync(`${file}-wal`)) throw error
      db = new Database(`${pathToFileURL(file).href}?immutable=1`, { readonly: true })
    }
    return { all: (sql) => db.query(sql).all(), close: () => db.close() }
  }
  const { DatabaseSync } = await (0, eval)('import("node:sqlite")')
  const db = new DatabaseSync(file, { readOnly: true })
  return { all: (sql) => db.prepare(sql).all(), close: () => db.close() }
}

/** The bytes of the first length-delimited field `number` in a protobuf message. */
function field(bytes: Uint8Array, number: number): Uint8Array | null {
  let at = 0
  const varint = () => {
    let value = 0
    for (let scale = 1; at < bytes.length; scale *= 128) {
      const byte = bytes[at++]!
      value += (byte & 127) * scale
      if (byte < 128) break
    }
    return value
  }
  while (at < bytes.length) {
    const tag = varint()
    const wire = tag % 8
    if (wire === 0) varint()
    else if (wire === 1) at += 8
    else if (wire === 5) at += 4
    else if (wire === 2) {
      const length = varint()
      if (Math.floor(tag / 8) === number) return bytes.subarray(at, at + length)
      at += length
    } else return null
  }
  return null
}

const dig = (bytes: unknown, ...path: number[]) => {
  let found = bytes instanceof Uint8Array ? bytes : null
  for (const number of path) found = found && field(found, number)
  return found ? Buffer.from(found).toString('utf8').trim() : ''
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
    // Piebald keeps a message's words three joins away from it.
    const names = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name))
    if (names.has('message_node_text') && names.has('message_content_nodes')) {
      for (const row of db.all(`SELECT m.parent_chat_id AS chat, m.role AS role, m.created_at AS created_at, t.content AS content
        FROM messages m JOIN message_parts p ON p.parent_chat_message_id = m.id
        JOIN message_part_text pt ON pt.message_part_id = p.id AND pt.is_thinking = 0
        JOIN message_content_nodes n ON n.parent_text_part_id = p.id
        JOIN message_node_text t ON t.node_id = n.id
        ORDER BY m.id, p.part_index, n.node_index LIMIT ${MAX_ROWS}`)) {
        const role = speaker({ role: row.role })
        if (role && String(row.content).trim())
          found.push({ role, text: String(row.content), at: time({ timestamp: row.created_at }), session: String(row.chat) })
      }
      return found
    }
    // Antigravity: one protobuf per step; 14 is a prompt, 15 the model's reply.
    if (names.has('steps') && db.all('PRAGMA table_info(steps)').some((column) => column.name === 'step_payload')) {
      for (const row of db.all(`SELECT step_type, step_payload FROM steps ORDER BY idx LIMIT ${MAX_ROWS}`)) {
        const type = Number(row.step_type)
        const text = type === 14 ? dig(row.step_payload, 19, 3, 1) : type === 15 ? dig(row.step_payload, 20, 1) : ''
        if (text) found.push({ role: type === 14 ? 'user' : 'assistant', text, at: 0, session: 'steps' })
      }
      return found
    }
    for (const { name } of db.all("SELECT name FROM sqlite_master WHERE type = 'table'")) {
      const table = `"${String(name).replaceAll('"', '""')}"`
      const columns = db.all(`PRAGMA table_info(${table})`).map((column) => String(column.name))
      const bodies = BODY_COLUMNS.filter((column) => columns.includes(column))
      if (!bodies.length) continue
      const session = SESSION_COLUMNS.find((column) => columns.includes(column))
      for (const row of db.all(`SELECT * FROM ${table} LIMIT ${MAX_ROWS}`)) {
        const own = String(row[session ?? 'id'] ?? row.key ?? name)
        const values = bodies
          .map((column) => {
            const text = columnText(row[column])
            return /^\s*[[{]/.test(text) ? parsed(text) : text
          })
          .filter(Boolean)
        const role = speaker({ role: row.role, type: row.type, sender: row.sender })
        const at = time({ timestamp: row.created_at ?? row.timestamp ?? row.start_ts ?? row.created_timestamp ?? row.updated_at })
        const before = found.length
        if (role) {
          const text = values
            .map((value) => textOf(value))
            .find((value) => value.trim())
            ?.trim()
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
      if (entry.isDirectory()) {
        if (depth < 8 && !SKIP.has(entry.name)) await visit(full, depth + 1)
      } else if (entry.isFile() && WANTED.test(entry.name)) files.push(full)
    }
  }
  await visit(target, 0)
  return files
}

export async function readHistory(target: string): Promise<ImportedChat[]> {
  const chats: ImportedChat[] = []
  // The agent's own folder name (".gemini") is the most useful label there is.
  const source =
    target
      .split(path.sep)
      .reverse()
      .find((part) => /^\.[a-z]/i.test(part))
      ?.slice(1) ?? path.basename(target)
  for (const file of await filesUnder(target)) {
    const info = await stat(file).catch(() => null)
    if (!info || info.size > (DATABASE.test(file) ? 4 * MAX_FILE : MAX_FILE)) continue
    const messages = DATABASE.test(file) ? await parseDatabase(file).catch(() => []) : parseHistoryFile(file, await readFile(file, 'utf8').catch(() => ''))
    const sessions = new Map<string, Found[]>()
    for (const message of messages) sessions.set(message.session, [...(sessions.get(message.session) ?? []), message])
    for (const [session, rows] of sessions) {
      if (!rows.some((row) => row.role === 'user')) continue
      chats.push({
        id: createHash('sha1').update(`history:${file}:${session}`).digest('hex').slice(0, 20),
        source,
        title: rows
          .find((row) => row.role === 'user')!
          .text.replace(/\s+/g, ' ')
          .slice(0, 80),
        updatedAt: Math.max(...rows.map((row) => row.at)) || info.mtimeMs,
        messages: rows.map(({ role, text, at }) => ({ role, text, at })),
      })
    }
  }
  return chats
}

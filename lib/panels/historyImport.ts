// Other agents' history files (JSON, JSON Lines, aider Markdown), read by shape:
// anything with a speaker and text is a message. The app's own providers are
// still read only through their SDKs; this is a one-off import.
import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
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
  for (const key of ['text', 'content', 'parts', 'message', 'data', 'value']) {
    const found = textOf(part[key], depth + 1)
    if (found) return found
  }
  return ''
}

function speaker(node: Json): 'user' | 'assistant' | null {
  const names = [node.variant, node.role, node.sender, node.author?.role ?? node.author, node.message?.role, node.payload?.role, node.data?.role, node.type, node.kind, node.source]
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
  // VS Code and Positron chat: one request holds the prompt and the reply.
  if (typeof node.message?.text === 'string' && Array.isArray(node.response)) {
    const reply = node.response.map((part: Json) => typeof part?.value === 'string' ? part.value : '').join('')
    return [...said('user', node.message.text), ...said('assistant', reply)]
  }
  return null
}

function walk(value: unknown, session: string, found: Found[], depth: number) {
  if (!value || typeof value !== 'object' || depth > 8) return
  if (Array.isArray(value)) { for (const item of value) walk(item, session, found, depth + 1); return }
  const node = value as Json
  const own = typeof node.sessionId === 'string' ? node.sessionId : typeof node.session_id === 'string' ? node.session_id : session
  const events = special(node)
  if (events) { for (const event of events) found.push({ ...event, at: time(node), session: own }); return }
  const role = speaker(node)
  const text = role ? textOf(node.content || node.blocks || (node.parts ?? node.text ?? node.message ?? node.payload ?? node.data)).trim() : ''
  if (role && text) { found.push({ role, text, at: time(node), session: own }); return }
  for (const child of Object.values(node)) walk(child, own, found, depth + 1)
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

const WANTED = /\.(json|jsonl|ndjson|chat|md)$/i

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
    if (!info || info.size > MAX_FILE) continue
    const messages = parseHistoryFile(file, await readFile(file, 'utf8').catch(() => ''))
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

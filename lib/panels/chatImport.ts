// Claude.ai and ChatGPT data exports (conversations.json, or the .zip holding
// it) and other agents' history folders, kept as searchable conversations.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { deriveRecord } from '../archive/derive'
import { readPostgresTranscripts } from '../archive/replica'
import type { ArchiveRecord } from '../archive/types'
import type { AgentProvider, SessionMessage } from '../types'
import { readHistory } from './historyImport'
import { panelPath, readJson, writeJson } from './jsonFile'
import type { PanelModule, PanelRow } from './types'

export type ImportedMessage = { role: 'user' | 'assistant'; text: string; at: number }
export type ImportedChat = { id: string; source: string; title: string; updatedAt: number; messages: ImportedMessage[] }

const MAX_UNZIPPED = 1024 * 1024 * 1024
const directory = () => panelPath('imports')
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const chatId = (source: string, own: string) => createHash('sha1').update(`${source}:${own}`).digest('hex').slice(0, 20)

type Json = Record<string, any>

function fromClaude(chat: Json): ImportedChat {
  const messages = (chat.chat_messages as Json[])
    .map((message): ImportedMessage => ({
      role: message.sender === 'human' ? 'user' : 'assistant',
      text:
        (Array.isArray(message.content)
          ? message.content
              .filter((part: Json) => part.type === 'text')
              .map((part: Json) => text(part.text))
              .join('\n')
          : '') || text(message.text),
      at: Date.parse(message.created_at) || 0,
    }))
    .filter((message) => message.text.trim())
  return { id: chatId('claude-ai', text(chat.uuid)), source: 'claude-ai', title: text(chat.name), updatedAt: Date.parse(chat.updated_at) || 0, messages }
}

function fromChatGpt(chat: Json): ImportedChat {
  // The mapping is a tree; the conversation shown is the path to current_node.
  const messages: ImportedMessage[] = []
  const seen = new Set<string>()
  for (let node = chat.current_node as string | undefined; node && !seen.has(node); node = chat.mapping[node]?.parent) {
    seen.add(node)
    const message = chat.mapping[node]?.message
    const role = message?.author?.role
    if (role !== 'user' && role !== 'assistant') continue
    const body = (message.content?.parts ?? []).filter((part: unknown) => typeof part === 'string').join('\n')
    if (body.trim()) messages.unshift({ role, text: body, at: (message.create_time ?? 0) * 1000 })
  }
  return {
    id: chatId('chatgpt', text(chat.conversation_id) || text(chat.id)),
    source: 'chatgpt',
    title: text(chat.title),
    updatedAt: (chat.update_time ?? 0) * 1000,
    messages,
  }
}

export function parseExport(json: unknown): ImportedChat[] {
  if (!Array.isArray(json)) throw new Error('Expected the list in conversations.json.')
  const chats = (json as Json[]).flatMap((chat) => (Array.isArray(chat?.chat_messages) ? [fromClaude(chat)] : chat?.mapping ? [fromChatGpt(chat)] : []))
  if (json.length && !chats.length) throw new Error('This is not a Claude.ai or ChatGPT export.')
  return chats.filter((chat) => chat.messages.length)
}

async function readExport(file: string): Promise<string> {
  if (!file.toLowerCase().endsWith('.zip')) return readFile(file, 'utf8')
  return new Promise((resolve, reject) => {
    execFile('unzip', ['-p', file, 'conversations.json'], { maxBuffer: MAX_UNZIPPED }, (error, stdout) =>
      error ? reject(new Error('Could not unzip it. Unzip it yourself and import conversations.json.')) : resolve(stdout),
    )
  })
}

/** When the kept copy of a site's conversation was last updated, or null when there is none. */
export async function hasImport(source: string, ownId: string): Promise<number | null> {
  return (await readJson<ImportedChat | null>(path.join(directory(), `${chatId(source, ownId)}.json`), null))?.updatedAt ?? null
}

export async function saveChat(chat: ImportedChat): Promise<'added' | 'updated' | 'unchanged'> {
  const target = path.join(directory(), `${chat.id}.json`)
  const before = await readJson<ImportedChat | null>(target, null)
  if (before && JSON.stringify(before) === JSON.stringify(chat)) return 'unchanged'
  await writeJson(target, chat)
  return before ? 'updated' : 'added'
}

export async function importChats(input: string): Promise<{ added: number; updated: number; unchanged: number }> {
  const file = path.resolve(input.trim().replace(/^~(?=\/|$)/, homedir()))
  const counts = { added: 0, updated: 0, unchanged: 0 }
  const isExport = /(\.zip|conversations\.json)$/i.test(file)
  const chats = isExport ? parseExport(JSON.parse(await readExport(file))) : await readHistory(file)
  if (!chats.length) throw new Error('No conversations found there.')
  for (const chat of chats) counts[await saveChat(chat)] += 1
  return counts
}

let shared: { url: string; at: number; chats: ImportedChat[] } | null = null

/** Conversations a team pushed to BRUMBY_ARCHIVE_DATABASE. */
async function sharedChats(): Promise<ImportedChat[]> {
  const url = process.env.BRUMBY_ARCHIVE_DATABASE
  if (!url) return []
  if (shared?.url !== url || Date.now() - shared.at > 60_000) shared = { url, at: Date.now(), chats: await readPostgresTranscripts(url) }
  return shared.chats
}

/** What was imported here, plus what the team shared. */
export async function readImports(): Promise<ImportedChat[]> {
  const own = await localImports()
  const ids = new Set(own.map((chat) => chat.id))
  return [...own, ...(await sharedChats()).filter((chat) => !ids.has(chat.id))].sort((a, b) => b.updatedAt - a.updatedAt)
}

async function localImports(): Promise<ImportedChat[]> {
  const names = await readdir(directory()).catch(() => [] as string[])
  const chats = await Promise.all(
    names.filter((name) => name.endsWith('.json')).map((name) => readJson<ImportedChat | null>(path.join(directory(), name), null).catch(() => null)),
  )
  return chats.filter((chat): chat is ImportedChat => chat !== null).sort((a, b) => b.updatedAt - a.updatedAt)
}

const transcript = (chat: ImportedChat) => chat.messages.map((message) => `## ${message.role === 'user' ? 'You' : 'Assistant'}\n${message.text}`).join('\n\n')

/** Imported conversations as report records, so Analytics counts them. */
export async function importedRecords(): Promise<ArchiveRecord[]> {
  const chats = await localImports()
  const present = new Set(chats.map((chat) => chat.id))
  for (const id of cache.keys()) if (!present.has(id)) cache.delete(id)
  return chats.map((chat) => {
    const known = cache.get(chat.id)
    if (known && known.modified === chat.updatedAt) return known
    const provider = chat.source as AgentProvider
    const messages = chat.messages.map(
      (message, at): SessionMessage =>
        ({
          type: message.role,
          uuid: `${chat.id}:${at}`,
          session_id: chat.id,
          parent_tool_use_id: null,
          timestamp: message.at ? new Date(message.at).toISOString() : undefined,
          message: { role: message.role, content: [{ type: 'text', text: message.text }] },
        }) as SessionMessage,
    )
    const record = {
      ...deriveRecord({ key: `import:${chat.id}`, provider, sessionId: chat.id, title: chat.title, cwd: null, modified: chat.updatedAt }, messages),
      imported: true,
    }
    cache.set(chat.id, record)
    return record
  })
}
const cache = new Map<string, ArchiveRecord>()

export const chatImport: PanelModule = {
  async read({ query }) {
    const chats = await readImports()
    const needle = query?.trim().toLowerCase()
    const rows: PanelRow[] = []
    for (const chat of chats) {
      const hit = needle ? chat.messages.find((message) => message.text.toLowerCase().includes(needle)) : undefined
      if (needle && !hit && !chat.title.toLowerCase().includes(needle)) continue
      const at = hit ? hit.text.toLowerCase().indexOf(needle!) : 0
      rows.push({
        id: chat.id,
        label: chat.title || 'Untitled',
        detail: hit ? hit.text.slice(Math.max(at - 40, 0), at + 100).replace(/\s+/g, ' ') : `${chat.source} · ${chat.messages.length} messages`,
        right: chat.updatedAt ? new Date(chat.updatedAt).toLocaleDateString() : '',
        body: rows.length < 200 ? transcript(chat).slice(0, 40_000) : undefined,
      })
      if (rows.length >= 500) break
    }
    return {
      title: 'Imported chats',
      note: chats.length
        ? `${rows.length} of ${chats.length} conversations`
        : 'Import a Claude.ai or ChatGPT export or another agent’s history folder, or sync from the browser: brumby chrome setup.',
      rows,
      actions: [
        { id: 'import', key: 'i', label: 'Import', input: 'Export file or history folder' },
        { id: 'delete', key: 'd', label: 'Remove', row: true, confirm: 'Remove this imported conversation?' },
      ],
    }
  },
  async act({ action, id, value }) {
    if (action === 'import' && value) {
      const counts = await importChats(value)
      return `Imported ${counts.added} new, ${counts.updated} updated, ${counts.unchanged} unchanged`
    }
    if (action === 'delete' && id && /^[0-9a-f]{20}$/.test(id)) {
      await rm(path.join(directory(), `${id}.json`), { force: true })
      return 'Removed'
    }
    throw new Error('Unknown action')
  },
}

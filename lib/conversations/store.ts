// Read-side module shared by the Web server and the terminal reader worker.
// Keep provider runtimes and conversation creation out of this import graph.
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { withFileLock } from '../fileLock'
import { sessionIdentityKey as key } from '../sessionIdentity'
import { getProviderCapabilities } from '../provider'
import type { Session, SessionInfo } from '../types'
import type { PluginSessionRef } from '../plugins/bookmarks'
import type { Segment } from './history'

export type Conversation = {
  id: string
  title: string
  cwd: string
  updated: number
  parts: Array<{ target: PluginSessionRef; snapshot?: string }>
  pending: boolean
  needsHistory: boolean
}
export type Part = { thread: Conversation; index: number }
const root = () => process.env.BRUMBY_CONVERSATIONS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'conversations')
const file = () => path.join(root(), 'index.json')
const cache = new Map<string, Segment>()
let saved: { stamp: string; threads: Conversation[]; targets: Map<string, Part> } | undefined

async function catalog() {
  const name = file()
  const info = await stat(name).catch((e) => {
    if (e.code === 'ENOENT') return null
    throw e
  })
  if (!info) return { threads: [] as Conversation[], targets: new Map<string, Part>() }
  const stamp = [name, info.ino, info.mtimeMs, info.size].join(':')
  if (saved?.stamp === stamp) return saved
  const threads: Conversation[] = JSON.parse(await readFile(name, 'utf8'))
  const targets = new Map<string, Part>()
  for (const thread of threads) thread.parts.forEach(({ target }, index) => targets.set(key(target), { thread, index }))
  saved = { stamp, threads, targets }
  return saved
}
export async function partFor(target: PluginSessionRef) {
  return (await catalog()).targets.get(key(target))
}
export function current(thread: Conversation) {
  return thread.parts[thread.parts.length - 1].target
}
export function latest(part: Part) {
  return part.index === part.thread.parts.length - 1
}

export async function segments(part: Part): Promise<Segment[]> {
  const result: Segment[] = []
  for (const item of part.thread.parts.slice(0, part.index)) {
    if (!item.snapshot || !/^[a-f0-9-]{36}$/.test(item.snapshot)) throw new Error('Conversation history is unavailable')
    const name = path.join(root(), item.snapshot + '.json')
    let segment = cache.get(name)
    if (!segment) {
      segment = { source: item.target, rows: JSON.parse(await readFile(name, 'utf8')) }
      if (cache.size >= 16) cache.delete(cache.keys().next().value!)
      cache.set(name, segment)
    }
    result.push(segment)
  }
  return result
}

async function modify(change: (threads: Conversation[]) => void) {
  await mkdir(root(), { recursive: true, mode: 0o700 })
  await withFileLock(file(), async () => {
    const threads = structuredClone((await catalog()).threads)
    change(threads)
    const temp = file() + '.' + randomUUID()
    await writeFile(temp, JSON.stringify(threads), { mode: 0o600, flush: true })
    await rename(temp, file())
    saved = undefined
  })
}

export async function appendPart(segment: Segment, next: PluginSessionRef, meta: { title: string; cwd: string; pending: boolean }) {
  const snapshot = randomUUID()
  await mkdir(root(), { recursive: true, mode: 0o700 })
  const name = path.join(root(), snapshot + '.json')
  await writeFile(name, JSON.stringify(segment.rows), { mode: 0o600, flag: 'wx', flush: true })
  try {
    await modify((threads) => {
      const find = (ref: PluginSessionRef) => threads.find((t) => t.parts.some((p) => key(p.target) === key(ref)))
      if (find(next) || key(segment.source) === key(next)) throw new Error('The destination session already belongs to a conversation.')
      let thread = find(segment.source)
      if (thread && key(current(thread)) !== key(segment.source)) throw new Error('This conversation has already moved. Open its latest session.')
      if (!thread) {
        thread = {
          id: randomUUID(),
          title: meta.title,
          cwd: meta.cwd,
          updated: Date.now(),
          parts: [{ target: segment.source }],
          pending: false,
          needsHistory: false,
        }
        threads.push(thread)
      }
      thread.parts[thread.parts.length - 1].snapshot = snapshot
      thread.parts.push({ target: next })
      thread.updated = Date.now()
      thread.pending = meta.pending
      thread.needsHistory = true
    })
  } catch (error) {
    await unlink(name).catch(() => {})
    throw error
  }
}

// A provider may replace its placeholder id before it acknowledges the prompt.
// Keep following it, but only consume the handoff on acceptance or clean EOF.
export async function progress(part: Part, sessionId: string, accepted: boolean) {
  await modify((threads) => {
    const thread = threads.find((t) => t.id === part.thread.id)
    if (!thread || thread.parts.length !== part.index + 1) return
    const target = current(thread)
    const next = { ...target, sessionId }
    if (key(next) !== key(target) && threads.some((t) => t.parts.some((p) => key(p.target) === key(next)))) throw new Error('Conflicting provider session')
    thread.parts[part.index].target = next
    thread.pending = false
    if (accepted) thread.needsHistory = false
  })
}

export function conversationSession(thread: Conversation): Session & SessionInfo {
  const target = current(thread)
  return {
    ...target,
    conversationId: thread.id,
    summary: thread.title,
    cwd: thread.cwd,
    isPending: thread.pending,
    lastModified: thread.updated,
    capabilities: getProviderCapabilities(target.provider),
  } satisfies Session & SessionInfo
}

// An All page can lose one native row for every earlier part it folds away.
export async function foldedSessionCount() {
  return (await catalog()).threads.reduce((count, thread) => count + thread.parts.length - 1, 0)
}

export async function conversationList(
  sessions: Session[],
  options: { provider: string; instance?: string; dir?: string; offset: number; limit: number; instances?: Set<string> },
) {
  const { threads, targets } = await catalog()
  const page = (rows: Session[]) => rows.slice(options.offset, options.offset + options.limit)
  if (!threads.length) return page(sessions)
  const listed = new Set(sessions.map((row) => key(row)))
  const seen = new Set<string>()
  const rows = sessions.flatMap((session) => {
    const part = targets.get(key(session))
    if (!part) return [session]
    if (!latest(part)) {
      const head = current(part.thread)
      // If the newest provider is disabled or outside the page, keep an
      // earlier session reachable instead of hiding the whole conversation.
      const included = listed.has(key(head)) || (part.thread.needsHistory && options.instances?.has(head.providerInstanceId ?? head.provider))
      return options.provider === 'all' && included ? [] : [session]
    }
    seen.add(part.thread.id)
    const row = conversationSession(part.thread)
    return [{ ...session, ...row, capabilities: session.capabilities ?? row.capabilities, lastModified: Math.max(session.lastModified ?? 0, row.lastModified) }]
  })
  for (const thread of threads) {
    const target = current(thread)
    if (
      !thread.needsHistory ||
      seen.has(thread.id) ||
      (options.dir && options.dir !== thread.cwd) ||
      (options.provider !== 'all' && target.provider !== options.provider) ||
      (options.instance && options.instance !== target.providerInstanceId) ||
      (options.instances && !options.instances.has(target.providerInstanceId ?? target.provider))
    )
      continue
    rows.push(conversationSession(thread))
  }
  return page(rows.sort((a, b) => Number(b.lastModified ?? b.createdAt ?? 0) - Number(a.lastModified ?? a.createdAt ?? 0)))
}

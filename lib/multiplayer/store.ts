// The files behind multiplayer sessions, shared by every process on the machine
// (the TUI writes them in process; the daemon serves them to browsers and
// paired phones): presence.json, rewritten under a lock and pruned of entries
// past their TTL, and comments.jsonl, appended. Node only.

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import { livePresence, MAX_COMMENT_CHARS, type Presence, type SessionComment } from './model'

const DIR = path.join('.brumby-data', 'multiplayer')
const MAX_COMMENTS_READ = 2_000

function file(name: string): string {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), DIR, name)
}

async function readPresenceFile(): Promise<Presence[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(file('presence.json'), 'utf-8')) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is Presence => Boolean(entry && typeof entry === 'object' && typeof (entry as Presence).clientId === 'string'))
      : []
  } catch {
    return []
  }
}

/** Records a client's heartbeat (or, with `leaving`, removes it) and returns who is present. */
export async function heartbeat(entry: Omit<Presence, 'at'>, leaving = false): Promise<Presence[]> {
  const target = file('presence.json')
  await fs.mkdir(path.dirname(target), { recursive: true })
  return withFileLock(target, async () => {
    const now = Date.now()
    const others = livePresence(await readPresenceFile(), now).filter((existing) => existing.clientId !== entry.clientId)
    const next = leaving ? others : [...others, { ...entry, at: now }]
    const temp = `${target}.${process.pid}.tmp`
    await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600 })
    await fs.rename(temp, target)
    return livePresence(next, now)
  })
}

export async function readPresence(): Promise<Presence[]> {
  return livePresence(await readPresenceFile())
}

export async function addComment(input: Omit<SessionComment, 'id' | 'at'>): Promise<SessionComment> {
  const text = input.text.trim()
  if (!text) throw new Error('A comment needs some text')
  if (text.length > MAX_COMMENT_CHARS) throw new Error(`A comment is at most ${MAX_COMMENT_CHARS} characters`)
  if (!input.sessionKey) throw new Error('A comment needs a session')
  const comment: SessionComment = { ...input, text, id: randomUUID(), at: Date.now() }
  const target = file('comments.jsonl')
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.appendFile(target, `${JSON.stringify(comment)}\n`, { mode: 0o600 })
  return comment
}

/** A session's comments, oldest first (the newest `MAX_COMMENTS_READ` overall are read). */
export async function readComments(sessionKey: string): Promise<SessionComment[]> {
  return (await allComments()).filter((comment) => comment.sessionKey === sessionKey)
}

// Every beat asks; the file is parsed again only when it has moved. It is append-only, so size says so.
let parsed: { stamp: string; comments: SessionComment[] } | null = null

async function allComments(): Promise<SessionComment[]> {
  const target = file('comments.jsonl')
  let text = '',
    stamp = ''
  try {
    const info = await fs.stat(target)
    stamp = `${target}:${info.ino}:${info.size}:${info.mtimeMs}`
    if (parsed?.stamp === stamp) return parsed.comments
    text = await fs.readFile(target, 'utf-8')
  } catch {
    return []
  }
  const comments: SessionComment[] = []
  for (const line of text.split('\n').slice(-MAX_COMMENTS_READ)) {
    if (!line) continue
    try {
      const comment = JSON.parse(line) as SessionComment
      if (typeof comment.text === 'string') comments.push(comment)
    } catch {
      // a torn line costs that comment
    }
  }
  parsed = { stamp, comments }
  return comments
}

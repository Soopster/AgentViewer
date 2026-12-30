import { createHash, randomUUID } from 'node:crypto'
import { link, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { TurnTarget } from './turnRelay'

export type Recovery = TurnTarget & {
  id: string
  startedAt: number
  message: string
  attachments: number
  truncated: boolean
  accepted: boolean
}
type Entry = Recovery & { pid: number; state: 'sending' | 'uncertain' | 'done' }
const directory = () => process.env.BRUMBY_RECOVERY_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'turns')
const day = 86400000

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

async function save(file: string, entry: Entry, exclusive = false) {
  const temp = file + '.' + randomUUID()
  try {
    await writeFile(temp, JSON.stringify(entry), { mode: 0o600, flag: 'wx', flush: true })
    // A hard link publishes the complete record atomically, without replacing
    // a concurrent claim from a different window or server process.
    if (exclusive) await link(temp, file)
    else await rename(temp, file)
  } finally {
    await unlink(temp).catch(() => {})
  }
}

let lastSweep = 0
export async function recoverTurns(dismiss?: string): Promise<Recovery[]> {
  const dir = directory()
  const rows: Recovery[] = []
  const names = await readdir(dir).catch((e) => {
    if (e.code === 'ENOENT') return []
    throw e
  })
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
    const file = path.join(dir, name)
    const text = await readFile(file, 'utf8').catch((e) => {
      if (e.code === 'ENOENT') return null
      throw e
    })
    if (!text) continue
    let row: Entry
    try {
      row = JSON.parse(text)
    } catch {
      continue
    }
    if (
      !row ||
      name !== row.id + '.json' ||
      !Number.isSafeInteger(row.pid) ||
      row.pid <= 0 ||
      typeof row.message !== 'string' ||
      typeof row.sessionId !== 'string'
    )
      continue
    if (row.state === 'sending' && alive(row.pid)) continue
    const age = Date.now() - row.startedAt
    if (age > (row.state === 'done' ? day : 7 * day)) {
      await unlink(file).catch(() => {})
    } else if (row.state !== 'done') {
      if (dismiss === row.id) await save(file, { ...row, state: 'done', message: '' })
      else {
        const { state, pid, ...publicRow } = row
        rows.push(publicRow)
      }
    }
  }
  return rows.sort((a, b) => b.startedAt - a.startedAt)
}

/** Reserve before provider dispatch. Never replay a write when its outcome is unknown. */
export async function durableTurn(
  target: TurnTarget,
  requestId: string,
  message: string,
  attachments: number,
  dispatch: () => Promise<Response>,
  onProgress?: (sessionId: string, accepted: boolean) => Promise<void>,
): Promise<Response> {
  const dir = directory()
  const id = createHash('sha256')
    .update(JSON.stringify([target.provider, target.providerInstanceId || target.provider, target.sessionId, requestId]))
    .digest('hex')
  const file = path.join(dir, id + '.json')
  const entry: Entry = {
    ...target,
    id,
    startedAt: Date.now(),
    pid: process.pid,
    state: 'sending',
    message: message
      .replace(/\[([^\]\n]{1,200})\]\([a-z]{2,8}-context:\/\/[\w-]+\)/g, '[reattach: $1]')
      .replace(/Bearer [\w.-]+/gi, 'Bearer [redacted]')
      .slice(0, 32000),
    truncated: message.length > 32000,
    attachments,
    accepted: false,
  }
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await save(file, entry, true)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
      return Response.json({ error: 'This turn was already submitted. Check the transcript or Recover interrupted turns.' }, { status: 409 })
    }
    throw e
  }
  if (Date.now() - lastSweep > day) {
    lastSweep = Date.now()
    void recoverTurns().catch(() => {})
  }
  let response: Response
  try {
    response = await dispatch()
  } catch (e) {
    await save(file, { ...entry, state: 'uncertain' })
    throw e
  }
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    await unlink(file)
    return response
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '',
    failed = false,
    finished = false
  let update = Promise.resolve()
  async function finish(uncertain: boolean) {
    if (finished) return
    finished = true
    await update.catch(() => {})
    if (!failed && !uncertain && !entry.accepted) await onProgress?.(entry.sessionId, true)
    // Known pre-acceptance failures remain eligible for the existing transient retry.
    if (failed && !entry.accepted && !uncertain) return unlink(file)
    await save(file, uncertain || failed ? { ...entry, state: 'uncertain' } : { ...entry, message: '', state: 'done' })
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read()
        if (finished) return
        if (chunk.done) {
          await finish(Boolean(buffer.trim()))
          controller.close()
          return
        }
        const frames = (buffer + decoder.decode(chunk.value, { stream: true })).split(/\r?\n\r?\n/)
        buffer = frames.pop()!.slice(-8192)
        let changed = false
        for (const frame of frames) {
          const name = /^event: *(\S+)/m.exec(frame)?.[1]
          if (name === 'error') failed = true
          if (name !== 'session' && name !== 'turn-accepted') continue
          if (name === 'turn-accepted' && !entry.accepted) {
            entry.accepted = true
            changed = true
          }
          try {
            const { sessionId } = JSON.parse(/^data: *(.*)$/m.exec(frame)?.[1] || '{}')
            if (typeof sessionId === 'string' && sessionId && sessionId !== entry.sessionId) {
              entry.sessionId = sessionId
              changed = true
            }
          } catch {
            /* an unfamiliar provider frame is still forwarded verbatim */
          }
        }
        if (changed) {
          update = save(file, entry).then(() => onProgress?.(entry.sessionId, entry.accepted))
          await update
        }
        if (!finished) controller.enqueue(chunk.value)
      } catch (e) {
        await finish(true)
        controller.error(e)
      }
    },
    async cancel(reason) {
      await Promise.all([reader.cancel(reason), finish(true)])
    },
  })
  return new Response(body, { headers: response.headers, status: response.status, statusText: response.statusText })
}

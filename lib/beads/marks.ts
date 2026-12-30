// Which sessions are linked to unfinished issues, for the session lists. Reads every
// board in the Beads home, re-parsing only the ones that changed.
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { beadsHome } from './store'
import type { BeadBoard } from './model'
import type { BeadSessionMark } from './markText'

type Cached = { stamp: string; links: Array<[provider: string, sessionId: string, id: string]> }
const cache = new Map<string, Cached>()

export async function readSessionMarks(): Promise<BeadSessionMark[]> {
  const home = beadsHome()
  const names = (await readdir(home).catch(() => [] as string[])).filter((name) => name.endsWith('.json'))
  const marks = new Map<string, BeadSessionMark>()
  for (const name of names) {
    const file = path.join(home, name)
    const info = await stat(file).catch(() => null)
    if (!info) continue
    const stamp = `${info.mtimeMs}:${info.size}`
    let entry = cache.get(file)
    if (entry?.stamp !== stamp) {
      entry = { stamp, links: [] }
      try {
        const board = JSON.parse(await readFile(file, 'utf8')) as BeadBoard
        for (const bead of board.issues)
          if (bead.status !== 'closed') for (const session of bead.sessions) entry.links.push([session.provider, session.sessionId, bead.id])
      } catch {
        /* a board that does not parse marks nothing; opening it says why */
      }
      cache.set(file, entry)
    }
    for (const [provider, sessionId, id] of entry.links) {
      const key = `${provider}\u0000${sessionId}`
      const mark = marks.get(key) ?? { provider, sessionId, ids: [] }
      mark.ids.push(id)
      marks.set(key, mark)
    }
  }
  return [...marks.values()]
}

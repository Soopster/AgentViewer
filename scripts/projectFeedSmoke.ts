// The web's project view: the newest messages of the project, and polls that send only what moved.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'project-feed-')))
const project = join(home, 'project')
const store = join(home, 'claude', 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'))
mkdirSync(project)
mkdirSync(store, { recursive: true })
process.env.CLAUDE_CONFIG_DIR = join(home, 'claude')
process.chdir(project)

const START = Date.parse('2026-01-01T00:00:00Z')
const id = (n: number, m = 0) => `${String(n).padStart(8, '0')}-0000-4000-8000-${String(m).padStart(12, '0')}`
const file = (n: number) => join(store, `${id(n)}.jsonl`)
// Session n is one hour after session n - 1, its messages one second apart.
const sent = (n: number, m: number) => START + n * 3_600_000 + m * 1_000
const line = (n: number, m: number) =>
  JSON.stringify({
    type: 'user',
    uuid: id(n, m + 1),
    parentUuid: m ? id(n, m) : null,
    sessionId: id(n),
    cwd: project,
    isSidechain: false,
    userType: 'external',
    version: '2.1.0',
    timestamp: new Date(sent(n, m)).toISOString(),
    message: { role: 'user', content: `Prompt ${n}.${m}` },
  }) + '\n'
const write = (n: number, from: number, to: number, append = false) => {
  const text = Array.from({ length: to - from }, (_, i) => line(n, from + i)).join('')
  if (append) appendFileSync(file(n), text)
  else writeFileSync(file(n), text)
  const time = new Date(sent(n, to - 1))
  utimesSync(file(n), time, time)
}
const SESSIONS = 24
for (let n = 1; n <= SESSIONS; n++) write(n, 0, n === SESSIONS ? 260 : 150)

const { readProjectFeed } = await import('../lib/projectFeed')
const { PROJECT_FEED_MESSAGES } = await import('../lib/projectFeedLimits')
const params = { dir: project, includeWorktrees: false, provider: 'claude' as const }

const first = await readProjectFeed({ ...params, cursors: {} })
assert.equal(first.sessions?.length, SESSIONS)
const expected = Array.from({ length: SESSIONS }, (_, i) => i + 1)
  .flatMap((n) => {
    const total = n === SESSIONS ? 260 : 150
    return Array.from({ length: total }, (_, m) => ({ uuid: id(n, m + 1), at: sent(n, m) })).slice(-200)
  })
  .sort((a, b) => b.at - a.at)
  .slice(0, PROJECT_FEED_MESSAGES)
  .map((message) => message.uuid)
assert.deepEqual(first.messages.map((message) => message.uuid).sort(), [...expected].sort(), 'the newest messages of the project, at most 200 from one session')
assert.equal(Object.keys(first.cursors).length, SESSIONS)
assert.ok(Object.values(first.cursors).filter((cursor) => cursor.count === null).length >= 4, 'sessions older than all of those are not read')
assert.equal(first.cursors[`claude:${id(SESSIONS)}`]?.count, 260, 'a cursor counts from the start of the conversation')

const known = { cursors: first.cursors, sessionsKey: first.sessionsKey }
const idle = await readProjectFeed({ ...params, ...known })
assert.deepEqual([idle.messages, idle.cursors, idle.sessions], [[], {}, undefined], 'a poll with nothing new sends nothing')

/** Past the few seconds a session list is reused for. */
const now = Date.now
const later = () => {
  const base = now() + 60 * 60_000 * ++hours
  Date.now = () => base
}
let hours = 0

later()
write(20, 150, 153, true)
const grown = await readProjectFeed({ ...params, ...known })
assert.deepEqual(Object.keys(grown.cursors), [`claude:${id(20)}`], 'only the session that moved is read')
assert.equal(grown.cursors[`claude:${id(20)}`]!.count, 153)
assert.equal(grown.messages.at(-1)?.uuid, id(20, 153))
assert.ok(grown.messages.length <= 23)

later()
write(1, 150, 151, true)
utimesSync(file(1), new Date(sent(40, 0)), new Date(sent(40, 0)))
const cursors = { ...known.cursors, ...grown.cursors }
const old = await readProjectFeed({ ...params, cursors })
assert.equal(old.cursors[`claude:${id(1)}`]?.count, 151, 'a session passed over is read once it moves')

later()
write(20, 0, 5)
const shorter = await readProjectFeed({ ...params, cursors: { ...cursors, ...old.cursors } })
assert.deepEqual([shorter.cursors[`claude:${id(20)}`]!.count, shorter.messages.length], [5, 5], 'a rewritten conversation starts over from its end')

Date.now = now
process.chdir(tmpdir())
rmSync(home, { recursive: true, force: true })
console.log('Project feed smoke: PASS')
process.exit(0)

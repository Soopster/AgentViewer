// Multiplayer sessions against the real store and routes: a client is present
// on the session it selected and gone when it leaves or goes quiet; the
// watcher says when someone else opens your session or comments on it, never
// replays what was already there, and never reports your own comments; the
// daemon records a client's device from its credential, never from its claim.
import assert from 'node:assert/strict'
import { mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.chdir(await realpath(await mkdtemp(path.join(tmpdir(), 'multiplayer-smoke-'))))
const { heartbeat, readPresence, addComment, readComments } = await import('../lib/multiplayer/store')
const { watchMultiplayer } = await import('../lib/multiplayer/watch')
const { PRESENCE_TTL_MS } = await import('../lib/multiplayer/model')
import type { PluginMultiplayerService } from '../lib/plugins/multiplayer'

const KEY = 'claude:s1'
const client = (clientId: string, name: string): PluginMultiplayerService => ({
  self: () => ({ clientId, name, kind: 'tui' }),
  setName: () => {},
  heartbeat: (sessionKey, leaving) => heartbeat({ clientId, name, kind: 'tui', device: null, sessionKey }, leaving),
  presence: () => readPresence(),
  comments: (sessionKey) => readComments(sessionKey),
  comment: (sessionKey, text, messageUuid) => addComment({ sessionKey, text, messageUuid: messageUuid ?? null, author: name, clientId, device: null }),
})
const ada = client('ada-1', 'Ada')
const bo = client('bo-1', 'Bo')

// Ada's watcher: the first look is a baseline (Bo's old comment is not replayed).
await bo.comment(KEY, 'left before Ada arrived')
const early = client('early-1', 'Eve')
await early.heartbeat(KEY)
const heard: string[] = []
const watch = watchMultiplayer(ada, (text) => heard.push(text), 60_000)
watch.select(KEY)
await watch.tick()
assert.deepEqual(heard, [], `a baseline was replayed: ${heard.join(' | ')}`)

// Bo opens the session: Ada hears it once.
await bo.heartbeat(KEY)
await watch.tick()
await watch.tick()
assert.deepEqual(heard, ['Bo in the terminal opened this session'])
// Bo comments; Ada comments. Ada hears only Bo's.
await bo.comment(KEY, 'the retry loop never backs off')
await ada.comment(KEY, 'my own note')
await watch.tick()
assert.deepEqual(heard.slice(1), ['Bo: the retry loop never backs off'])
assert.equal((await readComments(KEY)).length, 3)
assert.equal((await readComments('codex:other')).length, 0, 'comments leaked across sessions')

// Presence: both here; Bo leaves; a client that stops beating lapses.
assert.deepEqual((await readPresence()).map((entry) => entry.clientId).sort(), ['ada-1', 'bo-1', 'early-1'])
await bo.heartbeat(KEY, true)
await early.heartbeat(KEY, true)
assert.deepEqual(
  (await readPresence()).map((entry) => entry.clientId),
  ['ada-1'],
  'leaving did not remove the client',
)
await writeFile(
  path.join('.brumby-data', 'multiplayer', 'presence.json'),
  JSON.stringify([{ clientId: 'ghost', name: 'Ghost', kind: 'web', device: null, sessionKey: KEY, at: Date.now() - PRESENCE_TTL_MS - 1 }]),
)
assert.deepEqual(await readPresence(), [], 'a quiet client was still present')
await watch.stop()

// Routes: a client's claimed device is ignored; a local caller has none.
const presence = await import('../app/api/multiplayer/presence/route')
const comments = await import('../app/api/multiplayer/comments/route')
const posted = await (
  await presence.POST(
    new Request('http://localhost/api/multiplayer/presence', {
      method: 'POST',
      body: JSON.stringify({ clientId: 'web-x', name: 'Cy', kind: 'web', device: 'CEO iPhone', sessionKey: KEY }),
    }),
  )
).json()
assert.equal(posted.presence.find((entry: { clientId: string }) => entry.clientId === 'web-x')?.device, null, 'a client-claimed device was recorded')
const bad = await comments.POST(
  new Request('http://localhost/api/multiplayer/comments', {
    method: 'POST',
    body: JSON.stringify({ sessionKey: KEY, text: '   ', author: 'Cy', clientId: 'web-x' }),
  }),
)
assert.equal(bad.status, 400, 'an empty comment was accepted')
const good = await (
  await comments.POST(
    new Request('http://localhost/api/multiplayer/comments', {
      method: 'POST',
      body: JSON.stringify({ sessionKey: KEY, text: 'from the browser', author: 'Cy', clientId: 'web-x', device: 'spoofed' }),
    }),
  )
).json()
assert.equal(good.comment.device, null)
const listed = await (await comments.GET(new Request(`http://localhost/api/multiplayer/comments?sessionKey=${encodeURIComponent(KEY)}`))).json()
assert.equal(listed.comments.at(-1).text, 'from the browser')
const observed = await (
  await presence.POST(
    new Request('http://localhost/api/multiplayer/presence', {
      method: 'POST',
      body: JSON.stringify({ clientId: 'web-x', sessionKey: KEY, includeComments: true }),
    }),
  )
).json()
assert.deepEqual(observed.comments, listed.comments, 'the heartbeat can return the same scoped thread')
assert.ok(observed.presence.some((entry: { clientId: string }) => entry.clientId === 'web-x'))
assert.equal(posted.comments, undefined, 'older callers get the original heartbeat payload')

console.log("Multiplayer: presence per selected session, leave and lapse; joins and others' comments announced once, no replay; devices from credentials only.")

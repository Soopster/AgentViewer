// The Claude session list is refreshed from its newest entries, and that page is the one a full
// listing would return.
//
// Run with bun. A hand-written Claude store; no Claude process is started. Every step compares the
// page with the SDK's own listSessions and counts the full listings paid for: a wrong merge renders
// as a plausible sidebar, and a cache that stopped merging renders identically.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT = '-tmp-list-head-smoke'

function line(sessionId: string, parentUuid: string | null, role: 'user' | 'assistant', text: string, at: Date) {
  const base = {
    isSidechain: false,
    sessionId,
    cwd: '/tmp/list-head-smoke',
    userType: 'external',
    version: '2.1.0',
    parentUuid,
    uuid: randomUUID(),
    timestamp: at.toISOString(),
  }
  const message =
    role === 'user'
      ? { role: 'user', content: text }
      : { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', model: 'smoke', content: [{ type: 'text', text }] }
  return { ...base, type: role, message }
}

function transcriptPath(configDir: string, sessionId: string): string {
  return path.join(configDir, 'projects', PROJECT, `${sessionId}.jsonl`)
}

function writeSession(configDir: string, label: string, ageMinutes: number): string {
  const sessionId = randomUUID()
  mkdirSync(path.join(configDir, 'projects', PROJECT), { recursive: true })
  const at = new Date(Date.now() - ageMinutes * 60_000)
  const user = line(sessionId, null, 'user', `prompt ${label}`, at)
  const reply = line(sessionId, user.uuid, 'assistant', `reply ${label}`, at)
  const file = transcriptPath(configDir, sessionId)
  writeFileSync(file, `${JSON.stringify(user)}\n${JSON.stringify(reply)}\n`)
  utimesSync(file, at, at)
  return sessionId
}

function appendTurn(configDir: string, sessionId: string, text: string): void {
  const now = new Date()
  const user = line(sessionId, null, 'user', text, now)
  appendFileSync(transcriptPath(configDir, sessionId), `${JSON.stringify(user)}\n`)
}

const LIMIT = 50
if (process.argv[2] !== 'child') {
  const dir = mkdtempSync(path.join(tmpdir(), 'claude-list-head-'))
  const configDir = path.join(dir, 'claude')
  const ids = Array.from({ length: 40 }, (_, index) => writeSession(configDir, `${index}`, 400 - index))
  const run = (phase: string) =>
    spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'child', phase, dir, configDir, ...ids], {
      stdio: 'inherit',
      env: { ...process.env, CLAUDE_CONFIG_DIR: configDir },
      timeout: 60_000,
    })
  try {
    assert.equal(run('first').status, 0, 'claude list head smoke failed in the first process')
    appendTurn(configDir, ids[0], 'written while no process was running')
    assert.equal(run('restart').status, 0, 'claude list head smoke failed in the restarted process')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(
    'Claude list head smoke passed (turns, renames, new, removed and continued sessions reach the page from its head; what the head cannot show takes a full listing; quiet polls ask less; a restart opens on the last page)',
  )
} else {
  const [phase, dir, configDir, ...ids] = process.argv.slice(3) as [string, string, string, ...string[]]
  process.chdir(dir)
  const sdk = await import('@anthropic-ai/claude-agent-sdk')
  const { readClaudeListPage, mergeClaudeListHead, CLAUDE_LIST_HEAD } = await import('../lib/claudeSessionListCache')
  const { claudeAdapter } = await import('../lib/adapters/claude')

  let full = 0,
    heads = 0,
    clock = Date.now()
  const page = (freshness?: 'poll' | 'full') =>
    readClaudeListPage({
      key: 'smoke',
      limit: LIMIT,
      mergeable: true,
      freshness,
      now: () => clock,
      read: (limit) => {
        if (limit === LIMIT) full += 1
        else heads += 1
        return sdk.listSessions({ limit })
      },
    })
  // A snapshot is JSON, which drops undefined fields; absent and undefined read the same.
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
  const same = async (label: string, freshness?: 'poll' | 'full') => {
    const ours = await page(freshness)
    assert.deepEqual(plain(ours), plain(await sdk.listSessions({ limit: LIMIT })), `${label}: the page differs from the SDK's own listing`)
    return ours
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 15))

  if (phase === 'first') {
    await same('first list')
    assert.deepEqual([full, heads], [1, 0])
    await same('unchanged')
    appendTurn(configDir, ids[0], 'a new turn')
    assert.equal((await same('oldest session gains a turn'))[0]?.sessionId, ids[0])
    await settle()
    await sdk.renameSession(ids[3], 'Renamed in place')
    assert.equal((await same('rename')).find((session) => session.sessionId === ids[3])?.customTitle, 'Renamed in place')
    await settle()
    const added = writeSession(configDir, 'added', 0)
    assert.ok((await same('added session')).some((session) => session.sessionId === added))
    assert.equal(full, 2, 'a session the page did not have takes a full listing')
    rmSync(transcriptPath(configDir, added))
    assert.ok(!(await same('removed from the head')).some((session) => session.sessionId === added))
    for (const id of ids.slice(5, 15)) appendTurn(configDir, id, 'ten at once')
    await same('ten written at once')
    assert.equal(full, 2, 'a change the head shows took a full listing')

    // More written than the head holds.
    await settle()
    for (const id of ids.slice(5, 5 + CLAUDE_LIST_HEAD + 5)) appendTurn(configDir, id, 'many at once')
    await same('more written than a head holds')
    assert.equal(full, 3)

    // Below the head only a full listing can tell.
    rmSync(transcriptPath(configDir, ids[1]))
    await same('removed below the head', 'full')
    assert.equal(full, 4)
    rmSync(transcriptPath(configDir, ids[2]))
    clock += 5 * 60_000 + 1
    await same('removed below the head, on schedule', 'poll')
    assert.equal(full, 5)

    // A session continued in a new one leaves the list from wherever it was.
    await settle()
    appendFileSync(
      transcriptPath(configDir, ids[35]),
      `${JSON.stringify({ type: 'continued-in', continuedInSessionId: writeSession(configDir, 'continuation', 0) })}\n`,
    )
    assert.ok(
      !(await same('continued in a new session')).some((session) => session.sessionId === ids[35]),
      'the SDK no longer drops a continued session; this step tests nothing',
    )

    // Quiet polls thin out; a change ends that, and an ordinary read never waits.
    const before = heads
    for (let poll = 0; poll < 12; poll += 1) {
      clock += 5_000
      await page('poll')
    }
    assert.ok(heads - before < 8, `${heads - before} of 12 quiet polls asked the SDK`)
    await settle()
    appendTurn(configDir, ids[4], 'after a quiet minute')
    await same('an ordinary read after a quiet minute')
    clock += 5_000
    const active = heads
    await page('poll')
    clock += 5_000
    await page('poll')
    assert.equal(heads, active + 2, 'polls stayed thinned out after a change')

    // Cut-off pages: a page left short of sessions it was cut off before is not an answer.
    const entry = (id: number, at = id) => ({ sessionId: `s${id}`, lastModified: at, fileSize: 1 })
    const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => entry(from - index))
    assert.equal(mergeClaudeListHead(range(10, 1), range(9, 6), 4, 10), null, 'a short page hid the session after it')
    assert.deepEqual(mergeClaudeListHead(range(10, 1), [entry(3, 11), ...range(10, 8)], 4, 10), [entry(3, 11), ...range(10, 4), entry(2), entry(1)])
    assert.equal(mergeClaudeListHead(range(10, 1), range(24, 21), 4, 10), null)

    // Through the adapter: a delete made here is gone at once, wherever it was.
    const listed = async () => (await claudeAdapter.listSessions!({ limit: LIMIT, offset: 0 })).map((session) => session.sessionId)
    assert.ok((await listed()).includes(ids[30]))
    const oldest = (await listed()).at(-1)!
    await claudeAdapter.deleteSession!(oldest)
    assert.ok(!(await listed()).includes(oldest), 'a deleted session was listed again from the cached page')
    assert.deepEqual(
      await listed(),
      (await sdk.listSessions({ limit: LIMIT })).map((session) => session.sessionId),
    )
    clock += 60_000
    await page('full')
  } else {
    assert.equal((await same('restart', 'full'))[0]?.sessionId, ids[0])
    assert.deepEqual([full, heads], [0, 1], 'a restarted process did not open on the last page')
    await page('full')
    assert.equal(full, 1, 'the restored page was never checked in full')
  }
  process.exit(0)
}

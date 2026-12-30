import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTurnCheckpoint, retagCheckpointSession, listTurnCheckpoints } from '../lib/checkpoints'
import { timeMachine as api } from '../lib/timeMachine'
import { interval, markers } from '../plugins/time-machine/model'
import { POST } from '../app/api/time-machine/route'
const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'machine-test-')))
const original = process.cwd()
process.chdir(cwd)
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const write = (file: string, text: string) => writeFileSync(join(cwd, file), text)
try {
  git(cwd, 'init', '-q')
  git(cwd, 'config', 'user.email', 'test@example.com')
  git(cwd, 'config', 'user.name', 'tester')
  const empty = await api(cwd, 'timeline', { limit: 100 })
  assert.deepEqual(await api(cwd, 'changes', interval(empty, empty.moments[0])!), [])
  write('gone', 'delete me')
  write('code', 'one\n')
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', 'base')
  const head = git(cwd, 'rev-parse', 'HEAD')
  const meta = { provider: 'codex', sessionId: 'a', providerInstanceId: 'work', turnRequestId: 'q1', message: 'test' }
  const first = (await createTurnCheckpoint(cwd, meta))!
  write('code', 'two\n')
  git(cwd, 'add', 'code')
  write('new', 'unstaged')
  write('bytes', '\0\x01')
  unlinkSync(join(cwd, 'gone'))
  const second = await retagCheckpointSession(cwd, (await createTurnCheckpoint(cwd, { ...meta, turnRequestId: 'q2' }))!, 'b')
  const record = (await listTurnCheckpoints(cwd)).find((t) => t.ref === second.ref)!
  assert.equal(record.providerInstanceId, 'work')
  assert.equal(record.turnRequestId, 'q2')
  assert.equal(record.sessionId, 'b')
  write('code', 'three\n')
  const index = git(cwd, 'write-tree')
  const data = await api(cwd, 'timeline', { limit: 100 })
  const left = data.moments.find((m) => m.id === first.ref)!
  const right = data.moments.find((m) => m.id === second.ref)!
  assert.deepEqual(interval(data, left), { a: first.sha, b: second.sha })
  const range = interval(data, left)!
  const changes = await api(cwd, 'changes', range)
  assert.equal(changes.length, 4)
  assert(changes.find((x) => x.path === 'bytes')?.binary)
  assert.equal(await api(cwd, 'file', { ...range, path: 'code', view: 'after' }), 'two\n')
  assert.match(await api(cwd, 'file', { ...interval(data, right)!, path: 'code', view: 'diff' }), /\+three/)
  assert.equal(markers(data.moments, 10, 3, left, []).cells.flatMap((x) => x.items).length, 4)
  const task = await api(cwd, 'branch', { id: right.id })
  assert.equal(git(task.path, 'rev-parse', 'HEAD'), head)
  assert.equal(git(task.path, 'diff', '--cached'), '')
  assert.equal(readFileSync(join(task.path, 'code'), 'utf8'), 'two\n')
  assert.equal(readFileSync(join(task.path, 'new'), 'utf8'), 'unstaged')
  assert.equal(git(cwd, 'write-tree'), index)
  assert.equal(git(cwd, 'rev-parse', 'HEAD'), head)
  assert.equal(readFileSync(join(cwd, 'code'), 'utf8'), 'three\n')
  const other = (await createTurnCheckpoint(task.path, meta))!
  assert.equal(other.worktree, task.path)
  assert(!(await api(cwd, 'timeline', { limit: 100 })).moments.some((m) => m.id === other.ref))
  const linked = await api(cwd, 'timeline', { limit: 100, worktree: task.path })
  assert.deepEqual(
    linked.moments.filter((m) => m.turn).map((m) => m.id),
    [other.ref],
  )
  assert.deepEqual(
    await api(
      task.path,
      'changes',
      interval(
        linked,
        linked.moments.find((m) => m.turn)!,
      )!,
    ),
    [],
  )
  const clean = await api(cwd, 'branch', { id: 'commit:' + head })
  assert.equal(git(clean.path, 'status', '--porcelain'), '')
  assert.equal((await api(cwd, 'changes', { a: head, b: first.sha })).length, 0)
  const response = await POST(
    new Request('http://localhost/api/time-machine', {
      method: 'POST',
      body: JSON.stringify({ cwd, action: 'branch', input: { id: 'commit:--help' } }),
    }),
  )
  assert.equal(response.status, 400)
  await assert.rejects(api(cwd, 'file', { ...range, path: '../code', view: 'after' }))
  await assert.rejects(api(cwd, 'timeline', { limit: 100 }, AbortSignal.abort()))
  const tree = git(cwd, 'rev-parse', 'HEAD^{tree}')
  const chain = Array.from(
    { length: 105 },
    (_, i) => 'commit refs/heads/long\ncommitter T <t@test.com> ' + (1700000000 + i) + ' +0000\ndata 4\npage\n' + (i === 0 ? 'from ' + head + '\n' : '') + '\n',
  ).join('')
  execFileSync('git', ['fast-import', '--quiet'], { cwd, input: chain })
  const page = await api(cwd, 'older', { head: git(cwd, 'rev-parse', 'long'), skip: 100 })
  assert.equal(page.commits.length, 6)
  assert.equal(page.commits.at(-1)?.sha, head)
  assert.equal(page.more, false)
  assert.equal(git(cwd, 'rev-parse', 'HEAD^{tree}'), tree)
  const { syncPersistedSessionMessages, readCheckpointExchange } = await import('../lib/sessionPersistence')
  const indexed = (type: 'user' | 'assistant', uuid: string, content: string) => ({
    type,
    uuid,
    message: { role: type, content },
    timestamp: new Date().toISOString(),
    providerInstanceId: 'work',
    session_id: 'a',
    parent_tool_use_id: null,
  })
  await syncPersistedSessionMessages('codex', 'a', [
    indexed('user', 'q1', 'test'),
    indexed('assistant', 'r1', 'response one'),
    indexed('user', 'q2', 'test'),
    indexed('assistant', 'r2', 'response two'),
  ])
  assert.equal((await api(cwd, 'context', { ref: first.ref }))?.response, 'response one')
  assert.equal(await readCheckpointExchange('work:a', undefined, 'test', Date.now()), null)
  assert.equal(await readCheckpointExchange('personal:a', 'q1', 'test', Date.now()), null)
  console.log('Time Machine history, comparisons and isolated branching passed')
} finally {
  process.chdir(original)
  rmSync(cwd, { recursive: true, force: true })
}
